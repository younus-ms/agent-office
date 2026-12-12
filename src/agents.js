'use strict';
/**
 * Agents: records in the store, plus a real folder on disk with inbox, outbox and
 * a memory file. That folder is what makes an agent's work inspectable outside the UI.
 */
const fs = require('fs');
const path = require('path');
const { id, now, str, parseSkills, safeJoin, clampInt } = require('./util');

const COLORS = ['#4f7cff', '#12a594', '#e08b2b', '#c05299', '#3aa76d', '#7a5af8', '#d9584a', '#2f8fbf'];
const ENGINES = ['mock', 'openai', 'local', 'anthropic', 'gemini'];

function agentDir(config, agentId) {
  return path.join(config.dataDir, 'agents', agentId);
}

function ensureAgentFolder(config, agent) {
  const dir = agentDir(config, agent.id);
  for (const sub of ['', 'inbox', 'outbox']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  const memFile = path.join(dir, 'memory.md');
  if (!fs.existsSync(memFile)) fs.writeFileSync(memFile, '# ' + agent.name + '\n\n' + (agent.memory || ''), 'utf8');
  return dir;
}

function writeFileFor(config, agent, kind, name, content) {
  const dir = ensureAgentFolder(config, agent);
  const target = safeJoin(path.join(dir, kind), name);
  if (!target) throw new Error('invalid file name');
  fs.writeFileSync(target, content, 'utf8');
  return path.relative(config.dataDir, target);
}

function listFiles(config, agent) {
  const dir = agentDir(config, agent.id);
  if (!fs.existsSync(dir)) return { inbox: [], outbox: [], memory: '' };
  const read = (sub) => {
    const p = path.join(dir, sub);
    if (!fs.existsSync(p)) return [];
    return fs.readdirSync(p).filter((f) => !f.startsWith('.')).map((f) => {
      const st = fs.statSync(path.join(p, f));
      return { name: f, size: st.size, modified: st.mtime.toISOString() };
    }).sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 50);
  };
  const memFile = path.join(dir, 'memory.md');
  return { inbox: read('inbox'), outbox: read('outbox'), memory: fs.existsSync(memFile) ? fs.readFileSync(memFile, 'utf8') : '' };
}

function readAgentFile(config, agent, kind, name) {
  const dir = agentDir(config, agent.id);
  const target = safeJoin(path.join(dir, kind === 'memory' ? '' : kind), name);
  if (!target || !fs.existsSync(target)) return null;
  const st = fs.statSync(target);
  if (!st.isFile() || st.size > 512 * 1024) return null;
  return fs.readFileSync(target, 'utf8');
}

function createAgent(state, config, input, ownerUser) {
  const name = str(input.name, 60);
  if (!name) throw new Error('agent name is required');
  const engineType = ENGINES.includes(input.engine && input.engine.type) ? input.engine.type : 'mock';
  const agent = {
    id: id('agt'),
    name,
    role: str(input.role, 160) || 'general assistant',
    skills: parseSkills(input.skills),
    engine: {
      type: engineType,
      providerId: input.engine && input.engine.providerId ? String(input.engine.providerId) : null,
      model: str(input.engine && input.engine.model, 80),
      baseUrl: str(input.engine && input.engine.baseUrl, 300),
    },
    folder: 'agents/' + '', // filled below once the id exists
    memory: str(input.memory, 4000),
    dailyTokenLimit: clampInt(input.dailyTokenLimit, 0, 100000000, 0),
    ownerUserId: ownerUser ? ownerUser.id : null,
    paused: false,
    color: COLORS[state.agents.length % COLORS.length],
    desk: state.agents.length % 12,
    createdAt: now(),
    updatedAt: now(),
  };
  agent.folder = 'agents/' + agent.id;
  state.agents.push(agent);
  ensureAgentFolder(config, agent);
  return agent;
}

function updateAgent(config, agent, patch) {
  if (patch.name !== undefined) agent.name = str(patch.name, 60) || agent.name;
  if (patch.role !== undefined) agent.role = str(patch.role, 160);
  if (patch.skills !== undefined) agent.skills = parseSkills(patch.skills);
  if (patch.memory !== undefined) {
    agent.memory = str(patch.memory, 8000);
    const dir = ensureAgentFolder(config, agent);
    fs.writeFileSync(path.join(dir, 'memory.md'), '# ' + agent.name + '\n\n' + agent.memory, 'utf8');
  }
  if (patch.dailyTokenLimit !== undefined) agent.dailyTokenLimit = clampInt(patch.dailyTokenLimit, 0, 100000000, 0);
  if (patch.paused !== undefined) agent.paused = !!patch.paused;
  if (patch.desk !== undefined) agent.desk = clampInt(patch.desk, 0, 24, agent.desk);
  if (patch.engine && typeof patch.engine === 'object') {
    const e = patch.engine;
    if (ENGINES.includes(e.type)) agent.engine.type = e.type;
    if (e.providerId !== undefined) agent.engine.providerId = e.providerId ? String(e.providerId) : null;
    if (e.model !== undefined) agent.engine.model = str(e.model, 80);
    if (e.baseUrl !== undefined) agent.engine.baseUrl = str(e.baseUrl, 300);
  }
  agent.updatedAt = now();
  return agent;
}

function publicAgent(state, agent, tokensToday = 0) {
  const owner = state.users.find((u) => u.id === agent.ownerUserId);
  const provider = agent.engine.providerId ? state.providers.find((p) => p.id === agent.engine.providerId) : null;
  return {
    id: agent.id,
    name: agent.name,
    role: agent.role,
    skills: agent.skills,
    engine: Object.assign({}, agent.engine, {
      providerLabel: provider ? provider.label : null,
      providerKey: provider ? provider.providerKey : null,
    }),
    folder: agent.folder,
    memory: agent.memory,
    dailyTokenLimit: agent.dailyTokenLimit,
    ownerUserId: agent.ownerUserId,
    ownerName: owner ? owner.displayName || owner.username : '',
    paused: agent.paused,
    color: agent.color,
    desk: agent.desk,
    tokensToday,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
  };
}

module.exports = { COLORS, ENGINES, ensureAgentFolder, agentDir, writeFileFor, listFiles, readAgentFile, createAgent, updateAgent, publicAgent };
