// npm run db:setup - creates the local database, applies every migration and adds demo data.
// Safe to run again: it never changes existing passwords, rows or roles, and only works on localhost.
import { existsSync } from "node:fs";
import {
  APP_ROLE, MIGRATOR_ROLE, databaseName, literal, quote, readLocalUrl, roleName, run, runProcess, sameServer, withClient, withDatabase,
} from "./common.mjs";

const DEMO_SLUG = "demo-consultancy";
const PLATFORM_EMAIL = "platform.demo@example.com";

const tryConnect = async (url) => {
  try {
    await withClient(url, {}, (client) => client.query("SELECT 1"));
    return null;
  } catch (error) {
    return error;
  }
};

async function prepareServer(appUrl, migratorUrl) {
  const database = databaseName(appUrl);
  const urls = [appUrl, migratorUrl];
  const failures = (await Promise.all(urls.map(tryConnect))).filter(Boolean);
  if (!failures.length) return console.log(`Database ${database} and both roles already exist.`);
  if (failures.some(({ code }) => code === "ECONNREFUSED"))
    throw new Error("PostgreSQL is not running on this computer. Start it and run this command again.");

  const adminUrl = readLocalUrl("LOCAL_ADMIN_DATABASE_URL");
  if (!sameServer(adminUrl, appUrl)) throw new Error("LOCAL_ADMIN_DATABASE_URL must use the same port as LOCAL_DATABASE_URL.");
  await withClient(withDatabase(adminUrl, "postgres"), {}, async (admin) => {
    for (const url of urls) {
      const role = roleName(url);
      const { rowCount } = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      if (rowCount) continue;
      await admin.query(
        `CREATE ROLE ${quote(role)} WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD ${literal(decodeURIComponent(url.password))}`,
      );
      console.log(`Created role ${role}.`);
    }
    const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
    if (!rowCount) {
      await admin.query(`CREATE DATABASE ${quote(database)} OWNER ${quote(MIGRATOR_ROLE)} ENCODING 'UTF8' TEMPLATE template0`);
      console.log(`Created database ${database}.`);
    }
  });
  for (const url of urls) {
    const error = await tryConnect(url);
    if (error?.code === "28P01")
      throw new Error(`The role ${roleName(url)} already exists with a different password. Put its current password in .env; this command does not change existing passwords.`);
    if (error) throw error;
  }
}

run(async () => {
  if (process.env.NODE_ENV === "production") throw new Error("db:setup does not run when NODE_ENV is production.");
  const appUrl = readLocalUrl("LOCAL_DATABASE_URL");
  const migratorUrl = readLocalUrl("MIGRATION_DATABASE_URL");
  if (databaseName(appUrl) !== databaseName(migratorUrl) || !sameServer(appUrl, migratorUrl))
    throw new Error("LOCAL_DATABASE_URL and MIGRATION_DATABASE_URL must point to the same local database.");
  if (roleName(appUrl) !== APP_ROLE || roleName(migratorUrl) !== MIGRATOR_ROLE)
    throw new Error(`LOCAL_DATABASE_URL must use the ${APP_ROLE} role and MIGRATION_DATABASE_URL the ${MIGRATOR_ROLE} role.`);

  console.log("1/3 Preparing the local database");
  await prepareServer(appUrl, migratorUrl);
  await withClient(migratorUrl, {}, async (client) => {
    const { rows } = await client.query(`SELECT to_regclass('public."_prisma_migrations"') IS NULL AS fresh`);
    if (!rows[0].fresh) return;
    // Early migrations rely on these defaults, exactly as in prisma/sql/setup-roles.sql.
    await client.query(`GRANT USAGE ON SCHEMA public TO ${quote(APP_ROLE)}`);
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${quote(APP_ROLE)}`);
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO ${quote(APP_ROLE)}`);
  });

  // Children get these exact URLs, and blank Neon values so .env cannot supply them.
  const env = {
    ...process.env,
    NODE_ENV: "development",
    DATABASE_URL: migratorUrl.toString(),
    LOCAL_DATABASE_URL: appUrl.toString(),
    MIGRATION_DATABASE_URL: migratorUrl.toString(),
    NEON_DATABASE_URL: "",
    NEON_ADMIN_DATABASE_URL: "",
  };
  const node = (...args) => runProcess(process.execPath, args, { env });

  console.log("\n2/3 Creating tables from migrations");
  await node("node_modules/prisma/build/index.js", "generate");
  await node("node_modules/prisma/build/index.js", "migrate", "deploy");

  console.log("\n3/3 Adding demo data");
  const otherOrganizations = await withClient(migratorUrl, {}, async (client) =>
    (await client.query(`SELECT count(*)::int AS total FROM "Organization" WHERE slug <> $1`, [DEMO_SLUG])).rows[0].total);
  if (otherOrganizations) {
    console.log("Skipped: this database already has other organizations, so no demo data was added.");
  } else {
    const password = process.env.DEMO_USER_PASSWORD;
    if (!password) throw new Error("DEMO_USER_PASSWORD is not set. Copy it from .env.example into .env.");
    // The existing seed adds countries and states. Its organization step is left out.
    Object.assign(env, {
      CRM_ORGANIZATION_NAME: "", CRM_ORGANIZATION_SLUG: "", CRM_ADMIN_EMAIL: "", CRM_ADMIN_PASSWORD: "",
      NEW_ADMIN_EMAIL: PLATFORM_EMAIL, PLATFORM_ADMIN_PASSWORD: password, DEMO_ORGANIZATION_SLUG: DEMO_SLUG,
    });
    await node("node_modules/tsx/dist/cli.mjs", "prisma/seed.ts");
    await node("node_modules/tsx/dist/cli.mjs", "prisma/seed-demo.ts");
    console.log(`Platform admin login: ${PLATFORM_EMAIL} (same password)`);
  }
  if (!existsSync("apps/api/.env"))
    console.log("\nNext: copy .env to apps/api/.env. The API reads its settings from that folder.");
  console.log("\nLocal database is ready. Start the app with: npm run dev");
});
