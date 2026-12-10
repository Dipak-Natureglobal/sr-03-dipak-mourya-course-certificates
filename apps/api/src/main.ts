import pg from "pg";
import { loadConfig } from "./config";
import { migrate } from "./db/migrate";
import { buildApp } from "./server";

// Start the API. No learner sign-in is wired: those routes answer 503 until Brightpath IT confirms the method (DEC-018).
const cfg = loadConfig(process.env);
const pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: 10 });
await migrate(pool);
const app = await buildApp({ pool, courseId: cfg.courseId, secureCookies: cfg.secureCookies, trustProxy: cfg.trustProxy });
await app.listen({ port: cfg.port, host: "0.0.0.0" });
console.log(`api listening on :${cfg.port}`);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => void app.close().then(() => pool.end()).then(() => process.exit(0)));
