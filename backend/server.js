require('dotenv').config({
  path: require('path').resolve(__dirname, '.env')
});

const express = require('express');
const path = require('path');
const cors = require('cors');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');

const { pool, initDb } = require('./db');
const MySQLSessionStore = require('./mysql-session-store');

const app = express();
app.disable('x-powered-by');
const PORT = Number(process.env.PORT || 3000);
const frontendDist = path.join(__dirname, '..', 'frontend', 'dist');

if (!process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET est requis dans le fichier .env');
}

if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true
}));

app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const loginAttempts = new Map();

const loginAttemptKey = (req, email) =>
  `${req.ip || 'unknown'}:${email}`;

const isLoginBlocked = (key) => {
  const attempts = loginAttempts.get(key);
  if (!attempts) return false;

  if (Date.now() >= attempts.resetAt) {
    loginAttempts.delete(key);
    return false;
  }

  return attempts.count >= 10;
};

const registerLoginAttempt = (key, success = false) => {
  if (success) {
    loginAttempts.delete(key);
    return;
  }

  const existing = loginAttempts.get(key);
  if (!existing || Date.now() >= existing.resetAt) {
    loginAttempts.set(key, {
      count: 1,
      resetAt: Date.now() + 15 * 60 * 1000,
    });
    return;
  }

  existing.count += 1;
};

// ==========================================
// SESSIONS MYSQL
// ==========================================

app.use(session({
  name: 'ministock.sid',
  secret: process.env.SESSION_SECRET,
  store: new MySQLSessionStore(pool),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000
  }
}));

// ==========================================
// OUTILS MYSQL
// ==========================================

const rows = async (sql, params = []) =>
  (await pool.query(sql, params))[0];

const one = async (sql, params = []) =>
  (await rows(sql, params))[0] || null;

const getUserById = async (id) =>
  one(
    `SELECT
      u.id,
      u.name,
      u.email,
      u.merchant_id,
      u.role,
      u.status,
      u.email_verified_at,
      m.name AS merchant_name
     FROM users u
     JOIN merchants m ON m.id = u.merchant_id
     WHERE u.id = ?
     LIMIT 1`,
    [id]
  );

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  merchant_id: user.merchant_id,
  merchant_name: user.merchant_name,
  role: user.role,
  status: user.status
});

const destroySession = (req) =>
  new Promise((resolve, reject) => {
    req.session.destroy((error) => {
      if (error) reject(error);
      else resolve();
    });

const verificationTokenHash = (token) =>
    crypto.createHash('sha256').update(String(token)).digest('hex');

const sendVerificationEmail = async (email, name, token) => {
    if (
      !process.env.BREVO_API_KEY ||
      !process.env.BREVO_SENDER_EMAIL
    ) {
      console.warn(
        `Vérification e-mail non envoyée pour ${email} : configuration Brevo absente`
      );
      return false;
    }

    const verificationUrl =
      `${process.env.FRONTEND_URL || 'http://localhost:5173'}/?verify=${encodeURIComponent(token)}`;

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': process.env.BREVO_API_KEY,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: {
          email: process.env.BREVO_SENDER_EMAIL,
          name: process.env.BREVO_SENDER_NAME || 'MiniStock',
        },
        to: [{ email, name }],
        subject: 'Vérifie ton adresse e-mail MiniStock',
        htmlContent: `
          <p>Bonjour ${String(name).replace(/[<>]/g, '')},</p>
          <p>Confirme votre adresse e-mail pour finaliser votre inscription à MiniStock.</p>
          <p><a href="${verificationUrl}">Vérifier mon adresse e-mail</a></p>
          <p>Ce lien expire dans 24 heures.</p>
        `,
      }),
    });

    if (!response.ok) {
      const details = await response.text();
      console.error('Erreur envoi Brevo:', details.slice(0, 500));
      return false;
    }

    return true;
};
  });

// ==========================================
// SANTÉ
// ==========================================

app.get('/healthz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

// ==========================================
// AUTHENTIFICATION PUBLIQUE
// ==========================================

app.get('/api/auth/me', async (req, res) => {
  try {
    if (!req.session.user?.id) {
      return res.status(401).json({
        authenticated: false,
        error: 'Non connecté'
      });
    }

    const user = await getUserById(req.session.user.id);

    if (!user || user.status !== 'approved') {
      await destroySession(req);

      return res.status(401).json({
        authenticated: false,
        error: 'Ce compte n’est plus autorisé à accéder à MiniStock'
      });
    }

    req.session.user = publicUser(user);

    res.json({
      authenticated: true,
      user: req.session.user
    });
  } catch (error) {
    console.error('Erreur vérification session:', error.message);
    res.status(500).json({
      error: 'Impossible de vérifier la session'
    });
  }
});

// ==========================================
// INSCRIPTION PUBLIQUE
// ==========================================

app.post('/api/auth/register', async (req, res) => {
  let connection;
  let transactionStarted = false;

  try {
    const name = String(req.body.name || '').trim();
    const merchantName = String(req.body.merchant_name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const passwordConfirmation = String(req.body.password_confirmation || '');

    if (!name || !merchantName || !email || !password) {
      return res.status(400).json({
        error: 'Tous les champs sont obligatoires'
      });
    }

    if (name.length > 255 || merchantName.length > 255) {
      return res.status(400).json({
        error: 'Le nom est trop long'
      });
    }

    if (
      email.length > 255 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return res.status(400).json({
        error: 'Adresse e-mail invalide'
      });
    }

    if (password.length < 12) {
      return res.status(400).json({
        error: 'Le mot de passe doit contenir au moins 12 caractères'
      });
    }

    if (password !== passwordConfirmation) {
      return res.status(400).json({
        error: 'Les deux mots de passe ne correspondent pas'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [existing] = await connection.query(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email]
    );

    if (existing.length) {
      await connection.rollback();
      transactionStarted = false;

      return res.status(409).json({
        error: 'Cette adresse e-mail est déjà utilisée'
      });
    }

    const [merchantResult] = await connection.query(
      'INSERT INTO merchants (name) VALUES (?)',
      [merchantName]
    );

    const merchantId = merchantResult.insertId;

    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationTokenHashValue =
      verificationTokenHash(verificationToken);
    const verificationExpires = new Date(
      Date.now() + 24 * 60 * 60 * 1000
    );

    await connection.query(
      `INSERT INTO users
        (merchant_id, name, email, password_hash, role, status,
         verification_token_hash, verification_expires_at)
       VALUES (?, ?, ?, ?, 'merchant', 'pending', ?, ?)`,
      [
        merchantId,
        name,
        email,
        passwordHash,
        verificationTokenHashValue,
        verificationExpires,
      ]
    );

    await connection.commit();
    transactionStarted = false;

    const emailSent = await sendVerificationEmail(
      email,
      name,
      verificationToken
    );

    res.status(201).json({
      success: true,
      message: emailSent
        ? 'Compte créé. Vérifiez votre adresse e-mail puis attendez l’approbation de l’administrateur.'
        : 'Compte créé. Vérifiez votre adresse e-mail dès que le lien vous est envoyé.'
    });
  } catch (error) {
    if (transactionStarted && connection) {
      await connection.rollback();
    }

    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        error: 'Cette adresse e-mail est déjà utilisée'
      });
    }

    console.error('Erreur inscription:', error.message);

    res.status(500).json({
      error: 'Erreur lors de la création de la demande'
    });
  } finally {
    if (connection) connection.release();
  }
});

// ==========================================
// CONNEXION
// ==========================================

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();

    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({
        error: 'Adresse e-mail et mot de passe obligatoires'
      });
    }

    const attemptKey = loginAttemptKey(req, email);
    if (isLoginBlocked(attemptKey)) {
      return res.status(429).json({
        error: 'Trop de tentatives. Réessayez dans 15 minutes.'
      });
    }

    const user = await one(
      `SELECT
        u.id,
        u.name,
        u.email,
        u.password_hash,
        u.merchant_id,
        u.role,
        u.status,
        u.email_verified_at,
        m.name AS merchant_name
       FROM users u
       JOIN merchants m ON m.id = u.merchant_id
       WHERE u.email = ?
       LIMIT 1`,
      [email]
    );

    if (!user) {
      registerLoginAttempt(attemptKey);
      return res.status(401).json({
        error: 'Identifiants incorrects'
      });
    }

    const validPassword = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!validPassword) {
      registerLoginAttempt(attemptKey);
      return res.status(401).json({
        error: 'Identifiants incorrects'
      });
    }

    if (user.status === 'pending') {
      registerLoginAttempt(attemptKey);
      return res.status(403).json({
        error: 'Votre demande est en attente de validation par l’administrateur.'
      });
    }

    if (user.role === 'merchant' && !user.email_verified_at) {
      registerLoginAttempt(attemptKey);
      return res.status(403).json({
        error: 'Veuillez vérifier votre adresse e-mail avant de vous connecter.'
      });
    }

    if (user.status === 'rejected') {
      registerLoginAttempt(attemptKey);
      return res.status(403).json({
        error: 'Votre demande de création de compte a été refusée.'
      });
    }

    if (user.status !== 'approved') {
      registerLoginAttempt(attemptKey);
      return res.status(403).json({
        error: 'Votre compte n’est pas autorisé à accéder à MiniStock.'
      });
    }

    await new Promise((resolve, reject) => {
      req.session.regenerate((error) => {
        if (error) reject(error);
        else resolve();
      });
    });

    registerLoginAttempt(attemptKey, true);

    req.session.user = publicUser(user);

    await new Promise((resolve, reject) => {
      req.session.save((error) => {
        if (error) reject(error);
        else resolve();
      });
    });

    res.json({
      success: true,
      user: req.session.user
    });
  } catch (error) {
    console.error('Erreur connexion:', error.message);

    res.status(500).json({
      error: 'Erreur lors de la connexion'
    });
  }
});

// ==========================================
// VÉRIFICATION DE L'ADRESSE E-MAIL
// ==========================================

app.post('/api/auth/verify-email', async (req, res) => {
  const token = String(req.body.token || '').trim();

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return res.status(400).json({
      error: 'Lien de vérification invalide.'
    });
  }

  try {
    const tokenHash = verificationTokenHash(token);
    const user = await one(
      `SELECT id, name, email, role, status,
              verification_expires_at
       FROM users
       WHERE verification_token_hash = ?
       LIMIT 1`,
      [tokenHash]
    );

    if (!user) {
      return res.status(400).json({
        error: 'Lien de vérification invalide ou déjà utilisé.'
      });
    }

    if (
      !user.verification_expires_at ||
      new Date(user.verification_expires_at).getTime() < Date.now()
    ) {
      return res.status(410).json({
        error: 'Lien de vérification expiré. Demandez un nouveau lien.'
      });
    }

    await pool.query(
      `UPDATE users
       SET email_verified_at = CURRENT_TIMESTAMP,
           verification_token_hash = NULL,
           verification_expires_at = NULL
       WHERE id = ?`,
      [user.id]
    );

    res.json({
      success: true,
      message: 'Adresse e-mail vérifiée. Votre compte attend désormais l’approbation de l’administrateur.'
    });
  } catch (error) {
    logUnexpectedError('Erreur vérification e-mail', error);
    res.status(500).json({
      error: 'Impossible de vérifier l’adresse e-mail.'
    });
  }
});

app.post('/api/auth/resend-verification', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();

  if (!email) {
    return res.status(400).json({
      error: 'Adresse e-mail obligatoire.'
    });
  }

  try {
    const user = await one(
      `SELECT id, name, email, role, status, email_verified_at
       FROM users
       WHERE email = ?
       LIMIT 1`,
      [email]
    );

    if (
      !user ||
      user.role !== 'merchant' ||
      user.status === 'approved' ||
      user.email_verified_at
    ) {
      return res.status(400).json({
        error: 'Impossible de renvoyer le lien pour ce compte.'
      });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = verificationTokenHash(token);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await pool.query(
      `UPDATE users
       SET verification_token_hash = ?,
           verification_expires_at = ?
       WHERE id = ?`,
      [tokenHash, expiresAt, user.id]
    );

    await sendVerificationEmail(user.email, user.name, token);

    res.json({
      success: true,
      message: 'Si Brevo est configuré, un nouveau lien vient d’être envoyé.'
    });
  } catch (error) {
    logUnexpectedError('Erreur renvoi lien vérification', error);
    res.status(500).json({
      error: 'Impossible de renvoyer le lien de vérification.'
    });
  }
});

// ==========================================
// DÉCONNEXION
// ==========================================

app.post('/api/auth/logout', async (req, res) => {
  try {
    await destroySession(req);

    res.clearCookie('ministock.sid', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax'
    });

    res.json({
      success: true,
      message: 'Déconnexion réussie'
    });
  } catch (error) {
    console.error('Erreur déconnexion:', error.message);

    res.status(500).json({
      error: 'Erreur lors de la déconnexion'
    });
  }
});

// ==========================================
// PROTECTION DES ROUTES
// ==========================================

async function requireAuth(req, res, next) {
  try {
    if (!req.session.user?.id) {
      return res.status(401).json({
        error: 'Authentification requise'
      });
    }

    // Le statut et le rôle sont relus en base
    // à chaque requête protégée.
    const user = await getUserById(req.session.user.id);

    if (!user || user.status !== 'approved') {
      await destroySession(req);

      return res.status(401).json({
        error: 'Compte non autorisé'
      });
    }

    req.user = publicUser(user);
    req.session.user = req.user;

    next();
  } catch (error) {
    console.error('Erreur authentification:', error.message);

    res.status(500).json({
      error: 'Erreur de vérification du compte'
    });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({
      error: 'Accès réservé à l’administrateur'
    });
  }

  next();
}

// Les routes métier et administrateur
// sont protégées à partir de ce point.
app.use('/api', requireAuth);

// ==========================================
// ADMINISTRATION : NOTIFICATIONS
// ==========================================

app.get(
  '/api/admin/notifications',
  requireAdmin,
  async (req, res) => {
    try {
      const count = await one(
        `SELECT COUNT(*) AS pending_count
         FROM users
         WHERE role = 'merchant'
           AND status = 'pending'`
      );

      const recent = await rows(
        `SELECT
          u.id,
          u.name,
          u.email,
          u.created_at,
          m.name AS merchant_name
         FROM users u
         JOIN merchants m ON m.id = u.merchant_id
         WHERE u.role = 'merchant'
           AND u.status = 'pending'
         ORDER BY u.created_at DESC
         LIMIT 10`
      );

      res.json({
        pending_count: Number(count.pending_count),
        recent
      });
    } catch (error) {
      console.error('Erreur notifications:', error.message);

      res.status(500).json({
        error: 'Impossible de charger les notifications'
      });
    }
  }
);

// ==========================================
// ADMINISTRATION : INSCRIPTIONS
// ==========================================

app.get(
  '/api/admin/registrations',
  requireAdmin,
  async (req, res) => {
    try {
      const status = String(req.query.status || 'all');

      const allowedStatuses = [
        'all',
        'pending',
        'approved',
        'rejected'
      ];

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          error: 'Filtre de statut invalide'
        });
      }

      let sql = `
        SELECT
          u.id,
          u.name,
          u.email,
          u.role,
          u.status,
          u.created_at,
          u.merchant_id,
          m.name AS merchant_name
        FROM users u
        JOIN merchants m ON m.id = u.merchant_id
        WHERE u.role = 'merchant'
      `;

      const params = [];

      if (status !== 'all') {
        sql += ' AND u.status = ?';
        params.push(status);
      }

      sql += ' ORDER BY u.created_at DESC';

      const registrations = await rows(sql, params);

      res.json({
        registrations
      });
    } catch (error) {
      console.error('Erreur inscriptions:', error.message);

      res.status(500).json({
        error: 'Impossible de charger les inscriptions'
      });
    }
  }
);

// ==========================================
// ADMINISTRATION : APPROUVER / REJETER
// ==========================================

app.patch(
  '/api/admin/registrations/:id',
  requireAdmin,
  async (req, res) => {
    const id = Number(req.params.id);
    const status = String(req.body.status || '');

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        error: 'Identifiant invalide'
      });
    }

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({
        error: 'Le statut doit être approved ou rejected'
      });
    }

    try {
      if (status === 'approved') {
        const [registration] = await pool.query(
          `SELECT email_verified_at
           FROM users
           WHERE id = ?
             AND role = 'merchant'
             AND status = 'pending'
           LIMIT 1`,
          [id]
        );

        if (
          !registration.length ||
          !registration[0].email_verified_at
        ) {
          return res.status(409).json({
            error: "Impossible d’approuver : l’adresse e-mail n’est pas vérifiée."
          });
        }
      }

      const [result] = await pool.query(
        `UPDATE users
         SET status = ?
         WHERE id = ?
           AND role = 'merchant'
           AND status = 'pending'`,
        [status, id]
      );

      if (!result.affectedRows) {
        return res.status(404).json({
          error: 'Demande introuvable ou déjà traitée'
        });
      }

      const updated = await one(
        `SELECT
          u.id,
          u.name,
          u.email,
          u.role,
          u.status,
          u.created_at,
          u.merchant_id,
          m.name AS merchant_name
         FROM users u
         JOIN merchants m ON m.id = u.merchant_id
         WHERE u.id = ?`,
        [id]
      );

      res.json({
        success: true,
        message: status === 'approved'
          ? 'Compte approuvé avec succès'
          : 'Demande rejetée',
        registration: updated
      });
    } catch (error) {
      console.error('Erreur traitement inscription:', error.message);

      res.status(500).json({
        error: 'Impossible de traiter cette demande'
      });
    }
  }
);

// ==========================================
// OUTILS MÉTIER
// ==========================================

const getProduct = (id, merchantId) =>
  one(
    `SELECT *
     FROM products
     WHERE id = ?
       AND merchant_id = ?
       AND deleted_at IS NULL`,
    [id, merchantId]
  );

const getOrder = async (id, merchantId) => {
  const order = await one(
    `SELECT *
     FROM orders
     WHERE id = ?
       AND merchant_id = ?`,
    [id, merchantId]
  );

  if (!order) return null;

  order.items = await rows(
    `SELECT
      oi.*,
      p.name AS product_name
     FROM order_items oi
     JOIN products p
       ON p.id = oi.product_id
      AND p.merchant_id = oi.merchant_id
     WHERE oi.order_id = ?
       AND oi.merchant_id = ?`,
    [id, merchantId]
  );

  order.total = order.items.reduce(
    (sum, item) =>
      sum + Number(item.quantity) * Number(item.unit_price),
    0
  );

  order.payments = await rows(
    `SELECT id, amount, payment_method, note, created_at
     FROM order_payments
     WHERE order_id = ?
       AND merchant_id = ?
     ORDER BY created_at DESC, id DESC`,
    [id, merchantId]
  );
  order.amount_paid = order.payments.reduce(
    (sum, payment) => sum + Number(payment.amount),
    0
  );
  order.remaining = Math.max(
    0,
    Number(order.total) - Number(order.amount_paid)
  );

  return order;
};

const isPositiveInteger = (value) =>
  Number.isInteger(Number(value)) && Number(value) > 0;

const logUnexpectedError = (context, error) =>
  console.error(`${context}:`, error.message);

// ==========================================
// PRODUITS ACTIFS
// ==========================================

app.get('/api/products', async (req, res) => {
  try {
    const { search = '', category = '' } = req.query;
    const merchantId = req.user.merchant_id;

    const params = [merchantId];
    const where = [
      'merchant_id = ?',
      'deleted_at IS NULL'
    ];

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
        `SELECT *
         FROM products
         WHERE ${where.join(' AND ')}
         ORDER BY name`,
        params
      )
    );
  } catch (error) {
    logUnexpectedError('Erreur chargement produits', error);
    res.status(500).json({ error: 'Impossible de charger les produits' });
  }
});

// ==========================================
// CATÉGORIES
// ==========================================

app.get('/api/products/categories', async (req, res) => {
  try {
    const categories = await rows(
      `SELECT DISTINCT category
       FROM products
       WHERE merchant_id = ?
         AND deleted_at IS NULL
         AND category <> ''
       ORDER BY category`,
      [req.user.merchant_id]
    );

    res.json(categories.map((row) => row.category));
  } catch (error) {
    logUnexpectedError('Erreur chargement catégories', error);
    res.status(500).json({ error: 'Impossible de charger les catégories' });
  }
});

// ==========================================
// CORBEILLE
// ==========================================

app.get('/api/products/trash', async (req, res) => {
  try {
    res.json(
      await rows(
        `SELECT *
         FROM products
         WHERE merchant_id = ?
           AND deleted_at IS NOT NULL
         ORDER BY deleted_at DESC`,
        [req.user.merchant_id]
      )
    );
  } catch (error) {
    logUnexpectedError('Erreur chargement corbeille', error);
    res.status(500).json({ error: 'Impossible de charger la corbeille' });
  }
});

// RESTAURATION
app.post('/api/products/:id/restore', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide' });
  }

  try {
    const [result] = await pool.query(
      `UPDATE products
       SET deleted_at = NULL
       WHERE id = ?
         AND merchant_id = ?
         AND deleted_at IS NOT NULL`,
      [req.params.id, req.user.merchant_id]
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        error: 'Produit introuvable dans la corbeille'
      });
    }

    const product = await getProduct(
      req.params.id,
      req.user.merchant_id
    );

    res.json(product);
  } catch (error) {
    logUnexpectedError('Erreur restauration produit', error);
    res.status(500).json({ error: 'Impossible de restaurer le produit' });
  }
});

// ==========================================
// SUPPRESSION DÉFINITIVE
// ==========================================

app.delete('/api/products/:id/permanent', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide' });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [products] = await connection.query(
      `SELECT *
       FROM products
       WHERE id = ?
         AND merchant_id = ?
         AND deleted_at IS NOT NULL
       FOR UPDATE`,
      [req.params.id, req.user.merchant_id]
    );

    if (!products.length) {
      await connection.rollback();

      return res.status(404).json({
        error: 'Produit introuvable dans la corbeille'
      });
    }

    const [sales] = await connection.query(
      `SELECT COUNT(*) AS total
       FROM order_items
       WHERE product_id = ?
         AND merchant_id = ?`,
      [req.params.id, req.user.merchant_id]
    );

    const [movements] = await connection.query(
      `SELECT COUNT(*) AS total
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       WHERE m.product_id = ?
         AND p.merchant_id = ?`,
      [req.params.id, req.user.merchant_id]
    );

    if (
      Number(sales[0].total) > 0 ||
      Number(movements[0].total) > 0
    ) {
      await connection.rollback();

      return res.status(409).json({
        error: 'Suppression refusée : ce produit possède un historique de ventes ou de mouvements de stock.'
      });
    }

    await connection.query(
      `DELETE FROM products
       WHERE id = ?
         AND merchant_id = ?
         AND deleted_at IS NOT NULL`,
      [req.params.id, req.user.merchant_id]
    );

    await connection.commit();

    res.json({
      success: true,
      message: 'Produit supprimé définitivement'
    });
  } catch (error) {
    await connection.rollback();
    logUnexpectedError('Erreur suppression définitive', error);
    res.status(500).json({ error: 'Impossible de supprimer définitivement le produit' });
  } finally {
    connection.release();
  }
});

// ==========================================
// TABLEAU DE BORD ET COMPTABILITÉ
// ==========================================

app.get('/api/dashboard', async (req, res) => {
  try {
    const merchantId = req.user.merchant_id;

    const summary = await one(
      `SELECT
        COUNT(*) AS total_products,
        COALESCE(SUM(quantity * price), 0) AS stock_value,
        COALESCE(SUM(
          CASE
            WHEN quantity <= min_stock AND quantity > 0
            THEN 1 ELSE 0
          END
        ), 0) AS low_stock,
        COALESCE(SUM(
          CASE WHEN quantity = 0 THEN 1 ELSE 0 END
        ), 0) AS out_of_stock
       FROM products
       WHERE merchant_id = ?
         AND deleted_at IS NULL`,
      [merchantId]
    );

    const sales = await one(
      `SELECT
        COUNT(DISTINCT CASE
          WHEN o.status IN ('paid', 'delivered')
          THEN o.id
        END) AS sales_count,

        COALESCE(SUM(CASE
          WHEN o.status IN ('paid', 'delivered')
          THEN oi.quantity * oi.unit_price
          ELSE 0
        END), 0) AS revenue,

        COUNT(DISTINCT CASE
          WHEN o.status = 'pending'
          THEN o.id
        END) AS pending_orders,

        COALESCE(SUM(CASE
          WHEN o.status = 'pending'
          THEN oi.quantity * oi.unit_price
          ELSE 0
        END), 0) AS pending_amount,

        COUNT(DISTINCT CASE
          WHEN o.status = 'cancelled'
          THEN o.id
        END) AS cancelled_orders,

        COALESCE(SUM(CASE
          WHEN o.status = 'cancelled'
          THEN oi.quantity * oi.unit_price
          ELSE 0
        END), 0) AS cancelled_amount

       FROM orders o
       LEFT JOIN order_items oi
         ON oi.order_id = o.id
        AND oi.merchant_id = o.merchant_id
       WHERE o.merchant_id = ?`,
      [merchantId]
    );

    const salesByDay = await rows(
      `SELECT
        DATE_FORMAT(o.created_at, '%Y-%m-%d') AS day,
        COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue,
        COUNT(DISTINCT o.id) AS sales
       FROM orders o
       JOIN order_items oi
         ON oi.order_id = o.id
        AND oi.merchant_id = o.merchant_id
       WHERE o.merchant_id = ?
         AND o.status IN ('paid', 'delivered')
         AND o.created_at >= NOW() - INTERVAL 6 DAY
       GROUP BY day
       ORDER BY day`,
      [merchantId]
    );

    const topProducts = await rows(
      `SELECT
        p.name,
        SUM(oi.quantity) AS quantity
       FROM order_items oi
       JOIN products p
         ON p.id = oi.product_id
        AND p.merchant_id = oi.merchant_id
       JOIN orders o
         ON o.id = oi.order_id
        AND o.merchant_id = oi.merchant_id
       WHERE oi.merchant_id = ?
         AND o.status IN ('paid', 'delivered')
       GROUP BY oi.product_id, p.name
       ORDER BY quantity DESC
       LIMIT 5`,
      [merchantId]
    );

    res.json({
      ...summary,
      ...sales,
      sales_by_day: salesByDay,
      top_products: topProducts
    });
  } catch (error) {
    logUnexpectedError('Erreur tableau de bord', error);
    res.status(500).json({ error: 'Impossible de charger le tableau de bord' });
  }
});

// ==========================================
// PRODUITS EN STOCK BAS
// ==========================================

app.get('/api/products/low-stock', async (req, res) => {
  try {
    res.json(
      await rows(
        `SELECT *
         FROM products
         WHERE merchant_id = ?
           AND deleted_at IS NULL
           AND quantity <= min_stock
         ORDER BY quantity`,
        [req.user.merchant_id]
      )
    );
  } catch (error) {
    logUnexpectedError('Erreur stock bas', error);
    res.status(500).json({ error: 'Impossible de charger les alertes de stock' });
  }
});

// ==========================================
// AJOUTER UN PRODUIT
// ==========================================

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

  if (String(name).trim().length > 255) {
    return res.status(400).json({
      error: 'Le nom est limité à 255 caractères'
    });
  }

  if (sku !== null && String(sku).trim().length > 120) {
    return res.status(400).json({
      error: 'La référence SKU est limitée à 120 caractères'
    });
  }

  if (
    [purchase_price, price, quantity, min_stock].some(
      (value) =>
        !Number.isFinite(Number(value)) ||
        Number(value) < 0
    )
  ) {
    return res.status(400).json({
      error: 'Les prix, la quantité et le seuil ne peuvent pas être négatifs'
    });
  }

  if (
    !Number.isInteger(Number(quantity)) ||
    !Number.isInteger(Number(min_stock))
  ) {
    return res.status(400).json({
      error: 'La quantité et le seuil doivent être des entiers'
    });
  }

  try {
    const [result] = await pool.query(
      `INSERT INTO products
        (merchant_id, name, sku, category, purchase_price,
         price, quantity, min_stock)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.merchant_id,
        String(name).trim(),
        sku || null,
        String(category).trim() || 'Général',
        Number(purchase_price),
        Number(price),
        Number(quantity),
        Number(min_stock)
      ]
    );

    res.status(201).json(
      await getProduct(result.insertId, req.user.merchant_id)
    );
  } catch (error) {
    const duplicate = String(error.message).includes('Duplicate');
    logUnexpectedError('Erreur ajout produit', error);
    res.status(duplicate ? 409 : 500).json({
      error: duplicate
        ? 'Cette référence SKU existe déjà pour cette boutique'
        : 'Impossible d’ajouter le produit'
    });
  }
});

// ==========================================
// MODIFIER UN PRODUIT
// ==========================================

app.put('/api/products/:id', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide' });
  }

  const merchantId = req.user.merchant_id;

  try {
    const product = await getProduct(
      req.params.id,
      merchantId
    );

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

    const cleanName = String(name).trim();
    const cleanCategory = String(category).trim() || 'Général';

    if (!cleanName || cleanName.length > 255) {
      return res.status(400).json({
        error: 'Le nom du produit est obligatoire et limité à 255 caractères'
      });
    }

    if (sku !== null && String(sku).trim().length > 120) {
      return res.status(400).json({
        error: 'La référence SKU est limitée à 120 caractères'
      });
    }

    if (
      [purchase_price, price, min_stock].some(
        (value) =>
          !Number.isFinite(Number(value)) ||
          Number(value) < 0
      )
    ) {
      return res.status(400).json({
        error: 'Les prix et le seuil ne peuvent pas être négatifs'
      });
    }

    if (!Number.isInteger(Number(min_stock))) {
      return res.status(400).json({
        error: 'Le seuil doit être un entier'
      });
    }

    await pool.query(
      `UPDATE products
       SET name = ?, sku = ?, category = ?,
           purchase_price = ?, price = ?, min_stock = ?
       WHERE id = ?
         AND merchant_id = ?
         AND deleted_at IS NULL`,
      [
        cleanName,
        sku ? String(sku).trim() : null,
        cleanCategory,
        Number(purchase_price),
        Number(price),
        Number(min_stock),
        product.id,
        merchantId
      ]
    );

    res.json(await getProduct(product.id, merchantId));
  } catch (error) {
    const duplicate = /duplicate/i.test(String(error.message));
    logUnexpectedError('Erreur modification produit', error);
    res.status(duplicate ? 409 : 500).json({
      error: duplicate
        ? 'Cette référence SKU existe déjà pour cette boutique'
        : 'Impossible de modifier le produit'
    });
  }
});

// ==========================================
// SUPPRESSION LOGIQUE
// ==========================================

app.delete('/api/products/:id', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide' });
  }

  try {
    const [result] = await pool.query(
      `UPDATE products
       SET deleted_at = CURRENT_TIMESTAMP
       WHERE id = ?
         AND merchant_id = ?
         AND deleted_at IS NULL`,
      [req.params.id, req.user.merchant_id]
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        error: 'Produit introuvable'
      });
    }

    res.status(204).end();
  } catch (error) {
    logUnexpectedError('Erreur suppression produit', error);
    res.status(500).json({ error: 'Impossible de déplacer le produit dans la corbeille' });
  }
});

// ==========================================
// MOUVEMENTS DE STOCK
// ==========================================

app.post('/api/products/:id/movements', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide' });
  }

  const merchantId = req.user.merchant_id;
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

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [found] = await connection.query(
      `SELECT *
       FROM products
       WHERE id = ?
         AND merchant_id = ?
         AND deleted_at IS NULL
       FOR UPDATE`,
      [req.params.id, merchantId]
    );

    const product = found[0];

    if (!product) {
      await connection.rollback();

      return res.status(404).json({
        error: 'Produit introuvable'
      });
    }

    if (type === 'OUT' && quantity > product.quantity) {
      await connection.rollback();

      return res.status(400).json({
        error: `Stock insuffisant (disponible : ${product.quantity})`
      });
    }

    await connection.query(
      `UPDATE products
       SET quantity = quantity + ?
       WHERE id = ?
         AND merchant_id = ?`,
      [
        type === 'IN' ? quantity : -quantity,
        product.id,
        merchantId
      ]
    );

    await connection.query(
      `INSERT INTO stock_movements
        (product_id, type, quantity)
       VALUES (?, ?, ?)`,
      [product.id, type, quantity]
    );

    await connection.commit();

    const updated = await getProduct(product.id, merchantId);

    res.status(201).json({
      product: updated,
      low_stock: updated.quantity <= updated.min_stock
    });
  } catch (error) {
    await connection.rollback();
    logUnexpectedError('Erreur mouvement de stock', error);
    res.status(500).json({ error: 'Impossible d’enregistrer le mouvement de stock' });
  } finally {
    connection.release();
  }
});

// ==========================================
// HISTORIQUE DES MOUVEMENTS
// ==========================================

app.get('/api/movements', async (req, res) => {
  try {
    res.json(
      await rows(
        `SELECT
          m.*,
          p.name AS product_name
         FROM stock_movements m
         JOIN products p ON p.id = m.product_id
         WHERE p.merchant_id = ?
         ORDER BY m.id DESC
         LIMIT 100`,
        [req.user.merchant_id]
      )
    );
  } catch (error) {
    logUnexpectedError('Erreur historique mouvements', error);
    res.status(500).json({ error: 'Impossible de charger l’historique des mouvements' });
  }
});

// ==========================================
// COMMANDES
// ==========================================

app.get('/api/orders', async (req, res) => {
  try {
    const ids = await rows(
      `SELECT id
       FROM orders
       WHERE merchant_id = ?
       ORDER BY id DESC`,
      [req.user.merchant_id]
    );

    res.json(
      await Promise.all(
        ids.map((order) =>
          getOrder(order.id, req.user.merchant_id)
        )
      )
    );
  } catch (error) {
    logUnexpectedError('Erreur chargement commandes', error);
    res.status(500).json({ error: 'Impossible de charger les commandes' });
  }
});

app.get('/api/orders/:id', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide' });
  }

  try {
    const order = await getOrder(
      req.params.id,
      req.user.merchant_id
    );

    if (!order) {
      return res.status(404).json({
        error: 'Commande introuvable'
      });
    }

    res.json(order);
  } catch (error) {
    logUnexpectedError('Erreur chargement commande', error);
    res.status(500).json({ error: 'Impossible de charger la commande' });
  }
});

// ==========================================
// CRÉER UNE COMMANDE
// ==========================================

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

  const allowedPaymentMethods = [
    'Espèces',
    'Carte bancaire',
    'Mobile Money',
    'Virement',
    'Autre',
    'Non précisé'
  ];
  if (!allowedPaymentMethods.includes(String(payment_method))) {
    return res.status(400).json({
      error: 'Mode de paiement invalide'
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
  const merchantId = req.user.merchant_id;

  try {
    await connection.beginTransaction();

    const [created] = await connection.query(
      `INSERT INTO orders
        (merchant_id, customer, payment_method)
       VALUES (?, ?, ?)`,
      [merchantId, String(customer).trim(), payment_method]
    );

    const orderId = created.insertId;

    for (const [productId, quantity] of wanted) {
      const [found] = await connection.query(
        `SELECT *
         FROM products
         WHERE id = ?
           AND merchant_id = ?
           AND deleted_at IS NULL
         FOR UPDATE`,
        [productId, merchantId]
      );

      const product = found[0];

      if (!product) {
        throw new Error(
          `Produit ${productId} introuvable ou supprimé`
        );
      }

      if (quantity > product.quantity) {
        throw new Error(
          `Stock insuffisant pour « ${product.name} » (disponible : ${product.quantity})`
        );
      }

      await connection.query(
        `INSERT INTO order_items
          (order_id, product_id, merchant_id, quantity, unit_price)
         VALUES (?, ?, ?, ?, ?)`,
        [
          orderId,
          productId,
          merchantId,
          quantity,
          product.price
        ]
      );

      await connection.query(
        `UPDATE products
         SET quantity = quantity - ?
         WHERE id = ?
           AND merchant_id = ?`,
        [quantity, productId, merchantId]
      );

      await connection.query(
        `INSERT INTO stock_movements
          (product_id, type, quantity)
         VALUES (?, 'OUT', ?)`,
        [productId, quantity]
      );
    }

    await connection.commit();

    res.status(201).json(
      await getOrder(orderId, merchantId)
    );
  } catch (error) {
    await connection.rollback();
    logUnexpectedError('Erreur création commande', error);
    if (error.code) {
      return res.status(500).json({
        error: 'Erreur interne lors de la création de la commande'
      });
    }
    res.status(400).json({
      error: error.message || 'Impossible de créer la commande'
    });
  } finally {
    connection.release();
  }
});

// ==========================================
// STATUTS DES COMMANDES
// ==========================================

app.post('/api/orders/:id/payments', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide' });
  }

  const amount = Number(req.body.amount);
  const amountText = String(req.body.amount ?? '').trim();
  const paymentMethod = String(req.body.payment_method || 'Non précisé');
  const note = req.body.note ? String(req.body.note).trim().slice(0, 255) : null;
  const allowedMethods = [
    'Espèces',
    'Carte bancaire',
    'Mobile Money',
    'Virement',
    'Autre',
    'Non précisé',
  ];

  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !/^\d+(?:\.\d{1,2})?$/.test(amountText)
  ) {
    return res.status(400).json({
      error: 'Le montant du versement doit être positif'
    });
  }

  if (!allowedMethods.includes(paymentMethod)) {
    return res.status(400).json({
      error: 'Mode de paiement invalide'
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [orders] = await connection.query(
      `SELECT *
       FROM orders
       WHERE id = ?
         AND merchant_id = ?
       FOR UPDATE`,
      [req.params.id, req.user.merchant_id]
    );
    const order = orders[0];

    if (!order) {
      await connection.rollback();
      return res.status(404).json({
        error: 'Commande introuvable'
      });
    }

    if (order.status === 'cancelled' || order.status === 'delivered') {
      await connection.rollback();
      return res.status(400).json({
        error: 'Impossible d’ajouter un versement à cette commande'
      });
    }

    const [items] = await connection.query(
      `SELECT quantity, unit_price
       FROM order_items
       WHERE order_id = ?
         AND merchant_id = ?`,
      [order.id, req.user.merchant_id]
    );
    const total = items.reduce(
      (sum, item) =>
        sum + Number(item.quantity) * Number(item.unit_price),
      0
    );

    const [paymentRows] = await connection.query(
      `SELECT COALESCE(SUM(amount), 0) AS amount_paid
       FROM order_payments
       WHERE order_id = ?
         AND merchant_id = ?`,
      [order.id, req.user.merchant_id]
    );
    const amountPaid = Number(paymentRows[0].amount_paid);
    const remaining = Math.max(0, total - amountPaid);

    if (amount > remaining) {
      await connection.rollback();
      return res.status(400).json({
        error: `Le versement dépasse le solde restant (${remaining.toLocaleString('fr-FR')} F)`
      });
    }

    await connection.query(
      `INSERT INTO order_payments
        (order_id, merchant_id, amount, payment_method, note)
       VALUES (?, ?, ?, ?, ?)`,
      [
        order.id,
        req.user.merchant_id,
        amount,
        paymentMethod,
        note,
      ]
    );

    const newRemaining = Math.max(0, remaining - amount);
    if (newRemaining === 0) {
      await connection.query(
        `UPDATE orders
         SET status = 'paid'
         WHERE id = ?
           AND merchant_id = ?`,
        [order.id, req.user.merchant_id]
      );
    }

    await connection.commit();
    res.status(201).json(
      await getOrder(order.id, req.user.merchant_id)
    );
  } catch (error) {
    await connection.rollback();
    logUnexpectedError('Erreur ajout paiement', error);
    res.status(500).json({
      error: 'Impossible d’enregistrer le versement'
    });
  } finally {
    connection.release();
  }
});

const ALLOWED = {
  pending: ['paid', 'cancelled'],
  paid: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: []
};

app.patch('/api/orders/:id/status', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide' });
  }

  const merchantId = req.user.merchant_id;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [orders] = await connection.query(
      `SELECT *
       FROM orders
       WHERE id = ?
         AND merchant_id = ?
       FOR UPDATE`,
      [req.params.id, merchantId]
    );

    const order = orders[0];

    if (!order) {
      await connection.rollback();

      return res.status(404).json({
        error: 'Commande introuvable'
      });
    }

    const { status } = req.body;

    if (!ALLOWED[order.status]?.includes(status)) {
      await connection.rollback();

      return res.status(400).json({
        error: `Passage impossible de '${order.status}' à '${status}'`
      });
    }

    const [items] = await connection.query(
      `SELECT *
       FROM order_items
       WHERE order_id = ?
         AND merchant_id = ?`,
      [order.id, merchantId]
    );

    if (status === 'paid') {
      const [paymentRows] = await connection.query(
        `SELECT COALESCE(SUM(amount), 0) AS amount_paid
         FROM order_payments
         WHERE order_id = ?
           AND merchant_id = ?`,
        [order.id, merchantId]
      );
      const total = items.reduce(
        (sum, item) =>
          sum + Number(item.quantity) * Number(item.unit_price),
        0
      );
      const remaining = Math.max(
        0,
        total - Number(paymentRows[0].amount_paid)
      );

      if (remaining > 0) {
        await connection.query(
          `INSERT INTO order_payments
            (order_id, merchant_id, amount, payment_method, note)
           VALUES (?, ?, ?, ?, 'Solde réglé')`,
          [
            order.id,
            merchantId,
            remaining,
            order.payment_method || 'Non précisé',
          ]
        );
      }
    }

    await connection.query(
      `UPDATE orders
       SET status = ?
       WHERE id = ?
         AND merchant_id = ?`,
      [status, order.id, merchantId]
    );

    if (status === 'cancelled') {
      for (const item of items) {
        await connection.query(
          `UPDATE products
           SET quantity = quantity + ?
           WHERE id = ?
             AND merchant_id = ?`,
          [item.quantity, item.product_id, merchantId]
        );

        await connection.query(
          `INSERT INTO stock_movements
            (product_id, type, quantity)
           VALUES (?, 'IN', ?)`,
          [item.product_id, item.quantity]
        );
      }
    }

    await connection.commit();

    res.json(await getOrder(order.id, merchantId));
  } catch (error) {
    await connection.rollback();
    logUnexpectedError('Erreur changement statut commande', error);
    res.status(500).json({ error: 'Impossible de changer le statut de la commande' });
  } finally {
    connection.release();
  }
});

// ==========================================
// FRONTEND
// ==========================================

app.use(express.static(frontendDist));

app.get(
  /^(?!\/api(?:\/|$)|\/healthz$).*/,
  (req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  }
);

// ==========================================
// DÉMARRAGE
// ==========================================

if (require.main === module) {
  initDb()
    .then(() => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(
          `API MiniStock MySQL sécurisée en marche sur le port ${PORT}`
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
}

module.exports = { app, initDb };