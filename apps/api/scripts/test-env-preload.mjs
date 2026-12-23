const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const configured = Object.entries(process.env).filter(([key, value]) => /DATABASE_URL$/.test(key) && value);
if (!configured.length) throw new Error("Refusing test process: no database URL is configured.");
for (const [key, value] of configured) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Refusing test process: ${key} is not a valid database URL.`);
  }
  if (!localHosts.has(url.hostname) || url.pathname.replace(/^\//, "") !== "crm_permissions_test")
    throw new Error(`Refusing test process: ${key} must target local crm_permissions_test.`);
}
for (const [key] of configured) process.env[key] = process.env.DATABASE_URL;
process.env.MIGRATION_DATABASE_URL = process.env.DATABASE_URL;
process.env.LOCAL_DATABASE_URL = process.env.DATABASE_URL;
process.env.NEON_DATABASE_URL = process.env.DATABASE_URL;
process.env.MIGRATION_SHADOW_DATABASE_URL = process.env.DATABASE_URL;
