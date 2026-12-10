import pg from "pg";
import { createAdmin } from "./auth";
import { generatePassword, loadConfig } from "./config";
import { migrate } from "./db/migrate";

// Usage: DATABASE_URL=... node create-admin.js admin@example.com
// A random password is generated and printed ONCE to the terminal. It is never stored in plain text or logged elsewhere.
const email = process.argv[2];
if (!email) {
  console.error("usage: create-admin <email>");
  process.exit(2);
}
const pool = new pg.Pool({ connectionString: loadConfig(process.env).databaseUrl });
await migrate(pool);
const password = generatePassword();
await createAdmin(pool, email, password);
console.log(`admin created: ${email.trim().toLowerCase()}\npassword (shown once): ${password}`);
await pool.end();
