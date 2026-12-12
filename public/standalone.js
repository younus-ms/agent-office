'use strict';
/**
 * Standalone (phone) mode. Works with no server and no network once loaded:
 * agents, keys and history live in this browser's storage, and the model is called
 * straight from the phone. Tasks that fail because of the network wait in a queue
 * and can be retried when the connection returns.
 */
const STORE_KEY = 'agent_office_standalone_v1';

const STR = {
  ar: {
    ask: 'اسأل', agents: 'الوكلاء', provider: 'المزوّد', history: 'السجل', backup: 'نسخة احتياطية',
    what: 'ما المطلوب؟', run: 'تشغيل', working: 'جارٍ التنفيذ', noAgent: 'أضف وكيلًا أولًا',
    noProvider: 'أضف مفتاح مزوّد من تبويب المزوّد أولًا', done: 'تم', failed: 'فشل', queued: 'في الانتظار (بلا اتصال)',
    saved: 'تم الحفظ', add: 'إضافة', del: 'حذف', newAgent: 'وكيل جديد', name: 'الاسم', role: 'الدور',
    skills: 'المهارات', key: 'مفتاح API', base: 'العنوان (base URL)', model: 'الموديل', providerLabel: 'المزوّد',
    warn: 'المفتاح يُحفظ في ذاكرة هذا المتصفح على هذا الجهاز فقط، ولا يُرسل إلى أي سيرفر. لا تشارك الجهاز مع آخرين إن كان المفتاح مهمًا.',
    providerState: 'المفتاح المحفوظ', none: 'لا يوجد', exportB: 'تصدير نسخة', importB: 'استيراد',
    wipe: 'مسح كل البيانات', wipeQ: 'مسح كل الوكلاء والمفاتيح والسجل من هذا الجهاز؟',
    backupNote: 'النسخة الاحتياطية ملف JSON فيه الوكلاء والسجل وإعدادات المزود (بدون المفتاح).',
    retry: 'إعادة المحاولة', queueNote: 'مهام في الانتظار', online: 'متصل', offline: 'بلا اتصال',
    needKey: 'أدخل المفتاح', needModel: 'أدخل اسم الموديل', needBase: 'أدخل عنوان المزوّد',
    full: 'النسخة الكاملة', lang: 'English', tokens: 'توكنات', paste: 'الصق', cleared: 'تم المسح',
    reply: 'النتيجة', imported: 'تم الاستيراد', badfile: 'الملف غير صالح', agentsCount: 'وكلاء',
  },
  en: {
    ask: 'Ask', agents: 'Agents', provider: 'Provider', history: 'History', backup: 'Backup',
    what: 'What do you need?', run: 'Run', working: 'Working', noAgent: 'Add an agent first',
    noProvider: 'Add a provider key on the Provider tab first', done: 'Done', failed: 'Failed', queued: 'Queued (offline)',
    saved: 'Saved', add: 'Add', del: 'Delete', newAgent: 'New agent', name: 'Name', role: 'Role',
    skills: 'Skills', key: 'API key', base: 'Base URL', model: 'Model', providerLabel: 'Provider',
    warn: 'The key is stored in this browser on this device only and is never sent to a server. Do not share the device if the key matters.',
    providerState: 'Saved key', none: 'None', exportB: 'Export', importB: 'Import',
    wipe: 'Clear all data', wipeQ: 'Clear all agents, keys and history from this device?',
    backupNote: 'The backup is a JSON file with agents and history, without the API key.',
    retry: 'Retry', queueNote: 'Queued tasks', online: 'Online', offline: 'Offline',
    needKey: 'Enter the key', needModel: 'Enter the model name', needBase: 'Enter the provider URL',
    full: 'Full version', lang: 'العربية', tokens: 'tokens', paste: 'Paste', cleared: 'Cleared',
    reply: 'Result', imported: 'Imported', badfile: 'Invalid file', agentsCount: 'agents',
  },
};
let lang = 'ar';
function t(k) { return STR[lang][k] || STR.ar[k] || k; }
function esc(v) {
  return String(v === null || v === undefined ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function uid(p) { return p + '_' + Math.random().toString(36).slice(2, 10); }
function toast(msg) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = msg;
  document.getElementById('toasts').appendChild(d);
  setTimeout(() => d.remove(), 4000);
}

const DEFAULT = {
  agents: [
    { id: 'agt_manager', name: 'المدير', role: 'manager', skills: ['manager', 'planning'] },
    { id: 'agt_writer', name: 'الكاتب', role: 'writer', skills: ['writing', 'review'] },
  ],
  provider: null,
  tasks: [],
};
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT));
    const data = JSON.parse(raw);
    return Object.assign(JSON.parse(JSON.stringify(DEFAULT)), data);
  } catch { return JSON.parse(JSON.stringify(DEFAULT)); }
}
let DB = load();
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(DB)); }

function systemPrompt(agent) {
  return 'You are "' + agent.name + '", an agent in an office of AI agents. Role: ' + agent.role + '. ' +
    (agent.skills && agent.skills.length ? 'Skills: ' + agent.skills.join(', ') + '. ' : '') +
    'Answer in ' + (lang === 'ar' ? 'Arabic' : 'English') + ' with a concrete, usable deliverable.';
}
async function callProvider(p, agent, prompt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    if (p.kind === 'anthropic') {
      const res = await fetch((p.base || 'https://api.anthropic.com').replace(/\/+$/, '') + '/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': p.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model: p.model, max_tokens: 1500, system: systemPrompt(agent), messages: [{ role: 'user', content: prompt }] }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + res.status));
      return (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    }
    if (p.kind === 'gemini') {
      const url = (p.base || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '') +
        '/models/' + encodeURIComponent(p.model) + ':generateContent?key=' + encodeURIComponent(p.key);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt(agent) }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 1500 },
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + res.status));
      const cand = (data.candidates || [])[0];
      return ((cand && cand.content && cand.content.parts) || []).map((x) => x.text || '').join('');
    }
    const res = await fetch((p.base || '').replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + p.key },
      body: JSON.stringify({ model: p.model, messages: [{ role: 'system', content: systemPrompt(agent) }, { role: 'user', content: prompt }], max_tokens: 1500 }),
      signal: controller.signal,
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + res.status));
    return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  } finally { clearTimeout(timer); }
}

async function runTask(taskId) {
  const task = DB.tasks.find((x) => x.id === taskId);
  if (!task) return;
  const agent = DB.agents.find((a) => a.id === task.agentId) || DB.agents[0];
  const status = document.getElementById('sa-status');
  const outCard = document.getElementById('sa-out-card');
  if (!DB.provider || !DB.provider.key) {
    if (status) status.textContent = t('noProvider');
    switchTab('providers');
    return;
  }
  task.status = 'running';
  save();
  if (status) status.textContent = t('working') + '...';
  renderHistory();
  try {
    const text = await callProvider(DB.provider, agent, task.prompt);
    task.status = 'done';
    task.output = text;
    task.error = null;
    task.finishedAt = new Date().toISOString();
  } catch (err) {
    const offline = !navigator.onLine || /Failed to fetch|NetworkError|abort/i.test(err.message);
    task.status = offline ? 'queued' : 'failed';
    task.error = err.message;
  }
  save();
  renderHistory();
  if (status) status.textContent = task.status === 'done' ? t('done') : task.status === 'queued' ? t('queued') : (t('failed') + ': ' + (task.error || ''));
  if (outCard) {
    outCard.style.display = 'block';
    document.getElementById('sa-out-title').textContent = task.title + ' - ' + t('reply');
    document.getElementById('sa-out').textContent = task.output || task.error || '';
  }
}
async function retryQueued() {
  const queued = DB.tasks.filter((x) => x.status === 'queued');
  for (const q of queued) await runTask(q.id);
}

function renderAgents() {
  const box = document.getElementById('sa-agentlist');
  box.innerHTML = DB.agents.map((a) =>
    '<div class="light-agent"><div class="grow"><strong>' + esc(a.name) + '</strong>' +
    '<div class="tiny muted">' + esc(a.role) + ' · ' + esc((a.skills || []).join(', ')) + '</div></div>' +
    '<button class="btn danger sm" data-delagent="' + esc(a.id) + '">' + esc(t('del')) + '</button></div>').join('');
  box.querySelectorAll('[data-delagent]').forEach((b) => b.addEventListener('click', () => {
    DB.agents = DB.agents.filter((a) => a.id !== b.getAttribute('data-delagent'));
    save(); renderAgents(); renderAgentSelect();
  }));
  renderAgentSelect();
}
function renderAgentSelect() {
  const sel = document.getElementById('sa-agent');
  if (!sel) return;
  sel.innerHTML = DB.agents.map((a) => '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>').join('');
}
function renderProvider() {
  const box = document.getElementById('sa-provstate');
  const p = DB.provider;
  box.innerHTML = p && p.key
    ? '<table class="tbl" style="font-size:13px">' +
      '<tr><td class="muted">' + esc(t('providerLabel')) + '</td><td>' + esc(p.kind) + '</td></tr>' +
      '<tr><td class="muted">' + esc(t('base')) + '</td><td class="mono tiny">' + esc(p.base) + '</td></tr>' +
      '<tr><td class="muted">' + esc(t('model')) + '</td><td class="mono">' + esc(p.model) + '</td></tr>' +
      '<tr><td class="muted">' + esc(t('key')) + '</td><td class="mono">••••' + esc(String(p.key).slice(-4)) + '</td></tr></table>'
    : '<div class="empty">' + esc(t('none')) + '</div>';
  if (p) {
    document.getElementById('sa-provider').value = p.kind || 'openai';
    document.getElementById('sa-base').value = p.base || '';
    document.getElementById('sa-model').value = p.model || '';
  }
}
function renderHistory() {
  const box = document.getElementById('sa-history');
  const list = DB.tasks.slice().reverse();
  box.innerHTML = list.length ? list.map((x) =>
    '<div style="border-bottom:1px solid var(--line);padding:9px 0">' +
    '<div class="row between"><strong class="small">' + esc(x.title) + '</strong>' +
    '<span class="badge ' + (x.status === 'done' ? 'ok' : x.status === 'failed' ? 'bad' : x.status === 'queued' ? 'warn' : '') + '">' + esc(t(x.status) || x.status) + '</span></div>' +
    (x.output ? '<div class="light-out" style="margin-top:6px">' + esc(x.output.slice(0, 600)) + '</div>' : '') +
    (x.error ? '<div class="tiny" style="color:var(--bad);margin-top:4px">' + esc(x.error) + '</div>' : '') +
    (x.status === 'queued' ? '<button class="btn sm" style="margin-top:6px" data-retry="' + esc(x.id) + '">' + esc(t('retry')) + '</button>' : '') +
    '</div>').join('') : '<div class="empty">' + esc(t('none')) + '</div>';
  box.querySelectorAll('[data-retry]').forEach((b) => b.addEventListener('click', () => runTask(b.getAttribute('data-retry'))));
}

function switchTab(name) {
  document.querySelectorAll('.panel').forEach((p) => p.classList.add('hidden'));
  const panel = document.getElementById('panel-' + name);
  if (panel) panel.classList.remove('hidden');
  document.querySelectorAll('.sa-tabs button').forEach((b) => b.classList.toggle('primary', b.getAttribute('data-tab') === name));
  if (name === 'history') renderHistory();
  if (name === 'agents') renderAgents();
  if (name === 'providers') renderProvider();
}
function applyLang(next) {
  lang = next === 'en' ? 'en' : 'ar';
  localStorage.setItem('ao_lang', lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.getElementById('salang').textContent = t('lang');
  document.getElementById('safull').textContent = t('full');
  document.getElementById('tab-ask').textContent = t('ask');
  document.getElementById('tab-agents').textContent = t('agents');
  document.getElementById('tab-providers').textContent = t('provider');
  document.getElementById('tab-history').textContent = t('history');
  document.getElementById('tab-backup').textContent = t('backup');
  document.getElementById('sa-ask-label').textContent = t('what');
  document.getElementById('sa-run').textContent = t('run');
  document.getElementById('sa-newagent').textContent = t('newAgent');
  document.getElementById('sa-name-l').textContent = t('name');
  document.getElementById('sa-role-l').textContent = t('role');
  document.getElementById('sa-skills-l').textContent = t('skills');
  document.getElementById('sa-addagent').textContent = t('add');
  document.getElementById('sa-prov-l').textContent = t('providerLabel');
  document.getElementById('sa-base-l').textContent = t('base');
  document.getElementById('sa-model-l').textContent = t('model');
  document.getElementById('sa-key-l').textContent = t('key');
  document.getElementById('sa-savekey').textContent = t('saved');
  document.getElementById('sa-paste').textContent = t('paste');
  document.getElementById('sa-warn').textContent = t('warn');
  document.getElementById('sa-export').textContent = t('exportB');
  document.getElementById('sa-wipe').textContent = t('wipe');
  document.getElementById('sa-backup-note').textContent = t('backupNote');
  renderAgents(); renderProvider(); renderHistory();
  const queued = DB.tasks.filter((x) => x.status === 'queued').length;
  document.getElementById('sa-status').textContent = (navigator.onLine ? t('online') : t('offline')) + (queued ? ' · ' + queued + ' ' + t('queueNote') : '');
}

document.querySelectorAll('.sa-tabs button').forEach((b) => b.addEventListener('click', () => switchTab(b.getAttribute('data-tab'))));
document.getElementById('salang').addEventListener('click', () => applyLang(lang === 'ar' ? 'en' : 'ar'));
document.getElementById('sa-run').addEventListener('click', () => {
  const text = document.getElementById('sa-text').value.trim();
  if (!text) return;
  if (!DB.agents.length) { toast(t('noAgent')); switchTab('agents'); return; }
  const task = {
    id: uid('tsk'),
    title: text.split('\n')[0].slice(0, 80),
    prompt: text,
    agentId: document.getElementById('sa-agent').value || DB.agents[0].id,
    status: 'running',
    output: '',
    error: null,
    createdAt: new Date().toISOString(),
  };
  DB.tasks.push(task);
  if (DB.tasks.length > 200) DB.tasks = DB.tasks.slice(-150);
  save();
  document.getElementById('sa-text').value = '';
  runTask(task.id);
});
document.getElementById('sa-addagent').addEventListener('click', () => {
  const name = document.getElementById('sa-name').value.trim();
  if (!name) return toast(t('name'));
  DB.agents.push({
    id: uid('agt'),
    name,
    role: document.getElementById('sa-role').value.trim() || 'assistant',
    skills: document.getElementById('sa-skills').value.split(',').map((s) => s.trim()).filter(Boolean),
  });
  save();
  document.getElementById('sa-name').value = '';
  document.getElementById('sa-role').value = '';
  document.getElementById('sa-skills').value = '';
  renderAgents();
  toast(t('saved'));
});
document.getElementById('sa-savekey').addEventListener('click', () => {
  const key = document.getElementById('sa-key').value.trim();
  const base = document.getElementById('sa-base').value.trim();
  const model = document.getElementById('sa-model').value.trim();
  if (!key) return toast(t('needKey'));
  if (!model) return toast(t('needModel'));
  DB.provider = { kind: document.getElementById('sa-provider').value, key, base, model };
  save();
  document.getElementById('sa-key').value = '';
  renderProvider();
  toast(t('saved'));
});
document.getElementById('sa-paste').addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    document.getElementById('sa-key').value = text.trim();
  } catch { toast(t('paste')); }
});
document.getElementById('sa-export').addEventListener('click', () => {
  const copy = JSON.parse(JSON.stringify(DB));
  if (copy.provider) delete copy.provider.key;
  const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'agent-office-backup.json';
  a.click();
});
document.getElementById('sa-import').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || !Array.isArray(data.agents)) throw new Error('bad');
      DB.agents = data.agents;
      DB.tasks = Array.isArray(data.tasks) ? data.tasks : [];
      if (data.provider && !DB.provider) DB.provider = data.provider;
      save();
      renderAgents(); renderHistory();
      toast(t('imported'));
    } catch { toast(t('badfile')); }
  };
  reader.readAsText(file);
});
document.getElementById('sa-wipe').addEventListener('click', () => {
  if (!confirm(t('wipeQ'))) return;
  localStorage.removeItem(STORE_KEY);
  DB = load();
  save();
  renderAgents(); renderProvider(); renderHistory();
  toast(t('cleared'));
});
window.addEventListener('online', () => { document.getElementById('sa-status').textContent = t('online'); retryQueued(); });
window.addEventListener('offline', () => { document.getElementById('sa-status').textContent = t('offline'); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

applyLang(localStorage.getItem('ao_lang') || 'ar');
switchTab('ask');
if (navigator.onLine) setTimeout(retryQueued, 1500);
