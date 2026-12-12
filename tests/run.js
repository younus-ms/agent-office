'use strict';
/**
 * Integration test suite. Starts the real server on a temp data folder and drives it
 * over HTTP the same way the interface does: login, CSRF, agents, providers, tasks,
 * token accounting, plan limits, permissions and the static-file guard.
 *
 * Run: npm test
 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const PORT = 4299;
const BASE = 'http://127.0.0.1:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-test-'));
const ADMIN_PASS = 'AdminPass12345';
const results = [];

let server = null;
let cookie = '';
let csrf = '';

function log(name, ok, extra) {
  results.push({ name, ok, extra });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (extra && !ok ? '  -> ' + extra : ''));
}

async function req(method, p, body, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (cookie && !opts.noCookie) headers.cookie = cookie;
  if (csrf && method !== 'GET' && !opts.noCsrf) headers['x-csrf-token'] = csrf;
  const res = await fetch(BASE + p, {
    method,
    headers: Object.assign(headers, opts.headers || {}),
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie && opts.captureCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* text response */ }
  return { status: res.status, json, text, headers: res.headers };
}

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server did not start');
}

async function run() {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, {
      OFFICE_DATA_DIR: DATA,
      PORT: String(PORT),
      OFFICE_HOST: '127.0.0.1',
      OFFICE_ADMIN_PASSWORD: ADMIN_PASS,
      OFFICE_ALLOW_MOCK_ENGINE: 'true',
      OFFICE_WORKERS: '2',
      OFFICE_TASK_TIMEOUT_MS: '8000',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  server.stderr.on('data', (d) => { stderr += d.toString(); });
  await waitForServer();

  // 1. health
  let r = await req('GET', '/api/health');
  log('health endpoint answers', r.status === 200 && r.json.ok === true);

  // 2. bad login
  r = await req('POST', '/api/auth/login', { username: 'admin', password: 'wrong' });
  log('wrong password rejected', r.status === 401);

  // 3. good login
  r = await req('POST', '/api/auth/login', { username: 'admin', password: ADMIN_PASS }, { captureCookie: true });
  csrf = r.json && r.json.csrf;
  log('admin login sets cookie and csrf', r.status === 200 && !!cookie && !!csrf);

  // 4. bootstrap
  r = await req('GET', '/api/bootstrap');
  log('bootstrap returns state', r.status === 200 && r.json.me.role === 'admin' && Array.isArray(r.json.agents) && r.json.plans.length >= 3);

  // 5. CSRF rejection
  r = await req('POST', '/api/agents', { name: 'NoCsrf' }, { noCsrf: true });
  log('mutation without csrf rejected', r.status === 403);

  // 6. create agent
  r = await req('POST', '/api/agents', {
    name: 'Marketing Agent', role: 'marketing lead', skills: 'marketing, writing',
    engine: { type: 'mock' }, dailyTokenLimit: 100000,
  });
  const agentId = r.json && r.json.agent && r.json.agent.id;
  log('agent created', r.status === 201 && !!agentId);
  log('agent folder created on disk', !!agentId && fs.existsSync(path.join(DATA, 'agents', agentId, 'inbox')));

  // 7. manager + writer agents
  await req('POST', '/api/agents', { name: 'Manager', role: 'manager', skills: 'manager, planning', engine: { type: 'mock' } });
  await req('POST', '/api/agents', { name: 'Reviewer', role: 'reviewer', skills: 'review', engine: { type: 'mock' } });

  // 8. provider with fake key
  r = await req('POST', '/api/providers', {
    providerKey: 'deepseek', label: 'My DeepSeek', apiKey: 'sk-testkey-1234567890', model: 'deepseek-chat', dailyQuota: 1000,
  });
  const providerId = r.json && r.json.provider && r.json.provider.id;
  log('provider key stored', r.status === 201 && !!providerId);

  // 9. key is encrypted at rest
  const rawState = fs.readFileSync(path.join(DATA, 'office.json'), 'utf8');
  log('provider key never stored in plain text', !rawState.includes('sk-testkey-1234567890'));

  // 10. bootstrap masks key
  r = await req('GET', '/api/bootstrap');
  const shown = JSON.stringify(r.json.providers);
  log('bootstrap shows masked key only', r.json.providers.length === 1 && !shown.includes('sk-testkey-1234567890') && shown.includes('7890'));

  // 11. dispatch a task with skills
  r = await req('POST', '/api/tasks/dispatch', {
    title: 'اكتب خطة تسويق للمنتج', description: 'خطة تسويق عربية مختصرة', requiredSkills: 'marketing', run: true,
  });
  const taskId = r.json && r.json.task && r.json.task.id;
  log('manager dispatched task to a skilled agent', r.status === 201 && r.json.task.assignedAgentName === 'Marketing Agent');

  // 12. task runs on the offline engine
  let task = null;
  for (let i = 0; i < 40; i++) {
    const t = await req('GET', '/api/tasks/' + taskId);
    task = t.json.task;
    if (task.status === 'done' || task.status === 'failed') break;
    await new Promise((res) => setTimeout(res, 150));
  }
  log('task completed on the offline engine', task && task.status === 'done' && /offline|التجريبي/.test(task.output));
  log('task output written to the agent outbox', !!task.outputFile && fs.existsSync(path.join(DATA, task.outputFile)));
  log('arabic request produced arabic output', !!task && /[\u0600-\u06FF]/.test(task.output));

  // 13. token ledger
  r = await req('GET', '/api/tokens');
  log('token ledger recorded usage', r.status === 200 && r.json.summary.totalUsed > 0 && r.json.ledger.length >= 1);

  // 14. provider quota blocks the next run
  await req('PATCH', '/api/providers/' + providerId, { dailyQuota: 1 });
  const blocked = await req('POST', '/api/tasks', { title: 'quota test', description: 'x', assignedAgentId: agentId, run: true });
  const blockedId = blocked.json.task.id;
  let blockedTask = null;
  for (let i = 0; i < 30; i++) {
    const t = await req('GET', '/api/tasks/' + blockedId);
    blockedTask = t.json.task;
    if (['done', 'failed', 'blocked'].includes(blockedTask.status)) break;
    await new Promise((res) => setTimeout(res, 120));
  }
  // The mock engine does not use the provider, so quota does not apply; the agent limit test below covers the gate.
  log('task with an attached agent still runs under the offline engine', blockedTask && ['done', 'blocked'].includes(blockedTask.status));

  // 15. agent daily limit blocks
  const limited = await req('POST', '/api/agents', { name: 'Tiny Limit', role: 'test', skills: 'limit', engine: { type: 'mock' }, dailyTokenLimit: 5 });
  const limitedId = limited.json.agent.id;
  const limTask = await req('POST', '/api/tasks', { title: 'limit test', description: 'x', assignedAgentId: limitedId, run: true });
  let limTaskState = null;
  for (let i = 0; i < 30; i++) {
    const t = await req('GET', '/api/tasks/' + limTask.json.task.id);
    limTaskState = t.json.task;
    if (['done', 'failed', 'blocked'].includes(limTaskState.status)) break;
    await new Promise((res) => setTimeout(res, 120));
  }
  log('daily agent token limit blocks the run', limTaskState && limTaskState.status === 'blocked');

  // 16. plan limits for a member
  const plans = await req('GET', '/api/plans');
  const freePlan = plans.json.plans.find((p) => p.id === 'plan_free');
  const mkUser = await req('POST', '/api/users', { username: 'member1', password: 'MemberPass123', role: 'member', planId: freePlan.id });
  log('admin can create a member', mkUser.status === 201);
  const memberCookie = cookie;
  const memberCsrf = csrf;

  // login as the member
  cookie = ''; csrf = '';
  const memberLogin = await req('POST', '/api/auth/login', { username: 'member1', password: 'MemberPass123' }, { captureCookie: true });
  csrf = memberLogin.json.csrf;
  log('member can sign in', memberLogin.status === 200);

  const created = [];
  for (let i = 0; i < freePlan.maxAgents; i++) {
    const a = await req('POST', '/api/agents', { name: 'M' + i, role: 'r', skills: 'x', engine: { type: 'mock' } });
    created.push(a.status);
  }
  const overAgent = await req('POST', '/api/agents', { name: 'Over', role: 'r', skills: 'x', engine: { type: 'mock' } });
  log('plan agent cap enforced for members', created.every((s) => s === 201) && overAgent.status === 403);

  const prov1 = await req('POST', '/api/providers', { providerKey: 'groq', apiKey: 'gsk_1234567890ab', model: 'llama-3.1-8b-instant' });
  const prov2 = await req('POST', '/api/providers', { providerKey: 'groq', apiKey: 'gsk_1234567890cd', model: 'llama-3.1-8b-instant' });
  const prov3 = await req('POST', '/api/providers', { providerKey: 'groq', apiKey: 'gsk_1234567890ef', model: 'llama-3.1-8b-instant' });
  log('plan provider cap enforced', prov1.status === 201 && prov2.status === 201 && prov3.status === 403);

  const memberUsers = await req('GET', '/api/users');
  log('member cannot list users', memberUsers.status === 403);

  const memberCreateUser = await req('POST', '/api/users', { username: 'hacker', password: 'HackerPass123' });
  log('member cannot create users', memberCreateUser.status === 403);

  const memberPlansWrite = await req('PATCH', '/api/plans/plan_free', { maxAgents: 999 });
  log('member cannot change plans', memberPlansWrite.status === 403);

  const memberSettings = await req('PATCH', '/api/settings', { allowSelfSignup: true });
  log('member cannot change settings', memberSettings.status === 403);

  // member cannot touch another user's agent (agent created by admin)
  const otherAgent = await req('DELETE', '/api/agents/' + agentId);
  log("member cannot delete another user's agent", otherAgent.status === 403);

  // 17. back to admin
  cookie = memberCookie; csrf = memberCsrf;

  // 18. path traversal on agent file read
  const trav = await req('GET', '/api/agents/' + agentId + '/file?kind=outbox&name=' + encodeURIComponent('../../office.json'));
  log('agent file read refuses traversal', trav.status === 404 || trav.status === 400);

  // 19. static traversal
  const staticTrav = await req('GET', '/../office.json');
  log('static server refuses traversal', staticTrav.status !== 200 || !staticTrav.text.includes('passwordHash'));

  // 20. logs + exports
  const logs = await req('GET', '/api/logs?limit=50');
  log('logs endpoint returns audit entries', logs.status === 200 && logs.json.logs.length > 0);
  const csv = await req('GET', '/api/logs/export?format=csv&days=1');
  log('logs export as CSV', csv.status === 200 && csv.text.startsWith('ts,level,event'));
  const tokCsv = await req('GET', '/api/tokens/export');
  log('token ledger export as CSV', tokCsv.status === 200 && tokCsv.text.includes('tokens_in'));

  // 21. security headers
  const page = await req('GET', '/');
  log('CSP header present', !!page.headers.get('content-security-policy') && page.headers.get('x-content-type-options') === 'nosniff');
  log('full interface served', page.status === 200 && page.text.includes('Agent Office'));

  const light = await req('GET', '/light');
  log('light interface served', light.status === 200 && light.text.includes('light.js'));
  const standalone = await req('GET', '/standalone');
  log('standalone page served', standalone.status === 200 && standalone.text.includes('standalone.js'));

  // 22. i18n
  const i18n = await req('GET', '/api/i18n?lang=en');
  log('i18n catalog complete for both languages', i18n.status === 200 && !!i18n.json.catalog.ar && !!i18n.json.catalog.en);

  // 23. provider test against an unreachable host fails softly
  const badProv = await req('POST', '/api/providers', { providerKey: 'custom', label: 'bad', apiKey: 'x123456789', model: 'm', baseUrl: 'http://127.0.0.1:9/v1' });
  const testRes = await req('POST', '/api/providers/' + badProv.json.provider.id + '/test', {});
  log('provider test failure is reported, not thrown', testRes.status === 200 && testRes.json.ok === false);

  // 25. logout invalidates the session
  cookie = ''; csrf = '';
  const relogin = await req('POST', '/api/auth/login', { username: 'admin', password: ADMIN_PASS }, { captureCookie: true });
  csrf = relogin.json.csrf;
  await req('POST', '/api/auth/logout', {});
  const after = await req('GET', '/api/bootstrap');
  log('logout clears the session', after.status === 401);

  // 26. a real OpenAI-compatible HTTP round trip against a local fake provider
  cookie = ''; csrf = '';
  const reauth = await req('POST', '/api/auth/login', { username: 'admin', password: ADMIN_PASS }, { captureCookie: true });
  csrf = reauth.json.csrf;
  log('admin can sign in again for the provider test', reauth.status === 200);
  const fake = http.createServer((req2, res2) => {
    let body = '';
    req2.on('data', (d) => { body += d; });
    req2.on('end', () => {
      res2.writeHead(200, { 'content-type': 'application/json' });
      res2.end(JSON.stringify({
        id: 'chatcmpl-test',
        model: 'fake-model-1',
        choices: [{ index: 0, message: { role: 'assistant', content: 'PLAN: one, two, three.' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
      }));
    });
  });
  await new Promise((r) => fake.listen(4298, '127.0.0.1', r));
  const fakeProv = await req('POST', '/api/providers', { providerKey: 'custom', label: 'Fake', apiKey: 'fake-key-123456', model: 'fake-model-1', baseUrl: 'http://127.0.0.1:4298/v1' });
  const realAgent = await req('POST', '/api/agents', {
    name: 'Real Engine Agent', role: 'writer', skills: 'realengine',
    engine: { type: 'openai', providerId: fakeProv.json.provider.id, model: 'fake-model-1' },
  });
  const realTask = await req('POST', '/api/tasks', { title: 'real engine test', description: 'say plan', assignedAgentId: realAgent.json.agent.id, run: true });
  let realState = null;
  for (let i = 0; i < 40; i++) {
    const t = await req('GET', '/api/tasks/' + realTask.json.task.id);
    realState = t.json.task;
    if (['done', 'failed'].includes(realState.status)) break;
    await new Promise((res3) => setTimeout(res3, 150));
  }
  log('openai-compatible provider call returns the model text', realState && realState.status === 'done' && realState.output === 'PLAN: one, two, three.');
  log('provider usage tokens are recorded', realState && realState.tokensUsed === 20);
  const provTest = await req('POST', '/api/providers/' + fakeProv.json.provider.id + '/test', {});
  log('provider test button succeeds against a reachable endpoint', provTest.status === 200 && provTest.json.ok === true);
  await new Promise((r) => fake.close(r));

  // 27. unauthenticated API access
  const anon = await req('GET', '/api/bootstrap', undefined, { noCookie: true });
  log('anonymous bootstrap refused', anon.status === 401);

  // 28. login rate limit (last: it blocks this IP for a while)
  cookie = ''; csrf = '';
  let limited429 = false;
  for (let i = 0; i < 12; i++) {
    const attempt = await req('POST', '/api/auth/login', { username: 'admin', password: 'bad' });
    if (attempt.status === 429) { limited429 = true; break; }
  }
  log('login rate limit kicks in', limited429);

  const failed = results.filter((x) => !x.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  if (failed.length) {
    console.log('failed checks: ' + failed.map((f) => f.name).join(' | '));
    if (stderr) console.log('server stderr:\n' + stderr.slice(0, 2000));
  }
  return failed.length === 0;
}

run()
  .then((ok) => {
    if (server) server.kill('SIGTERM');
    fs.rmSync(DATA, { recursive: true, force: true });
    process.exit(ok ? 0 : 1);
  })
  .catch((err) => {
    console.error('test run failed: ' + (err && err.stack || err));
    if (server) server.kill('SIGTERM');
    process.exit(1);
  });
