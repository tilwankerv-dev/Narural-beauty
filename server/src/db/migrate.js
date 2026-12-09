import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from '../db.js';

const migrationsDir = fileURLToPath(new URL('../../db/migrations/', import.meta.url));
const client = await pool.connect();

try {
  await client.query('SELECT pg_advisory_lock($1)', [72419031]);
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const files = (await readdir(migrationsDir))
    .filter((name) => /^\d+_[\w-]+\.sql$/.test(name))
    .sort();

  for (const name of files) {
    const { rowCount } = await client.query(
      'SELECT 1 FROM schema_migrations WHERE name = $1',
      [name]
    );
    if (rowCount) continue;

    await client.query('BEGIN');
    try {
      await client.query(await readFile(path.join(migrationsDir, name), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
      console.log(`Applied ${name}`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
  console.log('Database migrations are up to date.');
} finally {
  await client.query('SELECT pg_advisory_unlock($1)', [72419031]);
  client.release();
  await pool.end();
}
