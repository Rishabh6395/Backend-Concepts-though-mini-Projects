import { Router } from 'express';
import { query } from '../src/db.js';
import { redis } from '../src/redis.js';

const router = Router();

const toHash = (u) => ({ ...u, created_at: new Date(u.created_at).toISOString() });

// POST /users  -> create
router.post('/', async (req, res) => {
  const { name, email } = req.body ?? {};
  if (!name || !email) {
    return res.status(400).json({ error: 'name and email are required' });
  }

  try {
    const { rows } = await query(
      'INSERT INTO users (name, email) VALUES ($1, $2) RETURNING id, name, email, created_at',
      [name, email]
    );
    const user = rows[0];

    await redis.hSet(`user:${user.id}`, toHash(user)); // Redis hash
    await redis.expire(`user:${user.id}`, 3600);        // 1 hour TTL

    res.status(201).json(user);
  } catch (err) {
    if (err.code === '23505') {                          // unique violation (email)
      return res.status(409).json({ error: 'email already exists' });
    }
    throw err;
  }
});

// GET /users/:id  -> read (Redis first, then Postgres)
router.get('/:id', async (req, res) => {
  const key = `user:${req.params.id}`;

  const cached = await redis.hGetAll(key);
  if (Object.keys(cached).length) {
    console.log("Cache HIT", req.params, cached)
    return res.json({ source: 'redis', data: cached });
  }

  const { rows } = await query(
    'SELECT id, name, email, created_at FROM users WHERE id = $1',
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'user not found' });

  await redis.hSet(key, toHash(rows[0]));
  await redis.expire(key, 3600);
  res.json({ source: 'postgres', data: rows[0] });
});

export default router;