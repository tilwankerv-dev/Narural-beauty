import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const prod = process.env.NODE_ENV === 'production';
const cookieOpts = {
  httpOnly: true,
  secure: prod,
  sameSite: prod ? 'none' : 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000
};
const sign = (u) => jwt.sign({ id: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '7d' });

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

router.get('/me', requireAuth, async (req, res) => {
  const { rows } = await pool.query('SELECT id, name, email, role FROM users WHERE id = $1', [req.user.id]);
  res.json(rows[0] || null);
});

export default router;