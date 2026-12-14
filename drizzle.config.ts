import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";
import { assertDatabaseAllowed } from "./src/db/guard";

// DATABASE_URL already in the environment wins (dotenv does not override).
config({ path: [".env.local", ".env"], quiet: true });

// `generate` needs no database, so a missing URL is fine here; `migrate` reports it itself.
if (process.env.DATABASE_URL) assertDatabaseAllowed(process.env.DATABASE_URL, process.env);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
