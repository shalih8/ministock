const express = require('express');
const path = require('path');
const cors = require('cors');
const db = require('./db');

const app = express();
app.use(cors());
app.use(express.json());
app.get('/healthz', (req, res) => res.json({ ok: true }));
const frontendDist = path.join(__dirname, '..', 'frontend', 'dist');
app.use(express.static(frontendDist));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});app.use((req, res, next) => {
  console.log(req.method, req.url);
  next();
});
const getProduct = (id) =>
  db.prepare('SELECT * FROM products WHERE id = ?').get(id);

// Liste des produits
app.get('/api/products', (req, res) => {
  res.json(db.prepare('SELECT * FROM products ORDER BY name').all());
});

// Produits en stock bas
app.get('/api/products/low-stock', (req, res) => {
  res.json(
    db.prepare('SELECT * FROM products WHERE quantity <= min_stock ORDER BY quantity').all()
  );
});

// Ajouter un produit
app.post('/api/products', (req, res) => {
  const { name, sku = null, price = 0, quantity = 0, min_stock = 5 } = req.body;
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Le nom est obligatoire' });
  }if (price < 0 || quantity < 0 || min_stock < 0) {
    return res.status(400).json({ error: 'Le prix, la quantité et le seuil ne peuvent pas être négatifs' });
  }
  try {
    const r = db
      .prepare('INSERT INTO products (name, sku, price, quantity, min_stock) VALUES (?, ?, ?, ?, ?)')
      .run(String(name).trim(), sku, price, quantity, min_stock);
    res.status(201).json(getProduct(Number(r.lastInsertRowid)));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Ce SKU existe déjà' });
    }
    res.status(500).json({ error: e.message });
  }
});

// Modifier un produit
app.put('/api/products/:id', (req, res) => {
  const p = getProduct(req.params.id);
  if (!p) return res.status(404).json({ error: 'Produit introuvable' });
  const { name = p.name, sku = p.sku, price = p.price, min_stock = p.min_stock } = req.body;
  try {
    db.prepare('UPDATE products SET name = ?, sku = ?, price = ?, min_stock = ? WHERE id = ?')
      .run(name, sku, price, min_stock, p.id);
    res.json(getProduct(p.id));
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
});

// Supprimer un produit
app.delete('/api/products/:id', (req, res) => {
  const r = db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  if (r.changes === 0) return res.status(404).json({ error: 'Produit introuvable' });
  res.status(204).end();
});

// Entrée / sortie de stock
app.post('/api/products/:id/movements', (req, res) => {
  const p = getProduct(req.params.id);
  if (!p) return res.status(404).json({ error: 'Produit introuvable' });

  const { type, quantity } = req.body;
  if (!['IN', 'OUT'].includes(type)) {
    return res.status(400).json({ error: "type doit être 'IN' ou 'OUT'" });
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return res.status(400).json({ error: 'quantity doit être un entier positif' });
  }
  if (type === 'OUT' && quantity > p.quantity) {
    return res.status(400).json({ error: `Stock insuffisant (disponible : ${p.quantity})` });
  }

  const delta = type === 'IN' ? quantity : -quantity;
  try {
    db.exec('BEGIN');
    db.prepare('UPDATE products SET quantity = quantity + ? WHERE id = ?').run(delta, p.id);
    db.prepare('INSERT INTO stock_movements (product_id, type, quantity) VALUES (?, ?, ?)')
      .run(p.id, type, quantity);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: e.message });
  }

  const updated = getProduct(p.id);
  res.status(201).json({ product: updated, low_stock: updated.quantity <= updated.min_stock });
});

// Historique des mouvements
app.get('/api/movements', (req, res) => {
  res.json(
    db.prepare(`
      SELECT m.*, p.name AS product_name
      FROM stock_movements m JOIN products p ON p.id = m.product_id
      ORDER BY m.id DESC LIMIT 100
    `).all()
  );
});

const PORT = Number(process.env.PORT || 3000);// ===== COMMANDES =====

const getOrder = (id) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return null;
  order.items = db.prepare(`
    SELECT oi.*, p.name AS product_name
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
  `).all(id);
  order.total = order.items.reduce((s, i) => s + i.quantity * i.unit_price, 0);
  return order;
};

// Liste des commandes
app.get('/api/orders', (req, res) => {
  const ids = db.prepare('SELECT id FROM orders ORDER BY id DESC').all();
  res.json(ids.map((o) => getOrder(o.id)));
});

// Détail d'une commande
app.get('/api/orders/:id', (req, res) => {
  const order = getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  res.json(order);
});

// Créer une commande (le stock diminue automatiquement)
app.post('/api/orders', (req, res) => {
  const { customer, items } = req.body;
  if (!customer || !String(customer).trim()) {
    return res.status(400).json({ error: 'Le nom du client est obligatoire' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'La commande doit contenir au moins un produit' });
  }

  // Regrouper les lignes d'un même produit
  const wanted = new Map();
  for (const it of items) {
    const pid = Number(it.product_id);
    const qty = it.quantity;
    if (!Number.isInteger(pid) || !Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ error: 'Chaque ligne doit avoir un product_id et une quantity (entier positif)' });
    }
    wanted.set(pid, (wanted.get(pid) || 0) + qty);
  }

  let orderId;
  try {
    db.exec('BEGIN');
    const r = db.prepare('INSERT INTO orders (customer) VALUES (?)').run(String(customer).trim());
    orderId = Number(r.lastInsertRowid);

    for (const [pid, qty] of wanted) {
      const product = getProduct(pid);
      if (!product) throw new Error(`Produit ${pid} introuvable`);
      if (qty > product.quantity) {
        throw new Error(`Stock insuffisant pour « ${product.name} » (disponible : ${product.quantity})`);
      }
      db.prepare('INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)')
        .run(orderId, pid, qty, product.price);
      db.prepare('UPDATE products SET quantity = quantity - ? WHERE id = ?').run(qty, pid);
      db.prepare('INSERT INTO stock_movements (product_id, type, quantity) VALUES (?, ?, ?)')
        .run(pid, 'OUT', qty);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return res.status(400).json({ error: e.message });
  }

  res.status(201).json(getOrder(orderId));
});

// Changer le statut d'une commande
const ALLOWED = {
  pending: ['paid', 'cancelled'],
  paid: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

app.patch('/api/orders/:id/status', (req, res) => {
  const order = getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });

  const { status } = req.body;
  if (!ALLOWED[order.status].includes(status)) {
    return res.status(400).json({
      error: `Passage impossible de '${order.status}' à '${status}'`,
    });
  }

  try {
    db.exec('BEGIN');
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, order.id);
    // Commande annulée : on remet les produits en stock
    if (status === 'cancelled') {
      for (const it of order.items) {
        db.prepare('UPDATE products SET quantity = quantity + ? WHERE id = ?').run(it.quantity, it.product_id);
        db.prepare('INSERT INTO stock_movements (product_id, type, quantity) VALUES (?, ?, ?)')
          .run(it.product_id, 'IN', it.quantity);
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: e.message });
  }

  res.json(getOrder(order.id));
});
app.get(/^(?!\/api(?:\/|$)|\/healthz$).*/, (req, res) => res.sendFile(path.join(frontendDist, 'index.html')));
app.listen(PORT, '0.0.0.0', () => console.log(`API ministock en marche sur le port ${PORT}`));