import { pool } from '../db.js';

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// The best single discount wins. Rules never stack, and the price never goes below 0.
export function finalPrice(base, rules) {
  const b = Number(base);
  let best = b;
  for (const r of rules) {
    const v = Number(r.value);
    const p = r.type === 'percent' ? b - round2((b * v) / 100) : b - v;
    best = Math.min(best, Math.max(0, round2(p)));
  }
  return best;
}

const RULES_SQL = `
  SELECT p.id AS product_id, r.type, r.value
  FROM products p
  JOIN price_rules r ON r.active
    AND now() >= COALESCE(r.starts_at, '-infinity')
    AND now() <= COALESCE(r.ends_at, 'infinity')
    AND (r.category_id = p.category_id
         OR EXISTS (SELECT 1 FROM price_rule_products x WHERE x.rule_id = r.id AND x.product_id = p.id))
  WHERE p.id = ANY($1)`;

export async function withPrices(products) {
  if (!products.length) return [];
  const { rows } = await pool.query(RULES_SQL, [products.map((p) => p.id)]);
  return products.map((p) => {
    const price = finalPrice(p.base_price, rows.filter((r) => r.product_id === p.id));
    return { ...p, base_price: Number(p.base_price), price, on_sale: price < Number(p.base_price) };
  });
}