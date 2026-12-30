require('dotenv').config({
  path: require('path').resolve(__dirname, '.env')
});

const readline = require('node:readline/promises');
const bcrypt = require('bcryptjs');
const { pool, initDb } = require('./db');

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    await initDb();

    const [users] = await pool.query(
      'SELECT COUNT(*) AS total FROM users'
    );

    if (Number(users[0].total) > 0) {
      throw new Error(
        'Un compte existe déjà. Création initiale refusée.'
      );
    }

    const [merchants] = await pool.query(
      'SELECT id, name FROM merchants ORDER BY id ASC LIMIT 1'
    );

    if (!merchants.length) {
      throw new Error('Shalih’Store est introuvable.');
    }

    console.log('\nCréation du compte administrateur');
    console.log(`Boutique : ${merchants[0].name}\n`);

    const name = (await rl.question('Nom : ')).trim();
    const email = (await rl.question('Adresse e-mail : '))
      .trim()
      .toLowerCase();

    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Nom ou adresse e-mail invalide.');
    }

    const password = await rl.question('Mot de passe (saisie visible) : ');

    if (password.length < 12) {
      throw new Error('12 caractères minimum requis.');
    }

    const confirmation = await rl.question('Confirmer le mot de passe : ');

    if (password !== confirmation) {
      throw new Error('Les mots de passe ne correspondent pas.');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await pool.query(
      `INSERT INTO users
        (merchant_id, name, email, password_hash, role, status, email_verified_at)
       VALUES (?, ?, ?, ?, 'admin', 'approved', CURRENT_TIMESTAMP)`,
      [merchants[0].id, name, email, passwordHash]
    );

    console.log('\nCompte administrateur créé avec succès.');
    console.log(`Boutique : ${merchants[0].name}`);
    console.log(`E-mail : ${email}`);
  } finally {
    rl.close();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('\nErreur :', error.message);
  process.exitCode = 1;
});