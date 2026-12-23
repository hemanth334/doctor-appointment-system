// The whole API as one Vercel Function. Locally, server/index.js runs the same app.
import { createApp } from '../server/app.js';
import { config } from '../server/config.js';
import { openDb } from '../server/db.js';

if (!config.databaseUrl) throw new Error('DATABASE_URL is not set.');
export default createApp(await openDb({ url: config.databaseUrl, migrate: false }));
