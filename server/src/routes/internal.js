import { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pool } from '../db.js';
import { sendOrderEmail } from '../lib/notify.js';

const router = Router();

router.post('/send-reminders', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'Reminder service is not configured' });
  const supplied = req.get('x-cron-secret') || '';
  const expectedHash = createHash('sha256').update(secret).digest();
  const suppliedHash = createHash('sha256').update(supplied).digest();
  if (!timingSafeEqual(expectedHash, suppliedHash)) {
    return res.status(401).json({ error: 'Invalid cron secret' });
  }
  let minAgeHours = 48;
  if (process.env.NODE_ENV !== 'production' && req.query.minAgeHours === '0') minAgeHours = 0;
  const { rows } = await pool.query(
    `SELECT o.id FROM orders o
     WHERE o.status = 'pending'
       AND o.created_at <= now() - ($1::int * interval '1 hour')
       AND o.created_at >= now() - interval '7 days'
       AND NOT EXISTS (SELECT 1 FROM email_log e WHERE e.order_id = o.id AND e.type = 'reminder')
     ORDER BY o.created_at ASC LIMIT 50`,
    [minAgeHours]
  );
  let sent = 0;
  for (const order of rows) {
    if (await sendOrderEmail(order.id, 'reminder')) sent += 1;
  }
  res.json({ checked: rows.length, sent });
});

export default router;
