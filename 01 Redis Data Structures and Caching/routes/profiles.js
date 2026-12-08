import { Router } from 'express';
import { redis } from '../src/redis.js';

const router = Router();
const k = (id) => `profile:${id}`;

// HSET: create OR partially update  body: { name: "Rishabh", city: "Gurugram", ... }
router.put('/:id', async (req, res) => {
  const fields = req.body ?? {};
  if (!Object.keys(fields).length) return res.status(400).json({ error: 'send at least one field' });
  await redis.hset(k(req.params.id), fields); // only the sent fields change
  res.json(await redis.hgetall(k(req.params.id)));
});

// HGETALL
router.get('/:id', async (req, res) => {
  const profile = await redis.hgetall(k(req.params.id));
  if (!Object.keys(profile).length) return res.status(404).json({ error: 'profile not found' });
  res.json(profile);
});

// HGET one field
router.get('/:id/:field', async (req, res) => {
  const value = await redis.hget(k(req.params.id), req.params.field);
  if (value === null) return res.status(404).json({ error: 'field not found' });
  res.json({ [req.params.field]: value });
});

// HINCRBY  body: { by? } default 1  (e.g. login_count)
router.post('/:id/incr/:field', async (req, res) => {
  const by = Number(req.body?.by ?? 1);
  if (!Number.isInteger(by)) return res.status(400).json({ error: 'by must be an integer' });
  const value = await redis.hincrby(k(req.params.id), req.params.field, by);
  res.json({ [req.params.field]: value });
});

// HDEL one field
router.delete('/:id/:field', async (req, res) => {
  const deleted = await redis.hdel(k(req.params.id), req.params.field);
  res.json({ deleted });
});

// DEL whole profile
router.delete('/:id', async (req, res) => {
  const deleted = await redis.del(k(req.params.id));
  res.json({ deleted });
});

export default router;