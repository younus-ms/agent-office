'use strict';
const crypto = require('crypto');
const path = require('path');

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
function id(prefix) {
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % 32];
  return (prefix ? prefix + '_' : '') + out;
}
function token(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}
function now() { return new Date().toISOString(); }

function str(v, max = 200) {
  if (typeof v !== 'string') return '';
  return v.replace(/\u0000/g, '').trim().slice(0, max);
}
function num(v, dflt = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}
function clampInt(v, min, max, dflt) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}
function oneOf(v, list, dflt) {
  return list.includes(v) ? v : dflt;
}
function slug(v) {
  return String(v || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';
}
function mask(secret) {
  if (!secret) return '';
  const s = String(secret);
  if (s.length <= 8) return '****';
  return s.slice(0, 4) + '****' + s.slice(-4);
}
function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(rows, columns) {
  const head = columns.map(csvEscape).join(',');
  const body = rows.map((r) => columns.map((c) => csvEscape(r[c])).join(',')).join('\r\n');
  return head + '\r\n' + body + '\r\n';
}
function dayKey(date = new Date(), timeZone = 'Africa/Cairo') {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    return fmt.format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
function minutesAgo(n) { return new Date(Date.now() - n * 60000).toISOString(); }

/** Resolve a child path and refuse anything that escapes the parent. */
function safeJoin(parent, child) {
  const p = path.resolve(parent, child);
  const rel = path.relative(path.resolve(parent), p);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return p;
}
function parseSkills(input) {
  if (Array.isArray(input)) {
    return [...new Set(input.map((s) => str(s, 40).toLowerCase()).filter(Boolean))].slice(0, 20);
  }
  return [...new Set(String(input || '').split(/[,،;\n]/).map((s) => str(s, 40).toLowerCase()).filter(Boolean))].slice(0, 20);
}
module.exports = { id, token, now, str, num, clampInt, oneOf, slug, mask, csvEscape, toCsv, dayKey, minutesAgo, safeJoin, parseSkills };
