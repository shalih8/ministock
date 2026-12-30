import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

process.env.DATABASE_URL = 'mysql://test:test@127.0.0.1:3306/ministock';
process.env.SESSION_SECRET = 'test-session-secret-with-enough-random-characters';
process.env.NODE_ENV = 'test';

const require = createRequire(import.meta.url);
const sessionId = 'test-session-id';
const sessionSecret = process.env.SESSION_SECRET;
const sessionData = JSON.stringify({
  cookie: {
    originalMaxAge: 86400000,
    expires: new Date(Date.now() + 86400000).toISOString(),
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    secure: false,
  },
  user: { id: 17 },
});
const cookieSignature = require('cookie-signature');
const authenticatedCookie =
  `ministock.sid=s:${cookieSignature.sign(sessionId, sessionSecret)}`;
const merchantUser = {
  id: 17,
  name: 'Commerçant test',
  email: 'merchant@example.test',
  merchant_id: 42,
  role: 'merchant',
  status: 'approved',
  email_verified_at: new Date(),
  merchant_name: 'Boutique test',
};
const defaultPoolQuery = async (sql) => {
  if (/FROM users u\s+JOIN merchants/u.test(sql)) return [[merchantUser]];
  if (/SELECT 1/u.test(sql)) return [[{ ok: 1 }]];
  if (/FROM products/u.test(sql)) return [[]];
  if (/FROM orders/u.test(sql)) return [[]];
  return [[]];
};
const mockConnection = {
  beginTransaction: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  release: vi.fn(),
  query: vi.fn(async () => [[]]),
};
const mockPool = {
  query: vi.fn(defaultPoolQuery),
  execute: vi.fn(async (sql) => {
    if (/SELECT session_data/u.test(sql)) {
      return [[{
        session_data: sessionData,
        expires_at: Date.now() + 86400000,
      }]];
    }
    return [[]];
  }),
  getConnection: vi.fn(async () => mockConnection),
  end: vi.fn(async () => {}),
};

const database = require('../db');
Object.assign(database.pool, mockPool);
const { app } = require('../server');

afterEach(() => {
  mockPool.query.mockReset();
  mockPool.query.mockImplementation(defaultPoolQuery);
  mockPool.execute.mockClear();
  mockPool.getConnection.mockClear();
  mockConnection.query.mockClear();
  mockConnection.query.mockReset();
  mockConnection.query.mockResolvedValue([[]]);
  mockConnection.beginTransaction.mockClear();
  mockConnection.commit.mockClear();
  mockConnection.rollback.mockClear();
});

describe('API publique', () => {
  it("refuse la vérification de session lorsqu'aucun utilisateur n'est connecté", async () => {
    const response = await request(app).get('/api/auth/me');

    expect(response.status).toBe(401);
    expect(response.body.authenticated).toBe(false);
  });

  it('masque les routes API protégées sans authentification', async () => {
    const response = await request(app).get('/api/products');

    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Authentification requise');
  });

  it('valide les identifiants envoyés à la connexion', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({});

    expect(response.status).toBe(400);
    expect(response.body.error).toBe(
      'Adresse e-mail et mot de passe obligatoires'
    );
  });

  it('protège les versements sans authentification', async () => {
    const response = await request(app)
      .post('/api/orders/1/payments')
      .send({ amount: 1000 });

    expect(response.status).toBe(401);
  });

  it('expose la route de santé', async () => {
    const response = await request(app).get('/healthz');

    expect([200, 503]).toContain(response.status);
    expect(typeof response.body.ok).toBe('boolean');
  });

  it('scinde les produits par boutique avec le merchant_id de la session', async () => {
    const response = await request(app)
      .get('/api/products')
      .set('Cookie', authenticatedCookie);

    expect(response.status).toBe(200);
    expect(mockPool.query).toHaveBeenCalledWith(
      expect.stringContaining('merchant_id = ?'),
      [merchantUser.merchant_id]
    );
  });

  it('ne retourne pas une commande appartenant à une autre boutique', async () => {
    const response = await request(app)
      .get('/api/orders/900')
      .set('Cookie', authenticatedCookie);

    expect(response.status).toBe(404);
    expect(mockPool.query).toHaveBeenCalledWith(
      expect.stringContaining('merchant_id = ?'),
      ['900', merchantUser.merchant_id]
    );
  });

  it('scinde les mouvements de stock par boutique', async () => {
    const response = await request(app)
      .post('/api/products/501/movements')
      .set('Cookie', authenticatedCookie)
      .send({ type: 'IN', quantity: 3 });

    expect(response.status).toBe(404);
    expect(mockConnection.query).toHaveBeenCalledWith(
      expect.stringContaining('merchant_id = ?'),
      ['501', merchantUser.merchant_id]
    );
  });

  it('refuse un montant de versement nul avant toute requête métier', async () => {
    const response = await request(app)
      .post('/api/orders/900/payments')
      .set('Cookie', authenticatedCookie)
      .send({ amount: 0 });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe(
      'Le montant du versement doit être positif'
    );
    expect(mockPool.getConnection).not.toHaveBeenCalled();
  });

  it('enregistre un versement et règle automatiquement une commande soldée', async () => {
    mockPool.query.mockImplementation(async (sql) => {
      if (/FROM users u\s+JOIN merchants/u.test(sql)) return [[merchantUser]];
      if (/FROM orders/u.test(sql)) {
        return [[{
          id: 900,
          merchant_id: merchantUser.merchant_id,
          status: 'paid',
          payment_method: 'Espèces',
          customer: 'Client test',
        }]];
      }
      if (/FROM order_items oi/u.test(sql)) {
        return [[{
          id: 1,
          product_id: 501,
          product_name: 'Produit test',
          quantity: 2,
          unit_price: 100,
        }]];
      }
      if (/FROM order_payments/u.test(sql)) {
        return [[
          { id: 1, amount: 50, payment_method: 'Espèces', note: null },
          { id: 2, amount: 150, payment_method: 'Espèces', note: null },
        ]];
      }
      return [[]];
    });

    mockConnection.query.mockImplementation(async (sql) => {
      if (/SELECT \*/u.test(sql) && /FROM orders/u.test(sql)) {
        return [[{
          id: 900,
          merchant_id: merchantUser.merchant_id,
          status: 'pending',
          payment_method: 'Espèces',
        }]];
      }
      if (/SELECT quantity, unit_price/u.test(sql)) {
        return [[{ quantity: 2, unit_price: 100 }]];
      }
      if (/SUM\(amount\)/u.test(sql)) {
        return [[{ amount_paid: 50 }]];
      }
      return [[]];
    });

    const response = await request(app)
      .post('/api/orders/900/payments')
      .set('Cookie', authenticatedCookie)
      .send({ amount: 150, payment_method: 'Espèces' });

    expect(response.status).toBe(201);
    expect(response.body.status).toBe('paid');
    expect(response.body.amount_paid).toBe(200);
    expect(response.body.remaining).toBe(0);
    expect(mockConnection.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO order_payments'),
      [900, merchantUser.merchant_id, 150, 'Espèces', null]
    );
    expect(mockConnection.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'paid'"),
      [900, merchantUser.merchant_id]
    );
    expect(mockConnection.commit).toHaveBeenCalledOnce();
  });

  it('restaure le stock lorsqu’une commande payée est annulée', async () => {
    mockConnection.query.mockImplementation(async (sql) => {
      if (/FROM orders/u.test(sql) && /FOR UPDATE/u.test(sql)) {
        return [[{
          id: 900,
          merchant_id: merchantUser.merchant_id,
          status: 'paid',
          payment_method: 'Espèces',
        }]];
      }
      if (/FROM order_items/u.test(sql)) {
        return [[
          { product_id: 501, quantity: 3, unit_price: 100 },
        ]];
      }
      return [[]];
    });
    mockPool.query.mockImplementation(async (sql) => {
      if (/FROM users u\s+JOIN merchants/u.test(sql)) return [[merchantUser]];
      if (/FROM orders/u.test(sql) && /merchant_id = \?/u.test(sql)) {
        return [[{
          id: 900,
          merchant_id: merchantUser.merchant_id,
          status: 'cancelled',
        }]];
      }
      if (/FROM order_items oi/u.test(sql)) return [[]];
      if (/FROM order_payments/u.test(sql)) return [[]];
      return [[]];
    });

    const response = await request(app)
      .patch('/api/orders/900/status')
      .set('Cookie', authenticatedCookie)
      .send({ status: 'cancelled' });

    expect(response.status).toBe(200);
    expect(mockConnection.query).toHaveBeenCalledWith(
      expect.stringContaining('SET quantity = quantity + ?'),
      [3, 501, merchantUser.merchant_id]
    );
    expect(
      mockConnection.query.mock.calls.some(
        ([sql, params]) =>
          String(sql).includes('INSERT INTO stock_movements') &&
          Array.isArray(params) &&
          params[0] === 501 &&
          params[1] === 3
      )
    ).toBe(true);
    expect(mockConnection.commit).toHaveBeenCalledOnce();
  });

  it('interdit à un commerçant les routes d’administration', async () => {
    const response = await request(app)
      .get('/api/admin/registrations')
      .set('Cookie', authenticatedCookie);

    expect(response.status).toBe(403);
    expect(response.body.error).toBe('Accès réservé à l’administrateur');
  });
});
