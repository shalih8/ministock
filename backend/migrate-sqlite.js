const { DatabaseSync } = require('node:sqlite');
const { pool, initDb } = require('./db');

async function migrate() {
  await initDb();
  const sqlite = new DatabaseSync(__dirname + '/ministock.db');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [merchantRows] = await connection.query(
      'SELECT id FROM merchants ORDER BY id ASC LIMIT 1'
    );
    if (!merchantRows.length) {
      throw new Error('Aucun commerçant disponible pour la migration.');
    }
    const merchantId = merchantRows[0].id;
    const products = sqlite.prepare('SELECT id, name, sku, category, purchase_price, price, quantity, min_stock, created_at FROM products ORDER BY id').all();
    for (const product of products) {
      await connection.query(`INSERT INTO products (id, merchant_id, name, sku, category, purchase_price, price, quantity, min_stock, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE merchant_id=VALUES(merchant_id), name=VALUES(name), category=VALUES(category), purchase_price=VALUES(purchase_price), price=VALUES(price), quantity=VALUES(quantity), min_stock=VALUES(min_stock)`,
      [product.id, merchantId, product.name, product.sku || null, product.category || 'Général', product.purchase_price || 0, product.price || 0, product.quantity || 0, product.min_stock || 5, product.created_at]);
    }
    const movements = sqlite.prepare('SELECT id, product_id, type, quantity, created_at FROM stock_movements ORDER BY id').all();
    for (const movement of movements) {
      await connection.query(`INSERT INTO stock_movements (id, product_id, type, quantity, created_at) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE quantity=VALUES(quantity)`, [movement.id, movement.product_id, movement.type, movement.quantity, movement.created_at]);
    }
    const orders = sqlite.prepare('SELECT id, customer, status, created_at FROM orders ORDER BY id').all();
    for (const order of orders) {
      await connection.query(`INSERT INTO orders (id, merchant_id, customer, payment_method, status, created_at) VALUES (?, ?, ?, 'Non précisé', ?, ?) ON DUPLICATE KEY UPDATE merchant_id=VALUES(merchant_id), customer=VALUES(customer), status=VALUES(status)`, [order.id, merchantId, order.customer, order.status, order.created_at]);
    }
    const items = sqlite.prepare('SELECT id, order_id, product_id, quantity, unit_price FROM order_items ORDER BY id').all();
    for (const item of items) {
      await connection.query(`INSERT INTO order_items (id, order_id, product_id, merchant_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE merchant_id=VALUES(merchant_id), quantity=VALUES(quantity), unit_price=VALUES(unit_price)`, [item.id, item.order_id, item.product_id, merchantId, item.quantity, item.unit_price]);
    }
    await connection.commit();
    console.log(`Migration terminée : ${products.length} produits, ${movements.length} mouvements, ${orders.length} commandes, ${items.length} lignes.`);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    sqlite.close();
    await pool.end();
  }
}

migrate().catch((error) => { console.error('Migration échouée:', error.message); process.exitCode = 1; });
