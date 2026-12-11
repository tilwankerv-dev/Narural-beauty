import { Router } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import Razorpay from 'razorpay';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { withPrices, round2 } from '../lib/pricing.js';

const router = Router();

// Change these to suit your shop (amounts are in rupees)
const FLAT_SHIPPING = 60;
const FREE_SHIPPING_ABOVE = 999;

// Payments are switched on only when both keys are in server/.env
const razorpay = process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
  ? new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET })
  : null;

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

// ---------- Cart and checkout ----------
class CartError extends Error {}

const itemsSchema = z.array(
  z.object({ productId: z.number().int(), qty: z.number().int().min(1).max(20) })
).min(1).max(30);

// Works out every price on the server. The browser only sends product ids and quantities.
async function priceCart(items, coupon) {
  // Merge repeated products into one line
  const wanted = new Map();
  for (const i of items) wanted.set(i.productId, (wanted.get(i.productId) || 0) + i.qty);

  const { rows } = await pool.query(
    'SELECT id, name, category_id, base_price, stock FROM products WHERE active AND id = ANY($1)',
    [[...wanted.keys()]]
  );
  const priced = await withPrices(rows);

  const lines = [];
  for (const [id, qty] of wanted) {
    const p = priced.find((x) => x.id === id);
    if (!p) throw new CartError('A product in your bag is no longer available');
    if (p.stock < qty) {
      throw new CartError(p.stock > 0 ? `${p.name}: only ${p.stock} left` : `${p.name} is sold out`);
    }
    lines.push({ product_id: p.id, name: p.name, unit_price: p.price, qty });
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.unit_price * l.qty, 0));

  let discount = 0;
  let couponCode = null;
  if (coupon && coupon.trim()) {
    const { rows: [c] } = await pool.query(
      `SELECT * FROM coupons WHERE code = upper($1) AND active
         AND (expires_at IS NULL OR expires_at > now())
         AND (usage_limit IS NULL OR used_count < usage_limit)`,
      [coupon.trim()]
    );
    if (!c) throw new CartError('This coupon is not valid');
    if (subtotal < Number(c.min_order)) {
      throw new CartError(`This coupon needs an order of at least ₹${Number(c.min_order)}`);
    }
    discount = c.type === 'percent'
      ? round2((subtotal * Number(c.value)) / 100)
      : Math.min(subtotal, Number(c.value));
    couponCode = c.code;
  }

  const shipping = round2(subtotal - discount) >= FREE_SHIPPING_ABOVE ? 0 : FLAT_SHIPPING;
  const total = round2(subtotal - discount + shipping);
  return { lines, subtotal, discount, shipping, total, couponCode };
}

// Shows the totals for a bag. Anyone can call this, no login needed.
router.post('/cart/quote', async (req, res) => {
  const b = z.object({ items: itemsSchema, coupon: z.string().max(40).optional() }).safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Check the items in your bag' });
  try {
    res.json(await priceCart(b.data.items, b.data.coupon));
  } catch (e) {
    if (e instanceof CartError) return res.status(400).json({ error: e.message });
    throw e;
  }
});

const addressSchema = z.object({
  name: z.string().trim().min(1).max(80),
  phone: z.string().regex(/^[0-9]{10}$/),
  line1: z.string().trim().min(1).max(120),
  line2: z.string().trim().max(120).optional(),
  city: z.string().trim().min(1).max(60),
  state: z.string().trim().min(1).max(60),
  pincode: z.string().regex(/^[0-9]{6}$/)
});

router.post('/checkout', requireAuth, async (req, res) => {
  const b = z.object({
    items: itemsSchema,
    coupon: z.string().max(40).optional(),
    address: addressSchema
  }).safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Check your bag and delivery address (phone: 10 digits, pincode: 6 digits)' });
  const { items, coupon, address } = b.data;

  let cart;
  try {
    cart = await priceCart(items, coupon);
  } catch (e) {
    if (e instanceof CartError) return res.status(400).json({ error: e.message });
    throw e;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [order] } = await client.query(
      `INSERT INTO orders (user_id, subtotal, discount, shipping, total, coupon_code, address)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [req.user.id, cart.subtotal, cart.discount, cart.shipping, cart.total, cart.couponCode, address]
    );
    for (const l of cart.lines) {
      await client.query(
        'INSERT INTO order_items (order_id, product_id, name, unit_price, qty) VALUES ($1,$2,$3,$4,$5)',
        [order.id, l.product_id, l.name, l.unit_price, l.qty]
      );
    }
    let razorpayOrderId = null;
    if (razorpay) {
      // Razorpay needs paise. This is the only place paise are used.
      const rz = await razorpay.orders.create({
        amount: Math.round(cart.total * 100),
        currency: 'INR',
        receipt: 'order_' + order.id
      });
      razorpayOrderId = rz.id;
      await client.query('UPDATE orders SET razorpay_order_id = $2 WHERE id = $1', [order.id, rz.id]);
    }
    await client.query('COMMIT');
    res.json({
      orderId: order.id,
      total: cart.total,
      razorpayOrderId,
      keyId: razorpay ? process.env.RAZORPAY_KEY_ID : null,
      paymentConfigured: !!razorpay
    });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

// Confirms Checkout's response using the server-only Razorpay secret.
router.post('/checkout/verify', requireAuth, async (req, res) => {
  const b = z.object({
    razorpay_order_id: z.string().min(1),
    razorpay_payment_id: z.string().min(1),
    razorpay_signature: z.string().min(1)
  }).safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Missing Razorpay payment details' });
  if (!process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ error: 'Online payment is not configured' });

  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = b.data;
  const expected = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  const suppliedBytes = Buffer.from(signature, 'hex');
  if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) {
    return res.status(400).json({ error: 'Razorpay payment could not be verified' });
  }

  const { rows: [order] } = await pool.query(
    'SELECT id, status, razorpay_payment_id FROM orders WHERE user_id = $1 AND razorpay_order_id = $2',
    [req.user.id, orderId]
  );
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status === 'paid' && order.razorpay_payment_id === paymentId) return res.json({ ok: true, orderId: order.id });

    const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE orders SET status = 'paid', razorpay_payment_id = $3
       WHERE id = $1 AND user_id = $2 AND status = 'pending'`,
      [order.id, req.user.id, paymentId]
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Order is not awaiting payment' });
    }
    // Reduce stock once, in the same step that marks the order paid
    await client.query(
      `UPDATE products p SET stock = GREATEST(p.stock - i.qty, 0)
       FROM order_items i WHERE i.order_id = $1 AND i.product_id = p.id`,
      [order.id]
    );
    await client.query(
      `UPDATE coupons SET used_count = used_count + 1
       WHERE code = (SELECT coupon_code FROM orders WHERE id = $1)`,
      [order.id]
    );
    await client.query('COMMIT');
    res.json({ ok: true, orderId: order.id });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

router.get('/orders/mine', requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT o.id, o.status, o.subtotal, o.discount, o.shipping, o.total, o.created_at,
            json_agg(json_build_object('name', i.name, 'qty', i.qty, 'unit_price', i.unit_price)) AS items
     FROM orders o JOIN order_items i ON i.order_id = o.id
     WHERE o.user_id = $1 GROUP BY o.id ORDER BY o.id DESC`,
    [req.user.id]
  );
  res.json(rows);
});

export default router;
