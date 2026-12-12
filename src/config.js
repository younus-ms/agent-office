'use strict';
/**
 * Central configuration. Everything is overridable by environment variables so the
 * same tree runs on Windows, a VPS, Docker and a LAN demo without code edits.
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

function bool(v, dflt) {
  if (v === undefined || v === null || v === '') return dflt;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}
function int(v, dflt) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : dflt;
}

const DATA_DIR = process.env.OFFICE_DATA_DIR
  ? path.resolve(process.env.OFFICE_DATA_DIR)
  : path.join(ROOT, 'data');

const config = {
  version: '7.0.0',
  root: ROOT,
  dataDir: DATA_DIR,
  publicDir: path.join(ROOT, 'public'),
  host: process.env.OFFICE_HOST || '127.0.0.1',
  port: int(process.env.PORT || process.env.OFFICE_PORT, 4173),
  // Set OFFICE_SECURE_COOKIE=1 when served over HTTPS (Caddy / nginx / Cloudflare).
  secureCookie: bool(process.env.OFFICE_SECURE_COOKIE, false),
  trustProxy: bool(process.env.OFFICE_TRUST_PROXY, false),
  sessionHours: int(process.env.OFFICE_SESSION_HOURS, 12),
  maxBodyBytes: int(process.env.OFFICE_MAX_BODY_KB, 512) * 1024,
  taskTimeoutMs: int(process.env.OFFICE_TASK_TIMEOUT_MS, 90000),
  workerConcurrency: int(process.env.OFFICE_WORKERS, 2),
  localEngineUrl: process.env.OFFICE_LOCAL_ENGINE_URL || 'http://127.0.0.1:8080/v1',
  adminUser: process.env.OFFICE_ADMIN_USER || 'admin',
  adminPassword: process.env.OFFICE_ADMIN_PASSWORD || '',
  defaultLanguage: process.env.OFFICE_DEFAULT_LANG === 'en' ? 'en' : 'ar',
  // Offline demo engine is what runs when a task has no provider attached.
  allowMockEngine: bool(process.env.OFFICE_ALLOW_MOCK_ENGINE, true),
  logRetentionDays: int(process.env.OFFICE_LOG_DAYS, 90),
};

module.exports = config;
