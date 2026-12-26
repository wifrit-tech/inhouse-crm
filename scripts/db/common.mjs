// Shared helpers for db:setup, db:pull and db:verify.
// Connection strings and passwords are never printed or passed as command-line arguments.
import "dotenv/config";
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import pg from "pg";

export const APP_ROLE = "crm_app";
export const MIGRATOR_ROLE = "crm_migrator";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const USER_SCHEMAS = `n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'`;

export const quote = (name) => pg.escapeIdentifier(name);
export const literal = (value) => pg.escapeLiteral(value);
const hidden = (text) => String(text).replace(/postgres(ql)?:\/\/\S+/gi, "<database URL>");

export const run = (main) =>
  main().catch((error) => {
    console.error(`\nStopped: ${hidden(error?.message || error?.code || error)}`);
    process.exitCode = 1;
  });

export function readUrl(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to the .env file in the project root.`);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid PostgreSQL URL. Special characters in the password must be URL-encoded.`);
  }
  if (!/^postgres(ql)?:$/.test(url.protocol) || !url.hostname || !url.username || url.pathname.length < 2)
    throw new Error(`${name} must look like postgresql://user:password@host:5432/database.`);
  // These parameters would silently override the host that is checked below.
  for (const key of ["host", "hostaddr", "port", "service", "dbname", "user"])
    if (url.searchParams.has(key)) throw new Error(`${name} must not contain the "${key}" parameter.`);
  return url;
}

export function readLocalUrl(name) {
  const url = readUrl(name);
  if (!LOCAL_HOSTS.has(url.hostname))
    throw new Error(`${name} does not point to this computer. This command only changes a database on localhost.`);
  return url;
}

export const databaseName = (url) => decodeURIComponent(url.pathname.slice(1));
export const roleName = (url) => decodeURIComponent(url.username);
export const sameServer = (a, b) => (a.port || "5432") === (b.port || "5432");
export const withDatabase = (url, database) => {
  const copy = new URL(url);
  copy.pathname = `/${encodeURIComponent(database)}`;
  return copy;
};

export async function connect(url, { readOnly = false } = {}) {
  const target = new URL(url);
  target.searchParams.delete("schema");
  const client = new pg.Client({
    connectionString: target.toString(),
    connectionTimeoutMillis: 20_000,
    ...(readOnly ? { options: "-c default_transaction_read_only=on" } : {}),
  });
  client.on("error", () => {});
  await client.connect();
  return client;
}

export async function withClient(url, options, work) {
  const client = await connect(url, options);
  try {
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}

export const majorVersion = async (client) =>
  Math.floor(Number((await client.query("SELECT current_setting('server_version_num') AS v")).rows[0].v) / 10_000);

/** Row-level security hides rows from ordinary roles, so copies and counts need a role that bypasses it. */
export async function assertSeesAllRows(client, name) {
  const { rows } = await client.query("SELECT rolsuper OR rolbypassrls AS ok FROM pg_roles WHERE rolname = current_user");
  if (!rows[0]?.ok)
    throw new Error(`${name} must use the database owner or administrator, because row-level security hides rows from ${APP_ROLE} and ${MIGRATOR_ROLE}.`);
}

export function findPgTool(tool) {
  const file = process.platform === "win32" ? `${tool}.exe` : tool;
  const versions = (root) =>
    existsSync(root)
      ? readdirSync(root)
          .sort((a, b) => (Number.parseFloat(b) || 0) - (Number.parseFloat(a) || 0))
          .map((version) => join(root, version, "bin"))
      : [];
  const folders = [
    process.env.PG_BIN_DIR,
    ...versions(join(process.env.ProgramFiles ?? "C:/Program Files", "PostgreSQL")),
    ...versions("/usr/lib/postgresql"),
    ...versions("/Library/PostgreSQL"),
    ...(process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":"),
    "/opt/homebrew/opt/libpq/bin",
    "/usr/local/opt/libpq/bin",
  ];
  const found = folders.filter(Boolean).map((folder) => join(folder, file)).find(existsSync);
  if (!found) throw new Error(`${tool} was not found. Install the PostgreSQL client tools, or set PG_BIN_DIR to their bin folder.`);
  return found;
}

export const runProcess = (command, args, { env = process.env, capture = false } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"] });
    let output = "";
    child.stdout?.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(output) : reject(new Error(`${command.split(/[\\/]/).pop()} failed (exit code ${code}). See the messages above.`)),
    );
  });

export const pgToolMajor = async (tool) =>
  Number((await runProcess(findPgTool(tool), ["--version"], { capture: true })).match(/(\d+)(\.\d+)?\s*(\(|$)/m)?.[1]);

/** Runs pg_dump or pg_restore with the connection in environment variables only. */
export function runPgTool(tool, args, url, { readOnly = false, capture = false } = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG(?!_BIN_DIR)|DATABASE_URL$/.test(key)));
  Object.assign(env, {
    PGHOST: url.hostname.replace(/^\[|\]$/g, ""),
    PGPORT: url.port || "5432",
    PGUSER: roleName(url),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: databaseName(url),
    PGCONNECT_TIMEOUT: "20",
  });
  if (url.searchParams.get("sslmode")) env.PGSSLMODE = url.searchParams.get("sslmode");
  if (url.searchParams.get("channel_binding")) env.PGCHANNELBINDING = url.searchParams.get("channel_binding");
  if (readOnly) env.PGOPTIONS = "-c default_transaction_read_only=on";
  return runProcess(findPgTool(tool), args, { env, capture });
}

export async function ask(question) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await Promise.race([
      prompt.question(question),
      new Promise((resolve) => prompt.once("close", () => resolve(""))),
    ]);
  } finally {
    prompt.close();
  }
}

/** Reads who may use each table, sequence, function and schema. */
export async function readGrants(client) {
  const query = async (sql) => (await client.query(sql)).rows;
  const relations = await query(`
    SELECT n.nspname AS schema, c.relname AS name, c.relkind = 'S' AS sequence,
           coalesce(r.rolname, 'PUBLIC') AS grantee, a.privilege_type AS privilege
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(c.relacl) a LEFT JOIN pg_roles r ON r.oid = a.grantee
    WHERE ${USER_SCHEMAS} AND c.relkind IN ('r','p','v','m','S') AND a.grantee <> c.relowner
    ORDER BY 1, 2, 4, 5`);
  const functions = await query(`
    SELECT n.nspname AS schema, p.proname AS name, pg_get_function_identity_arguments(p.oid) AS args,
           (SELECT coalesce(array_agg(coalesce(r.rolname, 'PUBLIC')::text ORDER BY 1), '{}')
            FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            LEFT JOIN pg_roles r ON r.oid = a.grantee WHERE a.grantee <> p.proowner) AS grantees
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE ${USER_SCHEMAS} AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
    ORDER BY 1, 2, 3`);
  const schemas = await query(`
    SELECT n.nspname AS schema, coalesce(r.rolname, 'PUBLIC') AS grantee, a.privilege_type AS privilege
    FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a LEFT JOIN pg_roles r ON r.oid = a.grantee
    WHERE ${USER_SCHEMAS} AND a.grantee <> n.nspowner ORDER BY 1, 2, 3`);
  const defaults = await query(`
    SELECT n.nspname AS schema, d.defaclobjtype AS type, a.privilege_type AS privilege
    FROM pg_default_acl d JOIN pg_namespace n ON n.oid = d.defaclnamespace
    JOIN pg_roles o ON o.oid = d.defaclrole CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    JOIN pg_roles r ON r.oid = a.grantee
    WHERE o.rolname = '${MIGRATOR_ROLE}' AND r.rolname = '${APP_ROLE}' AND d.defaclobjtype IN ('r','S')
    ORDER BY 1, 2, 3`);
  return { relations, functions, schemas, defaults };
}

export const hasAppGrants = (grants) => grants.relations.some((row) => row.grantee === APP_ROLE);

/**
 * pg_restore runs with --no-owner --no-privileges, so ownership and access are put back here.
 * Without this step the API role cannot read any table.
 */
export async function applyOwnershipAndGrants(client, grants) {
  const known = new Set([APP_ROLE, MIGRATOR_ROLE, "PUBLIC"]);
  const to = (grantee) => (grantee === "PUBLIC" ? "PUBLIC" : quote(grantee));
  const migrator = quote(MIGRATOR_ROLE);
  const sql = [];
  const { rows: schemas } = await client.query(`SELECT n.nspname AS name FROM pg_namespace n WHERE ${USER_SCHEMAS}`);
  for (const { name } of schemas) {
    if (name !== "public") sql.push(`ALTER SCHEMA ${quote(name)} OWNER TO ${migrator}`);
    sql.push(`GRANT USAGE, CREATE ON SCHEMA ${quote(name)} TO ${migrator}`);
    sql.push(`GRANT USAGE ON SCHEMA ${quote(name)} TO ${quote(APP_ROLE)}`);
  }
  const { rows: objects } = await client.query(`
    SELECT CASE c.relkind WHEN 'S' THEN 'SEQUENCE' WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' ELSE 'TABLE' END AS kind,
           format('%I.%I', n.nspname, c.relname) AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE ${USER_SCHEMAS} AND c.relkind IN ('r','p','v','m','S')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype IN ('a','i','e'))
    UNION ALL
    SELECT 'TYPE', format('%I.%I', n.nspname, t.typname) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE ${USER_SCHEMAS} AND t.typtype IN ('e','d')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e')
    UNION ALL
    SELECT 'FUNCTION', format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid))
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE ${USER_SCHEMAS} AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`);
  for (const { kind, name } of objects) sql.push(`ALTER ${kind} ${name} OWNER TO ${migrator}`);
  for (const row of grants.relations)
    if (known.has(row.grantee) && row.grantee !== MIGRATOR_ROLE)
      sql.push(`GRANT ${row.privilege} ON ${row.sequence ? "SEQUENCE" : "TABLE"} ${quote(row.schema)}.${quote(row.name)} TO ${to(row.grantee)}`);
  for (const row of grants.functions) {
    const name = `${quote(row.schema)}.${quote(row.name)}(${row.args})`;
    sql.push(`REVOKE ALL ON FUNCTION ${name} FROM PUBLIC`);
    for (const grantee of row.grantees)
      if (known.has(grantee) && grantee !== MIGRATOR_ROLE) sql.push(`GRANT EXECUTE ON FUNCTION ${name} TO ${to(grantee)}`);
  }
  for (const row of grants.defaults)
    sql.push(`ALTER DEFAULT PRIVILEGES FOR ROLE ${migrator} IN SCHEMA ${quote(row.schema)} GRANT ${row.privilege} ON ${row.type === "S" ? "SEQUENCES" : "TABLES"} TO ${quote(APP_ROLE)}`);
  await client.query("BEGIN");
  try {
    for (const statement of sql) await client.query(statement);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
  return sql.length;
}

/** Exact row count of every table, read in one consistent snapshot. */
export async function countRows(client) {
  const { rows: tables } = await client.query(`
    SELECT n.nspname AS schema, c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE ${USER_SCHEMAS} AND c.relkind = 'r' ORDER BY 1, 2`);
  if (!tables.length) return {};
  const { rows } = await client.query(
    tables
      .map(({ schema, name }) => `SELECT ${literal(`${schema}.${name}`)} AS name, count(*)::text AS total FROM ${quote(schema)}.${quote(name)}`)
      .join(" UNION ALL "),
  );
  return Object.fromEntries(rows.map(({ name, total }) => [name, total]));
}

/** Everything db:verify compares, as { section: { object: definition } }. */
export async function describeDatabase(client) {
  const section = async (sql) => Object.fromEntries((await client.query(sql)).rows.map(({ key, value }) => [key, String(value)]));
  const notExtension = (column) => `NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = ${column} AND d.deptype = 'e')`;
  const relation = `format('%I.%I', n.nspname, c.relname)`;
  const from = `FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace`;
  const grants = await readGrants(client);
  const grantMap = {};
  for (const row of grants.relations.filter(({ grantee }) => grantee === APP_ROLE || grantee === "PUBLIC"))
    (grantMap[`${row.schema}.${row.name} to ${row.grantee}`] ??= []).push(row.privilege);
  for (const row of grants.functions)
    grantMap[`function ${row.schema}.${row.name}(${row.args})`] = row.grantees.filter((name) => name === APP_ROLE || name === "PUBLIC");
  return {
    schemas: await section(`SELECT n.nspname AS key, 'exists' AS value FROM pg_namespace n WHERE ${USER_SCHEMAS}`),
    extensions: await section(`SELECT extname AS key, 'exists' AS value FROM pg_extension`),
    "tables and row-level security": await section(`
      SELECT ${relation} AS key, format('kind=%s rls=%s forced=%s', c.relkind, c.relrowsecurity, c.relforcerowsecurity) AS value
      ${from} WHERE ${USER_SCHEMAS} AND c.relkind IN ('r','p','v','m') AND ${notExtension("c.oid")}`),
    columns: await section(`
      SELECT ${relation} || '.' || a.attname AS key,
             format('%s notnull=%s default=%s', format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(f.adbin, f.adrelid)) AS value
      ${from} JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef f ON f.adrelid = c.oid AND f.adnum = a.attnum
      WHERE ${USER_SCHEMAS} AND c.relkind IN ('r','p') AND ${notExtension("c.oid")}`),
    "row counts": await countRows(client),
    sequences: await section(`
      SELECT format('%I.%I', schemaname, sequencename) AS key, format('last=%s step=%s', last_value, increment_by) AS value
      FROM pg_sequences WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema'`),
    indexes: await section(`
      SELECT format('%I.%I', schemaname, indexname) AS key, indexdef AS value
      FROM pg_indexes WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema'`),
    // PostgreSQL 18+ also lists NOT NULL here; the columns section already covers it.
    constraints: await section(`
      SELECT ${relation} || '.' || k.conname AS key, format('%s validated=%s', pg_get_constraintdef(k.oid), k.convalidated) AS value
      ${from} JOIN pg_constraint k ON k.conrelid = c.oid WHERE ${USER_SCHEMAS} AND k.contype <> 'n'`),
    triggers: await section(`
      SELECT ${relation} || '.' || t.tgname AS key, pg_get_triggerdef(t.oid) AS value
      ${from} JOIN pg_trigger t ON t.tgrelid = c.oid WHERE ${USER_SCHEMAS} AND NOT t.tgisinternal`),
    policies: await section(`
      SELECT format('%I.%I.%I', schemaname, tablename, policyname) AS key,
             format('%s %s %s using=%s check=%s', permissive, roles, cmd, qual, with_check) AS value FROM pg_policies`),
    functions: await section(`
      SELECT format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) AS key,
             format('definer=%s owner=%s body=%s', p.prosecdef, pg_get_userbyid(p.proowner), md5(replace(p.prosrc, chr(13), ''))) AS value
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE ${USER_SCHEMAS} AND ${notExtension("p.oid")}`),
    enums: await section(`
      SELECT format('%I.%I', n.nspname, t.typname) AS key, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS value
      FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace JOIN pg_enum e ON e.enumtypid = t.oid
      WHERE ${USER_SCHEMAS} GROUP BY 1`),
    "app permissions": Object.fromEntries(Object.entries(grantMap).map(([key, value]) => [key, [...value].sort().join(",")])),
  };
}
