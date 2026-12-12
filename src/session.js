'use strict';
/**
 * Cookie sessions with a CSRF token per session.
 * Only a hash of the session id is stored, so a copy of office.json cannot be
 * replayed as a valid login.
 */
const crypto = require('crypto');
const { token, now } = require('./util');

function hashSid(sid) {
  return crypto.createHash('sha256').update(String(sid)).digest('hex');
}

class Sessions {
  constructor({ store, config, log }) {
    this.store = store;
    this.config = config;
    this.log = log;
    setInterval(() => this.prune(), 10 * 60000).unref();
  }

  create(user, req) {
    const sid = token(32);
    const session = {
      id: hashSid(sid),
      userId: user.id,
      csrf: token(24),
      createdAt: now(),
      lastSeen: now(),
      expiresAt: new Date(Date.now() + this.config.sessionHours * 3600000).toISOString(),
      ip: req.clientIp || null,
      ua: String(req.headers['user-agent'] || '').slice(0, 120),
    };
    this.store.data.sessions.push(session);
    this.store.flush();
    return { sid, csrf: session.csrf, session };
  }

  get(sid) {
    if (!sid) return null;
    const id = hashSid(sid);
    const session = this.store.data.sessions.find((s) => s.id === id);
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() < Date.now()) {
      this.destroy(sid);
      return null;
    }
    session.lastSeen = now();
    session.expiresAt = new Date(Date.now() + this.config.sessionHours * 3600000).toISOString();
    return session;
  }

  destroy(sid) {
    const id = hashSid(sid);
    const before = this.store.data.sessions.length;
    this.store.data.sessions = this.store.data.sessions.filter((s) => s.id !== id);
    if (this.store.data.sessions.length !== before) this.store.flush();
  }

  destroyForUser(userId) {
    this.store.data.sessions = this.store.data.sessions.filter((s) => s.userId !== userId);
    this.store.flush();
  }

  prune() {
    const before = this.store.data.sessions.length;
    const cutoff = Date.now();
    this.store.data.sessions = this.store.data.sessions.filter((s) => new Date(s.expiresAt).getTime() > cutoff);
    if (this.store.data.sessions.length !== before) this.store.flush();
  }
}

module.exports = { Sessions, hashSid };
