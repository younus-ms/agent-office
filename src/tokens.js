'use strict';
/**
 * Token accounting: per provider credential, per user, per plan, per day.
 * A ledger entry is written for every agent run, so the calculator is a
 * projection of real usage rather than a guess.
 */
const { dayKey } = require('./util');

function entriesForDay(state, day) {
  return state.tokenLedger.filter((e) => e.day === day);
}

function usageForProvider(state, providerId, day) {
  return entriesForDay(state, day)
    .filter((e) => e.providerId === providerId)
    .reduce((sum, e) => sum + (e.tokens || 0), 0);
}

function usageForUser(state, userId, day) {
  return entriesForDay(state, day)
    .filter((e) => e.userId === userId)
    .reduce((sum, e) => sum + (e.tokens || 0), 0);
}

function usageForAgent(state, agentId, day) {
  return entriesForDay(state, day)
    .filter((e) => e.agentId === agentId)
    .reduce((sum, e) => sum + (e.tokens || 0), 0);
}

/**
 * Build the calculator rows: one row per provider key, plus one row per engine that
 * spends tokens without a provider key (the offline demo engine and local models).
 * `scopeUserId` limits the view to one user.
 */
function summary(state, { userId = null, timeZone = 'Africa/Cairo', alertPct = 80 } = {}) {
  const day = dayKey(new Date(), timeZone);
  const plans = state.plans || [];
  const users = state.users || [];
  const providers = state.providers || [];
  const dayEntries = entriesForDay(state, day).filter((e) => !userId || e.userId === userId);
  const rows = [];

  for (const p of providers) {
    if (userId && p.userId !== userId) continue;
    const used = dayEntries.filter((e) => e.providerId === p.id).reduce((s, e) => s + (e.tokens || 0), 0);
    const quota = Number(p.dailyQuota || 0);
    const user = users.find((u) => u.id === p.userId);
    const plan = user ? plans.find((pl) => pl.id === user.planId) : null;
    const planCap = plan ? Number(plan.dailyTokenCap || 0) : 0;
    const userUsed = p.userId ? usageForUser(state, p.userId, day) : 0;
    const remaining = quota > 0 ? Math.max(0, quota - used) : null;
    const pct = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : null;
    rows.push({
      providerId: p.id,
      userId: p.userId,
      username: user ? user.username : '',
      providerKey: p.providerKey,
      label: p.label,
      model: p.model,
      enabled: p.enabled !== false,
      quota,
      used,
      remaining,
      pct,
      alert: pct !== null && pct >= alertPct,
      planCap,
      userUsed,
      planAlert: planCap > 0 && userUsed >= planCap * (alertPct / 100),
      planPct: planCap > 0 ? Math.min(100, Math.round((userUsed / planCap) * 100)) : null,
      day,
    });
  }

  // Usage that has no provider key behind it: the offline engine and local models.
  const orphans = new Map();
  for (const e of dayEntries) {
    const hasProvider = e.providerId && providers.some((p) => p.id === e.providerId);
    if (hasProvider) continue;
    const key = e.providerKey || 'mock';
    const entry = orphans.get(key) || { used: 0, models: new Set() };
    entry.used += e.tokens || 0;
    if (e.model) entry.models.add(e.model);
    orphans.set(key, entry);
  }
  for (const [key, value] of orphans) {
    const user = userId ? users.find((u) => u.id === userId) : null;
    const plan = user ? plans.find((pl) => pl.id === user.planId) : null;
    const planCap = plan ? Number(plan.dailyTokenCap || 0) : 0;
    const userUsed = userId ? usageForUser(state, userId, day) : 0;
    rows.push({
      providerId: null,
      userId: userId || null,
      username: user ? user.username : '',
      providerKey: key,
      label: key === 'mock' ? 'offline' : key,
      model: [...value.models][0] || '',
      enabled: true,
      quota: 0,
      used: value.used,
      remaining: null,
      pct: null,
      alert: false,
      planCap,
      userUsed,
      planAlert: planCap > 0 && userUsed >= planCap * (alertPct / 100),
      planPct: planCap > 0 ? Math.min(100, Math.round((userUsed / planCap) * 100)) : null,
      day,
    });
  }

  const totalUsed = dayEntries.reduce((s, e) => s + (e.tokens || 0), 0);
  const totalQuota = rows.reduce((s, r) => s + (r.quota || 0), 0);
  return { day, rows, totalUsed, totalQuota, alertPct };
}

function addEntry(state, entry) {
  const day = entry.day || dayKey(new Date());
  const row = {
    id: entry.id || undefined,
    ts: new Date().toISOString(),
    day,
    userId: entry.userId || null,
    providerId: entry.providerId || null,
    agentId: entry.agentId || null,
    taskId: entry.taskId || null,
    providerKey: entry.providerKey || 'mock',
    model: entry.model || '',
    tokensIn: entry.tokensIn || 0,
    tokensOut: entry.tokensOut || 0,
    tokens: (entry.tokensIn || 0) + (entry.tokensOut || 0),
  };
  state.tokenLedger.push(row);
  // Keep the ledger bounded: 60 days of usage history is plenty for the calculator.
  if (state.tokenLedger.length > 20000) state.tokenLedger = state.tokenLedger.slice(-15000);
  return row;
}

function canSpend(state, { userId, providerId, agent, plan, estimated = 0, alertPct = 100 }) {
  const day = dayKey(new Date());
  if (agent && agent.dailyTokenLimit > 0) {
    const agentUsed = usageForAgent(state, agent.id, day);
    if (agentUsed + estimated > agent.dailyTokenLimit) {
      return { ok: false, reason: 'agent-limit', used: agentUsed, limit: agent.dailyTokenLimit };
    }
  }
  if (plan && plan.dailyTokenCap > 0) {
    const userUsed = usageForUser(state, userId, day);
    if (userUsed + estimated > plan.dailyTokenCap) {
      return { ok: false, reason: 'plan-limit', used: userUsed, limit: plan.dailyTokenCap };
    }
  }
  if (providerId) {
    const provider = state.providers.find((p) => p.id === providerId);
    if (provider && provider.dailyQuota > 0) {
      const used = usageForProvider(state, providerId, day);
      if (used + estimated > provider.dailyQuota) {
        return { ok: false, reason: 'provider-quota', used, limit: provider.dailyQuota };
      }
    }
  }
  return { ok: true };
}

module.exports = { summary, addEntry, canSpend, usageForProvider, usageForUser, usageForAgent, entriesForDay };
