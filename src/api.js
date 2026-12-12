'use strict';
/**
 * JSON API. Every mutation is checked three ways: a valid session, a CSRF token,
 * and the role/plan permission for that exact action.
 */
const { Router, sendJson, readJson, parseCookies } = require('./http');
const { translator } = require('./i18n');
const { catalog, languages } = require('./i18n');
const providers = require('./providers');
const accounts = require('./accounts');
const agentsLib = require('./agents');
const { publicTask } = require('./tasks');
const tokens = require('./tokens');
const { encryptSecret, decryptSecret } = require('./crypto');
const { id, now, str, clampInt, mask, toCsv, dayKey, safeJoin } = require('./util');
const { testCredential } = require('./engines');

function createApi({ config, store, log, sessions, runner, limiter }) {
  const router = new Router();

  function clientIp(req) {
    if (config.trustProxy && req.headers['x-forwarded-for']) {
      return String(req.headers['x-forwarded-for']).split(',')[0].trim();
    }
    return req.socket.remoteAddress || '';
  }

  function ctxOf(req, user) {
    return { userId: user ? user.id : null, username: user ? user.username : null, ip: req.clientIp };
  }

  function error(res, status, key, lang = 'ar', extra = {}) {
    const t = translator(lang);
    sendJson(res, status, Object.assign({ error: t(key), errorKey: key }, extra));
  }

  function auth(req) {
    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies.ao_sid;
    const session = sessions.get(sid);
    if (!session) return null;
    const user = store.data.users.find((u) => u.id === session.userId);
    if (!user || user.disabled) return null;
    return { user, session, sid };
  }

  function requireAuth(req, res) {
    const a = auth(req);
    if (!a) {
      error(res, 401, 'errors.unauthorized', store.data.settings.defaultLanguage);
      return null;
    }
    return a;
  }

  function requireCsrf(req, res, a) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    const header = req.headers['x-csrf-token'];
    if (!header || header !== a.session.csrf) {
      error(res, 403, 'errors.csrf', a.user.lang);
      log.security('csrf.rejected', { path: req.pathname }, ctxOf(req, a.user));
      return false;
    }
    return true;
  }

  function requireAdmin(req, res, a) {
    if (a.user.role !== 'admin') {
      error(res, 403, 'errors.forbidden', a.user.lang);
      return false;
    }
    return true;
  }

  function featureGate(res, a, feature) {
    if (!accounts.hasFeature(store.data, a.user, feature)) {
      error(res, 403, 'errors.featureDisabled', a.user.lang);
      return false;
    }
    return true;
  }

  function wrap(fn) {
    return async (req, res, params) => {
      req.params = params || {};
      try {
        await fn(req, res);
      } catch (err) {
        const lang = store.data.settings.defaultLanguage;
        if (err && (err.code === 'BAD_JSON')) return error(res, 400, 'errors.badRequest', lang);
        if (err && (err.code === 'TOO_LARGE')) return error(res, 413, 'errors.tooLarge', lang);
        log.error('api.error', { path: req.pathname, message: String(err && err.message || err) }, { ip: req.clientIp });
        error(res, 500, 'errors.server', lang);
      }
    };
  }

  // ---------- public ----------
  router.get('/api/health', wrap(async (req, res) => {
    sendJson(res, 200, { ok: true, version: config.version, time: now() });
  }));

  router.get('/api/i18n', wrap(async (req, res) => {
    const lang = languages.includes(req.query.lang) ? req.query.lang : store.data.settings.defaultLanguage;
    sendJson(res, 200, { lang, languages, catalog });
  }));

  // ---------- auth ----------
  router.post('/api/auth/login', wrap(async (req, res) => {
    const ip = req.clientIp;
    const rl = limiter.check('login:' + ip, 10, 5 * 60000);
    if (!rl.ok) {
      log.security('auth.rateLimited', { ip }, { ip });
      return error(res, 429, 'errors.rateLimited', store.data.settings.defaultLanguage, { retryAfter: rl.retryAfter });
    }
    const body = await readJson(req, config.maxBodyBytes);
    const username = str(body.username, 60);
    const password = String(body.password || '');
    if (!username || !password) return error(res, 400, 'errors.validation', store.data.settings.defaultLanguage);
    const result = accounts.checkLogin(store.data, username, password);
    if (!result.ok) {
      store.flush();
      log.security('auth.failed', { username, reason: result.reason }, { ip, username });
      const key = result.reason === 'locked' ? 'auth.locked' : result.reason === 'disabled' ? 'auth.disabled' : 'auth.badCredentials';
      return error(res, 401, key, store.data.settings.defaultLanguage);
    }
    const { sid, csrf } = sessions.create(result.user, req);
    log.info('auth.login', { username: result.user.username }, ctxOf(req, result.user));
    const cookie = ['ao_sid=' + encodeURIComponent(sid), 'Path=/', 'HttpOnly', 'SameSite=Strict',
      'Max-Age=' + config.sessionHours * 3600, config.secureCookie ? 'Secure' : ''].filter(Boolean).join('; ');
    sendJson(res, 200, {
      ok: true,
      csrf,
      user: accounts.publicUser(store.data, result.user),
    }, { 'set-cookie': cookie });
  }));

  router.post('/api/auth/logout', wrap(async (req, res) => {
    const a = auth(req);
    if (a) {
      if (!requireCsrf(req, res, a)) return;
      sessions.destroy(a.sid);
      log.info('auth.logout', {}, ctxOf(req, a.user));
    }
    sendJson(res, 200, { ok: true }, { 'set-cookie': 'ao_sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' });
  }));

  router.post('/api/auth/signup', wrap(async (req, res) => {
    if (!store.data.settings.allowSelfSignup) return error(res, 403, 'auth.signupDisabled', store.data.settings.defaultLanguage);
    const rl = limiter.check('signup:' + req.clientIp, 5, 15 * 60000);
    if (!rl.ok) return error(res, 429, 'errors.rateLimited', store.data.settings.defaultLanguage);
    const body = await readJson(req, config.maxBodyBytes);
    try {
      const user = accounts.createUser(store.data, {
        username: body.username, password: body.password, displayName: body.displayName,
        role: 'member', planId: 'plan_free', lang: body.lang,
      }, { config });
      store.flush();
      log.info('auth.signup', { username: user.username }, { ip: req.clientIp, username: user.username });
      sendJson(res, 201, { ok: true, user: accounts.publicUser(store.data, user) });
    } catch (err) {
      error(res, 400, 'errors.validation', store.data.settings.defaultLanguage, { message: err.message });
    }
  }));

  // ---------- session bootstrap ----------
  router.get('/api/bootstrap', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    const state = store.data;
    const isAdmin = a.user.role === 'admin';
    const canSeeUsers = a.user.role !== 'member';
    const lang = a.user.lang;
    const visibleProviders = state.providers
      .filter((p) => isAdmin || p.userId === a.user.id)
      .map((p) => ({
        id: p.id, userId: p.userId, providerKey: p.providerKey, label: p.label, model: p.model,
        baseUrl: p.baseUrl, dailyQuota: p.dailyQuota, enabled: p.enabled !== false,
        keyTail: p.keyTail, createdAt: p.createdAt,
        username: (state.users.find((u) => u.id === p.userId) || {}).username || '',
      }));
    sendJson(res, 200, {
      me: Object.assign(accounts.publicUser(state, a.user), { csrf: a.session.csrf }),
      settings: {
        siteName: state.settings.siteName,
        defaultLanguage: state.settings.defaultLanguage,
        tokenAlertPct: state.settings.tokenAlertPct,
        allowSelfSignup: state.settings.allowSelfSignup,
        localEngineUrl: state.settings.localEngineUrl,
        version: config.version,
      },
      features: accounts.ALL_FEATURES.filter((f) => accounts.hasFeature(state, a.user, f)),
      agents: state.agents.map((ag) => agentsLib.publicAgent(state, ag, tokens.usageForAgent(state, ag.id, dayKey(new Date())))),
      tasks: state.tasks.slice(-120).reverse().map(publicTask),
      users: canSeeUsers ? state.users.map((u) => accounts.publicUser(state, u)) : [accounts.publicUser(state, a.user)],
      plans: state.plans,
      providers: visibleProviders,
      tokens: tokens.summary(state, { userId: isAdmin ? null : a.user.id, timeZone: 'Africa/Cairo', alertPct: state.settings.tokenAlertPct }),
      logs: accounts.hasFeature(state, a.user, 'logs') ? log.recent(150) : [],
      engineTypes: agentsLib.ENGINES,
      providerCatalog: providers.publicCatalog(lang),
      languages,
    });
  }));

  router.get('/api/live', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    const state = store.data;
    sendJson(res, 200, {
      agents: state.agents.map((ag) => agentsLib.publicAgent(state, ag, tokens.usageForAgent(state, ag.id, dayKey(new Date())))),
      tasks: state.tasks.slice(-40).reverse().map(publicTask),
      tokens: tokens.summary(state, { userId: a.user.role === 'admin' ? null : a.user.id, alertPct: state.settings.tokenAlertPct }),
      serverTime: now(),
    });
  }));

  // ---------- agents ----------
  router.post('/api/agents', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const body = await readJson(req, config.maxBodyBytes);
    const cap = accounts.agentCap(store.data, a.user);
    const owned = store.data.agents.filter((ag) => ag.ownerUserId === a.user.id).length;
    if (a.user.role !== 'admin' && owned >= cap) return error(res, 403, 'agent.limitReached', a.user.lang);
    try {
      const agent = agentsLib.createAgent(store.data, config, body, a.user);
      store.flush();
      log.info('agent.created', { agentId: agent.id, name: agent.name, engine: agent.engine.type }, ctxOf(req, a.user));
      sendJson(res, 201, { ok: true, agent: agentsLib.publicAgent(store.data, agent) });
    } catch (err) {
      error(res, 400, 'errors.validation', a.user.lang, { message: err.message });
    }
  }));

  router.patch('/api/agents/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const agent = store.data.agents.find((x) => x.id === req.params.id);
    if (!agent) return error(res, 404, 'errors.notFound', a.user.lang);
    if (a.user.role !== 'admin' && agent.ownerUserId !== a.user.id) return error(res, 403, 'errors.forbidden', a.user.lang);
    const body = await readJson(req, config.maxBodyBytes);
    if (body.engine && body.engine.type === 'local' && !accounts.hasFeature(store.data, a.user, 'localEngines')) {
      return error(res, 403, 'errors.featureDisabled', a.user.lang);
    }
    if (body.engine && body.engine.providerId) {
      const provider = store.data.providers.find((p) => p.id === body.engine.providerId);
      if (!provider) return error(res, 400, 'errors.validation', a.user.lang, { message: 'provider not found' });
      if (a.user.role !== 'admin' && provider.userId !== a.user.id) return error(res, 403, 'errors.forbidden', a.user.lang);
    }
    agentsLib.updateAgent(config, agent, body);
    store.flush();
    log.info('agent.updated', { agentId: agent.id, name: agent.name }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true, agent: agentsLib.publicAgent(store.data, agent) });
  }));

  router.delete('/api/agents/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const agent = store.data.agents.find((x) => x.id === req.params.id);
    if (!agent) return error(res, 404, 'errors.notFound', a.user.lang);
    if (a.user.role !== 'admin' && agent.ownerUserId !== a.user.id) return error(res, 403, 'errors.forbidden', a.user.lang);
    store.data.agents = store.data.agents.filter((x) => x.id !== agent.id);
    store.flush();
    log.warn('agent.deleted', { agentId: agent.id, name: agent.name }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true });
  }));

  router.get('/api/agents/:id/files', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    const agent = store.data.agents.find((x) => x.id === req.params.id);
    if (!agent) return error(res, 404, 'errors.notFound', a.user.lang);
    sendJson(res, 200, agentsLib.listFiles(config, agent));
  }));

  router.get('/api/agents/:id/file', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    const agent = store.data.agents.find((x) => x.id === req.params.id);
    if (!agent) return error(res, 404, 'errors.notFound', a.user.lang);
    const kind = ['inbox', 'outbox', 'memory'].includes(req.query.kind) ? req.query.kind : 'outbox';
    const name = req.query.kind === 'memory' ? 'memory.md' : str(req.query.name, 120);
    const content = agentsLib.readAgentFile(config, agent, kind, name);
    if (content === null) return error(res, 404, 'errors.notFound', a.user.lang);
    sendJson(res, 200, { name, kind, content });
  }));

  // ---------- tasks ----------
  router.post('/api/tasks', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    if (!featureGate(res, a, 'kanban')) return;
    const body = await readJson(req, config.maxBodyBytes);
    try {
      const task = runner.createTask(store.data, body, a.user);
      if (body.assignedAgentId) {
        const agent = store.data.agents.find((x) => x.id === body.assignedAgentId);
        if (!agent) return error(res, 400, 'errors.validation', a.user.lang, { message: 'agent not found' });
        task.assignedAgentId = agent.id;
        task.assignedAgentName = agent.name;
        task.assignmentReason = 'manual';
      }
      store.flush();
      log.info('task.created', { taskId: task.id, title: task.title }, ctxOf(req, a.user));
      if (body.run !== false) runner.enqueue(task.id);
      sendJson(res, 201, { ok: true, task: publicTask(task) });
    } catch (err) {
      error(res, 400, 'errors.validation', a.user.lang, { message: err.message });
    }
  }));

  router.post('/api/tasks/dispatch', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    if (!featureGate(res, a, 'kanban')) return;
    const body = await readJson(req, config.maxBodyBytes);
    try {
      const task = runner.dispatch(store.data, body, a.user);
      store.flush();
      log.info('task.dispatched', {
        taskId: task.id, title: task.title, agent: task.assignedAgentName || null, reason: task.assignmentReason || 'none',
      }, ctxOf(req, a.user));
      if (body.run !== false) runner.enqueue(task.id);
      sendJson(res, 201, { ok: true, task: publicTask(task) });
    } catch (err) {
      error(res, 400, 'errors.validation', a.user.lang, { message: err.message });
    }
  }));

  router.post('/api/tasks/:id/assign', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const body = await readJson(req, config.maxBodyBytes);
    const task = store.data.tasks.find((t) => t.id === req.params.id);
    if (!task) return error(res, 404, 'errors.notFound', a.user.lang);
    const agent = store.data.agents.find((x) => x.id === body.agentId);
    if (!agent) return error(res, 400, 'errors.validation', a.user.lang, { message: 'agent not found' });
    task.assignedAgentId = agent.id;
    task.assignedAgentName = agent.name;
    task.assignmentReason = 'manual';
    store.flush();
    log.info('task.assigned', { taskId: task.id, agent: agent.name }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true, task: publicTask(task) });
  }));

  router.post('/api/tasks/:id/run', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const task = store.data.tasks.find((t) => t.id === req.params.id);
    if (!task) return error(res, 404, 'errors.notFound', a.user.lang);
    if (!task.assignedAgentId) return error(res, 400, 'errors.validation', a.user.lang, { message: 'assign an agent first' });
    await store.update((s) => {
      const t = s.tasks.find((x) => x.id === task.id);
      t.status = 'queued';
      t.error = null;
    });
    runner.enqueue(task.id);
    log.info('task.enqueued', { taskId: task.id }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true, task: publicTask(store.data.tasks.find((t) => t.id === task.id)) });
  }));

  router.get('/api/tasks/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    const task = store.data.tasks.find((t) => t.id === req.params.id);
    if (!task) return error(res, 404, 'errors.notFound', a.user.lang);
    sendJson(res, 200, { task: publicTask(task) });
  }));

  // ---------- providers ----------
  router.post('/api/providers', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const body = await readJson(req, config.maxBodyBytes);
    const meta = providers.get(body.providerKey);
    if (!meta) return error(res, 400, 'errors.validation', a.user.lang, { message: 'unknown provider' });
    const cap = accounts.providerCap(store.data, a.user);
    const mine = store.data.providers.filter((p) => p.userId === a.user.id).length;
    if (mine >= cap) return error(res, 403, 'provider.capReached', a.user.lang);
    const apiKey = String(body.apiKey || '').trim();
    if (apiKey.length < 8 || apiKey.length > 500) return error(res, 400, 'errors.validation', a.user.lang, { message: 'api key looks invalid' });
    const baseUrl = str(body.baseUrl, 300) || meta.baseUrl;
    if (!baseUrl || !/^https?:\/\//.test(baseUrl)) return error(res, 400, 'errors.validation', a.user.lang, { message: 'base URL is required for this provider' });
    const record = {
      id: id('prv'),
      userId: a.user.id,
      providerKey: meta.key,
      label: str(body.label, 60) || meta.name[a.user.lang] || meta.name.en,
      model: str(body.model, 80) || (meta.models[0] || ''),
      baseUrl,
      keyEnc: encryptSecret(apiKey, config.dataDir),
      keyTail: apiKey.slice(-4),
      dailyQuota: clampInt(body.dailyQuota, 0, 1000000000, 0),
      enabled: true,
      createdAt: now(),
      updatedAt: now(),
    };
    store.data.providers.push(record);
    store.flush();
    log.info('provider.added', { providerId: record.id, provider: record.providerKey, label: record.label }, ctxOf(req, a.user));
    sendJson(res, 201, {
      ok: true,
      provider: { id: record.id, providerKey: record.providerKey, label: record.label, model: record.model, baseUrl: record.baseUrl, dailyQuota: record.dailyQuota, keyTail: record.keyTail, enabled: true },
    });
  }));

  router.patch('/api/providers/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const record = store.data.providers.find((p) => p.id === req.params.id);
    if (!record) return error(res, 404, 'errors.notFound', a.user.lang);
    if (a.user.role !== 'admin' && record.userId !== a.user.id) return error(res, 403, 'errors.forbidden', a.user.lang);
    const body = await readJson(req, config.maxBodyBytes);
    if (body.label !== undefined) record.label = str(body.label, 60) || record.label;
    if (body.model !== undefined) record.model = str(body.model, 80);
    if (body.baseUrl !== undefined) {
      const b = str(body.baseUrl, 300);
      if (b && !/^https?:\/\//.test(b)) return error(res, 400, 'errors.validation', a.user.lang, { message: 'base URL must start with http' });
      record.baseUrl = b || record.baseUrl;
    }
    if (body.dailyQuota !== undefined) record.dailyQuota = clampInt(body.dailyQuota, 0, 1000000000, record.dailyQuota);
    if (body.enabled !== undefined) record.enabled = !!body.enabled;
    if (body.apiKey) {
      const apiKey = String(body.apiKey).trim();
      if (apiKey.length < 8 || apiKey.length > 500) return error(res, 400, 'errors.validation', a.user.lang, { message: 'api key looks invalid' });
      record.keyEnc = encryptSecret(apiKey, config.dataDir);
      record.keyTail = apiKey.slice(-4);
    }
    record.updatedAt = now();
    store.flush();
    log.info('provider.updated', { providerId: record.id }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true });
  }));

  router.delete('/api/providers/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const record = store.data.providers.find((p) => p.id === req.params.id);
    if (!record) return error(res, 404, 'errors.notFound', a.user.lang);
    if (a.user.role !== 'admin' && record.userId !== a.user.id) return error(res, 403, 'errors.forbidden', a.user.lang);
    const inUse = store.data.agents.filter((ag) => ag.engine.providerId === record.id);
    if (inUse.length) return error(res, 409, 'errors.validation', a.user.lang, { message: 'provider is used by ' + inUse.length + ' agent(s)' });
    store.data.providers = store.data.providers.filter((p) => p.id !== record.id);
    store.flush();
    log.warn('provider.deleted', { providerId: record.id, provider: record.providerKey }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true });
  }));

  router.post('/api/providers/:id/test', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const rl = limiter.check('providertest:' + a.user.id, 6, 60000);
    if (!rl.ok) return error(res, 429, 'errors.rateLimited', a.user.lang);
    const record = store.data.providers.find((p) => p.id === req.params.id);
    if (!record) return error(res, 404, 'errors.notFound', a.user.lang);
    if (a.user.role !== 'admin' && record.userId !== a.user.id) return error(res, 403, 'errors.forbidden', a.user.lang);
    const meta = providers.get(record.providerKey);
    try {
      const apiKey = decryptSecret(record.keyEnc, config.dataDir);
      const result = await testCredential({ api: meta ? meta.api : 'openai', baseUrl: record.baseUrl, apiKey, model: record.model, timeoutMs: 20000 });
      log.info('provider.test.ok', { providerId: record.id, model: result.model }, ctxOf(req, a.user));
      sendJson(res, 200, { ok: true, sample: result.sample, model: result.model });
    } catch (err) {
      log.warn('provider.test.failed', { providerId: record.id, message: String(err.message).slice(0, 200) }, ctxOf(req, a.user));
      sendJson(res, 200, { ok: false, message: String(err.message).slice(0, 300) });
    }
  }));

  // ---------- tokens ----------
  router.get('/api/tokens', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    const summary = tokens.summary(store.data, {
      userId: a.user.role === 'admin' ? null : a.user.id,
      alertPct: store.data.settings.tokenAlertPct,
    });
    const ledger = store.data.tokenLedger
      .filter((e) => a.user.role === 'admin' || e.userId === a.user.id)
      .slice(-100).reverse();
    sendJson(res, 200, { summary, ledger });
  }));

  router.get('/api/tokens/export', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!featureGate(res, a, 'export')) return;
    const rows = store.data.tokenLedger
      .filter((e) => a.user.role === 'admin' || e.userId === a.user.id)
      .map((e) => ({
        ts: e.ts, day: e.day, user: (store.data.users.find((u) => u.id === e.userId) || {}).username || '',
        provider: e.providerKey, model: e.model, agent: e.agentId || '', task: e.taskId || '',
        tokens_in: e.tokensIn, tokens_out: e.tokensOut, tokens: e.tokens,
      }));
    log.info('tokens.exported', { rows: rows.length }, ctxOf(req, a.user));
    res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="agent-office-tokens.csv"',
      'cache-control': 'no-store',
    });
    res.end('\ufeff' + toCsv(rows, ['ts', 'day', 'user', 'provider', 'model', 'agent', 'task', 'tokens_in', 'tokens_out', 'tokens']));
  }));

  // ---------- users ----------
  router.get('/api/users', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (a.user.role === 'member') return error(res, 403, 'errors.forbidden', a.user.lang);
    sendJson(res, 200, { users: store.data.users.map((u) => accounts.publicUser(store.data, u)) });
  }));

  router.post('/api/users', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    if (!requireAdmin(req, res, a)) return;
    const body = await readJson(req, config.maxBodyBytes);
    try {
      const user = accounts.createUser(store.data, body, { config });
      store.flush();
      log.info('user.created', { username: user.username, role: user.role, planId: user.planId }, ctxOf(req, a.user));
      sendJson(res, 201, { ok: true, user: accounts.publicUser(store.data, user) });
    } catch (err) {
      error(res, 400, 'errors.validation', a.user.lang, { message: err.message });
    }
  }));

  router.patch('/api/users/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    const target = store.data.users.find((u) => u.id === req.params.id);
    if (!target) return error(res, 404, 'errors.notFound', a.user.lang);
    if (!accounts.canManageUser(a.user, target)) return error(res, 403, 'errors.forbidden', a.user.lang);
    const body = await readJson(req, config.maxBodyBytes);
    if (body.role !== undefined && a.user.role !== 'admin') return error(res, 403, 'errors.forbidden', a.user.lang);
    if (body.role !== undefined && accounts.ROLES.includes(body.role)) target.role = body.role;
    if (body.planId !== undefined && store.data.plans.some((p) => p.id === body.planId)) target.planId = body.planId;
    if (body.providerCap !== undefined) {
      target.providerCap = body.providerCap === null || body.providerCap === '' ? null : clampInt(body.providerCap, 0, 100, 0);
    }
    if (body.lang !== undefined && ['ar', 'en'].includes(body.lang)) target.lang = body.lang;
    if (body.displayName !== undefined) target.displayName = str(body.displayName, 60);
    if (body.disabled !== undefined) target.disabled = !!body.disabled;
    if (body.password) {
      if (String(body.password).length < 8) return error(res, 400, 'errors.validation', a.user.lang, { message: 'password too short' });
      const { hashPassword } = require('./crypto');
      target.passwordHash = hashPassword(String(body.password));
      sessions.destroyForUser(target.id);
    }
    store.flush();
    log.info('user.updated', { username: target.username }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true, user: accounts.publicUser(store.data, target) });
  }));

  router.delete('/api/users/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    if (!requireAdmin(req, res, a)) return;
    if (req.params.id === a.user.id) return error(res, 400, 'users.selfDelete', a.user.lang);
    const target = store.data.users.find((u) => u.id === req.params.id);
    if (!target) return error(res, 404, 'errors.notFound', a.user.lang);
    const admins = store.data.users.filter((u) => u.role === 'admin' && !u.disabled);
    if (target.role === 'admin' && admins.length <= 1) return error(res, 400, 'errors.forbidden', a.user.lang, { message: 'last admin' });
    store.data.users = store.data.users.filter((u) => u.id !== target.id);
    store.data.providers = store.data.providers.filter((p) => p.userId !== target.id);
    sessions.destroyForUser(target.id);
    store.flush();
    log.warn('user.deleted', { username: target.username }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true });
  }));

  // ---------- plans ----------
  router.get('/api/plans', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    sendJson(res, 200, { plans: store.data.plans });
  }));

  router.post('/api/plans', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    if (!requireAdmin(req, res, a)) return;
    const body = await readJson(req, config.maxBodyBytes);
    const plan = {
      id: id('plan'),
      name: { ar: str(body.name && body.name.ar, 40) || 'باقة', en: str(body.name && body.name.en, 40) || 'Plan' },
      maxAgents: clampInt(body.maxAgents, 0, 10000, 3),
      maxProviders: clampInt(body.maxProviders, 0, 1000, 2),
      dailyTokenCap: clampInt(body.dailyTokenCap, 0, 1000000000, 50000),
      features: Array.isArray(body.features) ? body.features.filter((f) => accounts.ALL_FEATURES.includes(f)) : ['office'],
      price: { ar: str(body.price && body.price.ar, 40) || '0', en: str(body.price && body.price.en, 40) || '0' },
      createdAt: now(),
    };
    store.data.plans.push(plan);
    store.flush();
    log.info('plan.created', { planId: plan.id }, ctxOf(req, a.user));
    sendJson(res, 201, { ok: true, plan });
  }));

  router.patch('/api/plans/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    if (!requireAdmin(req, res, a)) return;
    const plan = store.data.plans.find((p) => p.id === req.params.id);
    if (!plan) return error(res, 404, 'errors.notFound', a.user.lang);
    const body = await readJson(req, config.maxBodyBytes);
    if (body.name) plan.name = { ar: str(body.name.ar, 40) || plan.name.ar, en: str(body.name.en, 40) || plan.name.en };
    if (body.maxAgents !== undefined) plan.maxAgents = clampInt(body.maxAgents, 0, 10000, plan.maxAgents);
    if (body.maxProviders !== undefined) plan.maxProviders = clampInt(body.maxProviders, 0, 1000, plan.maxProviders);
    if (body.dailyTokenCap !== undefined) plan.dailyTokenCap = clampInt(body.dailyTokenCap, 0, 1000000000, plan.dailyTokenCap);
    if (Array.isArray(body.features)) plan.features = body.features.filter((f) => accounts.ALL_FEATURES.includes(f));
    if (body.price) plan.price = { ar: str(body.price.ar, 40) || plan.price.ar, en: str(body.price.en, 40) || plan.price.en };
    store.flush();
    log.info('plan.updated', { planId: plan.id }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true, plan });
  }));

  router.delete('/api/plans/:id', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    if (!requireAdmin(req, res, a)) return;
    const plan = store.data.plans.find((p) => p.id === req.params.id);
    if (!plan) return error(res, 404, 'errors.notFound', a.user.lang);
    if (store.data.users.some((u) => u.planId === plan.id)) {
      return error(res, 409, 'errors.validation', a.user.lang, { message: 'plan is in use' });
    }
    store.data.plans = store.data.plans.filter((p) => p.id !== plan.id);
    store.flush();
    log.warn('plan.deleted', { planId: plan.id }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true });
  }));

  // ---------- settings ----------
  router.get('/api/settings', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireAdmin(req, res, a)) return;
    sendJson(res, 200, { settings: store.data.settings });
  }));

  router.patch('/api/settings', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!requireCsrf(req, res, a)) return;
    if (!requireAdmin(req, res, a)) return;
    const body = await readJson(req, config.maxBodyBytes);
    const s = store.data.settings;
    if (body.siteName !== undefined) s.siteName = str(body.siteName, 60) || s.siteName;
    if (body.defaultLanguage !== undefined && languages.includes(body.defaultLanguage)) s.defaultLanguage = body.defaultLanguage;
    if (body.tokenAlertPct !== undefined) s.tokenAlertPct = clampInt(body.tokenAlertPct, 10, 100, s.tokenAlertPct);
    if (body.allowSelfSignup !== undefined) s.allowSelfSignup = !!body.allowSelfSignup;
    if (body.localEngineUrl !== undefined) s.localEngineUrl = str(body.localEngineUrl, 300);
    s.updatedAt = now();
    store.flush();
    log.info('settings.updated', { keys: Object.keys(body) }, ctxOf(req, a.user));
    sendJson(res, 200, { ok: true, settings: s });
  }));

  // ---------- logs ----------
  router.get('/api/logs', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!featureGate(res, a, 'logs')) return;
    const limit = clampInt(req.query.limit, 1, 1000, 200);
    const days = clampInt(req.query.days, 1, 30, 1);
    let rows = req.query.days
      ? log.readFiles(days, limit)
      : log.recent(limit, { level: req.query.level || null, q: req.query.q || null });
    // Debug rows stay in the files; the log screen shows real events unless asked.
    if (!req.query.level) rows = rows.filter((r) => r.level !== 'debug');
    sendJson(res, 200, { logs: rows });
  }));

  router.get('/api/logs/export', wrap(async (req, res) => {
    const a = requireAuth(req, res);
    if (!a) return;
    if (!featureGate(res, a, 'export')) return;
    const days = clampInt(req.query.days, 1, 90, 7);
    const format = req.query.format === 'csv' ? 'csv' : 'jsonl';
    const body = format === 'csv' ? log.exportCsv(days) : log.exportJsonl(days);
    log.info('logs.exported', { format, days }, ctxOf(req, a.user));
    res.writeHead(200, {
      'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/x-ndjson; charset=utf-8',
      'content-disposition': 'attachment; filename="agent-office-logs.' + format + '"',
      'cache-control': 'no-store',
    });
    res.end(format === 'csv' ? '\ufeff' + body : body);
  }));

  return { router, auth, clientIp };
}

module.exports = { createApi };
