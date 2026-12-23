// Puts the local sample data back to its starting state, with dates counted from today.
import { rm } from 'node:fs/promises';
import { config } from './config.js';
import { LOCAL_DIR, openDb } from './db.js';
import { seedDemo } from './seed.js';

if (config.databaseUrl) {
  console.error('DATABASE_URL is set. This command only resets the local demo database, so nothing was changed.');
  process.exit(1);
}
const running = await fetch(`http://127.0.0.1:${config.port}/api/config`).then(() => true, () => false);
if (running) {
  console.error('Stop the app first (Ctrl+C), then run this again.');
  process.exit(1);
}
await rm(LOCAL_DIR, { recursive: true, force: true });
const db = await openDb({ dir: LOCAL_DIR });
await seedDemo(db);
await db.close();
console.log('Demo data is fresh.');
