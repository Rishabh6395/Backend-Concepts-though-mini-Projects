
import express from 'express';
import { redis } from './redis.js'
import { query, pool } from './db.js';
import userRouter from '../routes/users.js';
import stringsRouter from '../routes/strings.js';
import profilesRouter from '../routes/profiles.js';
import queueRouter from '../routes/queue.js';

const app = express();
app.use(express.json());
app.use('/users', userRouter);
app.use('/strings', stringsRouter);
app.use('/profiles', profilesRouter);
app.use('/queue', queueRouter);

app.get('/health', async (req, res) => {
  const { rows } = await query('SELECT now() AS now');
  res.json({ ok: true, dbTime: rows[0].now });
});

const server = app.listen(process.env.PORT || 3000, () => {
  console.log(`listening on ${process.env.PORT || 3000}`);
});

// Graceful shutdown (matters for Docker, K8s, and BullMQ/Kafka projects later)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    server.close();
    await pool.end();
    process.exit(0);
  });
}


app.get('/products/:id', async (req, res) => {
  const t0 = performance.now();
  const key = `product:${req.params.id}`;

  const cached = await redis.get(key);
  if (cached) {
    return res.json({ source: 'redis', ms: performance.now() - t0, data: JSON.parse(cached) });
  }

  const { rows } = await query(
    'SELECT pg_sleep(0.1), * FROM products WHERE id = $1', // pg_sleep fakes a slow query
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'not found' });

  await redis.set(key, JSON.stringify(rows[0]), 'EX', 60);
  res.json({ source: 'postgres', ms: performance.now() - t0, data: rows[0] });
});