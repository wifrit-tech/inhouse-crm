import { readFile } from "node:fs/promises";

const envPath = process.argv[2];
const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const parseUrl = (value, label) => {
  try {
    const url = new URL(value);
    const database = url.pathname.replace(/^\//, "");
    if (!localHosts.has(url.hostname) || database !== "crm_permissions_test")
      throw new Error();
  } catch {
    throw new Error(`Refusing test command: ${label} must target local crm_permissions_test.`);
  }
};

if (!envPath) throw new Error("Refusing test command: an explicit test env file is required.");
const file = await readFile(envPath, "utf8");
const configured = new Map();
for (const line of file.split(/\r?\n/)) {
  const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
  if (!match) continue;
  if (!match[1].endsWith("DATABASE_URL")) continue;
  const value = match[2].replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted);
  configured.set(match[1], value);
}
if (!configured.size) throw new Error("Refusing test command: the env file has no database URL.");
for (const [key, value] of configured) parseUrl(value, `${envPath}:${key}`);
for (const [key, value] of Object.entries(process.env)) {
  if (/DATABASE_URL$/.test(key) && value) parseUrl(value, `environment:${key}`);
}
