const mysql = require('mysql2/promise');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL est requis pour la base MiniStock');
}

const dbUrl = new URL(process.env.DATABASE_URL);

const pool = mysql.createPool({
  host: dbUrl.hostname,
  port: Number(dbUrl.port || 3306),
  user: decodeURIComponent(dbUrl.username),
  password: decodeURIComponent(dbUrl.password),
  database: decodeURIComponent(dbUrl.pathname.slice(1)),
  waitForConnections: true,
  connectionLimit: 10,
  maxIdle: 5,
  idleTimeout: 240000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  decimalNumbers: true,
  allowPublicKeyRetrieval: true,
});

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS merchants (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NULL,
      name VARCHAR(255) NOT NULL,
      sku VARCHAR(120) NULL,
      category VARCHAR(120) NOT NULL DEFAULT 'Général',
      purchase_price DECIMAL(12,2) NOT NULL DEFAULT 0,
      price DECIMAL(12,2) NOT NULL DEFAULT 0,
      quantity INT NOT NULL DEFAULT 0,
      min_stock INT NOT NULL DEFAULT 5,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deleted_at TIMESTAMP NULL DEFAULT NULL,
      INDEX idx_products_merchant (merchant_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INT AUTO_INCREMENT PRIMARY KEY,
      product_id INT NOT NULL,
      type ENUM('IN','OUT') NOT NULL,
      quantity INT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_movements_product (product_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NULL,
      customer VARCHAR(255) NOT NULL,
      payment_method VARCHAR(80) NOT NULL DEFAULT 'Non précisé',
      status ENUM('pending','paid','delivered','cancelled') NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_orders_merchant (merchant_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      product_id INT NOT NULL,
      merchant_id INT NULL,
      quantity INT NOT NULL,
      unit_price DECIMAL(12,2) NOT NULL,
      unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
      INDEX idx_items_order (order_id),
      INDEX idx_items_product (product_id),
      INDEX idx_items_merchant (merchant_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_payments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      merchant_id INT NOT NULL,
      amount DECIMAL(12,2) NOT NULL,
      payment_method VARCHAR(80) NOT NULL DEFAULT 'Non précisé',
      note VARCHAR(255) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_order_payments_order (order_id),
      INDEX idx_order_payments_merchant (merchant_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      session_id VARCHAR(255) NOT NULL PRIMARY KEY,
      session_data TEXT NOT NULL,
      expires_at BIGINT NOT NULL,
      INDEX idx_sessions_expires_at (expires_at)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role ENUM('merchant','admin') NOT NULL DEFAULT 'merchant',
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved',
      email_verified_at TIMESTAMP NULL DEFAULT NULL,
      verification_token_hash CHAR(64) NULL,
      verification_expires_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_users_merchant (merchant_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS employee_roles (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      name VARCHAR(120) NOT NULL,
      permissions JSON NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_employee_roles_merchant_name (merchant_id, name),
      INDEX idx_employee_roles_merchant (merchant_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS activity_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      employee_id INT NULL,
      action VARCHAR(120) NOT NULL,
      module VARCHAR(80) NOT NULL,
      element_type VARCHAR(80) NULL,
      element_id VARCHAR(80) NULL,
      old_value TEXT NULL,
      new_value TEXT NULL,
      reason VARCHAR(255) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_activity_merchant_date (merchant_id, created_at),
      INDEX idx_activity_employee (merchant_id, employee_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS approval_requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      requester_id INT NOT NULL,
      approver_id INT NULL,
      operation_type VARCHAR(120) NOT NULL,
      element_type VARCHAR(80) NULL,
      element_id VARCHAR(80) NULL,
      current_value TEXT NULL,
      requested_value TEXT NULL,
      amount DECIMAL(12,2) NULL,
      reason VARCHAR(255) NOT NULL,
      status ENUM('pending','approved','rejected','expired','cancelled') NOT NULL DEFAULT 'pending',
      approver_comment VARCHAR(255) NULL,
      decided_at DATETIME NULL,
      expires_at DATETIME NULL,
      executed_at DATETIME NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_approval_merchant_status (merchant_id, status),
      INDEX idx_approval_requester (requester_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS suppliers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      name VARCHAR(255) NOT NULL,
      phone VARCHAR(80) NULL,
      email VARCHAR(255) NULL,
      address VARCHAR(255) NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_suppliers_merchant (merchant_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS supplies (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      supplier_id INT NULL,
      reference VARCHAR(120) NULL,
      total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      note VARCHAR(255) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_supplies_merchant (merchant_id),
      INDEX idx_supplies_supplier (supplier_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS supply_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      supply_id INT NOT NULL,
      product_id INT NOT NULL,
      quantity INT NOT NULL,
      unit_cost DECIMAL(12,2) NOT NULL,
      INDEX idx_supply_items_supply (supply_id),
      INDEX idx_supply_items_product (product_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS expenses (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      category VARCHAR(120) NOT NULL DEFAULT 'Divers',
      amount DECIMAL(12,2) NOT NULL,
      incurred_at DATE NOT NULL,
      note VARCHAR(255) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_expenses_merchant_date (merchant_id, incurred_at)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_accounts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      name VARCHAR(120) NOT NULL,
      kind ENUM('cash','wave','orange_money','bank','other') NOT NULL DEFAULT 'cash',
      opening_balance DECIMAL(12,2) NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_cash_accounts_merchant_name (merchant_id, name),
      UNIQUE KEY uq_cash_accounts_id_merchant (id, merchant_id),
      INDEX idx_cash_accounts_merchant (merchant_id),
      CONSTRAINT fk_cash_accounts_merchant
        FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_transactions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      account_id INT NOT NULL,
      direction ENUM('IN','OUT') NOT NULL,
      category VARCHAR(120) NOT NULL,
      amount DECIMAL(12,2) NOT NULL,
      description VARCHAR(255) NULL,
      occurred_at DATETIME NOT NULL,
      source_type VARCHAR(40) NULL,
      source_id INT NULL,
      reversal_of_id INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_cash_transactions_reversal (reversal_of_id),
      INDEX idx_cash_transactions_account_date (merchant_id, account_id, occurred_at),
      INDEX idx_cash_transactions_source (merchant_id, source_type, source_id),
      CONSTRAINT fk_cash_transactions_account
        FOREIGN KEY (account_id, merchant_id)
        REFERENCES cash_accounts(id, merchant_id),
      CONSTRAINT fk_cash_transactions_reversal
        FOREIGN KEY (reversal_of_id) REFERENCES cash_transactions(id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_transfers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      source_account_id INT NOT NULL,
      destination_account_id INT NOT NULL,
      amount DECIMAL(12,2) NOT NULL,
      note VARCHAR(255) NULL,
      transferred_at DATETIME NOT NULL,
      reversed_at DATETIME NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_cash_transfers_merchant_date (merchant_id, transferred_at),
      CONSTRAINT fk_cash_transfers_merchant
        FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE,
      CONSTRAINT fk_cash_transfers_source
        FOREIGN KEY (source_account_id, merchant_id)
        REFERENCES cash_accounts(id, merchant_id),
      CONSTRAINT fk_cash_transfers_destination
        FOREIGN KEY (destination_account_id, merchant_id)
        REFERENCES cash_accounts(id, merchant_id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS supplier_payments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      merchant_id INT NOT NULL,
      supply_id INT NOT NULL,
      account_id INT NOT NULL,
      cash_transaction_id INT NULL,
      amount DECIMAL(12,2) NOT NULL,
      payment_method VARCHAR(80) NOT NULL DEFAULT 'Non précisé',
      note VARCHAR(255) NULL,
      paid_at DATETIME NOT NULL,
      reversed_at DATETIME NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_supplier_payments_cash_transaction (cash_transaction_id),
      INDEX idx_supplier_payments_supply (merchant_id, supply_id, paid_at),
      CONSTRAINT fk_supplier_payments_merchant
        FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE,
      CONSTRAINT fk_supplier_payments_supply
        FOREIGN KEY (supply_id) REFERENCES supplies(id),
      CONSTRAINT fk_supplier_payments_account
        FOREIGN KEY (account_id, merchant_id)
        REFERENCES cash_accounts(id, merchant_id),
      CONSTRAINT fk_supplier_payments_transaction
        FOREIGN KEY (cash_transaction_id) REFERENCES cash_transactions(id)
    ) ENGINE=InnoDB;
  `);

  await pool.query(
    `UPDATE expenses
     SET category = 'Autres'
     WHERE category NOT IN (
       'Transport et livraison', 'Loyer', 'Eau et électricité', 'Salaires',
       'Emballages', 'Publicité', 'Entretien et réparations', 'Autres'
     )`
  );

  await pool.query(
    `INSERT IGNORE INTO merchants (id, name) VALUES (1, 'Boutique principale')`
  );
  await pool.query(
    `INSERT IGNORE INTO cash_accounts (merchant_id, name, kind)
     SELECT id, 'Caisse', 'cash'
     FROM merchants`
  );

  const addColumn = async (table, column, definition) => {
    try {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    } catch (error) {
      if (!/duplicate column/i.test(String(error.message))) {
        throw error;
      }
    }
  };

  await addColumn('products', 'merchant_id', 'INT NULL');
  await addColumn('products', 'deleted_at', 'TIMESTAMP NULL DEFAULT NULL');
  await addColumn('products', 'image_url', 'TEXT NULL');
  await addColumn('order_payments', 'cash_account_id', 'INT NULL');
  await addColumn('order_payments', 'reversed_at', 'DATETIME NULL');
  await addColumn('orders', 'due_at', 'DATE NULL');
  await addColumn('orders', 'customer_phone', 'VARCHAR(80) NULL');
  await addColumn('supplies', 'due_at', 'DATE NULL');
  await addColumn('expenses', 'cash_account_id', 'INT NULL');
  await addColumn('expenses', 'deleted_at', 'TIMESTAMP NULL DEFAULT NULL');
  await pool.query('UPDATE products SET merchant_id = 1 WHERE merchant_id IS NULL');
  await pool.query('ALTER TABLE products MODIFY merchant_id INT NOT NULL');

  await addColumn('orders', 'merchant_id', 'INT NULL');
  await addColumn(
    'orders',
    'payment_method',
    "VARCHAR(80) NOT NULL DEFAULT 'Non précisé'"
  );
  await pool.query('UPDATE orders SET merchant_id = 1 WHERE merchant_id IS NULL');
  await pool.query('ALTER TABLE orders MODIFY merchant_id INT NOT NULL');

  await addColumn('order_items', 'merchant_id', 'INT NULL');
  await addColumn('order_items', 'unit_cost', 'DECIMAL(12,2) NULL');
  await pool.query(
    `UPDATE order_items oi
     JOIN orders o ON o.id = oi.order_id
     SET oi.merchant_id = o.merchant_id
     WHERE oi.merchant_id IS NULL`
  );
  await pool.query('ALTER TABLE order_items MODIFY merchant_id INT NOT NULL');
  await pool.query(
    `UPDATE order_items oi
     JOIN products p ON p.id = oi.product_id
     SET oi.unit_cost = p.purchase_price
     WHERE oi.unit_cost IS NULL`
  );
  await pool.query(
    'ALTER TABLE order_items MODIFY unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0'
  );

  await addColumn('users', 'merchant_id', 'INT NOT NULL DEFAULT 1');
  await addColumn('users', 'role', "ENUM('merchant','admin') NOT NULL DEFAULT 'merchant'");
  await addColumn(
    'users',
    'status',
    "ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved'"
  );
  await addColumn('users', 'email_verified_at', 'TIMESTAMP NULL DEFAULT NULL');
  await addColumn('users', 'verification_token_hash', 'CHAR(64) NULL');
  await addColumn(
    'users',
    'verification_expires_at',
    'TIMESTAMP NULL DEFAULT NULL'
  );
  await addColumn('users', 'password_reset_token_hash', 'CHAR(64) NULL');
  await addColumn('users', 'password_reset_expires_at', 'TIMESTAMP NULL DEFAULT NULL');
  await addColumn('users', 'phone', 'VARCHAR(80) NULL');
  await addColumn('users', 'job_title', 'VARCHAR(120) NULL');
  await addColumn('users', 'employee_role', 'VARCHAR(120) NULL');
  await addColumn('users', 'permissions', 'JSON NULL');
  await addColumn('users', 'can_approve', 'BOOLEAN NOT NULL DEFAULT FALSE');
  await pool.query(
    `UPDATE users
     SET email_verified_at = COALESCE(email_verified_at, created_at)
     WHERE role = 'admin' OR status = 'approved'`
  );

  const addIndex = async (table, name, definition) => {
    try {
      await pool.query(`ALTER TABLE ${table} ADD INDEX ${name} ${definition}`);
    } catch (error) {
      if (!/duplicate key name/i.test(String(error.message))) {
        throw error;
      }
    }
  };

  await addIndex('products', 'idx_products_merchant', '(merchant_id)');
  await addIndex('orders', 'idx_orders_merchant', '(merchant_id)');
  await addIndex('order_items', 'idx_items_merchant', '(merchant_id)');
  await addIndex('stock_movements', 'idx_movements_product', '(product_id)');
  await addIndex('order_payments', 'idx_order_payments_cash_account', '(cash_account_id, merchant_id)');
  await addIndex('expenses', 'idx_expenses_cash_account', '(cash_account_id, merchant_id)');

  const addForeignKey = async (table, name, definition) => {
    try {
      await pool.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} ${definition}`);
    } catch (error) {
      if (!/(duplicate.*key|foreign key.*exists|errno: (121|1826))/i.test(String(error.message))) {
        throw error;
      }
    }
  };

  await addForeignKey(
    'products',
    'fk_products_merchant',
    'FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'orders',
    'fk_orders_merchant',
    'FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'order_items',
    'fk_items_order',
    'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'order_items',
    'fk_items_product',
    'FOREIGN KEY (product_id) REFERENCES products(id)'
  );
  await addForeignKey(
    'order_items',
    'fk_items_merchant',
    'FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'order_payments',
    'fk_payments_order',
    'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'order_payments',
    'fk_payments_merchant',
    'FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'stock_movements',
    'fk_movements_product',
    'FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'users',
    'fk_users_merchant',
    'FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'suppliers',
    'fk_suppliers_merchant',
    'FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'supplies',
    'fk_supplies_merchant',
    'FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'supplies',
    'fk_supplies_supplier',
    'FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL'
  );
  await addForeignKey(
    'supply_items',
    'fk_supply_items_supply',
    'FOREIGN KEY (supply_id) REFERENCES supplies(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'supply_items',
    'fk_supply_items_product',
    'FOREIGN KEY (product_id) REFERENCES products(id)'
  );
  await addForeignKey(
    'expenses',
    'fk_expenses_merchant',
    'FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE'
  );
  await addForeignKey(
    'order_payments',
    'fk_payments_cash_account',
    'FOREIGN KEY (cash_account_id, merchant_id) REFERENCES cash_accounts(id, merchant_id) ON DELETE RESTRICT'
  );
  await addForeignKey(
    'expenses',
    'fk_expenses_cash_account',
    'FOREIGN KEY (cash_account_id, merchant_id) REFERENCES cash_accounts(id, merchant_id) ON DELETE RESTRICT'
  );

  const [skuIndexes] = await pool.query(
    'SHOW INDEX FROM products'
  );
  const uniqueIndexes = new Map();
  for (const index of skuIndexes) {
    if (Number(index.Non_unique) === 0 && index.Key_name !== 'PRIMARY') {
      const columns = uniqueIndexes.get(index.Key_name) || [];
      columns.push({
        sequence: Number(index.Seq_in_index),
        name: index.Column_name,
      });
      uniqueIndexes.set(index.Key_name, columns);
    }
  }

  for (const [indexName, columns] of uniqueIndexes) {
    if (
      columns.length === 1 &&
      columns[0].sequence === 1 &&
      columns[0].name === 'sku'
    ) {
      try {
        await pool.query(
          `ALTER TABLE products DROP INDEX \`${String(indexName).replace(/`/g, '``')}\``
        );
      } catch (error) {
        if (!/check that column.key exists|doesn't exist|unknown key/i.test(String(error.message))) {
          throw error;
        }
      }
    }
  }

  try {
    await pool.query(
      `ALTER TABLE products
       ADD UNIQUE INDEX uq_products_merchant_sku (merchant_id, sku)`
    );
  } catch (error) {
    if (!/duplicate key name/i.test(String(error.message))) {
      throw error;
    }
  }
}

module.exports = { pool, initDb };
