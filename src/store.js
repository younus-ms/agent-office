'use strict';
/**
 * Single-file JSON store with atomic writes and a serialized write queue.
 * Chosen on purpose: it needs no native modules, so the same tree runs on Windows,
 * Docker and a shared host with nothing but Node installed.
 */
const fs = require('fs');
const path = require('path');

function emptyState(config) {
  return {
    version: 1,
    settings: {
      siteName: 'Agent Office',
      defaultLanguage: config.defaultLanguage,
      tokenAlertPct: 80,
      allowSelfSignup: false,
      localEngineUrl: config.localEngineUrl,
      updatedAt: new Date().toISOString(),
    },
    users: [],
    plans: [],
    agents: [],
    tasks: [],
    providers: [],
    tokenLedger: [],
    sessions: [],
  };
}

class Store {
  constructor(config) {
    this.config = config;
    this.file = path.join(config.dataDir, 'office.json');
    this.data = null;
    this._queue = Promise.resolve();
    this._dirty = false;
  }

  load() {
    fs.mkdirSync(this.config.dataDir, { recursive: true });
    if (fs.existsSync(this.file)) {
      const raw = fs.readFileSync(this.file, 'utf8');
      try {
        this.data = JSON.parse(raw);
      } catch (err) {
        const backup = this.file + '.corrupt-' + Date.now();
        fs.copyFileSync(this.file, backup);
        throw new Error('office.json is not valid JSON. A copy was kept at ' + backup + '. ' + err.message);
      }
      const base = emptyState(this.config);
      for (const k of Object.keys(base)) if (this.data[k] === undefined) this.data[k] = base[k];
      this.data.settings = Object.assign(base.settings, this.data.settings || {});
    } else {
      this.data = emptyState(this.config);
      this._write();
    }
    return this.data;
  }

  _write() {
    const tmp = this.file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  /** Serialized mutation. fn receives the live state and may return a value. */
  update(fn) {
    const run = this._queue.then(() => {
      const result = fn(this.data);
      this._write();
      return result;
    });
    this._queue = run.catch(() => {});
    return run;
  }

  read(fn) {
    return fn(this.data);
  }

  flush() {
    if (this.data) this._write();
  }
}

module.exports = { Store, emptyState };
