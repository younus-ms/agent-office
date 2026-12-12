#!/usr/bin/env node
'use strict';
/**
 * Agent Office server entry point.
 * Zero dependencies: node server.js is enough.
 */
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');

const config = require('./src/config');
const { Store } = require('./src/store');
const { AuditLog } = require('./src/log');
const { Sessions } = require('./src/session');
const { TaskRunner } = require('./src/tasks');
const { createApi } = require('./src/api');
const { RateLimiter, sendJson, sendText, securityHeaders, serveStatic } = require('./src/http');
const accounts = require('./src/accounts');
const { hashPassword } = require('./src/crypto');
const { now, token } = require('./src/util');

const LIGHT_MODE = process.argv.includes('--light');

function firstRun(store, log) {
  const state = store.data;
  if (!state.plans.length) {
    state.plans = accounts.defaultPlans();
    log.info('seed.plans', { count: state.plans.length });
  }
  if (state.users.length) return null;
  const username = config.adminUser;
  const password = config.adminPassword || token(9).replace(/[^a-zA-Z0-9]/g, '').slice(0, 12) + 'Aa1';
  state.users.push({
    id: 'usr_admin',
    username,
    displayName: 'Administrator',
    role: 'admin',
    planId: 'plan_business',
    providerCap: null,
    lang: state.settings.defaultLanguage,
    passwordHash: hashPassword(password),
    disabled: false,
    failedLogins: 0,
    lockedUntil: null,
    createdAt: now(),
    lastLoginAt: null,
  });
  store.flush();
  const note = [
    'Agent Office initial admin account',
    'username: ' + username,
    'password: ' + password,
    '',
    'Sign in, then change this password from Users, and delete this file.',
    'Created: ' + now(),
  ].join('\n');
  const file = path.join(config.dataDir, 'initial-admin.txt');
  fs.writeFileSync(file, note + '\n', { mode: 0o600 });
  log.security('admin.created', { username, file });
  return { username, password, file };
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal) out.push(item.address);
    }
  }
  return out;
}

function main() {
  const store = new Store(config);
  store.load();
  const log = new AuditLog(config);
  log.pruneOlderThan(config.logRetentionDays);
  const created = firstRun(store, log);

  const sessions = new Sessions({ store, config, log });
  const runner = new TaskRunner({ config, store, log });
  const limiter = new RateLimiter();
  setInterval(() => limiter.sweep(), 30 * 60000).unref();

  const api = createApi({ config, store, log, sessions, runner, limiter });

  const CSP_DEFAULT = [
    "default-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    "connect-src 'self'",
    "font-src 'self'",
  ].join('; ');
  // The standalone page talks to the provider API straight from the phone browser,
  // so that one page needs outbound connect permission. Keys stay on the device.
  const CSP_STANDALONE = CSP_DEFAULT.replace("connect-src 'self'", "connect-src 'self' https: http://127.0.0.1:* http://localhost:*");

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    req.pathname = url.pathname;
    req.query = Object.fromEntries(url.searchParams.entries());
    req.clientIp = config.trustProxy && req.headers['x-forwarded-for']
      ? String(req.headers['x-forwarded-for']).split(',')[0].trim()
      : (req.socket.remoteAddress || '');

    const isStandalone = req.pathname === '/standalone' || req.pathname === '/standalone.html';
    const headers = securityHeaders(isStandalone ? CSP_STANDALONE : CSP_DEFAULT);
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.setHeader('x-agent-office-version', config.version);

    try {
      if (req.pathname.startsWith('/api/')) {
        const global = limiter.check('api:' + req.clientIp, 600, 60000);
        if (!global.ok) return sendJson(res, 429, { error: 'too many requests', retryAfter: global.retryAfter });
        const match = api.router.match(req.method, req.pathname);
        if (!match) return sendJson(res, 404, { error: 'not found', errorKey: 'errors.notFound' });
        await match.handler(req, res, match.params);
        // Only slow requests are worth a log line; every endpoint already logs its own event.
        const elapsed = Date.now() - started;
        if (elapsed > 1500) {
          log.warn('http.slow', { method: req.method, path: req.pathname, ms: elapsed }, { ip: req.clientIp });
        }
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendText(res, 405, 'method not allowed');
      }

      const pageMap = {
        '/': LIGHT_MODE ? 'light.html' : 'index.html',
        '/light': 'light.html',
        '/light.html': 'light.html',
        '/standalone': 'standalone.html',
        '/standalone.html': 'standalone.html',
        '/login': LIGHT_MODE ? 'light.html' : 'index.html',
      };
      if (pageMap[req.pathname]) {
        return serveStatic(res, config.publicDir, pageMap[req.pathname]);
      }
      if (serveStatic(res, config.publicDir, req.pathname)) return;
      return serveStatic(res, config.publicDir, LIGHT_MODE ? 'light.html' : 'index.html');
    } catch (err) {
      log.error('http.unhandled', { path: req.pathname, message: String(err && err.message || err) }, { ip: req.clientIp });
      if (!res.headersSent) sendJson(res, 500, { error: 'server error' });
      else try { res.end(); } catch { /* ignore */ }
    }
  });

  server.on('clientError', (err, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  });

  server.listen(config.port, config.host, () => {
    const base = 'http://' + (config.host === '0.0.0.0' ? 'localhost' : config.host) + ':' + config.port;
    const lines = [];
    lines.push('');
    lines.push('  Agent Office ' + config.version + (LIGHT_MODE ? ' (light mode)' : ''));
    lines.push('  full version : ' + base + '/');
    lines.push('  light version: ' + base + '/light');
    lines.push('  phone/PWA    : ' + base + '/standalone');
    lines.push('  data folder  : ' + config.dataDir);
    lines.push('  logs folder  : ' + path.join(config.dataDir, 'logs'));
    if (config.host === '0.0.0.0') {
      const lan = lanAddresses();
      if (lan.length) lines.push('  on your LAN  : ' + lan.map((ip) => 'http://' + ip + ':' + config.port).join(' , '));
    } else {
      lines.push('  LAN access   : start with OFFICE_HOST=0.0.0.0 to open it from a phone on the same Wi-Fi');
    }
    if (created) {
      lines.push('');
      lines.push('  FIRST RUN admin account');
      lines.push('  username: ' + created.username);
      lines.push('  password: ' + created.password);
      lines.push('  also saved to: ' + created.file);
    }
    lines.push('');
    console.log(lines.join('\n'));
    log.info('server.started', { version: config.version, host: config.host, port: config.port, light: LIGHT_MODE });
  });

  const shutdown = (sig) => {
    log.info('server.stopped', { signal: sig });
    store.flush();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (err) => {
    log.error('process.unhandledRejection', { message: String(err && err.message || err) });
  });
}

main();
