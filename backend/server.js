require('dotenv').config({
  path: require('path').resolve(__dirname, '.env')
});

const express = require('express');
const path = require('path');
const cors = require('cors');
const { pool, initDb } = require('./db');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const frontendDist = path.join(__dirname, '..', 'frontend', 'dist');

app.use(cors());
app.use(express.json());

app.get('/healthz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use(express.static(frontendDist));

app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const rows = async (sql, params = []) =>
  (await pool.query(sql, params))[0];

const one = async (sql, params = []) =>
  (await rows(sql, params))[0] || null;

// Un produit supprimé n'est plus accessible dans le catalogue normal.
const getProduct = (id) =>
  one(
    'SELECT * FROM products WHERE id = ? AND deleted_at IS NULL',
    [id]
  );

// CATALOGUE DES PRODUITS ACTIFS
app.get('/api/products', async (req, res) => {
  try {
    const { search = '', category = '' } = req.query;
    const params = [];
    const where = ['deleted_at IS NULL'];

    if (String(search).trim()) {
      where.push("(name LIKE ? OR COALESCE(sku, '') LIKE ?)");
      const term = `%${String(search).trim()}%`;
      params.push(term, term);
    }

    if (String(category).trim()) {
      where.push('category = ?');
      params.push(String(category).trim());
    }

    res.json(
      await rows(
        `SELECT * FROM products WHERE ${where.join(' AND ')} ORDER BY name`,
        params
      )
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// CATÉGORIES DES PRODUITS ACTIFS
app.get('/api/products/categories', async (req, res) => {
  try {
    const categories = await rows(
      "SELECT DISTINCT category FROM products WHERE deleted_at IS NULL AND category <> '' ORDER BY category"
    );

    res.json(categories.map((row) => row.category));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// CORBEILLE
app.get('/api/products/trash', async (req, res) => {
  try {
    res.json(
      await rows(
        'SELECT * FROM products WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC'
      )
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// RESTAURATION D'UN PRODUIT
app.post('/api/products/:id/restore', async (req, res) => {
  try {
    const [result] = await pool.query(
      'UPDATE products SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL',
      [req.params.id]
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        error: 'Produit introuvable dans la corbeille'
      });
    }

    const product = await getProduct(req.params.id);
    res.json(product);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// SUPPRESSION DÉFINITIVE SÉCURISÉE
app.delete('/api/products/:id/permanent', async (req, res) => {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [products] = await connection.query(
      'SELECT * FROM products WHERE id = ? AND deleted_at IS NOT NULL FOR UPDATE',
      [req.params.id]
    );

    if (!products.length) {
      await connection.rollback();
      return res.status(404).json({
        error: 'Produit introuvable dans la corbeille'
      });
    }

    const [sales] = await connection.query(
      'SELECT COUNT(*) AS total FROM order_items WHERE product_id = ?',
      [req.params.id]
    );

    const [movements] = await connection.query(
      'SELECT COUNT(*) AS total FROM stock_movements WHERE product_id = ?',
      [req.params.id]
    );

    if (Number(sales[0].total) > 0 || Number(movements[0].total) > 0) {
      await connection.rollback();
      return res.status(409).json({
        error: 'Suppression refusée : ce produit possède un historique de ventes ou de mouvements de stock.'
      });
    }

    await connection.query(
      'DELETE FROM products WHERE id = ? AND deleted_at IS NOT NULL',
      [req.params.id]
    );

    await connection.commit();

    res.json({
      success: true,
      message: 'Produit supprimé définitivement'
    });
  } catch (error) {
    await connection.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
});
// TABLEAU DE BORD
app.get('/api/dashboard', async (req, res) => {
  try {
    const summary = await one(
      'SELECT COUNT(*) AS total_products, COALESCE(SUM(quantity * price), 0) AS stock_value, COALESCE(SUM(CASE WHEN quantity <= min_stock AND quantity > 0 THEN 1 ELSE 0 END), 0) AS low_stock, COALESCE(SUM(CASE WHEN quantity = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock FROM products WHERE deleted_at IS NULL'
    );

    const sales = await one(
      "SELECT COUNT(DISTINCT o.id) AS sales_count, COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE o.status <> 'cancelled'"
    );

    const salesByDay = await rows(
      "SELECT DATE_FORMAT(o.created_at, '%Y-%m-%d') AS day, COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue, COUNT(DISTINCT o.id) AS sales FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE o.status <> 'cancelled' AND o.created_at >= NOW() - INTERVAL 6 DAY GROUP BY day ORDER BY day"
    );

    // L'historique conserve aussi les produits supprimés.
    const topProducts = await rows(
      "SELECT p.name, SUM(oi.quantity) AS quantity FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN orders o ON o.id = oi.order_id WHERE o.status <> 'cancelled' GROUP BY oi.product_id, p.name ORDER BY quantity DESC LIMIT 5"
    );

    res.json({
      ...summary,
      ...sales,
      sales_by_day: salesByDay,
      top_products: topProducts
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PRODUITS EN STOCK BAS
app.get('/api/products/low-stock', async (req, res) => {
  try {
    res.json(
      await rows(
        'SELECT * FROM products WHERE deleted_at IS NULL AND quantity <= min_stock ORDER BY quantity'
      )
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// AJOUTER UN PRODUIT
app.post('/api/products', async (req, res) => {
  const {
    name,
    sku = null,
    category = 'Général',
    purchase_price = 0,
    price = 0,
    quantity = 0,
    min_stock = 5
  } = req.body;

  if (!name || !String(name).trim()) {
    return res.status(400).json({
      error: 'Le nom est obligatoire'
    });
  }

  if (
    [purchase_price, price, quantity, min_stock].some(
      (value) => Number(value) < 0
    )
  ) {
    return res.status(400).json({
      error: 'Les prix, la quantité et le seuil ne peuvent pas être négatifs'
    });
  }

  try {
    const [result] = await pool.query(
      'INSERT INTO products (name, sku, category, purchase_price, price, quantity, min_stock) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        String(name).trim(),
        sku || null,
        String(category).trim() || 'Général',
        Number(purchase_price),
        Number(price),
        Number(quantity),
        Number(min_stock)
      ]
    );

    res.status(201).json(await getProduct(result.insertId));
  } catch (error) {
    const duplicate = String(error.message).includes('Duplicate');

    res.status(duplicate ? 409 : 500).json({
      error: duplicate ? 'Ce SKU existe déjà' : error.message
    });
  }
});

// MODIFIER UN PRODUIT
app.put('/api/products/:id', async (req, res) => {
  const product = await getProduct(req.params.id);

  if (!product) {
    return res.status(404).json({
      error: 'Produit introuvable'
    });
  }

  const {
    name = product.name,
    sku = product.sku,
    category = product.category,
    purchase_price = product.purchase_price,
    price = product.price,
    min_stock = product.min_stock
  } = req.body;

  if (
    [purchase_price, price, min_stock].some(
      (value) => Number(value) < 0
    )
  ) {
    return res.status(400).json({
      error: 'Les prix et le seuil ne peuvent pas être négatifs'
    });
  }

  try {
    await pool.query(
      'UPDATE products SET name = ?, sku = ?, category = ?, purchase_price = ?, price = ?, min_stock = ? WHERE id = ? AND deleted_at IS NULL',
      [
        name,
        sku || null,
        category,
        Number(purchase_price),
        Number(price),
        Number(min_stock),
        product.id
      ]
    );

    res.json(await getProduct(product.id));
  } catch (error) {
    res.status(409).json({ error: error.message });
  }
});

// SUPPRESSION LOGIQUE : LE PRODUIT VA DANS LA CORBEILLE
app.delete('/api/products/:id', async (req, res) => {
  try {
    const [result] = await pool.query(
      'UPDATE products SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL',
      [req.params.id]
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        error: 'Produit introuvable'
      });
    }

    res.status(204).end();
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// MOUVEMENTS DE STOCK
app.post('/api/products/:id/movements', async (req, res) => {
  const product = await getProduct(req.params.id);

  if (!product) {
    return res.status(404).json({
      error: 'Produit introuvable'
    });
  }

  const { type, quantity } = req.body;

  if (!['IN', 'OUT'].includes(type)) {
    return res.status(400).json({
      error: "type doit être 'IN' ou 'OUT'"
    });
  }

  if (!Number.isInteger(quantity) || quantity <= 0) {
    return res.status(400).json({
      error: 'quantity doit être un entier positif'
    });
  }

  if (type === 'OUT' && quantity > product.quantity) {
    return res.status(400).json({
      error: `Stock insuffisant (disponible : ${product.quantity})`
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    await connection.query(
      'UPDATE products SET quantity = quantity + ? WHERE id = ? AND deleted_at IS NULL',
      [type === 'IN' ? quantity : -quantity, product.id]
    );

    await connection.query(
      'INSERT INTO stock_movements (product_id, type, quantity) VALUES (?, ?, ?)',
      [product.id, type, quantity]
    );

    await connection.commit();

    const updated = await getProduct(product.id);

    res.status(201).json({
      product: updated,
      low_stock: updated.quantity <= updated.min_stock
    });
  } catch (error) {
    await connection.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
});

// HISTORIQUE DES MOUVEMENTS : CONSERVE LES PRODUITS SUPPRIMÉS
app.get('/api/movements', async (req, res) => {
  try {
    res.json(
      await rows(
        'SELECT m.*, p.name AS product_name FROM stock_movements m JOIN products p ON p.id = m.product_id ORDER BY m.id DESC LIMIT 100'
      )
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// COMMANDES
const getOrder = async (id) => {
  const order = await one(
    'SELECT * FROM orders WHERE id = ?',
    [id]
  );

  if (!order) return null;

  // Ne pas exclure les produits supprimés : l'historique doit rester visible.
  order.items = await rows(
    'SELECT oi.*, p.name AS product_name FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?',
    [id]
  );

  order.total = order.items.reduce(
    (sum, item) =>
      sum + Number(item.quantity) * Number(item.unit_price),
    0
  );

  return order;
};

app.get('/api/orders', async (req, res) => {
  try {
    const ids = await rows(
      'SELECT id FROM orders ORDER BY id DESC'
    );

    res.json(
      await Promise.all(ids.map((order) => getOrder(order.id)))
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/orders/:id', async (req, res) => {
  const order = await getOrder(req.params.id);

  if (!order) {
    return res.status(404).json({
      error: 'Commande introuvable'
    });
  }

  res.json(order);
});

// CRÉER UNE COMMANDE AVEC DES PRODUITS ACTIFS UNIQUEMENT
app.post('/api/orders', async (req, res) => {
  const {
    customer,
    payment_method = 'Non précisé',
    items
  } = req.body;

  if (!customer || !String(customer).trim()) {
    return res.status(400).json({
      error: 'Le nom du client est obligatoire'
    });
  }

  if (!Array.isArray(items) || !items.length) {
    return res.status(400).json({
      error: 'La commande doit contenir au moins un produit'
    });
  }

  const wanted = new Map();

  for (const item of items) {
    const productId = Number(item.product_id);
    const quantity = Number(item.quantity);

    if (
      !Number.isInteger(productId) ||
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      return res.status(400).json({
        error: 'Chaque ligne doit avoir un product_id et une quantity (entier positif)'
      });
    }

    wanted.set(
      productId,
      (wanted.get(productId) || 0) + quantity
    );
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [created] = await connection.query(
      'INSERT INTO orders (customer, payment_method) VALUES (?, ?)',
      [String(customer).trim(), payment_method]
    );

    const orderId = created.insertId;

    for (const [productId, quantity] of wanted) {
      const [found] = await connection.query(
        'SELECT * FROM products WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
        [productId]
      );

      const product = found[0];

      if (!product) {
        throw new Error(`Produit ${productId} introuvable ou supprimé`);
      }

      if (quantity > product.quantity) {
        throw new Error(
          `Stock insuffisant pour « ${product.name} » (disponible : ${product.quantity})`
        );
      }

      await connection.query(
        'INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)',
        [orderId, productId, quantity, product.price]
      );

      await connection.query(
        'UPDATE products SET quantity = quantity - ? WHERE id = ?',
        [quantity, productId]
      );

      await connection.query(
        'INSERT INTO stock_movements (product_id, type, quantity) VALUES (?, ?, ?)',
        [productId, 'OUT', quantity]
      );
    }

    await connection.commit();
    res.status(201).json(await getOrder(orderId));
  } catch (error) {
    await connection.rollback();
    res.status(400).json({ error: error.message });
  } finally {
    connection.release();
  }
});

// STATUTS DES COMMANDES
const ALLOWED = {
  pending: ['paid', 'cancelled'],
  paid: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: []
};

app.patch('/api/orders/:id/status', async (req, res) => {
  const order = await getOrder(req.params.id);

  if (!order) {
    return res.status(404).json({
      error: 'Commande introuvable'
    });
  }

  const { status } = req.body;

  if (!ALLOWED[order.status].includes(status)) {
    return res.status(400).json({
      error: `Passage impossible de '${order.status}' à '${status}'`
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    await connection.query(
      'UPDATE orders SET status = ? WHERE id = ?',
      [status, order.id]
    );

    // Une annulation restitue aussi le stock des produits dans la corbeille.
    if (status === 'cancelled') {
      for (const item of order.items) {
        await connection.query(
          'UPDATE products SET quantity = quantity + ? WHERE id = ?',
          [item.quantity, item.product_id]
        );

        await connection.query(
          'INSERT INTO stock_movements (product_id, type, quantity) VALUES (?, ?, ?)',
          [item.product_id, 'IN', item.quantity]
        );
      }
    }

    await connection.commit();
    res.json(await getOrder(order.id));
  } catch (error) {
    await connection.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
});

// ROUTE FRONTEND
app.get(
  /^(?!\/api(?:\/|$)|\/healthz$).*/,
  (req, res) => res.sendFile(path.join(frontendDist, 'index.html'))
);

// DÉMARRAGE
initDb()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(
        `API ministock MySQL en marche sur le port ${PORT}`
      );
    });
  })
  .catch((error) => {
    console.error(
      'Initialisation base impossible:',
      error.message
    );
    process.exit(1);
  });
