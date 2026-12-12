import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { sendMail } from '../lib/mail.js';

const router = Router();
const prod = process.env.NODE_ENV === 'production';
const cookieOpts = {
  httpOnly: true,
  secure: prod,
  sameSite: prod ? 'none' : 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000
};
const sign = (u) => jwt.sign({ id: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
const forgotRateLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });

router.post('/register', async (req, res) => {
  const body = z.object({
    name: z.string().min(1),
    email: z.string().email(),
    password: z.string().min(8)
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Enter your name, a valid email and a password of 8+ characters' });
  const { name, email, password } = body.data;
  const hash = await bcrypt.hash(password, 12);
  try {
    const { rows } = await pool.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, lower($2), $3) RETURNING id, name, email, role',
      [name, email, hash]
    );
    res.cookie('token', sign(rows[0]), cookieOpts).json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'This email is already registered' });
    throw e;
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await pool.query('SELECT * FROM users WHERE email = lower($1)', [email || '']);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password || '', u.password_hash))) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  res.cookie('token', sign(u), cookieOpts).json({ id: u.id, name: u.name, email: u.email, role: u.role });
});

router.post('/logout', (req, res) => res.clearCookie('token', cookieOpts).json({ ok: true }));

router.post('/forgot', forgotRateLimit, async (req, res) => {
  const message = "If this email has an account, we've sent a reset link.";
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body || {});
  if (!parsed.success) return res.json({ ok: true, message });
  const { rows } = await pool.query('SELECT id, email FROM users WHERE email = lower($1)', [parsed.data.email]);
  const user = rows[0];
  if (user) {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await pool.query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [user.id]);
    await pool.query("INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')", [user.id, tokenHash]);
    const origin = (process.env.CLIENT_ORIGIN || '').replace(/\/$/, '');
    const resetLink = `${origin}/reset.html?token=${token}`;
    await sendMail({ to: user.email, subject: 'Reset your Clary Naturals password', text: `Use this link within one hour to reset your password: ${resetLink}` });
  }
  res.json({ ok: true, message });
});

router.post('/reset', async (req, res) => {
  const parsed = z.object({ token: z.string().min(1), password: z.string().min(8) }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid reset link and a password of 8+ characters' });
  const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT id, user_id FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE', [tokenHash]);
    const reset = rows[0];
    if (!reset) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'This link is invalid or has expired' });
    }
    const hash = await bcrypt.hash(parsed.data.password, 12);
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, reset.user_id]);
    await client.query('UPDATE password_resets SET used_at = now() WHERE id = $1', [reset.id]);
    await client.query('DELETE FROM password_resets WHERE user_id = $1 AND id <> $2', [reset.user_id, reset.id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
});

router.post('/change-password', requireAuth, async (req, res) => {
  const parsed = z.object({ currentPassword: z.string(), newPassword: z.string().min(8) }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!rows[0] || !(await bcrypt.compare(parsed.data.currentPassword, rows[0].password_hash))) {
    return res.status(400).json({ error: 'Current password is wrong' });
  }
  const hash = await bcrypt.hash(parsed.data.newPassword, 12);
  await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  const { rows } = await pool.query('SELECT id, name, email, role FROM users WHERE id = $1', [req.user.id]);
  res.json(rows[0] || null);
});

export default router;
