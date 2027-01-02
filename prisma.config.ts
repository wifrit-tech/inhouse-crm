import "dotenv/config";
import { defineConfig, env } from "prisma/config";
const databaseUrl =
  process.env.NODE_ENV === "production"
    ? process.env.NEON_DATABASE_URL
    : process.env.LOCAL_DATABASE_URL;

export default defineConfig({
  // The whole folder: schema.prisma, and one file for each newer module, such as hard-copies.prisma.
  schema: "prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
    shadowDatabaseUrl: process.env.MIGRATION_SHADOW_DATABASE_URL,
  },
  datasource: {
    url:
      process.env.MIGRATION_DATABASE_URL ?? databaseUrl ?? env("DATABASE_URL"),
  },
});
