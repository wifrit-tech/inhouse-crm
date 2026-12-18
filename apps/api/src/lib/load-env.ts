import "dotenv/config";
const databaseUrl =
  process.env.NODE_ENV === "production"
    ? process.env.NEON_DATABASE_URL
    : process.env.LOCAL_DATABASE_URL;

if (databaseUrl) {
  process.env.DATABASE_URL = databaseUrl;
}

const { env } = await import("./tokens.js");
void env;

