'use strict';
/**
 * Password hashing (scrypt) and provider-key encryption (AES-256-GCM).
 * The data key lives in OFFICE_DATA_KEY, or in data/.data-key with mode 0600.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), hash.toString('base64')].join('$');
}
function verifyPassword(password, stored) {
  try {
    const [scheme, N, r, p, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(String(password), salt, expected.length, { N: Number(N), r: Number(r), p: Number(p) });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

let cachedKey = null;
function loadKey(dataDir) {
  if (cachedKey) return cachedKey;
  const envKey = process.env.OFFICE_DATA_KEY;
  if (envKey) {
    const buf = /^[0-9a-f]{64}$/i.test(envKey) ? Buffer.from(envKey, 'hex') : crypto.createHash('sha256').update(envKey).digest();
    cachedKey = buf;
    return cachedKey;
  }
  const file = path.join(dataDir, '.data-key');
  if (fs.existsSync(file)) {
    cachedKey = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
    if (cachedKey.length !== 32) throw new Error('data key file is corrupt: ' + file);
    return cachedKey;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  cachedKey = crypto.randomBytes(32);
  fs.writeFileSync(file, cachedKey.toString('base64'), { mode: 0o600 });
  return cachedKey;
}
function encryptSecret(plain, dataDir) {
  if (!plain) return '';
  const key = loadKey(dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join(':');
}
function decryptSecret(blob, dataDir) {
  if (!blob) return '';
  const [v, ivB64, tagB64, ctB64] = String(blob).split(':');
  if (v !== 'v1') throw new Error('unknown secret format');
  const key = loadKey(dataDir);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
}
module.exports = { hashPassword, verifyPassword, safeEqual, encryptSecret, decryptSecret, loadKey };
