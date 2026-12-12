'use strict';
/**
 * Tasks and the manager.
 * The manager scores every agent against the required skills and the words of the
 * request, then hands the work to the best match. A queue with a fixed number of
 * workers runs the tasks so the interface never blocks on a slow provider.
 */
const { id, now, str, parseSkills, clampInt } = require('./util');
const { generate } = require('./engines');
const { decryptSecret } = require('./crypto');
const { addEntry, canSpend } = require('./tokens');
const { planFor } = require('./accounts');
const { writeFileFor } = require('./agents');

const STATUSES = ['queued', 'running', 'done', 'failed', 'blocked'];

function detectLang(text) {
  return /[\u0600-\u06FF]/.test(String(text || '')) ? 'ar' : 'en';
}

/** Score an agent for a request. Pure and deterministic so it is testable. */
function scoreAgent(agent, requiredSkills, text) {
  if (agent.paused) return -100;
  const haystack = String(text || '').toLowerCase();
  let score = 0;
  for (const skill of requiredSkills) {
    if (agent.skills.includes(skill)) score += 5;
    else if (agent.skills.some((s) => s.includes(skill) || skill.includes(s))) score += 3;
    else if (haystack.includes(skill)) score += 1;
  }
  for (const skill of agent.skills) {
    if (skill && haystack.includes(skill)) score += 2;
  }
  if (/manager|مدير/.test(agent.role.toLowerCase())) score += 0.5;
  return score;
}

function pickAgent(state, { requiredSkills = [], text = '' }) {
  const candidates = state.agents.map((a) => ({
    agent: a,
    score: scoreAgent(a, requiredSkills, text),
    load: state.tasks.filter((t) => t.assignedAgentId === a.id && (t.status === 'queued' || t.status === 'running')).length,
  }));
  const viable = candidates.filter((c) => c.score > 0);
  if (!viable.length) {
    const manager = state.agents.find((a) => !a.paused && /manager|مدير/.test(a.role.toLowerCase()));
    return manager ? { agent: manager, score: 0, fallback: true } : null;
  }
  viable.sort((a, b) => b.score - a.score || a.load - b.load || a.agent.createdAt.localeCompare(b.agent.createdAt));
  return viable[0];
}

class TaskRunner {
  constructor({ config, store, log }) {
    this.config = config;
    this.store = store;
    this.log = log;
    this.queue = [];
    this.running = 0;
    this.onUpdate = null;
  }

  createTask(state, input, actor) {
    const title = str(input.title, 160);
    if (!title) throw new Error('task title is required');
    const requiredSkills = parseSkills(input.requiredSkills || input.skills || '');
    const lang = input.lang === 'ar' || input.lang === 'en' ? input.lang : detectLang(title + ' ' + (input.description || ''));
    const task = {
      id: id('tsk'),
      title,
      description: str(input.description, 8000),
      requiredSkills,
      priority: clampInt(input.priority, 0, 9, 5),
      status: 'queued',
      assignedAgentId: input.assignedAgentId || null,
      createdBy: actor ? actor.id : null,
      createdByName: actor ? actor.username : 'system',
      lang,
      output: '',
      error: null,
      tokensUsed: 0,
      providerKey: null,
      model: null,
      createdAt: now(),
      startedAt: null,
      finishedAt: null,
    };
    state.tasks.push(task);
    if (state.tasks.length > 5000) state.tasks = state.tasks.slice(-4000);
    return task;
  }

  /** Manager dispatch: create the task and choose the agent in one step. */
  dispatch(state, input, actor) {
    const task = this.createTask(state, input, actor);
    const text = task.title + ' ' + task.description + ' ' + task.requiredSkills.join(' ');
    const pick = pickAgent(state, { requiredSkills: task.requiredSkills, text });
    if (pick) {
      task.assignedAgentId = pick.agent.id;
      task.assignmentReason = pick.fallback ? 'manager-fallback' : 'skills-match';
      task.assignedAgentName = pick.agent.name;
    }
    return task;
  }

  enqueue(taskId) {
    if (!this.queue.includes(taskId)) this.queue.push(taskId);
    this.pump();
  }

  pump() {
    while (this.running < this.config.workerConcurrency && this.queue.length) {
      const taskId = this.queue.shift();
      this.running++;
      this.runTask(taskId)
        .catch((err) => {
          this.log.error('task.crash', { taskId, message: err.message });
        })
        .finally(() => {
          this.running--;
          this.pump();
        });
    }
  }

  async runTask(taskId) {
    const state = this.store.read((s) => s);
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.status === 'running') return;
    const agent = state.agents.find((a) => a.id === task.assignedAgentId);
    if (!agent) {
      await this.fail(taskId, 'no agent assigned');
      return;
    }
    const owner = state.users.find((u) => u.id === agent.ownerUserId);
    const plan = owner ? planFor(state, owner) : null;

    // Resolve the provider credential for this agent.
    let credential = null;
    if (agent.engine.type !== 'mock' && agent.engine.type !== 'local') {
      const provider = state.providers.find((p) => p.id === agent.engine.providerId);
      if (!provider) {
        await this.fail(taskId, 'agent has no provider key attached');
        return;
      }
      if (provider.enabled === false) {
        await this.fail(taskId, 'provider key is disabled');
        return;
      }
      try {
        credential = {
          providerKey: provider.providerKey,
          apiKey: decryptSecret(provider.keyEnc, this.config.dataDir),
          baseUrl: provider.baseUrl || '',
          model: provider.model || '',
        };
      } catch (err) {
        await this.fail(taskId, 'provider key could not be decrypted: ' + err.message);
        return;
      }
    }

    const estimate = 800;
    const gate = canSpend(state, { userId: agent.ownerUserId, providerId: agent.engine.providerId, agent, plan, estimated: estimate });
    if (!gate.ok) {
      await this.store.update((s) => {
        const t = s.tasks.find((x) => x.id === taskId);
        t.status = 'blocked';
        t.error = 'limit reached: ' + gate.reason + ' (' + gate.used + '/' + gate.limit + ')';
        t.finishedAt = now();
      });
      this.log.warn('task.blocked', { taskId, reason: gate.reason, agent: agent.name });
      if (this.onUpdate) this.onUpdate(taskId);
      return;
    }

    await this.store.update((s) => {
      const t = s.tasks.find((x) => x.id === taskId);
      t.status = 'running';
      t.startedAt = now();
      t.error = null;
    });
    if (this.onUpdate) this.onUpdate(taskId);

    try {
      writeFileFor(this.config, agent, 'inbox', task.id + '.md',
        '# Task ' + task.id + '\n\n' + task.title + '\n\n' + task.description + '\n\nSkills: ' + task.requiredSkills.join(', ') + '\n');

      const result = await generate({
        agent,
        task,
        engine: agent.engine,
        credential,
        lang: task.lang,
        timeoutMs: this.config.taskTimeoutMs,
      });

      const outPath = writeFileFor(this.config, agent, 'outbox', task.id + '.md',
        '# Output ' + task.id + '\n\nAgent: ' + agent.name + '\nModel: ' + result.model + '\nTokens: ' +
        (result.tokensIn + result.tokensOut) + '\n\n' + result.text + '\n');

      await this.store.update((s) => {
        const t = s.tasks.find((x) => x.id === taskId);
        t.status = 'done';
        t.output = result.text;
        t.tokensUsed = result.tokensIn + result.tokensOut;
        t.providerKey = result.providerKey;
        t.model = result.model;
        t.outputFile = outPath;
        t.finishedAt = now();
        addEntry(s, {
          userId: agent.ownerUserId,
          providerId: agent.engine.providerId,
          agentId: agent.id,
          taskId: task.id,
          providerKey: result.providerKey,
          model: result.model,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
        });
      });
      this.log.info('task.done', { taskId, agent: agent.name, tokens: result.tokensIn + result.tokensOut, model: result.model });
    } catch (err) {
      const message = String(err && err.message || 'unknown error').slice(0, 400);
      await this.fail(taskId, message);
      this.log.error('task.failed', { taskId, agent: agent.name, message });
    }
    if (this.onUpdate) this.onUpdate(taskId);
  }

  async fail(taskId, message) {
    await this.store.update((s) => {
      const t = s.tasks.find((x) => x.id === taskId);
      if (!t) return;
      t.status = 'failed';
      t.error = message;
      t.finishedAt = now();
    });
    if (this.onUpdate) this.onUpdate(taskId);
  }

  pendingCount() {
    return this.queue.length + this.running;
  }
}

function publicTask(task) {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    requiredSkills: task.requiredSkills,
    priority: task.priority,
    status: task.status,
    assignedAgentId: task.assignedAgentId,
    assignedAgentName: task.assignedAgentName || null,
    assignmentReason: task.assignmentReason || null,
    createdBy: task.createdBy,
    createdByName: task.createdByName,
    lang: task.lang,
    output: task.output,
    error: task.error,
    tokensUsed: task.tokensUsed,
    providerKey: task.providerKey,
    model: task.model,
    outputFile: task.outputFile || null,
    createdAt: task.createdAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
  };
}

module.exports = { TaskRunner, pickAgent, scoreAgent, publicTask, detectLang, STATUSES };
