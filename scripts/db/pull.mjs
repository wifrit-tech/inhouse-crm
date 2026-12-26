// npm run db:pull - replaces the local database with a copy of Neon.
// Neon is only read. Local data is backed up first, and is swapped out only after the copy has loaded fully.
import { mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  APP_ROLE, MIGRATOR_ROLE, applyOwnershipAndGrants, ask, assertSeesAllRows, countRows, databaseName, hasAppGrants, majorVersion,
  pgToolMajor, quote, readGrants, readLocalUrl, readUrl, run, runPgTool, sameServer, withClient, withDatabase,
} from "./common.mjs";

const BACKUP_FOLDER = "db-backups";

async function dump(url, file, options) {
  await runPgTool("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--file=${file}`], url, options);
  const contents = await runPgTool("pg_restore", ["--list", file], url, { capture: true });
  if (!statSync(file).size || !contents.includes("TABLE DATA")) throw new Error(`The backup ${file} is empty, so nothing was changed.`);
}

run(async () => {
  if (process.env.NODE_ENV === "production") throw new Error("db:pull does not run when NODE_ENV is production.");
  const appUrl = readLocalUrl("LOCAL_DATABASE_URL");
  const database = databaseName(appUrl);
  const adminUrl = withDatabase(readLocalUrl("LOCAL_ADMIN_DATABASE_URL"), database);
  if (!sameServer(adminUrl, appUrl)) throw new Error("LOCAL_ADMIN_DATABASE_URL must use the same port as LOCAL_DATABASE_URL.");
  const sourceUrl = readUrl("NEON_ADMIN_DATABASE_URL");
  if (sourceUrl.hostname.includes("-pooler")) throw new Error("NEON_ADMIN_DATABASE_URL must be Neon's direct connection, without -pooler in the host.");
  if (sourceUrl.host === adminUrl.host && databaseName(sourceUrl) === database) throw new Error("The source and the local database are the same.");

  console.log("Checking both databases (Neon is only read)");
  const [source, local, dumpMajor] = await Promise.all([
    withClient(sourceUrl, { readOnly: true }, async (client) => {
      await assertSeesAllRows(client, "NEON_ADMIN_DATABASE_URL");
      return {
        major: await majorVersion(client),
        grants: await readGrants(client),
        extensions: (await client.query("SELECT extname FROM pg_extension")).rows.map(({ extname }) => extname),
      };
    }),
    withClient(adminUrl, {}, async (client) => {
      await assertSeesAllRows(client, "LOCAL_ADMIN_DATABASE_URL");
      const { rows: roles } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = ANY($1)", [[APP_ROLE, MIGRATOR_ROLE]]);
      if (roles.length !== 2) throw new Error("The local roles are missing. Run npm run db:setup first.");
      return {
        major: await majorVersion(client),
        owner: (await client.query("SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database()")).rows[0].owner,
        extensions: (await client.query("SELECT name FROM pg_available_extensions")).rows.map(({ name }) => name),
      };
    }),
    pgToolMajor("pg_dump"),
  ]);
  if (dumpMajor < source.major) throw new Error(`Neon runs PostgreSQL ${source.major} but pg_dump is version ${dumpMajor}. Install PostgreSQL ${source.major} or newer.`);
  if (local.major < source.major) throw new Error(`Neon runs PostgreSQL ${source.major} but the local server is version ${local.major}. Upgrade the local server first.`);
  if (!hasAppGrants(source.grants)) throw new Error(`On Neon, ${APP_ROLE} has no table permissions to copy, so the app would not work after a pull.`);
  const missing = source.extensions.filter((name) => !local.extensions.includes(name));
  if (missing.length) throw new Error(`Neon uses extensions that are not installed locally: ${missing.join(", ")}.`);

  console.log(`
This replaces ALL data in the local database "${database}" with real data from Neon.
Stop the app first; open connections to "${database}" will be closed.
A backup of the current local data is saved in ${BACKUP_FOLDER}/ before anything is replaced.`);
  if ((await ask(`Type ${database} to continue: `)).trim() !== database) {
    console.log("Cancelled. Nothing was changed.");
    return;
  }

  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const [copy, old] = [`${database}_pull_${stamp}`, `${database}_old_${stamp}`];
  const backupFile = join(BACKUP_FOLDER, `${database}-${stamp}.dump`);
  const neonFile = join(BACKUP_FOLDER, `neon-${stamp}.dump`);
  const copyUrl = withDatabase(adminUrl, copy);
  const serverUrl = withDatabase(adminUrl, "postgres");
  mkdirSync(BACKUP_FOLDER, { recursive: true });
  let copyCreated = false;
  try {
    console.log("1/4 Backing up the local database and reading Neon");
    // allSettled, so that neither dump is still writing when the cleanup below runs.
    const dumps = await Promise.allSettled([dump(adminUrl, backupFile), dump(sourceUrl, neonFile, { readOnly: true })]);
    const failed = dumps.find(({ status }) => status === "rejected");
    if (failed) throw failed.reason;

    console.log("2/4 Loading the copy into a temporary local database");
    await withClient(serverUrl, {}, (client) =>
      client.query(`CREATE DATABASE ${quote(copy)} OWNER ${quote(local.owner)} ENCODING 'UTF8' TEMPLATE template0`));
    copyCreated = true;
    await runPgTool("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "--jobs=2", `--dbname=${copy}`, neonFile], copyUrl);

    console.log("3/4 Restoring permissions and checking the copy");
    const [localRows, neonRows] = await Promise.all([
      withClient(copyUrl, {}, async (client) => {
        await applyOwnershipAndGrants(client, source.grants);
        return countRows(client);
      }),
      withClient(sourceUrl, { readOnly: true }, countRows),
    ]);
    const missingTables = Object.keys(neonRows).filter((name) => !(name in localRows));
    if (missingTables.length) throw new Error(`These tables were not copied: ${missingTables.join(", ")}.`);
    const changed = Object.keys(neonRows).filter((name) => neonRows[name] !== localRows[name]);
    if (changed.length) console.log(`Note: row counts differ for ${changed.join(", ")}. This is normal if Neon was in use during the copy.`);

    console.log("4/4 Switching to the new copy");
    await withClient(serverUrl, {}, async (client) => {
      const disconnect = (name) => client.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", [name]);
      await disconnect(database);
      await client.query(`ALTER DATABASE ${quote(database)} RENAME TO ${quote(old)}`);
      try {
        await disconnect(copy);
        await client.query(`ALTER DATABASE ${quote(copy)} RENAME TO ${quote(database)}`);
        copyCreated = false;
      } catch (error) {
        await client.query(`ALTER DATABASE ${quote(old)} RENAME TO ${quote(database)}`);
        throw error;
      }
      await disconnect(old);
      await client.query(`DROP DATABASE ${quote(old)}`);
    });
  } finally {
    rmSync(neonFile, { force: true });
    if (copyCreated) await withClient(serverUrl, {}, (client) => client.query(`DROP DATABASE IF EXISTS ${quote(copy)} WITH (FORCE)`));
  }
  console.log(`
Done. "${database}" now matches Neon. Your previous local data is in ${backupFile}.
This is real customer data: keep it on this computer only.`);
});
