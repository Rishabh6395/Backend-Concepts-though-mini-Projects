import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

// Simple query: always parameterized -> query('SELECT * FROM t WHERE id = $1', [id])
export const query = (text, params) => pool.query(text, params);

// Transaction helper: tx(async (client) => { await client.query(...) })
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}