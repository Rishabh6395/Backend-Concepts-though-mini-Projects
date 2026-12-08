import { Router } from 'express';
import { redis } from '../src/redis.js';

const router = Router();

// SET with optional TTL (seconds)  body: { key, value, ttl? }
router.post('/', async (req, res) => {
  const { key, value, ttl } = req.body ?? {};
  if (!key || value === undefined) {
    return res.status(400).json({ error: 'key and value are required' });
  }
  if (ttl) await redis.set(key, value, 'EX', ttl);
  else await redis.set(key, value);
  res.status(201).json({ key, value, ttl: ttl ?? null });
});

// MSET  body: { pairs: { a: 1, b: 2 } }
router.post('/mset', async (req, res) => {
  const { pairs } = req.body ?? {};
  if (!pairs || !Object.keys(pairs).length) {
    return res.status(400).json({ error: 'pairs object is required' });
  }
  await redis.mset(pairs);
  res.status(201).json({ set: Object.keys(pairs) });
});

// MGET  /strings/mget?keys=a,b,c   (keep this ABOVE /:key)
router.get('/mget', async (req, res) => {
  const keys = (req.query.keys ?? '').split(',').filter(Boolean);
  if (!keys.length) return res.status(400).json({ error: 'keys query param is required' });
  const values = await redis.mget(keys);
  res.json(Object.fromEntries(keys.map((k, i) => [k, values[i]])));
});

// GET value + remaining TTL (-1 = no expiry)
router.get('/:key', async (req, res) => {
  const { key } = req.params;
  const [value, ttl] = await Promise.all([redis.get(key), redis.ttl(key)]);
  if (value === null) return res.status(404).json({ error: 'key not found' });
  res.json({ key, value, ttl });
});

// DEL
router.delete('/:key', async (req, res) => {
  const deleted = await redis.del(req.params.key);
  res.json({ deleted });
});

// INCRBY (counter)  body: { by? }  default 1
router.post('/:key/incr', async (req, res) => {
  const by = Number(req.body?.by ?? 1);
  if (!Number.isInteger(by)) return res.status(400).json({ error: 'by must be an integer' });
  const value = await redis.incrby(req.params.key, by);
  res.json({ key: req.params.key, value });
});

// SETNX: only set if the key does NOT exist  body: { value }
router.post('/:key/setnx', async (req, res) => {
  const { value } = req.body ?? {};
  if (value === undefined) return res.status(400).json({ error: 'value is required' });
  const created = await redis.setnx(req.params.key, value); // 1 = set, 0 = already existed
  res.status(created ? 201 : 409).json({ created: created === 1 });
});

// GETSET: set new value, get the old one back  body: { value }
// (deprecated since Redis 6.2 in favour of SET ... GET, but still works and is worth knowing)
router.post('/:key/getset', async (req, res) => {
  const { value } = req.body ?? {};
  if (value === undefined) return res.status(400).json({ error: 'value is required' });
  const old = await redis.getset(req.params.key, value);
  res.json({ old, new: value });
});

export default router;