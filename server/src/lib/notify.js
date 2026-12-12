import { pool } from '../db.js';
import { sendMail } from './mail.js';
import { siteUrl } from './config.js';

const TYPES = ['confirmation', 'reminder', 'shipped', 'cancelled', 'delivered'];
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(value));

export async function sendOrderEmail(orderId, type, extra = {}) {
  try {
    if (!TYPES.includes(type)) return false;
    const claim = await pool.query(
      `INSERT INTO email_log (order_id, type, to_email, status)
       SELECT o.id, $2, u.email, 'sending' FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1
       ON CONFLICT (order_id, type) DO UPDATE SET status = 'sending', error = NULL
       WHERE email_log.status = 'failed' RETURNING id`,
      [orderId, type]
    );
    if (!claim.rows[0]) return false;

    const { rows: [order] } = await pool.query(
      `SELECT o.*, u.name AS customer_name, u.email, json_agg(json_build_object('name', i.name, 'qty', i.qty, 'unit_price', i.unit_price)) AS items
       FROM orders o JOIN users u ON u.id = o.user_id JOIN order_items i ON i.order_id = o.id
       WHERE o.id = $1 GROUP BY o.id, u.name, u.email`, [orderId]
    );
    if (!order) throw new Error('Order was not found');

    const address = typeof order.address === 'string' ? JSON.parse(order.address) : order.address;
    const addressText = [address.name, address.phone, address.line1, address.line2, address.city, address.state, address.pincode].filter(Boolean).join(', ');
    const itemsText = order.items.map((item) => `${item.name} × ${item.qty} — ${money(item.unit_price)} each`).join('\n');
    const summary = `Order #${order.id}\n${itemsText}\nSubtotal: ${money(order.subtotal)}\nDiscount: ${money(order.discount)}\nShipping: ${money(order.shipping)}\nTotal: ${money(order.total)}\nDelivery address: ${addressText}`;
    let subject = `ClaryNaturals order #${order.id}`;
    let intro = '';
    let link = '';
    if (type === 'confirmation') intro = 'Thank you! We received your payment.';
    if (type === 'reminder') {
      intro = `Your order is waiting for payment. Total: ${money(order.total)}.`;
      link = `${siteUrl}/?pay=${encodeURIComponent(orderId)}`;
    }
    if (type === 'shipped') {
      intro = `Your order has shipped. Courier: ${extra.courier || order.courier || ''}. AWB number: ${extra.awb_number || order.awb_number || ''}.`;
      link = extra.tracking_url || order.tracking_url || '';
    }
    if (type === 'cancelled') intro = `Your order was cancelled.${extra.refunded ? ' The full amount will reach your original payment method in a few working days.' : ''}`;
    if (type === 'delivered') intro = 'Your order has been delivered. Thank you for shopping with ClaryNaturals. Reply to this email if you need any help.';

    const rows = order.items.map((item) => `<tr><td>${esc(item.name)}</td><td>${esc(item.qty)}</td><td>${esc(money(item.unit_price))}</td></tr>`).join('');
    const linkHtml = link ? `<p><a href="${esc(link)}">${type === 'reminder' ? 'Pay now' : 'Track your order'}</a></p>` : '';
    const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#24332c;line-height:1.5"><h1>ClaryNaturals</h1><h2>${esc(subject)}</h2><p>${esc(intro)}</p>${linkHtml}<table style="width:100%;border-collapse:collapse"><thead><tr><th align="left">Item</th><th>Qty</th><th>Price</th></tr></thead><tbody>${rows}</tbody></table><p>Subtotal: ${esc(money(order.subtotal))}<br>Discount: ${esc(money(order.discount))}<br>Shipping: ${esc(money(order.shipping))}<br><strong>Total: ${esc(money(order.total))}</strong></p><p>Delivery address: ${esc(addressText)}</p></div>`;
    const text = `${intro}\n${link ? `Link: ${link}\n` : ''}${summary}`;
    const delivered = await sendMail({ to: order.email, subject, html, text });
    if (!delivered) throw new Error('Email provider is not configured');
    await pool.query("UPDATE email_log SET status = 'sent', error = NULL WHERE id = $1", [claim.rows[0].id]);
    return true;
  } catch (error) {
    try {
      await pool.query("UPDATE email_log SET status = 'failed', error = $2 WHERE order_id = $1 AND type = $3", [orderId, String(error?.message || 'Email failed').slice(0, 250), type]);
    } catch { /* Email logging must not affect the order. */ }
    console.error(`[email] Could not send ${type} for order ${orderId}: ${error?.message || 'unknown error'}`);
    return false;
  }
}
