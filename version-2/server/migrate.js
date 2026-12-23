// Prepares the hosted database. Runs before each deployment, and is safe to run again.
import { config } from './config.js';
import { openDb } from './db.js';
import { ensureAdmin } from './first-admin.js';

if (!config.databaseUrl) { console.error('DATABASE_URL is not set, so there is no database to prepare.'); process.exit(1); }
const db = await openDb({ url: config.databaseUrl });
await ensureAdmin(db);
await db.close();
console.log('Database is ready.');
