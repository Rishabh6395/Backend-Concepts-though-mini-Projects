import fs from 'node:fs/promises';
import path from 'node:path';
import { pool, tx } from '../src/db.js';

const dir = path.resolve('sql/migrations');

await pool.query(`
  CREATE TABLE IF NOT EXISTS _migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`);

const applied = new Set(
  (await pool.query('SELECT name FROM _migrations')).rows.map((r) => r.name)
);
const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

for (const file of files) {
  if (applied.has(file)) continue;
  const sql = await fs.readFile(path.join(dir, file), 'utf8');
  await tx(async (client) => {
    await client.query(sql);
    await client.query('INSERT INTO _migrations (name) VALUES ($1)', [file]);
  });
  console.log('applied', file);
}

await pool.end();