/**
 * npm run seed: delete every ipp: key (SCAN + DEL, never FLUSHDB) and load the seed data.
 * Reads Upstash credentials from the environment (.env.local / .env are loaded if present).
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { getKV, redisCredentials } from "../src/lib/store/kv";
import { resetAndSeed } from "../src/lib/seed/run";

async function main() {
  if (!redisCredentials()) {
    console.log("No KV_REST_API_URL/KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL/TOKEN) set.");
    console.log("The app uses its in-memory store, which seeds itself on start-up, so there is nothing to seed.");
    console.log("To reset a running dev server instead: curl -X POST -H 'x-demo-secret: demo-reset' http://localhost:3000/api/demo/reset");
    return;
  }
  const kv = getKV();
  const r = await resetAndSeed(kv);
  console.log(`Seeded Upstash Redis: deleted ${r.deleted} ipp: keys, wrote ${r.written} records.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
