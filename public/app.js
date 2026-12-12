'use strict';
/* Agent Office - full interface. Vanilla JS, no build step, no framework. */

const S = {
  lang: 'ar',
  dir: 'rtl',
  catalog: { ar: {}, en: {} },
  t: (k) => k,
  data: null,
  view: 'office',
  selectedAgentId: null,
  liveTimer: null,
  taskFilter: 'all',
  logLevel: '',
};

/* ---------- helpers ---------- */
function esc(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function fmtNum(n) {
  try { return new Intl.NumberFormat('en-US').format(Number(n) || 0); }
  catch { return String(n || 0); }
}
function fmtTime(iso) {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    const p = (x) => String(x).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  } catch { return iso; }
}
function toast(msg, kind) {
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || '');
  el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
function t(key, vars) {
  let text = (S.catalog[S.lang] && S.catalog[S.lang][key]) || (S.catalog.ar && S.catalog.ar[key]) || key;
  if (vars) for (const k of Object.keys(vars)) text = text.split('{' + k + '}').join(vars[k]);
  return text;
}
function el(id) { return document.getElementById(id); }

async function api(path, opts = {}) {
  const headers = Object.assign({ 'content-type': 'application/json' }, opts.headers || {});
  if (S.csrf && opts.method && opts.method !== 'GET') headers['x-csrf-token'] = S.csrf;
  const res = await fetch(path, Object.assign({ credentials: 'same-origin' }, opts, { headers }));
  let body = null;
  try { body = await res.json(); } catch { body = {}; }
  if (!res.ok) {
    const msg = body && (body.errorKey ? t(body.errorKey) : body.error) || ('HTTP ' + res.status);
    const err = new Error(msg);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

/* ---------- boot ---------- */
async function boot() {
  const savedLang = localStorage.getItem('ao_lang');
  try {
    const i18n = await api('/api/i18n' + (savedLang ? '?lang=' + savedLang : ''));
    S.catalog = i18n.catalog;
    setLang(i18n.lang, false);
  } catch {
    setLang(savedLang || 'ar', false);
  }
  try {
    await loadBootstrap();
    showApp();
  } catch (err) {
    if (err.status === 401) showLogin();
    else {
      document.body.innerHTML = '<div class="login-wrap"><div class="card">' + esc(err.message) + '</div></div>';
    }
  }
}

function updateWhoami() {
  if (!S.data || !S.data.me) return;
  const me = S.data.me;
  const who = el('whoami');
  if (who) who.textContent = (me.displayName || me.username) + ' - ' + t('users.role.' + me.role);
}

function setLang(lang, persist = true) {
  S.lang = lang === 'en' ? 'en' : 'ar';
  S.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.lang = S.lang;
  document.documentElement.dir = S.dir;
  if (persist) localStorage.setItem('ao_lang', S.lang);
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    node.textContent = t(node.getAttribute('data-i18n'));
  });
  const toggle = el('lang-toggle');
  if (toggle) toggle.textContent = S.lang === 'ar' ? 'English' : 'العربية';
  const llogin = el('login-lang');
  if (llogin) llogin.textContent = S.lang === 'ar' ? 'English' : 'العربية';
  updateWhoami();
  if (S.data) renderAll();
}

async function loadBootstrap() {
  const data = await api('/api/bootstrap');
  S.data = data;
  S.csrf = data.me.csrf;
  if (!localStorage.getItem('ao_lang')) setLang(data.me.lang || data.settings.defaultLanguage, false);
  if (data.me.siteName) { /* site name comes from settings */ }
}

function showLogin() {
  el('app').classList.add('hidden');
  el('login').classList.remove('hidden');
  el('login-brand').textContent = (S.data && S.data.settings && S.data.settings.siteName) || 'Agent Office';
  el('login-sub').textContent = t('auth.subtitle');
  el('login-error').classList.add('hidden');
  if (S.data && S.data.settings && S.data.settings.allowSelfSignup) el('signup-box').classList.remove('hidden');
  setLang(S.lang, false);
}

function showApp() {
  el('login').classList.add('hidden');
  el('app').classList.remove('hidden');
  const site = S.data.settings.siteName || 'Agent Office';
  document.title = site;
  el('brand-name').textContent = site;
  el('avatar').textContent = (S.data.me.displayName || S.data.me.username || '?').slice(0, 1).toUpperCase();
  el('whoami').textContent = (S.data.me.displayName || S.data.me.username) + ' · ' + t('users.role.' + S.data.me.role);
  renderNav();
  renderAll();
  startLive();
}

function startLive() {
  if (S.liveTimer) clearInterval(S.liveTimer);
  S.liveTimer = setInterval(async () => {
    if (document.hidden) return;
    try {
      const live = await api('/api/live');
      S.data.agents = live.agents;
      S.data.tasks = live.tasks;
      S.data.tokens = live.tokens;
      if (S.view === 'office') renderOffice();
      if (S.view === 'tasks') renderTasks();
      if (S.view === 'tokens') renderTokens();
    } catch { /* stay quiet on a failed poll */ }
  }, 4000);
}

/* ---------- navigation ---------- */
const VIEWS = ['office', 'tasks', 'agents', 'providers', 'tokens', 'users', 'plans', 'logs', 'settings'];
function availableViews() {
  const me = S.data.me;
  const list = ['office', 'tasks', 'agents', 'providers', 'tokens'];
  if (me.role !== 'member') list.push('users');
  if (me.role === 'admin') list.push('plans', 'logs', 'settings');
  else if (me.role === 'manager') list.push('logs');
  return list;
}
function renderNav() {
  const nav = el('nav');
  nav.innerHTML = availableViews().map((v) =>
    '<button data-view="' + v + '" class="' + (S.view === v ? 'active' : '') + '">' + esc(t('nav.' + v)) + '</button>'
  ).join('') + '<a class="btn ghost sm" href="/light" style="align-self:center">' + esc(t('nav.light')) + '</a>';
  nav.querySelectorAll('button[data-view]').forEach((b) => {
    b.addEventListener('click', () => {
      S.view = b.getAttribute('data-view');
      renderNav();
      renderAll();
    });
  });
}

function renderAll() {
  if (!S.data) return;
  const view = el('view');
  const map = {
    office: renderOffice, tasks: renderTasks, agents: renderAgents, providers: renderProviders,
    tokens: renderTokens, users: renderUsers, plans: renderPlans, logs: renderLogs, settings: renderSettings,
  };
  view.innerHTML = '';
  (map[S.view] || renderOffice)();
}

/* ---------- office view ---------- */
function statusOf(agent) {
  if (agent.paused) return { key: 'office.paused', cls: 'warn', color: '#d08a1c' };
  const running = S.data.tasks.some((x) => x.assignedAgentId === agent.id && x.status === 'running');
  if (running) return { key: 'office.busy', cls: 'info', color: '#2f5bea' };
  return { key: 'office.idle', cls: 'ok', color: '#10804f' };
}

function truncate(text, max) {
  const t = String(text || '');
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

function deskSvg(agent, index) {
  const col = index % 4;
  const row = Math.floor(index / 4);
  const x = 24 + col * 192;
  const y = 34 + row * 150;
  const w = 172, h = 128;
  const st = statusOf(agent);
  const used = agent.tokensToday || 0;
  const limit = agent.dailyTokenLimit || 0;
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const barColor = pct >= 90 ? '#b3261e' : pct >= 70 ? '#d08a1c' : agent.color;
  const selected = S.selectedAgentId === agent.id ? ' selected' : '';
  const barWidth = Math.max(3, Math.round((w - 24) * (limit > 0 ? pct / 100 : 0.05)));
  return '' +
    '<g class="desk-group' + selected + '" data-agent="' + esc(agent.id) + '">' +
      '<rect class="desk-outline" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="12" fill="#ffffff" stroke="#dde3ec" stroke-width="1.5"/>' +
      '<rect class="desk-top" x="' + (x + 10) + '" y="' + (y + 10) + '" width="' + (w - 20) + '" height="32" rx="8" fill="' + esc(agent.color) + '" opacity="0.13"/>' +
      '<rect x="' + (x + 16) + '" y="' + (y + 44) + '" width="34" height="24" rx="3" fill="#e7ecf5" stroke="#cfd8e6"/>' +
      '<rect x="' + (x + 20) + '" y="' + (y + 48) + '" width="26" height="16" rx="2" fill="' + esc(agent.color) + '" opacity="0.5"/>' +
      '<circle cx="' + (x + w - 18) + '" cy="' + (y + 26) + '" r="5" fill="' + st.color + '"/>' +
      '<text class="desk-label" direction="ltr" x="' + (x + 12) + '" y="' + (y + 84) + '">' + esc(truncate(agent.name, 18)) + '</text>' +
      '<text class="desk-role" direction="ltr" x="' + (x + 12) + '" y="' + (y + 99) + '">' + esc(truncate(agent.role, 26)) + '</text>' +
      '<rect x="' + (x + 12) + '" y="' + (y + 105) + '" width="' + (w - 24) + '" height="5" rx="2.5" fill="#e9edf4"/>' +
      '<rect x="' + (x + 12) + '" y="' + (y + 105) + '" width="' + barWidth + '" height="5" rx="2.5" fill="' + barColor + '"/>' +
      '<text class="desk-meta" direction="ltr" x="' + (x + 12) + '" y="' + (y + 120) + '">' + fmtNum(used) + (limit ? ' / ' + fmtNum(limit) : '') + ' ' + esc(t('task.tokens')) + '</text>' +
    '</g>';
}

function emptyDeskSvg(index) {
  const col = index % 4;
  const row = Math.floor(index / 4);
  const x = 24 + col * 192;
  const y = 34 + row * 150;
  return '<g class="desk-group" data-add-desk="1">' +
    '<rect x="' + x + '" y="' + y + '" width="172" height="128" rx="12" fill="#fbfcfe" stroke="#d9e0ea" stroke-dasharray="6 5"/>' +
    '<text x="' + (x + 86) + '" y="' + (y + 60) + '" text-anchor="middle" font-size="26" fill="#b8c3d4">+</text>' +
    '<text class="desk-meta" x="' + (x + 86) + '" y="' + (y + 84) + '" text-anchor="middle">' + esc(t('agent.new')) + '</text>' +
    '</g>';
}

function deskCardHtml(agent) {
  const st = statusOf(agent);
  const used = agent.tokensToday || 0;
  const limit = agent.dailyTokenLimit || 0;
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const selected = S.selectedAgentId === agent.id ? ' style="border-color:var(--brand);box-shadow:0 0 0 2px #d7e0ff"' : '';
  return '<div class="kcard" data-agent="' + esc(agent.id) + '"' + selected + '>' +
    '<div class="row between"><strong>' + esc(agent.name) + '</strong>' +
      '<span class="badge ' + st.cls + '">' + esc(t(st.key)) + '</span></div>' +
    '<div class="tiny muted">' + esc(agent.role) + '</div>' +
    '<div class="bar ' + (pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : '') + '" style="margin-top:8px"><i style="width:' + pct + '%"></i></div>' +
    '<div class="tiny muted" style="margin-top:4px">' + fmtNum(used) + (limit ? ' / ' + fmtNum(limit) : '') + ' ' + esc(t('task.tokens')) + '</div>' +
  '</div>';
}

function renderOffice() {
  const view = el('view');
  const agents = S.data.agents;
  if (agents.length && !agents.some((a) => a.id === S.selectedAgentId)) S.selectedAgentId = agents[0].id;
  const desks = [];
  for (let i = 0; i < Math.max(8, agents.length + (agents.length < 8 ? 1 : 0)); i++) {
    desks.push(agents[i] ? deskSvg(agents[i], i) : emptyDeskSvg(i));
  }
  const rows = Math.max(2, Math.ceil(desks.length / 4));
  const height = 34 + rows * 150 + 10;
  const selected = agents.find((a) => a.id === S.selectedAgentId) || null;
  const done = S.data.tasks.filter((x) => x.status === 'done').length;

  view.innerHTML = '' +
    '<div class="page-head">' +
      '<div><h1>' + esc(t('office.title')) + '</h1><p class="muted small">' + esc(t('office.subtitle')) + '</p></div>' +
      '<div class="row">' +
        '<span class="badge">' + esc(t('office.desks')) + ' ' + agents.length + '</span>' +
        '<span class="badge ok">' + esc(t('office.tasksDone')) + ' ' + done + '</span>' +
      '</div>' +
    '</div>' +
    '<div class="card" style="margin-bottom:14px">' +
      '<div class="row" style="align-items:flex-start">' +
        '<div class="grow">' +
          '<label class="field"><span>' + esc(t('light.ask')) + '</span>' +
            '<textarea id="dispatch-text" placeholder="' + esc(t('office.requestPlaceholder')) + '" style="min-height:64px"></textarea></label>' +
        '</div>' +
        '<div style="width:230px">' +
          '<label class="field"><span>' + esc(t('office.skills')) + '</span>' +
            '<input type="text" id="dispatch-skills" placeholder="marketing, writing"></label>' +
          '<button class="btn primary" id="dispatch-btn" style="width:100%">' + esc(t('office.dispatch')) + '</button>' +
        '</div>' +
      '</div>' +
      '<div id="dispatch-result" class="small muted"></div>' +
    '</div>' +
    '<div class="grid office">' +
      '<div class="card">' +
        '<div class="room-wrap">' +
        (window.innerWidth < 700
          ? '<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;padding:2px">' +
            agents.map(deskCardHtml).join('') +
            '<div class="kcard" data-add-desk="1" style="display:grid;place-items:center;min-height:88px;color:#b8c3d4">+ ' + esc(t('agent.new')) + '</div>' +
            '</div>'
          : '<svg class="room" viewBox="0 0 800 ' + height + '" role="img" dir="ltr" aria-label="' + esc(t('office.desks')) + '">' +
            '<rect x="0" y="0" width="800" height="' + height + '" fill="none"/>' +
            '<rect x="8" y="10" width="784" height="' + (height - 18) + '" rx="16" fill="#f7f9fc" stroke="#e6ebf2"/>' +
            desks.join('') +
            '</svg>') +
        '<div class="room-legend">' +
          '<span><i class="dot" style="background:#10804f"></i> ' + esc(t('office.idle')) + '</span>' +
          '<span><i class="dot" style="background:#2f5bea"></i> ' + esc(t('office.busy')) + '</span>' +
          '<span><i class="dot" style="background:#d08a1c"></i> ' + esc(t('office.paused')) + '</span>' +
          '<span>' + esc(t('office.clickDesk')) + '</span>' +
        '</div></div>' +
      '</div>' +
      '<div id="agent-panel">' + agentPanelHtml(selected) + '</div>' +
    '</div>';

  view.querySelectorAll('[data-agent]').forEach((g) => {
    g.addEventListener('click', () => {
      S.selectedAgentId = g.getAttribute('data-agent');
      renderOffice();
    });
  });
  view.querySelectorAll('[data-add-desk]').forEach((g) => g.addEventListener('click', () => agentModal(null)));
  const btn = el('dispatch-btn');
  if (btn) btn.addEventListener('click', dispatchRequest);
  bindAgentPanel();
}

function agentPanelHtml(agent) {
  if (!agent) {
    const empty = !S.data.agents.length;
    return '<div class="card"><h2>' + esc(t('nav.agents')) + '</h2>' +
      '<p class="muted small">' + esc(t(empty ? 'office.noAgents' : 'office.clickDesk')) + '</p>' +
      '<button class="btn primary" id="panel-add">' + esc(t('agent.new')) + '</button></div>';
  }
  const st = statusOf(agent);
  const used = agent.tokensToday || 0;
  const limit = agent.dailyTokenLimit || 0;
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return '<div class="card">' +
    '<div class="row between"><h2 style="margin:0">' + esc(agent.name) + '</h2>' +
      '<span class="badge ' + st.cls + '">' + esc(t(st.key)) + '</span></div>' +
    '<p class="small muted" style="margin:4px 0 10px">' + esc(agent.role) + '</p>' +
    '<div style="margin-bottom:8px">' + (agent.skills || []).map((s) => '<span class="chip">' + esc(s) + '</span>').join('') + '</div>' +
    '<table class="tbl" style="font-size:13px">' +
      '<tr><td class="muted">' + esc(t('agent.engine')) + '</td><td>' + esc(engineLabel(agent)) + '</td></tr>' +
      '<tr><td class="muted">' + esc(t('agent.model')) + '</td><td class="mono">' + esc(agent.engine.model || '-') + '</td></tr>' +
      '<tr><td class="muted">' + esc(t('agent.folder')) + '</td><td class="mono">' + esc(agent.folder) + '</td></tr>' +
      '<tr><td class="muted">' + esc(t('agent.owner')) + '</td><td>' + esc(agent.ownerName || '-') + '</td></tr>' +
    '</table>' +
    '<div style="margin:10px 0 4px" class="row between small"><span class="muted">' + esc(t('agent.tokens')) + '</span>' +
      '<span>' + fmtNum(used) + (limit ? ' / ' + fmtNum(limit) : '') + '</span></div>' +
    '<div class="bar ' + (pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : '') + '"><i style="width:' + pct + '%"></i></div>' +
    '<label class="field" style="margin-top:12px"><span>' + esc(t('agent.memory')) + '</span>' +
      '<textarea id="panel-memory" class="code" style="min-height:90px">' + esc(agent.memory || '') + '</textarea></label>' +
    '<div class="row">' +
      '<button class="btn primary sm" id="panel-save-memory">' + esc(t('common.save')) + '</button>' +
      '<button class="btn sm" id="panel-run">' + esc(t('task.run')) + '</button>' +
      '<button class="btn sm" id="panel-edit">' + esc(t('common.edit')) + '</button>' +
      '<button class="btn sm" id="panel-toggle">' + esc(t(agent.paused ? 'agent.resume' : 'agent.pause')) + '</button>' +
      '<button class="btn danger sm" id="panel-delete">' + esc(t('common.delete')) + '</button>' +
    '</div>' +
    '<div class="row" style="margin-top:10px"><button class="btn ghost sm" id="panel-files">' + esc(t('agent.files')) + '</button></div>' +
  '</div>';
}

function engineLabel(agent) {
  const type = agent.engine.type;
  const base = t('engine.' + (type === 'openai' ? 'openai' : type === 'local' ? 'local' : type === 'anthropic' ? 'anthropic' : type === 'gemini' ? 'gemini' : 'mock'));
  if (type === 'openai' && agent.engine.providerKey) return base + ' · ' + agent.engine.providerKey;
  return base;
}

function bindAgentPanel() {
  const add = el('panel-add');
  if (add) add.addEventListener('click', () => agentModal(null));
  const agent = S.data.agents.find((a) => a.id === S.selectedAgentId);
  if (!agent) return;
  const save = el('panel-save-memory');
  if (save) save.addEventListener('click', async () => {
    try {
      await api('/api/agents/' + agent.id, { method: 'PATCH', body: JSON.stringify({ memory: el('panel-memory').value }) });
      toast(t('agent.memorySaved'), 'ok');
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  });
  const run = el('panel-run');
  if (run) run.addEventListener('click', () => taskModal({ assignedAgentId: agent.id }));
  const edit = el('panel-edit');
  if (edit) edit.addEventListener('click', () => agentModal(agent));
  const toggle = el('panel-toggle');
  if (toggle) toggle.addEventListener('click', async () => {
    try {
      await api('/api/agents/' + agent.id, { method: 'PATCH', body: JSON.stringify({ paused: !agent.paused }) });
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  });
  const del = el('panel-delete');
  if (del) del.addEventListener('click', async () => {
    if (!confirm(t('agent.deleteConfirm'))) return;
    try {
      await api('/api/agents/' + agent.id, { method: 'DELETE' });
      S.selectedAgentId = null;
      toast(t('agent.deleted'), 'ok');
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  });
  const files = el('panel-files');
  if (files) files.addEventListener('click', () => filesModal(agent));
}

async function dispatchRequest() {
  const text = el('dispatch-text').value.trim();
  const skills = el('dispatch-skills').value;
  if (!text) return;
  const firstLine = text.split('\n')[0].slice(0, 90);
  const body = {
    title: firstLine,
    description: text,
    requiredSkills: skills,
    run: true,
  };
  try {
    const res = await api('/api/tasks/dispatch', { method: 'POST', body: JSON.stringify(body) });
    const name = res.task.assignedAgentName;
    el('dispatch-result').innerHTML = name
      ? '<span class="badge info">' + esc(t('task.dispatchResult', { agent: name })) + '</span>'
      : '<span class="badge warn">' + esc(t('task.noAgentForSkills')) + '</span>';
    el('dispatch-text').value = '';
    await refresh();
  } catch (err) { toast(err.message, 'bad'); }
}

async function refresh() {
  await loadBootstrap();
  renderAll();
}

/* ---------- tasks ---------- */
const TASK_COLUMNS = [
  { key: 'queued', label: 'task.queued', cls: '' },
  { key: 'running', label: 'task.running', cls: 'info' },
  { key: 'done', label: 'task.done', cls: 'ok' },
  { key: 'failed', label: 'task.failed', cls: 'bad' },
];

function taskCard(task) {
  const agent = S.data.agents.find((a) => a.id === task.assignedAgentId);
  return '<div class="kcard" data-task="' + esc(task.id) + '">' +
    '<div class="t">' + esc(task.title) + '</div>' +
    '<div class="m">' +
      '<span>' + esc(agent ? agent.name : (task.assignedAgentName || '-')) + '</span>' +
      (task.tokensUsed ? '<span>' + fmtNum(task.tokensUsed) + ' ' + esc(t('task.tokens')) + '</span>' : '') +
      '<span>' + esc(fmtTime(task.createdAt)) + '</span>' +
    '</div>' +
    (task.status === 'failed' && task.error ? '<div class="tiny" style="color:var(--bad);margin-top:4px">' + esc(task.error.slice(0, 90)) + '</div>' : '') +
    (task.status === 'blocked' ? '<div class="tiny" style="color:var(--warn);margin-top:4px">' + esc(task.error || '') + '</div>' : '') +
  '</div>';
}

function renderTasks() {
  const view = el('view');
  const tasks = S.data.tasks;
  const cols = TASK_COLUMNS.map((c) => {
    const list = tasks.filter((x) => x.status === c.key || (c.key === 'failed' && x.status === 'blocked'));
    return '<div class="kcol"><h4><span>' + esc(t(c.label)) + '</span><span>' + list.length + '</span></h4>' +
      (list.length ? list.map(taskCard).join('') : '<div class="tiny muted" style="padding:8px">' + esc(t('task.empty')) + '</div>') +
      '</div>';
  }).join('');
  view.innerHTML = '' +
    '<div class="page-head"><div><h1>' + esc(t('nav.tasks')) + '</h1>' +
      '<p class="muted small">' + esc(t('office.subtitle')) + '</p></div>' +
      '<button class="btn primary" id="new-task">' + esc(t('task.new')) + '</button></div>' +
    '<div class="kanban">' + cols + '</div>';
  el('new-task').addEventListener('click', () => taskModal({}));
  view.querySelectorAll('[data-task]').forEach((c) => {
    c.addEventListener('click', () => taskDetail(c.getAttribute('data-task')));
  });
}

function taskDetail(taskId) {
  const task = S.data.tasks.find((x) => x.id === taskId);
  if (!task) return;
  const agents = S.data.agents;
  const body = '' +
    '<div class="row" style="margin-bottom:8px">' +
      '<span class="badge ' + (task.status === 'done' ? 'ok' : task.status === 'failed' ? 'bad' : task.status === 'running' ? 'info' : '') + '">' + esc(t('task.' + task.status) || task.status) + '</span>' +
      (task.model ? '<span class="badge">' + esc(task.model) + '</span>' : '') +
      (task.tokensUsed ? '<span class="badge">' + fmtNum(task.tokensUsed) + ' ' + esc(t('task.tokens')) + '</span>' : '') +
    '</div>' +
    '<p class="small muted">' + esc(task.description || '') + '</p>' +
    (task.requiredSkills && task.requiredSkills.length ? '<div style="margin-bottom:8px">' + task.requiredSkills.map((s) => '<span class="chip">' + esc(s) + '</span>').join('') + '</div>' : '') +
    (task.error ? '<div class="badge bad" style="margin-bottom:8px">' + esc(task.error) + '</div>' : '') +
    '<h3>' + esc(t('task.output')) + '</h3>' +
    '<div class="output">' + esc(task.output || '-') + '</div>' +
    '<div class="row" style="margin-top:12px">' +
      '<select id="detail-agent" style="max-width:240px">' + agents.map((a) =>
        '<option value="' + esc(a.id) + '"' + (a.id === task.assignedAgentId ? ' selected' : '') + '>' + esc(a.name) + '</option>').join('') + '</select>' +
      '<button class="btn" id="detail-assign">' + esc(t('task.assign')) + '</button>' +
      '<button class="btn primary" id="detail-run">' + esc(task.status === 'failed' ? 'task.retry' : 'task.run') + '</button>' +
    '</div>';
  modal(t('task.details'), body, () => {
    el('detail-assign').addEventListener('click', async () => {
      try {
        await api('/api/tasks/' + task.id + '/assign', { method: 'POST', body: JSON.stringify({ agentId: el('detail-agent').value }) });
        closeModal();
        await refresh();
      } catch (err) { toast(err.message, 'bad'); }
    });
    el('detail-run').addEventListener('click', async () => {
      try {
        await api('/api/tasks/' + task.id + '/run', { method: 'POST', body: '{}' });
        closeModal();
        toast(t('task.running'), 'ok');
        await refresh();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

function taskModal(preset) {
  const agents = S.data.agents;
  const body = '' +
    '<label class="field"><span>' + esc(t('task.title')) + '</span><input type="text" id="tm-title" value="' + esc(preset.title || '') + '"></label>' +
    '<label class="field"><span>' + esc(t('task.description')) + '</span><textarea id="tm-desc" style="min-height:110px">' + esc(preset.description || '') + '</textarea></label>' +
    '<div class="inline-form">' +
      '<label class="field"><span>' + esc(t('task.requiredSkills')) + '</span><input type="text" id="tm-skills" placeholder="marketing, writing"></label>' +
      '<label class="field"><span>' + esc(t('common.role')) + '</span><select id="tm-agent">' +
        '<option value="">' + esc(t('office.manager')) + ' (auto)</option>' +
        agents.map((a) => '<option value="' + esc(a.id) + '"' + (preset.assignedAgentId === a.id ? ' selected' : '') + '>' + esc(a.name) + '</option>').join('') +
      '</select></label>' +
    '</div>' +
    '<div class="row" style="margin-top:8px"><button class="btn primary" id="tm-save">' + esc(t('common.save')) + '</button>' +
    '<button class="btn" id="tm-cancel">' + esc(t('common.cancel')) + '</button></div>';
  modal(t('task.new'), body, () => {
    el('tm-cancel').addEventListener('click', closeModal);
    el('tm-save').addEventListener('click', async () => {
      const title = el('tm-title').value.trim();
      if (!title) return toast(t('errors.validation'), 'bad');
      const payload = {
        title,
        description: el('tm-desc').value,
        requiredSkills: el('tm-skills').value,
        assignedAgentId: el('tm-agent').value || null,
        run: true,
      };
      try {
        await api('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
        closeModal();
        await refresh();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

/* ---------- agents ---------- */
function renderAgents() {
  const view = el('view');
  const agents = S.data.agents;
  const rows = agents.map((a) => {
    const st = statusOf(a);
    return '<tr>' +
      '<td><strong>' + esc(a.name) + '</strong><div class="tiny muted">' + esc(a.role) + '</div></td>' +
      '<td>' + (a.skills || []).map((s) => '<span class="chip">' + esc(s) + '</span>').join('') + '</td>' +
      '<td class="small">' + esc(engineLabel(a)) + '</td>' +
      '<td class="small mono">' + esc(a.engine.model || '-') + '</td>' +
      '<td class="small">' + fmtNum(a.tokensToday) + (a.dailyTokenLimit ? ' / ' + fmtNum(a.dailyTokenLimit) : '') + '</td>' +
      '<td><span class="badge ' + st.cls + '">' + esc(t(st.key)) + '</span></td>' +
      '<td class="row" style="gap:6px">' +
        '<button class="btn sm" data-edit="' + esc(a.id) + '">' + esc(t('common.edit')) + '</button>' +
        '<button class="btn sm" data-run="' + esc(a.id) + '">' + esc(t('task.run')) + '</button>' +
        '<button class="btn danger sm" data-del="' + esc(a.id) + '">' + esc(t('common.delete')) + '</button>' +
      '</td></tr>';
  }).join('');
  view.innerHTML = '' +
    '<div class="page-head"><div><h1>' + esc(t('nav.agents')) + '</h1>' +
      '<p class="muted small">' + esc(t('agent.skillsHint')) + '</p></div>' +
      '<button class="btn primary" id="new-agent">' + esc(t('agent.new')) + '</button></div>' +
    '<div class="card"><div class="table-wrap"><table class="tbl">' +
      '<thead><tr><th>' + esc(t('common.name')) + '</th><th>' + esc(t('agent.skills')) + '</th>' +
      '<th>' + esc(t('agent.engine')) + '</th><th>' + esc(t('agent.model')) + '</th>' +
      '<th>' + esc(t('agent.tokens')) + '</th><th>' + esc(t('common.status')) + '</th><th></th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="7" class="empty">' + esc(t('office.noAgents')) + '</td></tr>') + '</tbody>' +
    '</table></div></div>';
  el('new-agent').addEventListener('click', () => agentModal(null));
  view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
    agentModal(agents.find((a) => a.id === b.getAttribute('data-edit')));
  }));
  view.querySelectorAll('[data-run]').forEach((b) => b.addEventListener('click', () => {
    taskModal({ assignedAgentId: b.getAttribute('data-run') });
  }));
  view.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(t('agent.deleteConfirm'))) return;
    try {
      await api('/api/agents/' + b.getAttribute('data-del'), { method: 'DELETE' });
      toast(t('agent.deleted'), 'ok');
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  }));
}

function agentModal(agent) {
  const isNew = !agent;
  const providers = S.data.providers;
  const a = agent || { name: '', role: '', skills: [], engine: { type: 'mock', model: '', providerId: null, baseUrl: '' }, dailyTokenLimit: 0, memory: '' };
  const engineOptions = ['mock', 'openai', 'local', 'anthropic', 'gemini'].map((type) =>
    '<option value="' + type + '"' + (a.engine.type === type ? ' selected' : '') + '>' + esc(t('engine.' + (type === 'openai' ? 'openai' : type))) + '</option>').join('');
  const body = '' +
    '<label class="field"><span>' + esc(t('agent.name')) + '</span><input type="text" id="am-name" value="' + esc(a.name) + '"></label>' +
    '<label class="field"><span>' + esc(t('agent.roleLabel')) + '</span><input type="text" id="am-role" value="' + esc(a.role) + '"></label>' +
    '<label class="field"><span>' + esc(t('agent.skills')) + '</span><input type="text" id="am-skills" value="' + esc((a.skills || []).join(', ')) + '" placeholder="' + esc(t('agent.skillsHint')) + '"></label>' +
    '<div class="inline-form">' +
      '<label class="field"><span>' + esc(t('agent.engine')) + '</span><select id="am-engine">' + engineOptions + '</select></label>' +
      '<label class="field"><span>' + esc(t('agent.model')) + '</span><input type="text" id="am-model" value="' + esc(a.engine.model || '') + '"></label>' +
      '<label class="field"><span>' + esc(t('provider.apiKey')) + '</span><select id="am-provider"><option value="">-</option>' +
        providers.map((p) => '<option value="' + esc(p.id) + '"' + (a.engine.providerId === p.id ? ' selected' : '') + '>' + esc(p.label + ' (' + p.providerKey + ')') + '</option>').join('') +
      '</select></label>' +
      '<label class="field"><span>' + esc(t('agent.dailyLimit')) + '</span><input type="number" id="am-limit" min="0" value="' + (a.dailyTokenLimit || 0) + '"></label>' +
    '</div>' +
    '<label class="field"><span>' + esc(t('agent.memory')) + '</span><textarea id="am-memory" class="code" style="min-height:100px">' + esc(a.memory || '') + '</textarea></label>' +
    '<div class="row"><button class="btn primary" id="am-save">' + esc(t('common.save')) + '</button>' +
    '<button class="btn" id="am-cancel">' + esc(t('common.cancel')) + '</button></div>';
  modal(isNew ? t('agent.new') : t('common.edit'), body, () => {
    el('am-cancel').addEventListener('click', closeModal);
    el('am-save').addEventListener('click', async () => {
      const payload = {
        name: el('am-name').value.trim(),
        role: el('am-role').value.trim(),
        skills: el('am-skills').value,
        dailyTokenLimit: Number(el('am-limit').value || 0),
        memory: el('am-memory').value,
        engine: {
          type: el('am-engine').value,
          model: el('am-model').value.trim(),
          providerId: el('am-provider').value || null,
        },
      };
      if (!payload.name) return toast(t('errors.validation'), 'bad');
      try {
        if (isNew) await api('/api/agents', { method: 'POST', body: JSON.stringify(payload) });
        else await api('/api/agents/' + agent.id, { method: 'PATCH', body: JSON.stringify(payload) });
        closeModal();
        toast(isNew ? t('agent.created') : t('agent.updated'), 'ok');
        await refresh();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

async function filesModal(agent) {
  try {
    const files = await api('/api/agents/' + agent.id + '/files');
    const list = (arr, kind) => arr.length
      ? arr.map((f) => '<button class="btn sm" data-open="' + kind + '" data-name="' + esc(f.name) + '">' + esc(f.name) + '</button>').join(' ')
      : '<span class="muted small">' + esc(t('common.none')) + '</span>';
    const body = '<h3>' + esc(t('agent.memory')) + '</h3><div class="output" style="max-height:180px">' + esc(files.memory || '-') + '</div>' +
      '<h3 style="margin-top:12px">inbox</h3><div>' + list(files.inbox, 'inbox') + '</div>' +
      '<h3 style="margin-top:12px">outbox</h3><div>' + list(files.outbox, 'outbox') + '</div>' +
      '<div id="file-view" class="output hidden" style="margin-top:12px"></div>';
    modal(t('agent.files'), body, () => {
      document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', async () => {
        const kind = b.getAttribute('data-open');
        const name = b.getAttribute('data-name');
        const res = await api('/api/agents/' + agent.id + '/file?kind=' + encodeURIComponent(kind) + '&name=' + encodeURIComponent(name));
        const box = el('file-view');
        box.classList.remove('hidden');
        box.textContent = res.content;
      }));
    });
  } catch (err) { toast(err.message, 'bad'); }
}

/* ---------- providers ---------- */
function renderProviders() {
  const view = el('view');
  const list = S.data.providers;
  const catalog = S.data.providerCatalog;
  const cards = list.map((p) => {
    const meta = catalog.find((c) => c.key === p.providerKey);
    return '<div class="card">' +
      '<div class="row between"><h3 style="margin:0">' + esc(p.label) + '</h3>' +
        '<span class="badge">' + esc(p.providerKey) + '</span></div>' +
      '<div class="small muted" style="margin:4px 0 8px">' + esc(p.username || '') + '</div>' +
      '<table class="tbl" style="font-size:13px">' +
        '<tr><td class="muted">' + esc(t('provider.apiKey')) + '</td><td class="mono" dir="ltr">••••' + esc(p.keyTail || '') + '</td></tr>' +
        '<tr><td class="muted">' + esc(t('agent.model')) + '</td><td class="mono">' + esc(p.model || '-') + '</td></tr>' +
        '<tr><td class="muted">base URL</td><td class="mono tiny" dir="ltr">' + esc(p.baseUrl || '-') + '</td></tr>' +
        '<tr><td class="muted">' + esc(t('provider.dailyQuota')) + '</td><td>' + (p.dailyQuota ? fmtNum(p.dailyQuota) : esc(t('tokens.noQuota'))) + '</td></tr>' +
      '</table>' +
      '<div class="row" style="margin-top:10px">' +
        '<button class="btn sm" data-test="' + esc(p.id) + '">' + esc(t('common.test')) + '</button>' +
        '<button class="btn sm" data-editp="' + esc(p.id) + '">' + esc(t('common.edit')) + '</button>' +
        '<button class="btn danger sm" data-delp="' + esc(p.id) + '">' + esc(t('common.delete')) + '</button>' +
        (meta && meta.keyUrl ? '<a class="small" href="' + esc(meta.keyUrl) + '" target="_blank" rel="noreferrer noopener">' + esc(t('provider.keyUrl')) + '</a>' : '') +
      '</div>' +
      '<div class="tiny muted" data-testout="' + esc(p.id) + '" style="margin-top:6px"></div>' +
    '</div>';
  }).join('');

  const options = catalog.map((c) => '<option value="' + esc(c.key) + '">' + esc(c.name) + '</option>').join('');
  view.innerHTML = '' +
    '<div class="page-head"><div><h1>' + esc(t('provider.title')) + '</h1>' +
      '<p class="muted small">' + esc(t('provider.subtitle')) + '</p></div>' +
      '<span class="badge">' + list.length + '</span></div>' +
    '<div class="card" style="margin-bottom:14px"><h2>' + esc(t('provider.add')) + '</h2>' +
      '<div class="inline-form">' +
        '<label class="field"><span>' + esc(t('provider.provider')) + '</span><select id="pv-provider">' + options + '</select></label>' +
        '<label class="field"><span>' + esc(t('provider.label')) + '</span><input type="text" id="pv-label"></label>' +
        '<label class="field"><span>' + esc(t('provider.apiKey')) + '</span><input type="password" id="pv-key" dir="ltr" autocomplete="off" placeholder="sk-..."></label>' +
        '<label class="field"><span>' + esc(t('agent.model')) + '</span><input type="text" id="pv-model" dir="ltr" list="pv-models"><datalist id="pv-models"></datalist></label>' +
        '<label class="field"><span>base URL</span><input type="text" id="pv-base" dir="ltr"></label>' +
        '<label class="field"><span>' + esc(t('provider.dailyQuota')) + '</span><input type="number" id="pv-quota" min="0" value="0"></label>' +
      '</div>' +
      '<div class="tiny muted" id="pv-note" style="margin-bottom:10px"></div>' +
      '<div class="row"><button class="btn primary" id="pv-add">' + esc(t('common.add')) + '</button>' +
      '<span class="tiny muted">' + esc(t('provider.keyHint')) + '</span></div>' +
    '</div>' +
    (list.length ? '<div class="grid two">' + cards + '</div>' : '<div class="card empty">' + esc(t('provider.noKeys')) + '</div>');

  const sel = el('pv-provider');
  const sync = () => {
    const meta = catalog.find((c) => c.key === sel.value);
    if (!meta) return;
    el('pv-base').value = meta.baseUrl || '';
    el('pv-model').value = (meta.models && meta.models[0]) || '';
    el('pv-models').innerHTML = (meta.models || []).map((m) => '<option value="' + esc(m) + '">').join('');
    el('pv-label').value = meta.name;
    el('pv-note').textContent = meta.note || '';
  };
  sel.addEventListener('change', sync);
  sync();

  el('pv-add').addEventListener('click', async () => {
    const payload = {
      providerKey: sel.value,
      label: el('pv-label').value,
      apiKey: el('pv-key').value,
      model: el('pv-model').value,
      baseUrl: el('pv-base').value,
      dailyQuota: Number(el('pv-quota').value || 0),
    };
    try {
      await api('/api/providers', { method: 'POST', body: JSON.stringify(payload) });
      el('pv-key').value = '';
      toast(t('provider.added'), 'ok');
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  });

  view.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.getAttribute('data-test');
    const out = view.querySelector('[data-testout="' + id + '"]');
    b.disabled = true;
    out.textContent = t('common.loading') + '...';
    try {
      const res = await api('/api/providers/' + id + '/test', { method: 'POST', body: '{}' });
      out.textContent = res.ok ? (t('provider.testOk') + ': ' + (res.sample || res.model || '')) : (t('provider.testFail') + ': ' + res.message);
      out.style.color = res.ok ? 'var(--ok)' : 'var(--bad)';
    } catch (err) {
      out.textContent = err.message;
      out.style.color = 'var(--bad)';
    } finally { b.disabled = false; }
  }));
  view.querySelectorAll('[data-editp]').forEach((b) => b.addEventListener('click', () => {
    providerModal(list.find((p) => p.id === b.getAttribute('data-editp')));
  }));
  view.querySelectorAll('[data-delp]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(t('provider.removeConfirm'))) return;
    try {
      await api('/api/providers/' + b.getAttribute('data-delp'), { method: 'DELETE' });
      toast(t('provider.deleted'), 'ok');
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  }));
}

function providerModal(p) {
  const body = '' +
    '<label class="field"><span>' + esc(t('provider.label')) + '</span><input type="text" id="pm-label" value="' + esc(p.label) + '"></label>' +
    '<label class="field"><span>' + esc(t('agent.model')) + '</span><input type="text" id="pm-model" value="' + esc(p.model || '') + '"></label>' +
    '<label class="field"><span>base URL</span><input type="text" id="pm-base" value="' + esc(p.baseUrl || '') + '"></label>' +
    '<label class="field"><span>' + esc(t('provider.dailyQuota')) + '</span><input type="number" id="pm-quota" min="0" value="' + (p.dailyQuota || 0) + '"></label>' +
    '<label class="field"><span>' + esc(t('provider.apiKey')) + ' (' + esc(t('common.optional')) + ')</span><input type="password" id="pm-key" autocomplete="off" placeholder="••••' + esc(p.keyTail || '') + '"></label>' +
    '<div class="row"><button class="btn primary" id="pm-save">' + esc(t('common.save')) + '</button>' +
    '<button class="btn" id="pm-cancel">' + esc(t('common.cancel')) + '</button></div>';
  modal(t('common.edit'), body, () => {
    el('pm-cancel').addEventListener('click', closeModal);
    el('pm-save').addEventListener('click', async () => {
      const payload = {
        label: el('pm-label').value, model: el('pm-model').value, baseUrl: el('pm-base').value,
        dailyQuota: Number(el('pm-quota').value || 0),
      };
      if (el('pm-key').value) payload.apiKey = el('pm-key').value;
      try {
        await api('/api/providers/' + p.id, { method: 'PATCH', body: JSON.stringify(payload) });
        closeModal();
        toast(t('provider.updated'), 'ok');
        await refresh();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

/* ---------- tokens ---------- */
function renderTokens() {
  const view = el('view');
  const sum = S.data.tokens;
  const rows = sum.rows.map((r) => {
    const pct = r.pct === null ? 0 : r.pct;
    return '<tr>' +
      '<td><strong>' + esc(r.label) + '</strong><div class="tiny muted">' + esc(r.providerKey) + ' · ' + esc(r.username || '') + '</div></td>' +
      '<td class="mono small">' + esc(r.model || '-') + '</td>' +
      '<td>' + (r.quota ? fmtNum(r.quota) : '<span class="muted">' + esc(t('tokens.noQuota')) + '</span>') + '</td>' +
      '<td>' + fmtNum(r.used) + '</td>' +
      '<td style="min-width:150px">' +
        '<div class="row between" style="gap:8px"><span>' + (r.remaining === null ? '-' : fmtNum(r.remaining)) + '</span>' +
        '<span class="tiny muted">' + (r.pct === null ? '' : pct + '%') + '</span></div>' +
        '<div class="bar ' + (pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '</td>' +
      '<td>' + (r.alert ? '<span class="badge bad">' + esc(t('tokens.alert')) + '</span>' : '<span class="badge ok">OK</span>') + '</td>' +
    '</tr>';
  }).join('');
  const ledger = S.data.tokens && S.data.tokens.rows ? '' : '';
  view.innerHTML = '' +
    '<div class="page-head"><div><h1>' + esc(t('tokens.title')) + '</h1>' +
      '<p class="muted small">' + esc(t('tokens.subtitle')) + '</p></div>' +
      '<div class="row"><span class="badge">' + esc(t('common.today')) + ': ' + fmtNum(sum.totalUsed) + '</span>' +
      '<button class="btn sm" id="tok-export">' + esc(t('tokens.export')) + '</button></div></div>' +
    '<div class="card"><div class="table-wrap"><table class="tbl">' +
      '<thead><tr><th>' + esc(t('tokens.provider')) + '</th><th>' + esc(t('agent.model')) + '</th>' +
      '<th>' + esc(t('tokens.quota')) + '</th><th>' + esc(t('tokens.used')) + '</th><th>' + esc(t('tokens.remaining')) + '</th><th>' + esc(t('tokens.alert')) + '</th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="6" class="empty">' + esc(t('provider.noKeys')) + '</td></tr>') + '</tbody>' +
    '</table></div><p class="tiny muted" style="margin-top:8px">' + esc(t('tokens.resetNote')) + '</p></div>' +
    '<div class="card" id="ledger-card"><h2>' + esc(t('tokens.ledger')) + '</h2><div id="ledger-body" class="small muted">' + esc(t('common.loading')) + '</div></div>';
  el('tok-export').addEventListener('click', () => { window.location.href = '/api/tokens/export'; });
  loadLedger();
}

async function loadLedger() {
  try {
    const res = await api('/api/tokens');
    const rows = (res.ledger || []).map((e) => '<tr>' +
      '<td class="small" dir="ltr" style="text-align:start">' + esc(fmtTime(e.ts)) + '</td>' +
      '<td class="small">' + esc(e.providerKey) + '</td>' +
      '<td class="small mono">' + esc(e.model || '-') + '</td>' +
      '<td class="small">' + (S.data.agents.find((a) => a.id === e.agentId) || {}).name + '</td>' +
      '<td class="small">' + fmtNum(e.tokens) + '</td></tr>').join('');
    el('ledger-body').innerHTML = rows
      ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>' + esc(t('logs.time')) + '</th><th>' + esc(t('tokens.provider')) +
        '</th><th>' + esc(t('agent.model')) + '</th><th>' + esc(t('nav.agents')) + '</th><th>' + esc(t('task.tokens')) +
        '</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<div class="empty">' + esc(t('common.none')) + '</div>';
  } catch (err) { el('ledger-body').textContent = err.message; }
}

/* ---------- users ---------- */
function renderUsers() {
  const view = el('view');
  const users = S.data.users;
  const rows = users.map((u) => '<tr>' +
    '<td><strong>' + esc(u.displayName || u.username) + '</strong><div class="tiny muted mono">' + esc(u.username) + '</div></td>' +
    '<td><span class="badge">' + esc(t('users.role.' + u.role)) + '</span></td>' +
    '<td>' + esc(u.planName ? (u.planName[S.lang] || u.planName.en) : '-') + '</td>' +
    '<td>' + u.providerCount + ' / ' + (u.providerCap === null || u.providerCap === undefined ? '∞' : u.providerCap) + '</td>' +
    '<td>' + u.agentCount + '</td>' +
    '<td class="small" dir="ltr" style="text-align:start">' + esc(u.lastLoginAt ? fmtTime(u.lastLoginAt) : t('common.never')) + '</td>' +
    '<td>' + (u.disabled ? '<span class="badge bad">' + esc(t('users.disabled')) + '</span>' : '<span class="badge ok">' + esc(t('common.enable')) + '</span>') + '</td>' +
    '<td class="row" style="gap:6px">' +
      (S.data.me.role === 'admin' || u.role === 'member'
        ? '<button class="btn sm" data-editu="' + esc(u.id) + '">' + esc(t('common.edit')) + '</button>' +
          (S.data.me.role === 'admin' && u.id !== S.data.me.id ? '<button class="btn danger sm" data-delu="' + esc(u.id) + '">' + esc(t('common.delete')) + '</button>' : '')
        : '') +
    '</td></tr>').join('');
  view.innerHTML = '' +
    '<div class="page-head"><div><h1>' + esc(t('users.title')) + '</h1>' +
      '<p class="muted small">' + esc(t('users.subtitle')) + '</p></div>' +
      (S.data.me.role === 'admin' ? '<button class="btn primary" id="new-user">' + esc(t('users.add')) + '</button>' : '') +
    '</div>' +
    '<div class="card"><div class="table-wrap"><table class="tbl">' +
      '<thead><tr><th>' + esc(t('users.username')) + '</th><th>' + esc(t('users.role')) + '</th><th>' + esc(t('users.plan')) +
      '</th><th>' + esc(t('users.providerCap')) + '</th><th>' + esc(t('nav.agents')) + '</th><th>' + esc(t('users.lastLogin')) +
      '</th><th>' + esc(t('common.status')) + '</th><th></th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div>';
  const nu = el('new-user');
  if (nu) nu.addEventListener('click', () => userModal(null));
  view.querySelectorAll('[data-editu]').forEach((b) => b.addEventListener('click', () => {
    userModal(users.find((u) => u.id === b.getAttribute('data-editu')));
  }));
  view.querySelectorAll('[data-delu]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(t('common.delete') + '?')) return;
    try {
      await api('/api/users/' + b.getAttribute('data-delu'), { method: 'DELETE' });
      toast(t('users.deleted'), 'ok');
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  }));
}

function userModal(user) {
  const isNew = !user;
  const u = user || { username: '', displayName: '', role: 'member', planId: 'plan_free', providerCap: null, lang: S.lang, disabled: false };
  const plans = S.data.plans.map((p) => '<option value="' + esc(p.id) + '"' + (u.planId === p.id ? ' selected' : '') + '>' + esc(p.name[S.lang] || p.name.en) + '</option>').join('');
  const body = '' +
    (isNew ? '<label class="field"><span>' + esc(t('users.username')) + '</span><input type="text" id="um-user" value="" autocomplete="off"></label>' : '') +
    '<label class="field"><span>' + esc(t('users.displayName')) + '</span><input type="text" id="um-name" value="' + esc(u.displayName || '') + '"></label>' +
    '<label class="field"><span>' + esc(t('users.password')) + (isNew ? '' : ' (' + esc(t('common.optional')) + ')') + '</span>' +
      '<input type="password" id="um-pass" autocomplete="new-password" minlength="8"></label>' +
    '<div class="inline-form">' +
      '<label class="field"><span>' + esc(t('users.role')) + '</span><select id="um-role">' +
        ['admin', 'manager', 'member'].map((r) => '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + esc(t('users.role.' + r)) + '</option>').join('') +
      '</select></label>' +
      '<label class="field"><span>' + esc(t('users.plan')) + '</span><select id="um-plan">' + plans + '</select></label>' +
      '<label class="field"><span>' + esc(t('users.providerCap')) + '</span><input type="number" id="um-cap" min="0" value="' + (u.providerCap === null || u.providerCap === undefined ? '' : u.providerCap) + '" placeholder="' + esc(t('users.inheritPlan')) + '"></label>' +
      '<label class="field"><span>' + esc(t('common.language')) + '</span><select id="um-lang">' +
        '<option value="ar"' + (u.lang === 'ar' ? ' selected' : '') + '>العربية</option><option value="en"' + (u.lang === 'en' ? ' selected' : '') + '>English</option></select></label>' +
    '</div>' +
    '<label class="check" style="margin:8px 0"><input type="checkbox" id="um-disabled"' + (u.disabled ? ' checked' : '') + '> ' + esc(t('users.disabled')) + '</label>' +
    '<div class="row"><button class="btn primary" id="um-save">' + esc(t('common.save')) + '</button>' +
    '<button class="btn" id="um-cancel">' + esc(t('common.cancel')) + '</button></div>';
  modal(isNew ? t('users.add') : t('common.edit'), body, () => {
    el('um-cancel').addEventListener('click', closeModal);
    el('um-save').addEventListener('click', async () => {
      const payload = {
        displayName: el('um-name').value,
        planId: el('um-plan').value,
        lang: el('um-lang').value,
        disabled: el('um-disabled').checked,
        providerCap: el('um-cap').value === '' ? null : Number(el('um-cap').value),
      };
      if (S.data.me.role === 'admin') payload.role = el('um-role').value;
      if (el('um-pass').value) payload.password = el('um-pass').value;
      try {
        if (isNew) {
          payload.username = el('um-user').value;
          payload.password = el('um-pass').value;
          if (S.data.me.role === 'admin') payload.role = el('um-role').value;
          await api('/api/users', { method: 'POST', body: JSON.stringify(payload) });
        } else {
          await api('/api/users/' + user.id, { method: 'PATCH', body: JSON.stringify(payload) });
        }
        closeModal();
        toast(isNew ? t('users.created') : t('users.updated'), 'ok');
        await refresh();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

/* ---------- plans ---------- */
function renderPlans() {
  const view = el('view');
  const plans = S.data.plans;
  const features = ['office', 'kanban', 'logs', 'export', 'localEngines', 'multiUser', 'api'];
  const cards = plans.map((p) => {
    const members = S.data.users.filter((u) => u.planId === p.id).length;
    return '<div class="card">' +
      '<div class="row between"><h3 style="margin:0">' + esc(p.name[S.lang] || p.name.en) + '</h3><span class="badge">' + members + ' ' + esc(t('plans.members')) + '</span></div>' +
      '<table class="tbl" style="font-size:13px;margin-top:6px">' +
        '<tr><td class="muted">' + esc(t('plans.maxAgents')) + '</td><td>' + p.maxAgents + '</td></tr>' +
        '<tr><td class="muted">' + esc(t('plans.maxProviders')) + '</td><td>' + p.maxProviders + '</td></tr>' +
        '<tr><td class="muted">' + esc(t('plans.dailyTokenCap')) + '</td><td>' + fmtNum(p.dailyTokenCap) + '</td></tr>' +
        '<tr><td class="muted">' + esc(t('plans.price')) + '</td><td>' + esc(p.price[S.lang] || p.price.en) + '</td></tr>' +
      '</table>' +
      '<div style="margin:8px 0">' + p.features.map((f) => '<span class="chip">' + esc(t('plans.feature.' + f)) + '</span>').join('') + '</div>' +
      '<div class="row"><button class="btn sm" data-editpl="' + esc(p.id) + '">' + esc(t('common.edit')) + '</button>' +
      '<button class="btn danger sm" data-delpl="' + esc(p.id) + '">' + esc(t('common.delete')) + '</button></div>' +
    '</div>';
  }).join('');
  view.innerHTML = '' +
    '<div class="page-head"><div><h1>' + esc(t('plans.title')) + '</h1>' +
      '<p class="muted small">' + esc(t('plans.subtitle')) + '</p></div>' +
      '<button class="btn primary" id="new-plan">' + esc(t('plans.add')) + '</button></div>' +
    '<div class="grid two">' + cards + '</div>';
  el('new-plan').addEventListener('click', () => planModal(null));
  view.querySelectorAll('[data-editpl]').forEach((b) => b.addEventListener('click', () => planModal(plans.find((p) => p.id === b.getAttribute('data-editpl')))));
  view.querySelectorAll('[data-delpl]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(t('common.delete') + '?')) return;
    try {
      await api('/api/plans/' + b.getAttribute('data-delpl'), { method: 'DELETE' });
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  }));
}

function planModal(plan) {
  const isNew = !plan;
  const p = plan || { name: { ar: '', en: '' }, maxAgents: 3, maxProviders: 2, dailyTokenCap: 50000, features: ['office'], price: { ar: '0', en: '0' } };
  const features = ['office', 'kanban', 'logs', 'export', 'localEngines', 'multiUser', 'api'];
  const body = '' +
    '<div class="inline-form">' +
      '<label class="field"><span>' + esc(t('plans.name')) + ' (AR)</span><input type="text" id="pl-ar" value="' + esc(p.name.ar) + '"></label>' +
      '<label class="field"><span>' + esc(t('plans.name')) + ' (EN)</span><input type="text" id="pl-en" value="' + esc(p.name.en) + '"></label>' +
    '</div>' +
    '<div class="inline-form">' +
      '<label class="field"><span>' + esc(t('plans.maxAgents')) + '</span><input type="number" id="pl-agents" min="0" value="' + p.maxAgents + '"></label>' +
      '<label class="field"><span>' + esc(t('plans.maxProviders')) + '</span><input type="number" id="pl-prov" min="0" value="' + p.maxProviders + '"></label>' +
      '<label class="field"><span>' + esc(t('plans.dailyTokenCap')) + '</span><input type="number" id="pl-cap" min="0" value="' + p.dailyTokenCap + '"></label>' +
      '<label class="field"><span>' + esc(t('plans.price')) + '</span><input type="text" id="pl-price" value="' + esc(p.price.ar) + '"></label>' +
    '</div>' +
    '<h3>' + esc(t('plans.features')) + '</h3><div class="row" style="gap:14px">' +
      features.map((f) => '<label class="check"><input type="checkbox" data-feat="' + f + '"' + (p.features.includes(f) ? ' checked' : '') + '> ' + esc(t('plans.feature.' + f)) + '</label>').join('') +
    '</div>' +
    '<div class="row" style="margin-top:12px"><button class="btn primary" id="pl-save">' + esc(t('common.save')) + '</button>' +
    '<button class="btn" id="pl-cancel">' + esc(t('common.cancel')) + '</button></div>';
  modal(isNew ? t('plans.add') : t('common.edit'), body, () => {
    el('pl-cancel').addEventListener('click', closeModal);
    el('pl-save').addEventListener('click', async () => {
      const payload = {
        name: { ar: el('pl-ar').value, en: el('pl-en').value },
        maxAgents: Number(el('pl-agents').value || 0),
        maxProviders: Number(el('pl-prov').value || 0),
        dailyTokenCap: Number(el('pl-cap').value || 0),
        price: { ar: el('pl-price').value, en: el('pl-price').value },
        features: Array.from(document.querySelectorAll('[data-feat]')).filter((c) => c.checked).map((c) => c.getAttribute('data-feat')),
      };
      try {
        if (isNew) await api('/api/plans', { method: 'POST', body: JSON.stringify(payload) });
        else await api('/api/plans/' + plan.id, { method: 'PATCH', body: JSON.stringify(payload) });
        closeModal();
        toast(t('plans.updated'), 'ok');
        await refresh();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

/* ---------- logs ---------- */
async function renderLogs() {
  const view = el('view');
  view.innerHTML = '' +
    '<div class="page-head"><div><h1>' + esc(t('logs.title')) + '</h1>' +
      '<p class="muted small">' + esc(t('logs.subtitle')) + '</p></div>' +
      '<div class="row"><button class="btn sm" id="log-jsonl">' + esc(t('logs.exportJsonl')) + '</button>' +
      '<button class="btn sm" id="log-csv">' + esc(t('logs.exportCsv')) + '</button></div></div>' +
    '<div class="card">' +
      '<div class="inline-form" style="margin-bottom:10px">' +
        '<label class="field"><span>' + esc(t('logs.level')) + '</span><select id="log-level">' +
          '<option value="">' + esc(t('common.all')) + '</option>' +
          ['info', 'warn', 'error', 'security', 'debug'].map((l) => '<option value="' + l + '"' + (S.logLevel === l ? ' selected' : '') + '>' + l + '</option>').join('') +
        '</select></label>' +
        '<label class="field"><span>' + esc(t('common.search')) + '</span><input type="text" id="log-q" placeholder="task, auth, agent"></label>' +
        '<button class="btn" id="log-refresh">' + esc(t('common.refresh')) + '</button>' +
      '</div>' +
      '<div id="log-body">' + esc(t('common.loading')) + '</div>' +
    '</div>';
  el('log-jsonl').addEventListener('click', () => { window.location.href = '/api/logs/export?format=jsonl&days=7'; });
  el('log-csv').addEventListener('click', () => { window.location.href = '/api/logs/export?format=csv&days=7'; });
  el('log-level').addEventListener('change', () => { S.logLevel = el('log-level').value; loadLogs(); });
  el('log-refresh').addEventListener('click', loadLogs);
  el('log-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadLogs(); });
  await loadLogs();
}

async function loadLogs() {
  const box = el('log-body');
  if (!box) return;
  try {
    const q = new URLSearchParams({ limit: '200' });
    if (S.logLevel) q.set('level', S.logLevel);
    const text = el('log-q') ? el('log-q').value.trim() : '';
    if (text) q.set('q', text);
    const res = await api('/api/logs?' + q.toString());
    const rows = (res.logs || []).map((r) => '<tr>' +
      '<td class="small mono" dir="ltr" style="text-align:start">' + esc(fmtTime(r.ts)) + '</td>' +
      '<td><span class="badge ' + (r.level === 'error' || r.level === 'security' ? 'bad' : r.level === 'warn' ? 'warn' : '') + '">' + esc(r.level) + '</span></td>' +
      '<td class="small mono">' + esc(r.event) + '</td>' +
      '<td class="small">' + esc(r.username || '-') + '</td>' +
      '<td class="small mono">' + esc(r.ip || '') + '</td>' +
      '<td class="small mono" dir="ltr" style="max-width:420px;overflow-wrap:anywhere;text-align:left">' + esc(JSON.stringify(r.detail || {}).slice(0, 300)) + '</td></tr>').join('');
    box.innerHTML = rows
      ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>' + esc(t('logs.time')) + '</th><th>' + esc(t('logs.level')) +
        '</th><th>' + esc(t('logs.event')) + '</th><th>' + esc(t('logs.user')) + '</th><th>' + esc(t('logs.ip')) +
        '</th><th>' + esc(t('logs.detail')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<div class="empty">' + esc(t('logs.empty')) + '</div>';
  } catch (err) {
    box.textContent = err.message;
  }
}

/* ---------- settings ---------- */
function renderSettings() {
  const view = el('view');
  const s = S.data.settings;
  view.innerHTML = '' +
    '<div class="page-head"><div><h1>' + esc(t('settings.title')) + '</h1>' +
      '<p class="muted small">' + esc(t('app.tagline')) + '</p></div></div>' +
    '<div class="card">' +
      '<label class="field"><span>' + esc(t('settings.siteName')) + '</span><input type="text" id="st-name" value="' + esc(s.siteName) + '"></label>' +
      '<div class="inline-form">' +
        '<label class="field"><span>' + esc(t('settings.defaultLanguage')) + '</span><select id="st-lang">' +
          '<option value="ar"' + (s.defaultLanguage === 'ar' ? ' selected' : '') + '>العربية</option>' +
          '<option value="en"' + (s.defaultLanguage === 'en' ? ' selected' : '') + '>English</option></select></label>' +
        '<label class="field"><span>' + esc(t('settings.tokenAlertPct')) + '</span><input type="number" id="st-alert" min="10" max="100" value="' + s.tokenAlertPct + '"></label>' +
        '<label class="field"><span>' + esc(t('settings.localEngineUrl')) + '</span><input type="text" id="st-local" value="' + esc(s.localEngineUrl) + '"></label>' +
      '</div>' +
      '<label class="check" style="margin:6px 0 12px"><input type="checkbox" id="st-signup"' + (s.allowSelfSignup ? ' checked' : '') + '> ' + esc(t('settings.allowSelfSignup')) + '</label>' +
      '<button class="btn primary" id="st-save">' + esc(t('common.save')) + '</button>' +
    '</div>' +
    '<div class="card"><h2>' + esc(t('settings.about')) + '</h2>' +
      '<table class="tbl" style="font-size:13.5px">' +
        '<tr><td class="muted">' + esc(t('settings.version')) + '</td><td class="mono">' + esc(s.version) + '</td></tr>' +
        '<tr><td class="muted">' + esc(t('nav.light')) + '</td><td><a href="/light">/light</a></td></tr>' +
        '<tr><td class="muted">' + esc(t('nav.office')) + '</td><td><a href="/standalone">/standalone</a></td></tr>' +
        '<tr><td class="muted">API</td><td class="mono">/api/health</td></tr>' +
      '</table>' +
      '<p class="tiny muted" style="margin-top:8px">' + esc(t('tokens.resetNote')) + '</p>' +
    '</div>';
  el('st-save').addEventListener('click', async () => {
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          siteName: el('st-name').value,
          defaultLanguage: el('st-lang').value,
          tokenAlertPct: Number(el('st-alert').value || 80),
          allowSelfSignup: el('st-signup').checked,
          localEngineUrl: el('st-local').value,
        }),
      });
      toast(t('settings.saved'), 'ok');
      await refresh();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

/* ---------- modal ---------- */
function modal(title, bodyHtml, onMount) {
  const root = el('modal-root');
  root.innerHTML = '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' +
    '<div class="modal-head"><h2 style="margin:0">' + esc(title) + '</h2>' +
    '<button class="btn ghost sm" id="modal-close" aria-label="close">✕</button></div>' +
    '<div id="modal-body">' + bodyHtml + '</div></div></div>';
  el('modal-close').addEventListener('click', closeModal);
  root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-backdrop')) closeModal();
  });
  document.addEventListener('keydown', escClose);
  if (onMount) onMount();
}
function escClose(e) { if (e.key === 'Escape') closeModal(); }
function closeModal() {
  el('modal-root').innerHTML = '';
  document.removeEventListener('keydown', escClose);
}

/* ---------- login wiring ---------- */
function bindLogin() {
  el('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = el('login-error');
    errBox.classList.add('hidden');
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: el('login-user').value, password: el('login-pass').value }),
      });
      S.csrf = res.csrf;
      await loadBootstrap();
      showApp();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });
  el('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({ username: el('su-user').value, password: el('su-pass').value, lang: S.lang }),
      });
      toast(t('users.created'), 'ok');
      el('login-user').value = el('su-user').value;
      el('login-pass').value = el('su-pass').value;
      el('login-form').dispatchEvent(new Event('submit'));
    } catch (err) { toast(err.message, 'bad'); }
  });
  el('login-lang').addEventListener('click', () => setLang(S.lang === 'ar' ? 'en' : 'ar'));
  el('logout').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch { /* ignore */ }
    S.data = null;
    S.csrf = null;
    location.reload();
  });
  el('lang-toggle').addEventListener('click', async () => {
    setLang(S.lang === 'ar' ? 'en' : 'ar');
    if (S.data) {
      try { await api('/api/users/' + S.data.me.id, { method: 'PATCH', body: JSON.stringify({ lang: S.lang }) }); } catch { /* personal preference only */ }
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    bindLogin();
    boot();
  });
}
