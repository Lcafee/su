import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { loadConfig } from '../src/config.mjs';
import { openDatabase } from '../src/db.mjs';

export function createCashier(db, username) {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/.test(username)) {
    throw new Error('Invalid username');
  }
  const password = randomBytes(18).toString('base64url');
  const hash = bcrypt.hashSync(password, 12);
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM admin_users WHERE username = ? COLLATE NOCASE').get(username)) {
      throw new Error('Username already exists');
    }
    db.prepare(`
      INSERT INTO admin_users (username, password_hash, role, is_active, created_at, updated_at)
      VALUES (?, ?, 'cashier', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run(username, hash);
  }).immediate();
  return password;
}

if (import.meta.main) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 3) {
    throw new Error('Run node scripts/create-cashier.mjs USERNAME in a private interactive terminal');
  }
  const db = openDatabase(loadConfig().dbPath);
  try {
    const password = createCashier(db, process.argv[2]);
    process.stdout.write(`Created cashier ${process.argv[2]}\nPassword (shown once)  ${password}\n`);
  } finally {
    db.close();
  }
}
