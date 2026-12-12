import Razorpay from 'razorpay';
import { pool } from '../db.js';
import { sendOrderEmail } from './notify.js';

export const razorpay = process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
  ? new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET })
  : null;

export class OrderCancellationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OrderCancellationError';
  }
}

export async function cancelOrder(orderId, ownerId = null) {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    transactionOpen = true;
    await client.query('BEGIN');
    const orderQuery = ownerId == null
      ? 'SELECT id, status, razorpay_payment_id FROM orders WHERE id = $1 FOR UPDATE'
      : 'SELECT id, status, razorpay_payment_id FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE';
    const values = ownerId == null ? [orderId] : [orderId, ownerId];
    const { rows: [order] } = await client.query(orderQuery, values);
    if (!order) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return { error: 'not_found' };
    }
    if (!['pending', 'paid'].includes(order.status)) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return { error: 'not_cancellable', status: order.status };
    }

    let refunded = false;
    let refundId = null;
    if (order.status === 'paid') {
      const { rows: items } = await client.query(
        'SELECT product_id, qty FROM order_items WHERE order_id = $1',
        [orderId]
      );
      for (const item of items) {
        await client.query('UPDATE products SET stock = stock + $2 WHERE id = $1', [item.product_id, item.qty]);
      }
      if (order.razorpay_payment_id) {
        if (!razorpay) {
          await client.query('ROLLBACK');
          transactionOpen = false;
          return { error: 'razorpay_unavailable' };
        }
        try {
          const refund = await razorpay.payments.refund(order.razorpay_payment_id, {
            notes: { order_id: String(orderId) }
          });
          refundId = refund.id;
          refunded = true;
        } catch (error) {
          const description = error?.error?.description || error?.description || error?.message || 'Unknown Razorpay error';
          await client.query('ROLLBACK');
          transactionOpen = false;
          throw new OrderCancellationError(description);
        }
      }
    }

    await client.query(
      `UPDATE orders
       SET status = 'cancelled',
           razorpay_refund_id = COALESCE($2, razorpay_refund_id),
           cancelled_at = now()
       WHERE id = $1`,
      [orderId, refundId]
    );
    await client.query('COMMIT');
    transactionOpen = false;
    void sendOrderEmail(orderId, 'cancelled', { refunded }).catch((error) => {
      console.error(`[email] Could not queue cancellation email for order ${orderId}: ${error?.message || 'unknown error'}`);
    });
    return { ok: true, refunded };
  } catch (error) {
    if (transactionOpen) {
      try { await client.query('ROLLBACK'); } catch { /* Keep the original error. */ }
    }
    throw error;
  } finally {
    client.release();
  }
}
