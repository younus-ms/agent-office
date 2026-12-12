#!/usr/bin/env node
'use strict';
/**
 * Reset the admin password when it is lost. Stop the server first: this writes
 * office.json directly.
 *
 *   node scripts/reset-admin.js            (random password, printed and saved)
 *   node scripts/reset-admin.js --password "MyNewPass123"
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashPassword } = require('../src/crypto');

const DATA_DIR = process.env.OFFICE_DATA_DIR ? path.resolve(process.env.OFFICE_DATA_DIR) : path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'office.json');
if (!fs.existsSync(FILE)) {
  console.error('No office.json in ' + DATA_DIR + '. Start the server once first.');
  process.exit(1);
}
const state = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const admin = state.users.find((u) => u.role === 'admin');
if (!admin) {
  console.error('No admin account in ' + FILE);
  process.exit(1);
}
const flagIndex = process.argv.indexOf('--password');
const password = flagIndex > -1 ? process.argv[flagIndex + 1] : crypto.randomBytes(9).toString('base64url').slice(0, 12) + 'Aa1';
if (!password || password.length < 8) {
  console.error('Password must be at least 8 characters.');
  process.exit(1);
}
admin.passwordHash = hashPassword(password);
admin.disabled = false;
admin.failedLogins = 0;
admin.lockedUntil = null;
state.sessions = [];
fs.writeFileSync(FILE, JSON.stringify(state, null, 1));
fs.writeFileSync(path.join(DATA_DIR, 'initial-admin.txt'), 'username: ' + admin.username + '\npassword: ' + password + '\n', { mode: 0o600 });
console.log('Admin password reset.\nusername: ' + admin.username + '\npassword: ' + password);
console.log('All sessions were signed out.');
