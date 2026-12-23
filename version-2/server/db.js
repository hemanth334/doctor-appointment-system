import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { config } from './config.js';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
export const LOCAL_DIR = process.env.DATA_DIR || fileURLToPath(new URL('../.data/postgres', import.meta.url));

/**
 * One small interface over two PostgreSQL drivers:
 *  - a hosted server, when a URL is given
 *  - PGlite, which is PostgreSQL running inside Node, when it isn't
 * query() returns rows; tx() runs a function inside a transaction.
 */
export async function openDb({ url, dir, migrate = true } = {}) {
  let db;
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    if (config.hosted) attachDatabasePool(pool); // closes idle connections before a function sleeps
    pool.on('error', (err) => console.error('Database connection error:', err.message));
    db = {
      query: async (sql, params) => (await pool.query(sql, params)).rows,
      exec: (sql) => pool.query(sql),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn({ query: async (sql, params) => (await client.query(sql, params)).rows });
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  } else {
    if (dir) mkdirSync(dir, { recursive: true });
    const { PGlite } = await import('@electric-sql/pglite'); // never loaded on the live site
    const lite = await PGlite.create(dir);
    db = {
      query: async (sql, params) => (await lite.query(sql, params)).rows,
      exec: (sql) => lite.exec(sql),
      tx: (fn) => lite.transaction((t) => fn({ query: async (sql, params) => (await t.query(sql, params)).rows })),
      close: () => lite.close(),
    };
  }
  if (migrate) await db.exec(schema);
  return db;
}
