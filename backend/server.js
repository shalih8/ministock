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

app.use(express.json({ limit: '5mb' }));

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

const sendPasswordResetEmail = async (email, name, token) => {
  if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) {
    console.warn(
      `Réinitialisation mot de passe non envoyée pour ${email} : configuration Brevo absente`
    );
    return false;
  }

  const resetUrl =
    `${process.env.FRONTEND_URL || 'http://localhost:5173'}/?reset=${encodeURIComponent(token)}`;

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
      subject: 'Réinitialise ton mot de passe MiniStock',
      htmlContent: `
        <p>Bonjour ${String(name).replace(/[<>]/g, '')},</p>
        <p>Une demande de réinitialisation a été effectuée pour ton compte MiniStock.</p>
        <p><a href="${resetUrl}">Choisir un nouveau mot de passe</a></p>
        <p>Ce lien expire dans 1 heure.</p>
      `,
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    console.error('Erreur envoi réinitialisation Brevo:', details.slice(0, 500));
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
    await connection.query(
      `INSERT INTO cash_accounts (merchant_id, name, kind)
       VALUES (?, 'Caisse', 'cash')`,
      [merchantId]
    );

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

app.post('/api/auth/forgot-password', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();

  if (!email) {
    return res.status(400).json({ error: 'Adresse e-mail obligatoire.' });
  }

  try {
    const user = await one(
      'SELECT id, name, email FROM users WHERE email = ? LIMIT 1',
      [email]
    );

    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto
        .createHash('sha256')
        .update(token)
        .digest('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      await pool.query(
        `UPDATE users
         SET password_reset_token_hash = ?, password_reset_expires_at = ?
         WHERE id = ?`,
        [tokenHash, expiresAt, user.id]
      );

      await sendPasswordResetEmail(user.email, user.name, token);
    }

    res.json({
      success: true,
      message: 'Si ce compte existe, un lien de réinitialisation lui sera envoyé.'
    });
  } catch (error) {
    logUnexpectedError('Erreur demande réinitialisation mot de passe', error);
    res.status(500).json({
      error: 'Impossible de traiter la demande de réinitialisation.'
    });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  const token = String(req.body.token || '').trim();
  const password = String(req.body.password || '');
  const passwordConfirmation = String(req.body.password_confirmation || '');

  if (!token || !password || !passwordConfirmation) {
    return res.status(400).json({ error: 'Tous les champs sont obligatoires.' });
  }
  if (password.length < 12) {
    return res.status(400).json({
      error: 'Le mot de passe doit contenir au moins 12 caractères.'
    });
  }
  if (password !== passwordConfirmation) {
    return res.status(400).json({
      error: 'Les deux mots de passe ne correspondent pas.'
    });
  }

  try {
    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');
    const user = await one(
      `SELECT id
       FROM users
       WHERE password_reset_token_hash = ?
         AND password_reset_expires_at >= NOW()
       LIMIT 1`,
      [tokenHash]
    );

    if (!user) {
      return res.status(400).json({
        error: 'Lien invalide ou expiré.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await pool.query(
      `UPDATE users
       SET password_hash = ?, password_reset_token_hash = NULL,
           password_reset_expires_at = NULL
       WHERE id = ?`,
      [passwordHash, user.id]
    );

    res.json({
      success: true,
      message: 'Mot de passe réinitialisé avec succès.'
    });
  } catch (error) {
    logUnexpectedError('Erreur réinitialisation mot de passe', error);
    res.status(500).json({
      error: 'Impossible de réinitialiser le mot de passe.'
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

function requireOwner(req, res, next) {
  if (!['merchant', 'admin'].includes(req.user?.role)) {
    return res.status(403).json({
      error: 'Accès réservé au propriétaire de la boutique'
    });
  }
  next();
}

async function logEmployeeActivity({
  merchantId,
  employeeId,
  action,
  module,
  elementType = null,
  elementId = null,
  oldValue = null,
  newValue = null,
  reason = null,
}) {
  await pool.query(
    `INSERT INTO activity_logs
       (merchant_id, employee_id, action, module, element_type, element_id,
        old_value, new_value, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      merchantId,
      employeeId,
      action,
      module,
      elementType,
      elementId,
      oldValue,
      newValue,
      reason,
    ]
  );
}

// Les routes métier et administrateur
// sont protégées à partir de ce point.
app.use('/api', requireAuth);

// ==========================================
// GESTION DES EMPLOYÉS
// ==========================================

app.get('/api/employees/overview', requireOwner, async (req, res) => {
  try {
    const [totals] = await pool.query(
      `SELECT
         COUNT(*) AS total,
         SUM(status = 'approved') AS active,
         SUM(status IN ('pending','rejected')) AS inactive
       FROM users
       WHERE merchant_id = ?`,
      [req.user.merchant_id]
    );
    const roles = await rows(
      `SELECT COALESCE(employee_role, 'Vendeur') AS role,
              COUNT(*) AS count
       FROM users
       WHERE merchant_id = ?
       GROUP BY COALESCE(employee_role, 'Vendeur')
       ORDER BY count DESC`,
      [req.user.merchant_id]
    );
    const recent = await rows(
      `SELECT al.*, u.name AS employee_name
       FROM activity_logs al
       LEFT JOIN users u ON u.id = al.employee_id
       WHERE al.merchant_id = ?
       ORDER BY al.created_at DESC
       LIMIT 8`,
      [req.user.merchant_id]
    );
    res.json({
      total: Number(totals.total || 0),
      active: Number(totals.active || 0),
      inactive: Number(totals.inactive || 0),
      roles,
      recent,
    });
  } catch (error) {
    logUnexpectedError('Erreur tableau de bord employés', error);
    res.status(500).json({ error: 'Impossible de charger le personnel.' });
  }
});

app.get('/api/employees', requireOwner, async (req, res) => {
  try {
    const employees = await rows(
      `SELECT id, name, email, phone, job_title, employee_role,
              permissions, can_approve, status, created_at
       FROM users
       WHERE merchant_id = ?
       ORDER BY created_at DESC`,
      [req.user.merchant_id]
    );
    res.json({ employees });
  } catch (error) {
    logUnexpectedError('Erreur liste employés', error);
    res.status(500).json({ error: 'Impossible de charger les employés.' });
  }
});

app.post('/api/employees', requireOwner, async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').trim();
  const jobTitle = String(req.body.job_title || '').trim();
  const employeeRole = String(req.body.employee_role || 'Vendeur').trim();
  const password = String(req.body.password || '');
  const permissions = req.body.permissions || {};
  const canApprove = Boolean(req.body.can_approve);

  if (!name || !email || password.length < 12) {
    return res.status(400).json({
      error: 'Nom, e-mail et mot de passe de 12 caractères minimum obligatoires.',
    });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.query(
      `INSERT INTO users
         (merchant_id, name, email, phone, job_title, employee_role,
          permissions, can_approve, password_hash, role, status, email_verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'merchant', 'approved', NOW())`,
      [
        req.user.merchant_id,
        name,
        email,
        phone || null,
        jobTitle || null,
        employeeRole,
        JSON.stringify(permissions),
        canApprove,
        passwordHash,
      ]
    );
    await logEmployeeActivity({
      merchantId: req.user.merchant_id,
      employeeId: req.user.id,
      action: 'Employé créé',
      module: 'Employés',
      elementType: 'employee',
      elementId: String(result.insertId),
      newValue: name,
    });
    res.status(201).json({ success: true, id: result.insertId });
  } catch (error) {
    if (/duplicate.*email|duplicate entry/i.test(String(error.message))) {
      return res.status(409).json({ error: 'Cet e-mail est déjà utilisé.' });
    }
    logUnexpectedError('Erreur création employé', error);
    res.status(500).json({ error: 'Impossible de créer l’employé.' });
  }
});

app.patch('/api/employees/:id', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  if (id === req.user.id) {
    return res.status(403).json({ error: 'Vous ne pouvez pas modifier vos propres autorisations.' });
  }

  try {
    const employee = await one(
      'SELECT * FROM users WHERE id = ? AND merchant_id = ? LIMIT 1',
      [id, req.user.merchant_id]
    );
    if (!employee) return res.status(404).json({ error: 'Employé introuvable.' });

    const fields = [];
    const params = [];
    for (const [column, value] of [
      ['name', req.body.name],
      ['phone', req.body.phone],
      ['job_title', req.body.job_title],
      ['employee_role', req.body.employee_role],
    ]) {
      if (value !== undefined) {
        fields.push(`${column} = ?`);
        params.push(value);
      }
    }
    if (req.body.permissions !== undefined) {
      fields.push('permissions = ?');
      params.push(JSON.stringify(req.body.permissions));
    }
    if (req.body.can_approve !== undefined) {
      fields.push('can_approve = ?');
      params.push(Boolean(req.body.can_approve));
    }
    if (req.body.status !== undefined) {
      if (!['approved', 'pending', 'rejected'].includes(req.body.status)) {
        return res.status(400).json({ error: 'Statut invalide.' });
      }
      fields.push('status = ?');
      params.push(req.body.status);
    }
    if (!fields.length) return res.status(400).json({ error: 'Aucune modification.' });

    params.push(id, req.user.merchant_id);
    await pool.query(
      `UPDATE users SET ${fields.join(', ')}
       WHERE id = ? AND merchant_id = ?`,
      params
    );
    await logEmployeeActivity({
      merchantId: req.user.merchant_id,
      employeeId: req.user.id,
      action: 'Employé modifié',
      module: 'Employés',
      elementType: 'employee',
      elementId: String(id),
      oldValue: employee.name,
      newValue: req.body.name || employee.name,
    });
    res.json({ success: true });
  } catch (error) {
    logUnexpectedError('Erreur modification employé', error);
    res.status(500).json({ error: 'Impossible de modifier l’employé.' });
  }
});

app.post('/api/employees/:id/reset-password', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  const password = String(req.body.password || '');
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  if (password.length < 12) {
    return res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 12 caractères.' });
  }
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.query(
      `UPDATE users SET password_hash = ?, password_reset_token_hash = NULL,
                        password_reset_expires_at = NULL
       WHERE id = ? AND merchant_id = ?`,
      [passwordHash, id, req.user.merchant_id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Employé introuvable.' });
    await logEmployeeActivity({
      merchantId: req.user.merchant_id,
      employeeId: req.user.id,
      action: 'Accès réinitialisé',
      module: 'Employés',
      elementType: 'employee',
      elementId: String(id),
    });
    res.json({ success: true, message: 'Accès réinitialisé.' });
  } catch (error) {
    logUnexpectedError('Erreur réinitialisation employé', error);
    res.status(500).json({ error: 'Impossible de réinitialiser l’accès.' });
  }
});

app.get('/api/activity-logs', requireOwner, async (req, res) => {
  try {
    const moduleName = String(req.query.module || '').trim();
    const employeeId = Number(req.query.employee_id || 0);
    let sql = `SELECT al.*, u.name AS employee_name
               FROM activity_logs al
               LEFT JOIN users u ON u.id = al.employee_id
               WHERE al.merchant_id = ?`;
    const params = [req.user.merchant_id];
    if (moduleName) {
      sql += ' AND al.module = ?';
      params.push(moduleName);
    }
    if (employeeId > 0) {
      sql += ' AND al.employee_id = ?';
      params.push(employeeId);
    }
    sql += ' ORDER BY al.created_at DESC LIMIT 500';
    res.json({ activities: await rows(sql, params) });
  } catch (error) {
    logUnexpectedError('Erreur journal activités', error);
    res.status(500).json({ error: 'Impossible de charger le journal.' });
  }
});

app.get('/api/approval-requests', requireOwner, async (req, res) => {
  try {
    const status = String(req.query.status || 'all');
    let sql = `SELECT ar.*,
                      requester.name AS requester_name,
                      approver.name AS approver_name
               FROM approval_requests ar
               JOIN users requester ON requester.id = ar.requester_id
               LEFT JOIN users approver ON approver.id = ar.approver_id
               WHERE ar.merchant_id = ?`;
    const params = [req.user.merchant_id];
    if (['pending','approved','rejected','expired','cancelled'].includes(status)) {
      sql += ' AND ar.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY ar.created_at DESC';
    res.json({ requests: await rows(sql, params) });
  } catch (error) {
    logUnexpectedError('Erreur demandes validation', error);
    res.status(500).json({ error: 'Impossible de charger les demandes.' });
  }
});

app.post('/api/approval-requests', requireAuth, async (req, res) => {
  const operationType = String(req.body.operation_type || '').trim();
  const reason = String(req.body.reason || '').trim();
  if (!operationType || !reason) {
    return res.status(400).json({ error: 'Type d’opération et motif obligatoires.' });
  }
  try {
    const expiresAt = req.body.expires_at
      ? new Date(req.body.expires_at)
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const [result] = await pool.query(
      `INSERT INTO approval_requests
         (merchant_id, requester_id, operation_type, element_type, element_id,
          current_value, requested_value, amount, reason, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.merchant_id,
        req.user.id,
        operationType,
        req.body.element_type || null,
        req.body.element_id ? String(req.body.element_id) : null,
        req.body.current_value ? String(req.body.current_value) : null,
        req.body.requested_value ? String(req.body.requested_value) : null,
        Number(req.body.amount || 0) || null,
        reason,
        expiresAt,
      ]
    );
    await logEmployeeActivity({
      merchantId: req.user.merchant_id,
      employeeId: req.user.id,
      action: 'Demande de validation créée',
      module: 'Validations',
      elementType: 'approval_request',
      elementId: String(result.insertId),
      reason,
    });
    res.status(201).json({ success: true, id: result.insertId });
  } catch (error) {
    logUnexpectedError('Erreur création demande validation', error);
    res.status(500).json({ error: 'Impossible de créer la demande.' });
  }
});

app.patch('/api/approval-requests/:id', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  const decision = String(req.body.status || '').trim();
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  if (!['approved','rejected','cancelled'].includes(decision)) {
    return res.status(400).json({ error: 'Décision invalide.' });
  }
  try {
    const request = await one(
      'SELECT * FROM approval_requests WHERE id = ? AND merchant_id = ? LIMIT 1',
      [id, req.user.merchant_id]
    );
    if (!request) return res.status(404).json({ error: 'Demande introuvable.' });
    if (request.status !== 'pending') {
      return res.status(409).json({ error: 'Cette demande a déjà été traitée.' });
    }
    if (Number(request.requester_id) === req.user.id) {
      return res.status(403).json({ error: 'Vous ne pouvez pas approuver votre propre demande.' });
    }
    await pool.query(
      `UPDATE approval_requests
       SET status = ?, approver_id = ?, approver_comment = ?, decided_at = NOW(),
           executed_at = CASE WHEN ? = 'approved' THEN NOW() ELSE NULL END
       WHERE id = ? AND merchant_id = ? AND status = 'pending'`,
      [decision, req.user.id, req.body.comment || null, decision, id, req.user.merchant_id]
    );
    await logEmployeeActivity({
      merchantId: req.user.merchant_id,
      employeeId: req.user.id,
      action: decision === 'approved' ? 'Demande approuvée' : 'Demande refusée',
      module: 'Validations',
      elementType: 'approval_request',
      elementId: String(id),
      reason: req.body.comment || null,
    });
    res.json({ success: true });
  } catch (error) {
    logUnexpectedError('Erreur décision demande validation', error);
    res.status(500).json({ error: 'Impossible de traiter la demande.' });
  }
});

// ==========================================
// COMPTE : CHANGEMENT DU MOT DE PASSE
// ==========================================

app.post('/api/auth/change-password', async (req, res) => {
  const currentPassword = String(req.body.current_password || '');
  const password = String(req.body.password || '');
  const passwordConfirmation = String(req.body.password_confirmation || '');

  if (!currentPassword || !password || !passwordConfirmation) {
    return res.status(400).json({ error: 'Tous les champs sont obligatoires.' });
  }
  if (password.length < 12) {
    return res.status(400).json({
      error: 'Le mot de passe doit contenir au moins 12 caractères.'
    });
  }
  if (password !== passwordConfirmation) {
    return res.status(400).json({
      error: 'Les deux mots de passe ne correspondent pas.'
    });
  }

  try {
    const user = await one(
      'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
      [req.user.id]
    );
    if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
      return res.status(401).json({
        error: 'Mot de passe actuel incorrect.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await pool.query(
      `UPDATE users
       SET password_hash = ?, password_reset_token_hash = NULL,
           password_reset_expires_at = NULL
       WHERE id = ?`,
      [passwordHash, req.user.id]
    );

    res.json({
      success: true,
      message: 'Mot de passe modifié avec succès.'
    });
  } catch (error) {
    logUnexpectedError('Erreur changement mot de passe', error);
    res.status(500).json({
      error: 'Impossible de modifier le mot de passe.'
    });
  }
});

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
    `SELECT op.id, op.amount, op.payment_method, op.note, op.created_at,
            op.cash_account_id, ca.name AS cash_account_name, op.reversed_at
     FROM order_payments op
     LEFT JOIN cash_accounts ca
       ON ca.id = op.cash_account_id
      AND ca.merchant_id = op.merchant_id
     WHERE op.order_id = ?
       AND op.merchant_id = ?
     ORDER BY op.created_at DESC, op.id DESC`,
    [id, merchantId]
  );
  order.amount_paid = order.payments.reduce(
    (sum, payment) => sum + (payment.reversed_at ? 0 : Number(payment.amount)),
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

const MAX_CURRENCY_AMOUNT = 9999999999.99;

const isPositiveMoney = (value) =>
  Number.isFinite(Number(value)) &&
  Number(value) > 0 &&
  Number(value) <= MAX_CURRENCY_AMOUNT &&
  /^\d+(?:\.\d{1,2})?$/.test(String(value).trim());

const isNonNegativeMoney = (value) =>
  Number.isFinite(Number(value)) &&
  Number(value) >= 0 &&
  Number(value) <= MAX_CURRENCY_AMOUNT &&
  /^\d+(?:\.\d{1,2})?$/.test(String(value).trim());

const getCashAccountId = async (
  connection,
  merchantId,
  requestedId,
  useDefault = true
) => {
  let sql = `SELECT id
             FROM cash_accounts
             WHERE merchant_id = ?
               AND active = TRUE`;
  const params = [merchantId];

  if (requestedId !== undefined && requestedId !== null && requestedId !== '') {
    if (!isPositiveInteger(requestedId)) return null;
    sql += ' AND id = ?';
    params.push(Number(requestedId));
  } else if (!useDefault) {
    return null;
  } else {
    sql += " ORDER BY (name = 'Caisse') DESC, id ASC LIMIT 1";
  }

  const [accounts] = await connection.query(sql, params);
  return accounts[0]?.id || null;
};

const recordCashTransaction = async (
  connection,
  {
    merchantId,
    accountId,
    direction,
    category,
    amount,
    description = null,
    occurredAt = new Date().toISOString().slice(0, 19).replace('T', ' '),
    sourceType = null,
    sourceId = null,
    reversalOfId = null,
  }
) => {
  const [result] = await connection.query(
    `INSERT INTO cash_transactions
      (merchant_id, account_id, direction, category, amount, description,
       occurred_at, source_type, source_id, reversal_of_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      merchantId,
      accountId,
      direction,
      category,
      amount,
      description,
      occurredAt,
      sourceType,
      sourceId,
      reversalOfId,
    ]
  );
  return result.insertId;
};

const reverseCashTransaction = async (
  connection,
  merchantId,
  transactionId,
  description
) => {
  const [transactions] = await connection.query(
    `SELECT id, account_id, direction, amount
     FROM cash_transactions
     WHERE id = ? AND merchant_id = ?
     FOR UPDATE`,
    [transactionId, merchantId]
  );
  const transaction = transactions[0];
  if (!transaction) {
    const error = new Error('Mouvement de trésorerie introuvable.');
    error.status = 404;
    throw error;
  }

  const [reversals] = await connection.query(
    'SELECT id FROM cash_transactions WHERE reversal_of_id = ? LIMIT 1',
    [transaction.id]
  );
  if (reversals.length) {
    const error = new Error('Ce mouvement a déjà été annulé.');
    error.status = 409;
    throw error;
  }

  return recordCashTransaction(connection, {
    merchantId,
    accountId: transaction.account_id,
    direction: transaction.direction === 'IN' ? 'OUT' : 'IN',
    category: 'Annulation',
    amount: Number(transaction.amount),
    description: String(description || `Annulation du mouvement n°${transaction.id}`).slice(0, 255),
    sourceType: 'reversal',
    sourceId: transaction.id,
    reversalOfId: transaction.id,
  });
};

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

        COALESCE(SUM(CASE
          WHEN o.status IN ('paid', 'delivered')
          THEN oi.quantity * oi.unit_cost
          ELSE 0
        END), 0) AS cost_of_goods_sold,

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

    const operatingExpenses = await one(
      `SELECT COALESCE(SUM(amount), 0) AS expenses
       FROM expenses
       WHERE merchant_id = ?`,
      [merchantId]
    );
    const revenueValue = Number(sales.revenue || 0);
    const costOfGoodsSold = Number(sales.cost_of_goods_sold || 0);
    const expenseValue = Number(operatingExpenses.expenses || 0);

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
      expenses: expenseValue,
      profit: revenueValue - costOfGoodsSold - expenseValue,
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
    min_stock = 5,
    image_url = null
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

  const cleanImageUrl = typeof image_url === 'string'
    ? image_url.trim().slice(0, 500000)
    : null;
  if (cleanImageUrl && !/^data:image\/(?:png|jpeg|webp);base64,/i.test(cleanImageUrl)) {
    return res.status(400).json({ error: 'Format d’image invalide.' });
  }

  try {
    const [result] = await pool.query(
      `INSERT INTO products
        (merchant_id, name, sku, category, purchase_price,
         price, quantity, min_stock, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.merchant_id,
        String(name).trim(),
        sku || null,
        String(category).trim() || 'Général',
        Number(purchase_price),
        Number(price),
        Number(quantity),
        Number(min_stock),
        cleanImageUrl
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
      min_stock = product.min_stock,
      image_url = product.image_url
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

    const cleanImageUrl = typeof image_url === 'string'
      ? image_url.trim().slice(0, 500000)
      : null;
    if (cleanImageUrl && !/^data:image\/(?:png|jpeg|webp);base64,/i.test(cleanImageUrl)) {
      return res.status(400).json({ error: 'Format d’image invalide.' });
    }

    await pool.query(
      `UPDATE products
       SET name = ?, sku = ?, category = ?,
           purchase_price = ?, price = ?, min_stock = ?, image_url = ?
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
        cleanImageUrl,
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
    items,
    due_at,
    customer_phone,
  } = req.body;
  const dueAt = due_at ? String(due_at).trim() : null;
  const customerPhone = customer_phone ? String(customer_phone).trim() : null;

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
  if (dueAt && !/^\d{4}-\d{2}-\d{2}$/.test(dueAt)) {
    return res.status(400).json({ error: 'Date d’échéance invalide.' });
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
        (merchant_id, customer, payment_method, due_at, customer_phone)
       VALUES (?, ?, ?, ?, ?)`,
      [merchantId, String(customer).trim(), payment_method, dueAt, customerPhone]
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
          (order_id, product_id, merchant_id, quantity, unit_price, unit_cost)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          productId,
          merchantId,
          quantity,
          product.price,
          product.purchase_price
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
// TRÉSORERIE ET SYNTHÈSE FINANCIÈRE
// ==========================================

app.get('/api/cash/accounts', async (req, res) => {
  try {
    const accounts = await rows(
      `SELECT ca.id, ca.name, ca.kind, ca.opening_balance, ca.active,
              COALESCE(ca.opening_balance, 0)
              + COALESCE(SUM(CASE WHEN ct.direction = 'IN' AND ct.reversal_of_id IS NULL THEN ct.amount ELSE 0 END), 0)
              - COALESCE(SUM(CASE WHEN ct.direction = 'OUT' AND ct.reversal_of_id IS NULL THEN ct.amount ELSE 0 END), 0)
              AS balance
       FROM cash_accounts ca
       LEFT JOIN cash_transactions ct
         ON ct.account_id = ca.id
        AND ct.merchant_id = ca.merchant_id
       WHERE ca.merchant_id = ?
       GROUP BY ca.id
       ORDER BY ca.active DESC, ca.name ASC`,
      [req.user.merchant_id]
    );
    res.json(accounts);
  } catch (error) {
    logUnexpectedError('Erreur liste trésorerie', error);
    res.status(500).json({ error: 'Impossible de charger la trésorerie.' });
  }
});

app.get('/api/cash/transactions', async (req, res) => {
  try {
    const transactions = await rows(
      `SELECT ct.id, ct.direction, ct.category, ct.amount, ct.description,
              ct.occurred_at, ca.name AS account_name
       FROM cash_transactions ct
       JOIN cash_accounts ca
         ON ca.id = ct.account_id
        AND ca.merchant_id = ct.merchant_id
       WHERE ct.merchant_id = ?
       ORDER BY ct.occurred_at DESC, ct.id DESC
       LIMIT 300`,
      [req.user.merchant_id]
    );
    res.json(transactions);
  } catch (error) {
    logUnexpectedError('Erreur mouvements trésorerie', error);
    res.status(500).json({ error: 'Impossible de charger les mouvements.' });
  }
});

app.get('/api/financial/summary', async (req, res) => {
  try {
    const [receivableRows, debtRows, cashRows] = await Promise.all([
      rows(
        `SELECT COALESCE(SUM(g.remaining), 0) AS receivable
         FROM (
           SELECT GREATEST(
             COALESCE(SUM(oi.quantity * oi.unit_price), 0)
             - COALESCE((SELECT SUM(op.amount) FROM order_payments op
                         WHERE op.order_id = o.id
                           AND op.merchant_id = o.merchant_id
                           AND op.reversed_at IS NULL), 0),
             0
           ) AS remaining
           FROM orders o
           LEFT JOIN order_items oi
             ON oi.order_id = o.id
            AND oi.merchant_id = o.merchant_id
           WHERE o.merchant_id = ?
             AND o.status <> 'cancelled'
           GROUP BY o.id
         ) g`,
        [req.user.merchant_id]
      ),
      rows(
        `SELECT COALESCE(SUM(GREATEST(
                  s.total_amount - COALESCE(
                    (SELECT SUM(sp.amount) FROM supplier_payments sp
                     WHERE sp.supply_id = s.id
                       AND sp.merchant_id = s.merchant_id
                       AND sp.reversed_at IS NULL), 0), 0)), 0) AS debt
         FROM supplies s
         WHERE s.merchant_id = ?`,
        [req.user.merchant_id]
      ),
      rows(
        `SELECT COALESCE(SUM(ca.opening_balance), 0)
          + COALESCE(SUM((SELECT SUM(
              CASE WHEN ct.direction = 'IN' THEN ct.amount ELSE -ct.amount END)
              FROM cash_transactions ct
              WHERE ct.account_id = ca.id
                AND ct.merchant_id = ca.merchant_id
                AND ct.reversal_of_id IS NULL)), 0) AS cash_balance
         FROM cash_accounts ca
         WHERE ca.merchant_id = ? AND ca.active = TRUE`,
        [req.user.merchant_id]
      ),
    ]);
    res.json({
      receivable: Number(receivableRows[0]?.receivable || 0),
      debt: Number(debtRows[0]?.debt || 0),
      cash_balance: Number(cashRows[0]?.cash_balance || 0),
    });
  } catch (error) {
    logUnexpectedError('Erreur synthèse financière', error);
    res.status(500).json({ error: 'Impossible de charger la situation financière.' });
  }
});

// ==========================================
// FOURNISSEURS
// ==========================================

app.get('/api/suppliers', async (req, res) => {
  try {
    const suppliers = await rows(
      `SELECT id, name, phone, email, address, active, created_at
       FROM suppliers
       WHERE merchant_id = ? AND active = TRUE
       ORDER BY name ASC`,
      [req.user.merchant_id]
    );
    res.json(suppliers);
  } catch (error) {
    logUnexpectedError('Erreur liste fournisseurs', error);
    res.status(500).json({ error: 'Impossible de charger les fournisseurs.' });
  }
});

app.post('/api/suppliers', async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nom du fournisseur obligatoire.' });

  try {
    const [result] = await pool.query(
      `INSERT INTO suppliers (merchant_id, name, phone, email, address)
       VALUES (?, ?, ?, ?, ?)`,
      [
        req.user.merchant_id,
        name,
        String(req.body.phone || '').trim() || null,
        String(req.body.email || '').trim().toLowerCase() || null,
        String(req.body.address || '').trim() || null,
      ]
    );
    res.status(201).json({ id: result.insertId, name });
  } catch (error) {
    logUnexpectedError('Erreur création fournisseur', error);
    res.status(500).json({ error: 'Impossible de créer le fournisseur.' });
  }
});

app.put('/api/suppliers/:id', async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nom du fournisseur obligatoire.' });

  try {
    const [result] = await pool.query(
      `UPDATE suppliers
       SET name = ?, phone = ?, email = ?, address = ?
       WHERE id = ? AND merchant_id = ?`,
      [
        name,
        String(req.body.phone || '').trim() || null,
        String(req.body.email || '').trim().toLowerCase() || null,
        String(req.body.address || '').trim() || null,
        req.params.id,
        req.user.merchant_id,
      ]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Fournisseur introuvable.' });
    }
    res.json({ success: true });
  } catch (error) {
    logUnexpectedError('Erreur modification fournisseur', error);
    res.status(500).json({ error: 'Impossible de modifier le fournisseur.' });
  }
});

app.delete('/api/suppliers/:id', async (req, res) => {
  try {
    const [result] = await pool.query(
      'UPDATE suppliers SET active = FALSE WHERE id = ? AND merchant_id = ?',
      [req.params.id, req.user.merchant_id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Fournisseur introuvable.' });
    }
    res.json({ success: true });
  } catch (error) {
    logUnexpectedError('Erreur suppression fournisseur', error);
    res.status(500).json({ error: 'Impossible de supprimer le fournisseur.' });
  }
});

// ==========================================
// APPROVISIONNEMENTS
// ==========================================

app.get('/api/supplies', async (req, res) => {
  try {
    const supplies = await rows(
      `SELECT s.id, s.reference, s.total_amount, s.note, s.created_at, s.due_at,
              sp.name AS supplier_name,
              COALESCE((SELECT SUM(spay.amount)
                        FROM supplier_payments spay
                        WHERE spay.supply_id = s.id
                          AND spay.merchant_id = s.merchant_id
                          AND spay.reversed_at IS NULL), 0) AS amount_paid
       FROM supplies s
       LEFT JOIN suppliers sp ON sp.id = s.supplier_id
       WHERE s.merchant_id = ?
       ORDER BY s.created_at DESC`,
      [req.user.merchant_id]
    );
    res.json(supplies);
  } catch (error) {
    logUnexpectedError('Erreur liste approvisionnements', error);
    res.status(500).json({ error: 'Impossible de charger les approvisionnements.' });
  }
});

app.post('/api/supplies', async (req, res) => {
  const supplierId = req.body.supplier_id ? Number(req.body.supplier_id) : null;
  const reference = String(req.body.reference || '').trim();
  const note = String(req.body.note || '').trim();
  const dueAt = String(req.body.due_at || '').trim();
  const items = Array.isArray(req.body.items) ? req.body.items : [];

  if (supplierId !== null && !isPositiveInteger(supplierId)) {
    return res.status(400).json({ error: 'Fournisseur invalide.' });
  }
  if (dueAt && !/^\d{4}-\d{2}-\d{2}$/.test(dueAt)) {
    return res.status(400).json({ error: 'Date d’échéance invalide.' });
  }
  if (!items.length) {
    return res.status(400).json({ error: 'Ajoute au moins un produit.' });
  }

  let connection;
  try {
    const normalized = items.map((item) => ({
      product_id: Number(item.product_id),
      quantity: Number(item.quantity),
      unit_cost: Number(item.unit_cost),
    }));
    if (normalized.some((item) =>
      !Number.isInteger(item.product_id) ||
      !Number.isInteger(item.quantity) ||
      item.quantity <= 0 ||
      !Number.isFinite(item.unit_cost) ||
      item.unit_cost < 0
    )) {
      return res.status(400).json({ error: 'Données d’approvisionnement invalides.' });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    if (supplierId) {
      const [suppliers] = await connection.query(
        'SELECT id FROM suppliers WHERE id = ? AND merchant_id = ? AND active = TRUE',
        [supplierId, req.user.merchant_id]
      );
      if (!suppliers.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Fournisseur introuvable.' });
      }
    }

    let total = 0;
    const productsById = new Map();
    for (const item of normalized) {
      const [products] = await connection.query(
        `SELECT id, quantity, purchase_price
         FROM products
         WHERE id = ? AND merchant_id = ? AND deleted_at IS NULL
         FOR UPDATE`,
        [item.product_id, req.user.merchant_id]
      );
      if (!products.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Produit introuvable.' });
      }
      productsById.set(item.product_id, products[0]);
      total += item.quantity * item.unit_cost;
    }

    const [supply] = await connection.query(
      `INSERT INTO supplies
        (merchant_id, supplier_id, reference, total_amount, note, due_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.user.merchant_id, supplierId, reference || null, total, note || null, dueAt || null]
    );

    for (const item of normalized) {
      await connection.query(
        `INSERT INTO supply_items
          (supply_id, product_id, quantity, unit_cost)
         VALUES (?, ?, ?, ?)`,
        [supply.insertId, item.product_id, item.quantity, item.unit_cost]
      );
      await connection.query(
        'UPDATE products SET quantity = quantity + ? WHERE id = ? AND merchant_id = ?',
        [item.quantity, item.product_id, req.user.merchant_id]
      );
      await connection.query(
        `INSERT INTO stock_movements
          (product_id, type, quantity)
         VALUES (?, 'IN', ?)`,
        [item.product_id, item.quantity]
      );
    }

    const purchaseTotals = new Map();
    for (const item of normalized) {
      const current = purchaseTotals.get(item.product_id) || { quantity: 0, cost: 0 };
      current.quantity += item.quantity;
      current.cost += item.quantity * item.unit_cost;
      purchaseTotals.set(item.product_id, current);
    }
    for (const [productId, purchase] of purchaseTotals) {
      const product = productsById.get(productId);
      const oldQuantity = Number(product.quantity);
      const newQuantity = oldQuantity + purchase.quantity;
      const averageCost = newQuantity > 0
        ? ((oldQuantity * Number(product.purchase_price)) + purchase.cost) / newQuantity
        : Number(product.purchase_price);
      await connection.query(
        'UPDATE products SET purchase_price = ? WHERE id = ? AND merchant_id = ?',
        [Math.round(averageCost * 100) / 100, productId, req.user.merchant_id]
      );
    }

    await connection.commit();
    res.status(201).json({ id: supply.insertId, total_amount: total });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    logUnexpectedError('Erreur création approvisionnement', error);
    res.status(500).json({ error: 'Impossible d’enregistrer l’approvisionnement.' });
  } finally {
    if (connection) connection.release();
  }
});

// ==========================================
// DÉPENSES
// ==========================================

const EXPENSE_CATEGORIES = [
  'Transport et livraison',
  'Loyer',
  'Eau et électricité',
  'Salaires',
  'Emballages',
  'Publicité',
  'Entretien et réparations',
  'Autres',
];

const isValidDateOnly = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const getExpensePeriod = (query) => {
  const from = String(query.from || '').trim();
  const to = String(query.to || '').trim();
  if (!from && !to) return { from: '', to: '' };
  if (
    (from && !isValidDateOnly(from)) ||
    (to && !isValidDateOnly(to)) ||
    (from && to && from > to)
  ) return null;
  return { from, to };
};

app.get('/api/expenses', async (req, res) => {
  const period = getExpensePeriod(req.query);
  const category = String(req.query.category || '').trim();
  if (!period) {
    return res.status(400).json({ error: 'Période invalide.' });
  }
  if (category && !EXPENSE_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: 'Catégorie de dépense invalide.' });
  }

  try {
    const conditions = ['merchant_id = ?'];
    const params = [req.user.merchant_id];
    if (period.from) {
      conditions.push('incurred_at >= ?');
      params.push(period.from);
    }
    if (period.to) {
      conditions.push('incurred_at <= ?');
      params.push(period.to);
    }
    if (category) {
      conditions.push('category = ?');
      params.push(category);
    }
    const expenses = await rows(
      `SELECT id, title, category, amount, incurred_at, note, created_at
       FROM expenses
       WHERE ${conditions.join(' AND ')}
       ORDER BY incurred_at DESC, id DESC`,
      params
    );
    res.json(expenses);
  } catch (error) {
    logUnexpectedError('Erreur liste dépenses', error);
    res.status(500).json({ error: 'Impossible de charger les dépenses.' });
  }
});

app.post('/api/expenses', async (req, res) => {
  const title = String(req.body.title || '').trim();
  const amount = Number(req.body.amount);
  const incurredAt = String(req.body.incurred_at || '').trim();
  const category = String(req.body.category || 'Autres').trim();
  const note = String(req.body.note || '').trim();
  if (
    !title || title.length > 255 ||
    !Number.isFinite(amount) || amount <= 0 ||
    !isValidDateOnly(incurredAt) ||
    !EXPENSE_CATEGORIES.includes(category) ||
    note.length > 255
  ) return res.status(400).json({ error: 'Libellé, catégorie, date et montant valide obligatoires.' });

  try {
    const [result] = await pool.query(
      `INSERT INTO expenses
        (merchant_id, title, category, amount, incurred_at, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        req.user.merchant_id,
        title,
        category,
        amount,
        incurredAt,
        note || null,
      ]
    );
    res.status(201).json({ id: result.insertId, title });
  } catch (error) {
    logUnexpectedError('Erreur création dépense', error);
    res.status(500).json({ error: 'Impossible d’enregistrer la dépense.' });
  }
});

app.put('/api/expenses/:id', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }

  const title = String(req.body.title || '').trim();
  const category = String(req.body.category || '').trim();
  const amount = Number(req.body.amount);
  const incurredAt = String(req.body.incurred_at || '').trim();
  const note = String(req.body.note || '').trim();
  if (
    !title || title.length > 255 ||
    !EXPENSE_CATEGORIES.includes(category) ||
    !Number.isFinite(amount) || amount <= 0 ||
    !isValidDateOnly(incurredAt) ||
    note.length > 255
  ) return res.status(400).json({ error: 'Libellé, catégorie, date et montant valide obligatoires.' });

  try {
    const expense = await one(
      'SELECT id FROM expenses WHERE id = ? AND merchant_id = ?',
      [req.params.id, req.user.merchant_id]
    );
    if (!expense) {
      return res.status(404).json({ error: 'Dépense introuvable.' });
    }

    await pool.query(
      `UPDATE expenses
       SET title = ?, category = ?, amount = ?, incurred_at = ?, note = ?
       WHERE id = ? AND merchant_id = ?`,
      [title, category, amount, incurredAt, note || null, req.params.id, req.user.merchant_id]
    );
    res.json({ success: true });
  } catch (error) {
    logUnexpectedError('Erreur modification dépense', error);
    res.status(500).json({ error: 'Impossible de modifier la dépense.' });
  }
});

app.delete('/api/expenses/:id', async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  try {
    const [result] = await pool.query(
      'DELETE FROM expenses WHERE id = ? AND merchant_id = ?',
      [req.params.id, req.user.merchant_id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Dépense introuvable.' });
    }
    res.json({ success: true });
  } catch (error) {
    logUnexpectedError('Erreur suppression dépense', error);
    res.status(500).json({ error: 'Impossible de supprimer la dépense.' });
  }
});

// ==========================================
// RAPPORTS ET EXPORTS
// ==========================================

app.get('/api/reports/summary', async (req, res) => {
  const period = getExpensePeriod(req.query);
  if (!period) return res.status(400).json({ error: 'Période invalide.' });

  try {
    const salesConditions = [
      'o.merchant_id = ?',
      "o.status IN ('paid', 'delivered')",
    ];
    const salesParams = [req.user.merchant_id];
    if (period.from) {
      salesConditions.push('o.created_at >= ?');
      salesParams.push(period.from);
    }
    if (period.to) {
      salesConditions.push('o.created_at < DATE_ADD(?, INTERVAL 1 DAY)');
      salesParams.push(period.to);
    }
    const [revenue] = await pool.query(
      `SELECT
         COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue,
         COALESCE(SUM(oi.quantity * oi.unit_cost), 0) AS cost_of_goods_sold
       FROM orders o
       JOIN order_items oi
         ON oi.order_id = o.id AND oi.merchant_id = o.merchant_id
       WHERE ${salesConditions.join(' AND ')}`,
      salesParams
    );
    const periodParams = [req.user.merchant_id];
    const expenseConditions = ['merchant_id = ?'];
    const supplyConditions = ['merchant_id = ?'];
    if (period.from) {
      expenseConditions.push('incurred_at >= ?');
      supplyConditions.push('DATE(created_at) >= ?');
      periodParams.push(period.from);
    }
    if (period.to) {
      expenseConditions.push('incurred_at <= ?');
      supplyConditions.push('DATE(created_at) <= ?');
      periodParams.push(period.to);
    }
    const [expenses] = await pool.query(
      `SELECT COALESCE(SUM(amount),0) AS expenses
       FROM expenses
       WHERE ${expenseConditions.join(' AND ')}`,
      [...periodParams]
    );
    const [supplies] = await pool.query(
      `SELECT COALESCE(SUM(total_amount),0) AS supplies
       FROM supplies
       WHERE ${supplyConditions.join(' AND ')}`,
      [...periodParams]
    );

    const revenueValue = Number(revenue[0]?.revenue || 0);
    const costOfGoodsSold = Number(revenue[0]?.cost_of_goods_sold || 0);
    const expenseValue = Number(expenses[0]?.expenses || 0);
    const supplyValue = Number(supplies[0]?.supplies || 0);
    res.json({
      revenue: revenueValue,
      cost_of_goods_sold: costOfGoodsSold,
      expenses: expenseValue,
      supplies: supplyValue,
      profit: revenueValue - costOfGoodsSold - expenseValue,
    });
  } catch (error) {
    logUnexpectedError('Erreur rapport résumé', error);
    res.status(500).json({ error: 'Impossible de calculer le rapport.' });
  }
});

app.get('/api/reports/analytics', async (req, res) => {
  const period = getExpensePeriod(req.query);
  if (!period) return res.status(400).json({ error: 'Période invalide.' });
  const expenseConditions = ['merchant_id = ?'];
  const expenseParams = [req.user.merchant_id];
  const salesConditions = [
    'o.merchant_id = ?',
    "o.status IN ('paid', 'delivered')",
  ];
  const salesParams = [req.user.merchant_id];
  if (period.from) {
    expenseConditions.push('incurred_at >= ?');
    salesConditions.push('o.created_at >= ?');
    expenseParams.push(period.from);
    salesParams.push(period.from);
  }
  if (period.to) {
    expenseConditions.push('incurred_at <= ?');
    salesConditions.push('o.created_at < DATE_ADD(?, INTERVAL 1 DAY)');
    expenseParams.push(period.to);
    salesParams.push(period.to);
  }

  try {
    const expensesByCategory = await rows(
      `SELECT category, COALESCE(SUM(amount), 0) AS total
       FROM expenses
      WHERE ${expenseConditions.join(' AND ')}
       GROUP BY category
       ORDER BY total DESC`,
      expenseParams
    );
    const expensesByMonth = await rows(
      `SELECT DATE_FORMAT(incurred_at, '%Y-%m') AS month,
              COALESCE(SUM(amount), 0) AS expenses
       FROM expenses
      WHERE ${expenseConditions.join(' AND ')}
       GROUP BY month
       ORDER BY month`,
      expenseParams
    );
    const salesByMonth = await rows(
      `SELECT DATE_FORMAT(o.created_at, '%Y-%m') AS month,
              COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue,
              COALESCE(SUM(oi.quantity * oi.unit_cost), 0) AS cost_of_goods_sold
       FROM orders o
       JOIN order_items oi
         ON oi.order_id = o.id AND oi.merchant_id = o.merchant_id
       WHERE ${salesConditions.join(' AND ')}
       GROUP BY month
       ORDER BY month`,
      salesParams
    );
    const monthly = new Map();
    for (const row of expensesByMonth) {
      monthly.set(row.month, { month: row.month, revenue: 0, cost_of_goods_sold: 0, expenses: Number(row.expenses) });
    }
    for (const row of salesByMonth) {
      const current = monthly.get(row.month) || {
        month: row.month, revenue: 0, cost_of_goods_sold: 0, expenses: 0,
      };
      current.revenue = Number(row.revenue);
      current.cost_of_goods_sold = Number(row.cost_of_goods_sold);
      monthly.set(row.month, current);
    }
    const financialByMonth = [...monthly.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((row) => ({
        ...row,
        profit: row.revenue - row.cost_of_goods_sold - row.expenses,
      }));

    res.json({
      expenses_by_category: expensesByCategory.map((row) => ({
        category: row.category,
        total: Number(row.total),
      })),
      financial_by_month: financialByMonth,
    });
  } catch (error) {
    logUnexpectedError('Erreur analyses financières', error);
    res.status(500).json({ error: 'Impossible de calculer les analyses financières.' });
  }
});

app.get('/api/reports/export.csv', async (req, res) => {
  try {
    const expenses = await rows(
      `SELECT title, category, amount, incurred_at, note
       FROM expenses
       WHERE merchant_id = ?
       ORDER BY incurred_at DESC`,
      [req.user.merchant_id]
    );
    const lines = ['Titre,Catégorie,Montant,Date,Note'];
    for (const expense of expenses) {
      lines.push([
        expense.title,
        expense.category,
        expense.amount,
        expense.incurred_at,
        expense.note || '',
      ].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ministock-depenses.csv"');
    res.send(`\ufeff${lines.join('\n')}`);
  } catch (error) {
    logUnexpectedError('Erreur export CSV', error);
    res.status(500).json({ error: 'Impossible d’exporter les dépenses.' });
  }
});

app.get('/api/reports/print', async (req, res) => {
  const expenses = await rows(
    `SELECT title, category, amount, incurred_at
     FROM expenses
     WHERE merchant_id = ?
     ORDER BY incurred_at DESC`,
    [req.user.merchant_id]
  );
  const rowsHtml = expenses.map((expense) =>
    `<tr><td>${String(expense.title).replace(/[<>&]/g, '')}</td><td>${expense.category}</td><td>${Number(expense.amount).toLocaleString('fr-FR')} F</td><td>${expense.incurred_at}</td></tr>`
  ).join('');

  res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>Rapport MiniStock</title><style>@media print{button{display:none}}body{font-family:Arial;padding:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:8px;text-align:left}</style></head><body><h1>Rapport MiniStock</h1><button onclick="window.print()">Imprimer / enregistrer en PDF</button><table><thead><tr><th>Titre</th><th>Catégorie</th><th>Montant</th><th>Date</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="4">Aucune dépense</td></tr>'}</tbody></table></body></html>`);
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