'use strict';
/**
 * Users, plans, roles and the limits that are actually enforced.
 * A limit is checked at the moment of the action (create agent, add key, run task),
 * not only shown in the interface.
 */
const { id, now } = require('./util');
const { hashPassword, verifyPassword } = require('./crypto');

const ROLES = ['admin', 'manager', 'member'];
const ALL_FEATURES = ['office', 'kanban', 'logs', 'export', 'localEngines', 'multiUser', 'api'];

function defaultPlans() {
  return [
    {
      id: 'plan_free',
      name: { ar: 'مجاني', en: 'Free' },
      maxAgents: 3,
      maxProviders: 2,
      dailyTokenCap: 50000,
      features: ['office', 'kanban', 'logs'],
      price: { ar: '0', en: '0' },
      createdAt: now(),
    },
    {
      id: 'plan_pro',
      name: { ar: 'احترافي', en: 'Pro' },
      maxAgents: 10,
      maxProviders: 5,
      dailyTokenCap: 300000,
      features: ['office', 'kanban', 'logs', 'export', 'localEngines'],
      price: { ar: 'حسب الاتفاق', en: 'on request' },
      createdAt: now(),
    },
    {
      id: 'plan_business',
      name: { ar: 'أعمال', en: 'Business' },
      maxAgents: 30,
      maxProviders: 10,
      dailyTokenCap: 1000000,
      features: ALL_FEATURES.slice(),
      price: { ar: 'حسب الاتفاق', en: 'on request' },
      createdAt: now(),
    },
  ];
}

function planFor(state, user) {
  if (!user) return null;
  return state.plans.find((p) => p.id === user.planId) || state.plans.find((p) => p.id === 'plan_free') || null;
}

function hasFeature(state, user, feature) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const plan = planFor(state, user);
  return !!(plan && plan.features.includes(feature));
}

function agentCap(state, user) {
  if (user.role === 'admin') return Infinity;
  const plan = planFor(state, user);
  return plan ? plan.maxAgents : 0;
}

function providerCap(state, user) {
  if (user.role === 'admin') return Infinity;
  if (typeof user.providerCap === 'number' && user.providerCap >= 0) return user.providerCap;
  const plan = planFor(state, user);
  return plan ? plan.maxProviders : 0;
}

function tokenCap(state, user) {
  const plan = planFor(state, user);
  return plan ? plan.dailyTokenCap : 0;
}

function findUser(state, username) {
  const u = String(username || '').toLowerCase();
  return state.users.find((x) => x.username.toLowerCase() === u) || null;
}

function createUser(state, input, { config }) {
  const username = String(input.username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error('username must be 3-32 chars: a-z 0-9 . _ -');
  if (findUser(state, username)) throw new Error('username already exists');
  const password = String(input.password || '');
  if (password.length < 8) throw new Error('password must be at least 8 characters');
  const user = {
    id: id('usr'),
    username,
    displayName: String(input.displayName || input.username || '').slice(0, 60),
    role: ROLES.includes(input.role) ? input.role : 'member',
    planId: state.plans.find((p) => p.id === input.planId) ? input.planId : 'plan_free',
    providerCap: Number.isInteger(input.providerCap) && input.providerCap >= 0 ? input.providerCap : null,
    lang: input.lang === 'en' ? 'en' : 'ar',
    passwordHash: hashPassword(password),
    disabled: !!input.disabled,
    failedLogins: 0,
    lockedUntil: null,
    createdAt: now(),
    lastLoginAt: null,
  };
  state.users.push(user);
  return user;
}

function publicUser(state, user) {
  const plan = planFor(state, user);
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    planId: user.planId,
    planName: plan ? plan.name : null,
    providerCap: providerCap(state, user),
    lang: user.lang,
    disabled: !!user.disabled,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    providerCount: state.providers.filter((p) => p.userId === user.id).length,
    agentCount: state.agents.filter((a) => a.ownerUserId === user.id).length,
  };
}

function checkLogin(state, username, password) {
  const user = findUser(state, username);
  if (!user) return { ok: false, reason: 'bad-credentials' };
  if (user.disabled) return { ok: false, reason: 'disabled' };
  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    return { ok: false, reason: 'locked', until: user.lockedUntil };
  }
  if (!verifyPassword(password, user.passwordHash)) {
    user.failedLogins = (user.failedLogins || 0) + 1;
    if (user.failedLogins >= 8) {
      user.lockedUntil = new Date(Date.now() + 15 * 60000).toISOString();
      user.failedLogins = 0;
    }
    return { ok: false, reason: 'bad-credentials' };
  }
  user.failedLogins = 0;
  user.lockedUntil = null;
  user.lastLoginAt = now();
  return { ok: true, user };
}

function canManageUser(actor, target) {
  if (!actor) return false;
  if (actor.role === 'admin') return true;
  if (actor.role === 'manager') return target.role === 'member';
  return false;
}

module.exports = {
  ROLES, ALL_FEATURES, defaultPlans, planFor, hasFeature, agentCap, providerCap, tokenCap,
  findUser, createUser, publicUser, checkLogin, canManageUser,
};
