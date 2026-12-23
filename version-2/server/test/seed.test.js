import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../db.js';
import { seedDemo } from '../seed.js';
import { setClock } from '../time.js';

// The sample data is placed relative to today, so it has to work whatever today is.
test('sample data loads on every day of the week', async (t) => {
  for (let i = 0; i < 7; i += 1) {
    const now = new Date(Date.UTC(2026, 0, 5 + i, 6));
    await t.test(now.toUTCString().slice(0, 3), async () => {
      setClock(() => now);
      const db = await openDb();
      await seedDemo(db);
      const [{ n }] = await db.query("SELECT count(*)::int AS n FROM appointments WHERE date = $1::date", [now.toISOString().slice(0, 10)]);
      assert.equal(n, 7);
      await db.close();
    });
  }
});
