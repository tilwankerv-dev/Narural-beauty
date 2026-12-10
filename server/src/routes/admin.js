import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireAdmin);   // every route below is admin only

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const asProduct = (p) => ({ ...p, base_price: Number(p.base_price) });
const idOf = (req) => {
  const n = Number(req.params.id);
  return Number.isInteger(n) ? n : null;
};

// ---------- Categories ----------
const categorySchema = z.object({ name: z.string().trim().min(1).max(60) });

router.get('/categories', async (req, res) => {
  const { rows } = await pool.query('SELECT id, name FROM categories ORDER BY name');
  res.json(rows);
});

router.post('/categories', async (req, res) => {
  const b = categorySchema.safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Enter a category name' });
  try {
    const { rows } = await pool.query('INSERT INTO categories (name) VALUES ($1) RETURNING id, name', [b.data.name]);
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'This category already exists' });
    throw e;
  }
});

router.put('/categories/:id', async (req, res) => {
  const id = idOf(req);
  const b = categorySchema.safeParse(req.body);
  if (id === null || !b.success) return res.status(400).json({ error: 'Enter a category name' });
  try {
    const { rows } = await pool.query('UPDATE categories SET name = $2 WHERE id = $1 RETURNING id, name', [id, b.data.name]);
    if (!rows[0]) return res.status(404).json({ error: 'Category not found' });
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'This category already exists' });
    throw e;
  }
});

router.delete('/categories/:id', async (req, res) => {
  const id = idOf(req);
  if (id === null) return res.status(400).json({ error: 'Invalid category' });
  try {
    const r = await pool.query('DELETE FROM categories WHERE id = $1', [id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Category not found' });
    res.json({ ok: true });
  } catch (e) {
    if (e.code === '23503') return res.status(409).json({ error: 'Move or remove the products and price rules in this category first' });
    throw e;
  }
});

// ---------- Products ----------
const productSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().min(1).max(140).optional(),
  categoryId: z.number().int().nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  ingredients: z.string().max(2000).nullable().optional(),
  basePrice: z.number().min(0).max(1000000)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use at most 2 decimal places'),
  stock: z.number().int().min(0),
  imageUrl: z.string().url().nullable().optional(),
  active: z.boolean().default(true)
});

const PRODUCT_SQL = 'SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id = p.category_id';

router.get('/products', async (req, res) => {
  const { rows } = await pool.query(PRODUCT_SQL + ' ORDER BY p.id DESC');
  res.json(rows.map(asProduct));
});

router.post('/products', async (req, res) => {
  const b = productSchema.safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Check the product details: ' + b.error.issues[0].message });
  const p = b.data;
  try {
    const { rows } = await pool.query(
      `INSERT INTO products (name, slug, category_id, description, ingredients, base_price, stock, image_url, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [p.name, p.slug || slugify(p.name), p.categoryId ?? null, p.description ?? null, p.ingredients ?? null,
       p.basePrice, p.stock, p.imageUrl ?? null, p.active]
    );
    res.json(asProduct(rows[0]));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'A product with this web address (slug) already exists' });
    if (e.code === '23503') return res.status(400).json({ error: 'That category does not exist' });
    throw e;
  }
});

router.put('/products/:id', async (req, res) => {
  const id = idOf(req);
  const b = productSchema.safeParse(req.body);
  if (id === null || !b.success) return res.status(400).json({ error: 'Check the product details' });
  const p = b.data;
  try {
    const { rows } = await pool.query(
      `UPDATE products SET name=$2, slug=$3, category_id=$4, description=$5, ingredients=$6,
         base_price=$7, stock=$8, image_url=$9, active=$10 WHERE id=$1 RETURNING *`,
      [id, p.name, p.slug || slugify(p.name), p.categoryId ?? null, p.description ?? null, p.ingredients ?? null,
       p.basePrice, p.stock, p.imageUrl ?? null, p.active]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Product not found' });
    res.json(asProduct(rows[0]));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'A product with this web address (slug) already exists' });
    if (e.code === '23503') return res.status(400).json({ error: 'That category does not exist' });
    throw e;
  }
});

// Products are hidden, not deleted, because past orders refer to them
router.delete('/products/:id', async (req, res) => {
  const id = idOf(req);
  if (id === null) return res.status(400).json({ error: 'Invalid product' });
  const r = await pool.query('UPDATE products SET active = false WHERE id = $1', [id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Product not found' });
  res.json({ ok: true });
});

export default router;