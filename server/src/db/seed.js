import 'dotenv/config';
import { pool } from '../db.js';

const categories = ['Face Care', 'Hair Care', 'Body Care'];
const products = [
  {
    category: 'Face Care',
    name: 'Demo Gentle Cleanser',
    slug: 'demo-gentle-cleanser',
    description: 'Sample catalog item. Replace this copy and formula details before launch.',
    ingredients: 'Demo ingredients - replace before launch.',
    price: 499,
    stock: 20,
    imageUrl: null
  },
  {
    category: 'Hair Care',
    name: 'Demo Botanical Hair Oil',
    slug: 'demo-botanical-hair-oil',
    description: 'Sample catalog item. Replace this copy and formula details before launch.',
    ingredients: 'Demo ingredients - replace before launch.',
    price: 699,
    stock: 20,
    imageUrl: null
  },
  {
    category: 'Body Care',
    name: 'Demo Body Butter',
    slug: 'demo-body-butter',
    description: 'Sample catalog item. Replace this copy and formula details before launch.',
    ingredients: 'Demo ingredients - replace before launch.',
    price: 599,
    stock: 20,
    imageUrl: null
  }
];

const client = await pool.connect();
try {
  await client.query('BEGIN');

  for (const name of categories) {
    await client.query(
      'INSERT INTO categories (name) VALUES ($1) ON CONFLICT (name) DO NOTHING',
      [name]
    );
  }

  for (const product of products) {
    await client.query(
      `INSERT INTO products
        (category_id, name, slug, description, ingredients, base_price, stock, image_url)
       SELECT c.id, $2, $3, $4, $5, $6, $7, $8
       FROM categories c WHERE c.name = $1
       ON CONFLICT (slug) DO UPDATE SET
         category_id = EXCLUDED.category_id,
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         ingredients = EXCLUDED.ingredients,
         base_price = EXCLUDED.base_price,
         stock = EXCLUDED.stock,
         image_url = EXCLUDED.image_url,
         active = true`,
      [product.category, product.name, product.slug, product.description,
        product.ingredients, product.price, product.stock, product.imageUrl]
    );
  }

  await client.query('COMMIT');
  console.log(`Seeded ${categories.length} categories and ${products.length} demo products.`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
