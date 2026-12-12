#!/usr/bin/env node
'use strict';
/**
 * Fill a running office with a small demo team so the interface is not empty.
 * Uses the public API, so it works exactly like the interface does.
 *
 *   node scripts/seed-demo.js
 *   OFFICE_URL=http://127.0.0.1:4173 OFFICE_ADMIN_USER=admin OFFICE_ADMIN_PASSWORD=... node scripts/seed-demo.js
 */
const fs = require('fs');
const path = require('path');

const BASE = (process.env.OFFICE_URL || 'http://127.0.0.1:' + (process.env.PORT || process.env.OFFICE_PORT || 4173)).replace(/\/+$/, '');
const DATA_DIR = process.env.OFFICE_DATA_DIR ? path.resolve(process.env.OFFICE_DATA_DIR) : path.join(__dirname, '..', 'data');

function readInitialPassword() {
  if (process.env.OFFICE_ADMIN_PASSWORD) return process.env.OFFICE_ADMIN_PASSWORD;
  const file = path.join(DATA_DIR, 'initial-admin.txt');
  if (!fs.existsSync(file)) return '';
  const match = /password:\s*(.+)/.exec(fs.readFileSync(file, 'utf8'));
  return match ? match[1].trim() : '';
}

async function main() {
  const username = process.env.OFFICE_ADMIN_USER || 'admin';
  const password = readInitialPassword();
  if (!password) {
    console.error('No admin password. Set OFFICE_ADMIN_PASSWORD or keep data/initial-admin.txt.');
    process.exit(1);
  }
  const login = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const loginBody = await login.json();
  if (!login.ok) {
    console.error('Login failed: ' + (loginBody.error || login.status));
    process.exit(1);
  }
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = loginBody.csrf;

  const call = async (method, url, body) => {
    const res = await fetch(BASE + url, {
      method,
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(url + ' -> ' + (json.error || res.status));
    return json;
  };

  const agents = [
    { name: 'Manager', role: 'manager, assigns work by skill', skills: 'manager, planning, review', engine: { type: 'mock' }, dailyTokenLimit: 40000 },
    { name: 'Marketing', role: 'marketing writer', skills: 'marketing, writing, seo', engine: { type: 'mock' }, dailyTokenLimit: 25000 },
    { name: 'Reviewer', role: 'review and editing', skills: 'review, editing', engine: { type: 'mock' }, dailyTokenLimit: 15000 },
    { name: 'Researcher', role: 'research analyst', skills: 'research, analysis', engine: { type: 'mock' }, dailyTokenLimit: 20000 },
  ];
  const state = await call('GET', '/api/bootstrap');
  const existing = new Set(state.agents.map((a) => a.name));
  for (const agent of agents) {
    if (existing.has(agent.name)) continue;
    await call('POST', '/api/agents', agent);
    console.log('agent: ' + agent.name);
  }
  const dispatch = await call('POST', '/api/tasks/dispatch', {
    title: 'Demo: write a short marketing plan',
    description: 'Write a three month marketing plan for a small software product.',
    requiredSkills: 'marketing',
    run: true,
  });
  console.log('task: ' + dispatch.task.id + ' assigned to ' + dispatch.task.assignedAgentName);
  console.log('done. open ' + BASE);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
