import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { cancelOrder, OrderCancellationError } from '../lib/orders.js';
import { sendOrderEmail } from '../lib/notify.js';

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
// ---------- Price rules ----------
const ruleSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(['percent', 'fixed']),
  value: z.number().positive().max(1000000),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  categoryId: z.number().int().nullable().optional(),
  productIds: z.array(z.number().int()).max(500).default([]),
  active: z.boolean().default(true)
})
  .refine((r) => r.type !== 'percent' || r.value <= 100, { message: 'Percent cannot be more than 100' })
  .refine((r) => !r.startsAt || !r.endsAt || new Date(r.endsAt) > new Date(r.startsAt), {
    message: 'The end date must be after the start date'
  });

// Saves a rule and the list of products it applies to, all or nothing
async function saveRule(id, d) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let rule;
    if (id === null) {
      ({ rows: [rule] } = await client.query(
        `INSERT INTO price_rules (name, type, value, starts_at, ends_at, category_id, active)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [d.name, d.type, d.value, d.startsAt ?? null, d.endsAt ?? null, d.categoryId ?? null, d.active]
      ));
    } else {
      ({ rows: [rule] } = await client.query(
        `UPDATE price_rules SET name=$2, type=$3, value=$4, starts_at=$5, ends_at=$6, category_id=$7, active=$8
         WHERE id=$1 RETURNING *`,
        [id, d.name, d.type, d.value, d.startsAt ?? null, d.endsAt ?? null, d.categoryId ?? null, d.active]
      ));
      if (!rule) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query('DELETE FROM price_rule_products WHERE rule_id = $1', [id]);
    }
    for (const pid of d.productIds) {
      await client.query(
        'INSERT INTO price_rule_products (rule_id, product_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
        [rule.id, pid]
      );
    }
    await client.query('COMMIT');
    return { ...rule, value: Number(rule.value), product_ids: d.productIds };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

const ruleError = (e, res) => {
  if (e.code === '23503') return res.status(400).json({ error: 'A selected product or category does not exist' });
  throw e;
};

router.get('/price-rules', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT r.*, COALESCE(array_agg(x.product_id) FILTER (WHERE x.product_id IS NOT NULL), '{}') AS product_ids
     FROM price_rules r LEFT JOIN price_rule_products x ON x.rule_id = r.id
     GROUP BY r.id ORDER BY r.id DESC`
  );
  res.json(rows.map((r) => ({ ...r, value: Number(r.value) })));
});

router.post('/price-rules', async (req, res) => {
  const b = ruleSchema.safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: b.error.issues[0].message });
  try {
    res.json(await saveRule(null, b.data));
  } catch (e) {
    ruleError(e, res);
  }
});

router.put('/price-rules/:id', async (req, res) => {
  const id = idOf(req);
  const b = ruleSchema.safeParse(req.body);
  if (id === null || !b.success) return res.status(400).json({ error: b.success ? 'Invalid rule' : b.error.issues[0].message });
  try {
    const rule = await saveRule(id, b.data);
    if (!rule) return res.status(404).json({ error: 'Price rule not found' });
    res.json(rule);
  } catch (e) {
    ruleError(e, res);
  }
});

// Switch a rule on or off
router.patch('/price-rules/:id', async (req, res) => {
  const id = idOf(req);
  const b = z.object({ active: z.boolean() }).safeParse(req.body);
  if (id === null || !b.success) return res.status(400).json({ error: 'Invalid request' });
  const r = await pool.query('UPDATE price_rules SET active = $2 WHERE id = $1', [id, b.data.active]);
  if (!r.rowCount) return res.status(404).json({ error: 'Price rule not found' });
  res.json({ ok: true });
});

router.delete('/price-rules/:id', async (req, res) => {
  const id = idOf(req);
  if (id === null) return res.status(400).json({ error: 'Invalid rule' });
  const r = await pool.query('DELETE FROM price_rules WHERE id = $1', [id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Price rule not found' });
  res.json({ ok: true });
});
// ---------- Orders ----------
const ORDER_STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];

router.get('/orders', async (req, res) => {
  const status = ORDER_STATUSES.includes(req.query.status) ? req.query.status : null;
  const { rows } = await pool.query(
    `SELECT o.id, o.status, o.subtotal, o.discount, o.shipping, o.total, o.coupon_code,
            o.address, o.razorpay_payment_id, o.created_at, o.courier, o.awb_number, o.tracking_url,
            o.shipped_at, o.delivered_at, u.name AS customer, u.email,
            json_agg(json_build_object('name', i.name, 'qty', i.qty, 'unit_price', i.unit_price)) AS items
     FROM orders o
     JOIN users u ON u.id = o.user_id
     JOIN order_items i ON i.order_id = o.id
     WHERE ($1::text IS NULL OR o.status = $1)
     GROUP BY o.id, u.name, u.email
     ORDER BY o.id DESC LIMIT 200`,
    [status]
  );
  res.json(rows.map((o) => ({
    ...o,
    subtotal: Number(o.subtotal),
    discount: Number(o.discount),
    shipping: Number(o.shipping),
    total: Number(o.total),
    items: o.items.map((i) => ({ ...i, unit_price: Number(i.unit_price) }))
  })));
});

router.patch('/orders/:id', async (req, res) => {
  const id = idOf(req);
  const b = z.object({
    status: z.enum(ORDER_STATUSES),
    courier: z.string().trim().min(1).max(60).optional(),
    awb_number: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9-]+$/).optional(),
    tracking_url: z.string().url().refine((value) => value.startsWith('https://')).optional()
  }).safeParse(req.body);
  if (id === null || !b.success) return res.status(400).json({ error: 'Invalid request' });
  const nextStatus = b.data.status;
  if (nextStatus === 'shipped' && (!b.data.courier || !b.data.awb_number)) {
    return res.status(400).json({ error: 'Courier and AWB number are required to ship an order' });
  }
  if (nextStatus === 'cancelled') {
    try {
      const result = await cancelOrder(id);
      if (result.error === 'not_found') return res.status(404).json({ error: 'Order not found' });
      if (result.error === 'not_cancellable') {
        return res.status(400).json({ error: `An order that is ${result.status} cannot be changed to cancelled` });
      }
      if (result.error === 'razorpay_unavailable') {
        return res.status(503).json({ error: 'Razorpay is not configured; the paid order cannot be refunded' });
      }
      return res.json(result);
    } catch (error) {
      if (error instanceof OrderCancellationError) return res.status(502).json({ error: `Refund failed: ${error.message}` });
      throw error;
    }
  }

  const allowed = { paid: ['shipped'], shipped: ['delivered'] };
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    transactionOpen = true;
    await client.query('BEGIN');
    const { rows: [order] } = await client.query(
      'SELECT id, status, razorpay_payment_id FROM orders WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (!order) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(404).json({ error: 'Order not found' });
    }
    if (!allowed[order.status]?.includes(nextStatus)) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(400).json({ error: `An order that is ${order.status} cannot be changed to ${nextStatus}` });
    }

    if (nextStatus === 'shipped') {
      await client.query(
        `UPDATE orders SET status = $2, courier = $3, awb_number = $4, tracking_url = $5, shipped_at = now() WHERE id = $1`,
        [id, nextStatus, b.data.courier, b.data.awb_number, b.data.tracking_url || null]
      );
    } else {
      await client.query('UPDATE orders SET status = $2, delivered_at = now() WHERE id = $1', [id, nextStatus]);
    }
    await client.query('COMMIT');
    transactionOpen = false;
    void sendOrderEmail(id, nextStatus).catch((error) => {
      console.error(`[email] Could not queue ${nextStatus} email for order ${id}: ${error?.message || 'unknown error'}`);
    });
    return res.json({ ok: true, refunded: false });
  } catch (error) {
    if (transactionOpen) {
      try { await client.query('ROLLBACK'); } catch { /* Keep the original error. */ }
    }
    throw error;
  } finally {
    client.release();
  }
});

// ---------- Coupons ----------
const couponSchema = z.object({
  code: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, - and _ only')
    .transform((s) => s.toUpperCase()),
  type: z.enum(['percent', 'fixed']),
  value: z.number().positive().max(100000),
  min_order: z.number().min(0).default(0),
  usage_limit: z.number().int().positive().nullable().optional(),
  expires_at: z.string().datetime().nullable().optional(),
  active: z.boolean().default(true)
}).refine((c) => c.type !== 'percent' || c.value <= 100, { message: 'A percent coupon must be 100 or less' });

const couponArgs = (c) => [c.code, c.type, c.value, c.min_order, c.usage_limit ?? null, c.expires_at ?? null, c.active];

router.get('/coupons', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM coupons ORDER BY id DESC');
  res.json(rows.map((c) => ({ ...c, value: Number(c.value), min_order: Number(c.min_order) })));
});

router.post('/coupons', async (req, res) => {
  const b = couponSchema.safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: b.error.issues[0].message });
  try {
    const { rows } = await pool.query(
      `INSERT INTO coupons (code, type, value, min_order, usage_limit, expires_at, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      couponArgs(b.data)
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'This coupon code already exists' });
    throw e;
  }
});

router.put('/coupons/:id', async (req, res) => {
  const id = idOf(req);
  const b = couponSchema.safeParse(req.body);
  if (id === null || !b.success) return res.status(400).json({ error: b.success ? 'Invalid coupon' : b.error.issues[0].message });
  try {
    const { rows } = await pool.query(
      `UPDATE coupons SET code=$2, type=$3, value=$4, min_order=$5, usage_limit=$6, expires_at=$7, active=$8
       WHERE id=$1 RETURNING *`,
      [id, ...couponArgs(b.data)]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Coupon not found' });
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'This coupon code already exists' });
    throw e;
  }
});

router.patch('/coupons/:id', async (req, res) => {
  const id = idOf(req);
  const b = z.object({ active: z.boolean() }).safeParse(req.body);
  if (id === null || !b.success) return res.status(400).json({ error: 'Invalid request' });
  const r = await pool.query('UPDATE coupons SET active = $2 WHERE id = $1', [id, b.data.active]);
  if (!r.rowCount) return res.status(404).json({ error: 'Coupon not found' });
  res.json({ ok: true });
});

router.delete('/coupons/:id', async (req, res) => {
  const id = idOf(req);
  if (id === null) return res.status(400).json({ error: 'Invalid coupon' });
  const r = await pool.query('DELETE FROM coupons WHERE id = $1', [id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Coupon not found' });
  res.json({ ok: true });
});
export default router;
