import { Router } from 'express';
import { redis } from '../src/redis.js';

const router = Router();
const k = (name) => `queue:${name}`;

// BRPOP blocks its whole connection, so it gets its own one
const blocking = redis.duplicate();

// LPUSH  body: { value }   -> returns queue length
router.post('/:name', async (req, res) => {
  const { value } = req.body ?? {};
  if (value === undefined) return res.status(400).json({ error: 'value is required' });
  const length = await redis.lpush(k(req.params.name), value);
  res.status(201).json({ length });
});

// POP: default FIFO (RPOP = oldest first), ?mode=lifo -> LPOP (newest first, like a stack)
router.post('/:name/pop', async (req, res) => {
  const key = k(req.params.name);
  const value = req.query.mode === 'lifo' ? await redis.lpop(key) : await redis.rpop(key);
  res.json({ value }); // null if the queue is empty
});

// BRPOP: wait until an item arrives  /queue/jobs/wait?timeout=5
router.get('/:name/wait', async (req, res) => {
  const timeout = Math.min(Number(req.query.timeout ?? 5), 30);
  const result = await blocking.brpop(k(req.params.name), timeout); // [key, value] or null
  res.json({ value: result ? result[1] : null });
});

// "Last N items": LPUSH + LTRIM in one MULTI  body: { value, max? } default 5
router.post('/:name/capped', async (req, res) => {
  const { value, max = 5 } = req.body ?? {};
  if (value === undefined || !Number.isInteger(max) || max < 1) {
    return res.status(400).json({ error: 'value and a positive integer max are required' });
  }
  const key = k(req.params.name);
  await redis.multi().lpush(key, value).ltrim(key, 0, max - 1).exec();
  res.json({ items: await redis.lrange(key, 0, -1) });
});

// LRANGE (peek without removing)  /queue/jobs?start=0&stop=-1
router.get('/:name', async (req, res) => {
  const { start = 0, stop = -1 } = req.query;
  const key = k(req.params.name);
  const [items, length] = await Promise.all([
    redis.lrange(key, Number(start), Number(stop)),
    redis.llen(key),
  ]);
  res.json({ length, items });
});

// DEL the whole queue
router.delete('/:name', async (req, res) => {
  res.json({ deleted: await redis.del(k(req.params.name)) });
});

export default router;