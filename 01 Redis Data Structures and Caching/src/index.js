import express from 'express';
import { query, pool } from './db.js';

const app = express();
app.use(express.json());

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