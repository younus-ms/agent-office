'use strict';
/**
 * Small HTTP toolkit on top of node:http: routing, JSON bodies, cookies, static
 * files with a traversal guard, security headers and per-route rate limits.
 */
const fs = require('fs');
const path = require('path');
const { safeJoin } = require('./util');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

class Router {
  constructor() {
    this.routes = [];
  }
  add(method, pattern, handler) {
    const keys = [];
    const rx = new RegExp('^' + pattern.replace(/:[a-zA-Z]+/g, (m) => {
      keys.push(m.slice(1));
      return '([^/]+)';
    }) + '/?$');
    this.routes.push({ method, rx, keys, handler, pattern });
    return this;
  }
  get(p, h) { return this.add('GET', p, h); }
  post(p, h) { return this.add('POST', p, h); }
  patch(p, h) { return this.add('PATCH', p, h); }
  delete(p, h) { return this.add('DELETE', p, h); }
  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = r.rx.exec(pathname);
      if (!m) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { handler: r.handler, params };
    }
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const err = new Error('body too large');
        err.code = 'TOO_LARGE';
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req, limit) {
  const raw = await readBody(req, limit);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object') throw new Error('body must be an object');
    return parsed;
  } catch (err) {
    const e = new Error('invalid JSON body');
    e.code = 'BAD_JSON';
    throw e;
  }
}

function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  }, extraHeaders));
  res.end(body);
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8', extraHeaders = {}) {
  res.writeHead(status, Object.assign({
    'content-type': contentType,
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  }, extraHeaders));
  res.end(text);
}

function sendDownload(res, filename, content, contentType) {
  res.writeHead(200, {
    'content-type': contentType,
    'content-disposition': 'attachment; filename="' + filename.replace(/[^a-zA-Z0-9._-]/g, '_') + '"',
    'content-length': Buffer.byteLength(content),
    'cache-control': 'no-store',
  });
  res.end(content);
}

function securityHeaders(csp) {
  return {
    'content-security-policy': csp,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'geolocation=(), microphone=(), camera=()',
    'cross-origin-opener-policy': 'same-origin',
  };
}

function serveStatic(res, publicDir, pathname, extraHeaders = {}) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = safeJoin(publicDir, rel);
  if (!file) {
    sendText(res, 400, 'bad path');
    return true;
  }
  let stat = null;
  try { stat = fs.statSync(file); } catch { stat = null; }
  if (!stat || !stat.isFile()) return false;
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const body = fs.readFileSync(file);
  const isHtml = ext === '.html';
  res.writeHead(200, Object.assign({
    'content-type': type,
    'content-length': body.length,
    'cache-control': isHtml ? 'no-cache' : 'public, max-age=300',
    etag: '"' + stat.size.toString(16) + '-' + stat.mtimeMs.toString(16) + '"',
  }, extraHeaders));
  res.end(body);
  return true;
}

/** Fixed-window rate limiter keyed by an arbitrary string. */
class RateLimiter {
  constructor() { this.hits = new Map(); }
  check(key, limit, windowMs) {
    const nowMs = Date.now();
    const entry = this.hits.get(key);
    if (!entry || nowMs - entry.start > windowMs) {
      this.hits.set(key, { start: nowMs, count: 1 });
      return { ok: true, remaining: limit - 1 };
    }
    entry.count++;
    if (entry.count > limit) return { ok: false, retryAfter: Math.ceil((entry.start + windowMs - nowMs) / 1000) };
    return { ok: true, remaining: limit - entry.count };
  }
  sweep() {
    const nowMs = Date.now();
    for (const [k, v] of this.hits) if (nowMs - v.start > 3600000) this.hits.delete(k);
  }
}

module.exports = { Router, MIME, parseCookies, readBody, readJson, sendJson, sendText, sendDownload, securityHeaders, serveStatic, RateLimiter };
