'use strict';
/**
 * Detailed, exportable audit log. One JSONL file per day under data/logs/,
 * plus an in-memory ring buffer for the live log view and CSV export.
 */
const fs = require('fs');
const path = require('path');
const { toCsv } = require('./util');

const LEVELS = ['debug', 'info', 'warn', 'error', 'security'];

class AuditLog {
  constructor(config, ringSize = 800) {
    this.config = config;
    this.dir = path.join(config.dataDir, 'logs');
    fs.mkdirSync(this.dir, { recursive: true });
    this.ring = [];
    this.ringSize = ringSize;
    this.listeners = new Set();
  }

  fileFor(date) {
    return path.join(this.dir, 'audit-' + date.toISOString().slice(0, 10) + '.jsonl');
  }

  write(level, event, detail = {}, ctx = {}) {
    const entry = {
      ts: new Date().toISOString(),
      level: LEVELS.includes(level) ? level : 'info',
      event: String(event).slice(0, 80),
      userId: ctx.userId || null,
      username: ctx.username || null,
      ip: ctx.ip || null,
      detail: detail && typeof detail === 'object' ? detail : { value: detail },
    };
    this.ring.push(entry);
    if (this.ring.length > this.ringSize) this.ring.shift();
    try {
      fs.appendFileSync(this.fileFor(new Date()), JSON.stringify(entry) + '\n', { mode: 0o600 });
    } catch (err) {
      // A failed log write must never take the request down.
      process.stderr.write('log write failed: ' + err.message + '\n');
    }
    for (const fn of this.listeners) {
      try { fn(entry); } catch { /* ignore */ }
    }
    return entry;
  }

  info(event, detail, ctx) { return this.write('info', event, detail, ctx); }
  warn(event, detail, ctx) { return this.write('warn', event, detail, ctx); }
  error(event, detail, ctx) { return this.write('error', event, detail, ctx); }
  security(event, detail, ctx) { return this.write('security', event, detail, ctx); }

  recent(limit = 200, filter = {}) {
    let rows = this.ring;
    if (filter.level) rows = rows.filter((r) => r.level === filter.level);
    if (filter.q) {
      const q = String(filter.q).toLowerCase();
      rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
    }
    return rows.slice(-limit).reverse();
  }

  /** All entries from the files, newest first, bounded. */
  readFiles(days = 7, limit = 5000) {
    const out = [];
    for (let d = 0; d < days; d++) {
      const day = new Date(Date.now() - d * 86400000);
      const file = this.fileFor(day);
      if (!fs.existsSync(file)) continue;
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        try { out.push(JSON.parse(line)); } catch { /* skip broken line */ }
      }
      if (out.length >= limit) break;
    }
    return out.slice(-limit).reverse();
  }

  exportJsonl(days = 7) {
    return this.readFiles(days, 50000).map((r) => JSON.stringify(r)).join('\n') + '\n';
  }

  exportCsv(days = 7) {
    const rows = this.readFiles(days, 50000).map((r) => ({
      ts: r.ts, level: r.level, event: r.event, user: r.username || '', ip: r.ip || '',
      detail: r.detail ? JSON.stringify(r.detail) : '',
    }));
    return toCsv(rows, ['ts', 'level', 'event', 'user', 'ip', 'detail']);
  }

  pruneOlderThan(days) {
    const cutoff = Date.now() - days * 86400000;
    for (const f of fs.readdirSync(this.dir)) {
      const m = /^audit-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f);
      if (!m) continue;
      if (new Date(m[1] + 'T00:00:00Z').getTime() < cutoff) {
        try { fs.unlinkSync(path.join(this.dir, f)); } catch { /* ignore */ }
      }
    }
  }
}

module.exports = { AuditLog, LEVELS };
