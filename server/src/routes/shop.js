import { Router } from 'express';
import { pool } from '../db.js';
import { withPrices } from '../lib/pricing.js';

const router = Router();
const COLUMNS = 'id, category_id, name, slug, description, ingredients, base_price, stock, image_url';

router.get('/categories', async (req, res) => {
  const { rows } = await pool.query('SELECT id, name FROM categories ORDER BY name');
  res.json(rows);
});

router.get('/products', async (req, res) => {
  const { rows } = await pool.query(`SELECT ${COLUMNS} FROM products WHERE active ORDER BY created_at DESC`);
  res.json(await withPrices(rows));
});

router.get('/products/:slug', async (req, res) => {
  const { rows } = await pool.query(`SELECT ${COLUMNS} FROM products WHERE active AND slug = $1`, [req.params.slug]);
  if (!rows[0]) return res.status(404).json({ error: 'Product not found' });
  res.json((await withPrices(rows))[0]);
});

export default router;