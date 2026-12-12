'use strict';
/* Light version: one box, the agents, and the last results. Same server, same data. */
const L = { lang: 'ar', catalog: {}, csrf: null, data: null };

function t(key) {
  return (L.catalog[L.lang] && L.catalog[L.lang][key]) || (L.catalog.ar && L.catalog.ar[key]) || key;
}
function esc(v) {
  return String(v === null || v === undefined ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmt(n) { try { return new Intl.NumberFormat(L.lang === 'ar' ? 'ar-EG' : 'en-US').format(n || 0); } catch { return String(n || 0); } }
function toast(msg) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = msg;
  document.getElementById('toasts').appendChild(d);
  setTimeout(() => d.remove(), 4000);
}
async function api(path, opts = {}) {
  const headers = Object.assign({ 'content-type': 'application/json' }, opts.headers || {});
  if (L.csrf && opts.method && opts.method !== 'GET') headers['x-csrf-token'] = L.csrf;
  const res = await fetch(path, Object.assign({ credentials: 'same-origin' }, opts, { headers }));
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.errorKey ? t(body.errorKey) : (body.error || 'HTTP ' + res.status));
  return body;
}
function applyLang(lang) {
  L.lang = lang === 'en' ? 'en' : 'ar';
  document.documentElement.lang = L.lang;
  document.documentElement.dir = L.lang === 'ar' ? 'rtl' : 'ltr';
  localStorage.setItem('ao_lang', L.lang);
  document.getElementById('llang').textContent = L.lang === 'ar' ? 'English' : 'العربية';
  document.getElementById('lfull').textContent = t('nav.full');
  document.getElementById('lask').textContent = t('light.ask');
  document.getElementById('lgo').textContent = t('office.dispatch');
  document.getElementById('lagents').textContent = t('light.agents');
  document.getElementById('lrecent').textContent = t('light.recent');
  document.getElementById('llogin-title').textContent = t('auth.title');
  document.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.getAttribute('data-i18n')); });
  if (L.data) render();
}

async function boot() {
  const saved = localStorage.getItem('ao_lang');
  try {
    const i18n = await api('/api/i18n' + (saved ? '?lang=' + saved : ''));
    L.catalog = i18n.catalog;
    applyLang(i18n.lang);
  } catch {
    applyLang(saved || 'ar');
  }
  try {
    L.data = await api('/api/bootstrap');
    L.csrf = L.data.me.csrf;
    document.getElementById('lb').textContent = L.data.settings.siteName || 'Agent Office';
    showMain();
  } catch {
    showLogin();
  }
}
function showLogin() {
  document.getElementById('llogin').classList.remove('hidden');
  document.getElementById('lmain').classList.add('hidden');
}
function showMain() {
  document.getElementById('llogin').classList.add('hidden');
  document.getElementById('lmain').classList.remove('hidden');
  render();
  setInterval(refresh, 5000);
}
async function refresh() {
  if (document.hidden) return;
  try {
    const live = await api('/api/live');
    L.data.agents = live.agents;
    L.data.tasks = live.tasks;
    render();
  } catch { /* ignore */ }
}
function render() {
  const agents = L.data.agents || [];
  document.getElementById('llist').innerHTML = agents.length ? agents.map((a) =>
    '<div class="light-agent"><span class="dot" style="background:' + esc(a.color) + '"></span>' +
    '<div class="grow"><strong>' + esc(a.name) + '</strong><div class="tiny muted">' + esc(a.role) + '</div></div>' +
    '<span class="tiny muted">' + fmt(a.tokensToday) + '</span></div>').join('')
    : '<div class="empty">' + esc(t('office.noAgents')) + '</div>';
  const tasks = (L.data.tasks || []).slice(0, 6);
  document.getElementById('ltasks').innerHTML = tasks.length ? tasks.map((x) =>
    '<div style="border-bottom:1px solid var(--line);padding:8px 0">' +
    '<div class="row between"><strong class="small">' + esc(x.title) + '</strong>' +
    '<span class="badge ' + (x.status === 'done' ? 'ok' : x.status === 'failed' ? 'bad' : '') + '">' + esc(t('task.' + x.status)) + '</span></div>' +
    (x.output ? '<div class="light-out" style="margin-top:6px">' + esc(x.output.slice(0, 420)) + (x.output.length > 420 ? '…' : '') + '</div>' : '') +
    '</div>').join('') : '<div class="empty">' + esc(t('task.empty')) + '</div>';
}

document.getElementById('lform').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('lerr');
  err.classList.add('hidden');
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: document.getElementById('lu').value, password: document.getElementById('lp').value }),
    });
    L.csrf = res.csrf;
    L.data = await api('/api/bootstrap');
    document.getElementById('lb').textContent = L.data.settings.siteName || 'Agent Office';
    showMain();
  } catch (e2) {
    err.textContent = e2.message;
    err.classList.remove('hidden');
  }
});
document.getElementById('lgo').addEventListener('click', async () => {
  const text = document.getElementById('ltext').value.trim();
  if (!text) return;
  const box = document.getElementById('lresult');
  box.textContent = t('common.loading') + '...';
  try {
    const res = await api('/api/tasks/dispatch', {
      method: 'POST',
      body: JSON.stringify({ title: text.split('\n')[0].slice(0, 90), description: text, requiredSkills: document.getElementById('lskills').value, run: true }),
    });
    box.innerHTML = '<span class="badge info">' + esc(t('task.dispatchResult', { agent: res.task.assignedAgentName || '-' })) + '</span>';
    document.getElementById('ltext').value = '';
    setTimeout(refresh, 1200);
  } catch (err) {
    box.textContent = err.message;
  }
});
document.getElementById('llang').addEventListener('click', () => applyLang(L.lang === 'ar' ? 'en' : 'ar'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
