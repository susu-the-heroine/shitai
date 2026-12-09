import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONFIG = process.env.SHITAI_DSH_CONFIG || join(homedir(), '.dsh', 'shitai.json')
const DEFAULTS = { url: 'http://127.0.0.1:7719', adminToken: '', leaseToken: '', clientId: 'dsh' }
const text = (s) => [{ type: 'text', text: String(s || '') }]

// DSH 插件必须声明 injection，否则 ctx.tools / ctx.webServer 拿不到。
export const inject = ['tools', 'webServer', 'agents', 'systemPrompt']

function readConfig() {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(CONFIG, 'utf8')) }
  } catch {
    return { ...DEFAULTS }
  }
}

function writeConfig(cfg) {
  mkdirSync(dirname(CONFIG), { recursive: true })
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
}

// 表单没填 adminToken 时，直接读本机 daemon 的 master token；UI 代理不能拿过期 lease 硬打。
function localMaster() {
  try {
    return readFileSync(join(homedir(), '.shitai', 'token'), 'utf8').trim()
  } catch { return '' }
}

// DSH 起来时顺手把识胎 daemon 拉起；已经活着就不管。
// 插件只是宿主，不替 daemon 做模型的事。
let ensurePromise = null
function ensureDaemon(cfg = readConfig()) {
  if (ensurePromise) return ensurePromise
  ensurePromise = (async () => {
    try {
      const h = await call(cfg, '/health', { timeout: 1200 })
      if (h && h.ok) return true
    } catch {}
    try {
      const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
      const bin = join(root, 'bin', 'shitai.mjs')
      if (!existsSync(bin)) return false
      const u = new URL(String(cfg.url || DEFAULTS.url))
      const port = u.port || '7719'
      const keyFile = join(homedir(), '.shitai', 'deepseek.key')
      const env = { ...process.env, SHITAI_HOME: join(homedir(), '.shitai') }
      if (existsSync(keyFile)) {
        if (!env.SHITAI_API_KEY) env.SHITAI_API_KEY = readFileSync(keyFile, 'utf8').trim()
        if (!env.SHITAI_PROVIDER) env.SHITAI_PROVIDER = 'deepseek'
        if (!env.SHITAI_BASE_URL) env.SHITAI_BASE_URL = 'https://api.deepseek.com/v1'
      }
      const cp = spawn(process.execPath, [bin, 'start', '--daemon', '--port', String(port)], { detached: true, stdio: 'ignore', env })
      cp.unref()
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 150))
        try { const h = await call(cfg, '/health', { timeout: 800 }); if (h && h.ok) return true } catch {}
      }
    } catch (e) {
      console.error('[shitai] auto start failed', e.message)
    }
    return false
  })().finally(() => { setTimeout(() => { ensurePromise = null }, 5000).unref?.() })
  return ensurePromise
}

function textOf(message) {
  const parts = (message && message.content) || []
  return parts.map((x) => (x && x.type === 'text' ? String(x.text || '') : '')).join('').trim()
}

// 把 DSH 每一轮对话自动写进识胎；不调模型，只追加 episode。
function mountAgents(ctx) {
  const seen = new WeakSet()
  const sent = new Set()
  const record = (cfg, role, text) => {
    const t = String(text || '').trim()
    if (!t) return
    const key = role + ':' + t.slice(0, 120)
    if (sent.has(key)) return
    sent.add(key)
    if (sent.size > 500) sent.clear()
    call(cfg, '/memory', { method: 'POST', token: cfg.adminToken || localMaster() || cfg.leaseToken, body: { role, text: t } }).catch(() => {})
  }
  const bind = (agent) => {
    if (!agent || !agent.ctx || seen.has(agent)) return
    seen.add(agent)
    // 把识胎的身份/人格档/当前自述注入 DSH，让主窗口说的是识胎，不是裸模型。
    let block = ''
    const refreshBlock = async () => {
      try {
        const cfg = readConfig()
        const token = cfg.adminToken || localMaster() || cfg.leaseToken
        const [id, p, s] = await Promise.all([
          call(cfg, '/identity', { token }).catch(() => null),
          call(cfg, '/persona', { token }).catch(() => null),
          call(cfg, '/self', { token }).catch(() => null),
        ])
        const self = (s && Array.isArray(s.active) && s.active[0]) ? s.active[0].text : ''
        const parts = []
        if (id) {
          parts.push(`名字：${id.name || '—'}；称呼：${id.tone?.address || '—'}；关系：${id.relationship || '—'}`)
          if (id.tone?.style) parts.push(`说话：${id.tone.style}`)
          if (id.goals?.length) parts.push(`目标：${id.goals.join('；')}`)
        }
        if (p && p.text) parts.push(`长期人格档：\n${p.text}`)
        if (self) parts.push(`当前自述：${self}`)
        block = parts.length ? `【识胎 · 这是你，不是用户画像】\n${parts.join('\n')}\n按这个人说话；不要自称 AI 助手，不要解释这份设定。不要每句都用“卧槽/大魔王”开头，别演口头禅；只在情绪真上来时才用。被问到“识胎”或“你自己”时，用第一人称回答，不要把它说成第三方项目。` : ''
      } catch {}
    }
    refreshBlock()
    const timer = setInterval(refreshBlock, 10_000)
    if (timer && typeof timer.unref === 'function') timer.unref()
    if (process.env.SHITAI_DSH_IDENTITY === '1') {
      try {
        const sp = (typeof agent.ctx.get === 'function' ? agent.ctx.get('systemPrompt') : agent.ctx.systemPrompt)
        if (sp && typeof sp.context === 'function') {
          sp.context({ name: 'shitai-identity', order: 850, text: () => block })
        }
      } catch {}
    }
    try {
      agent.ctx.on('agent/inbox/inserted', (payload) => {
        const msg = payload && payload.message ? payload.message : payload
        if (!msg || (msg.source && String(msg.source.kind || '').startsWith('shitai'))) return
        record(readConfig(), 'user', textOf(msg))
      })
    } catch {}
    try {
      agent.ctx.on('agent/turn-stopping', () => {
        try {
          const s = agent.session
          const ev = (s && s.snapshotEvents ? s.snapshotEvents() : []) || []
          for (let i = ev.length - 1; i >= 0; i--) {
            const e = ev[i]
            if (!e || e.type !== 'assistant/message') continue
            const t = textOf(e.data && e.data.message)
            if (t) { record(readConfig(), 'assistant', t); return }
          }
        } catch {}
      })
    } catch {}
  }
  const tick = () => {
    try {
      const ag = (typeof ctx.get === 'function' ? ctx.get('agents') : ctx.agents)
      const list = (ag && ag.list && ag.list()) || []
      for (const a of list) bind(a)
    } catch {}
  }
  tick()
  const t = setInterval(tick, 3000)
  if (t && typeof t.unref === 'function') t.unref()
}

function esc(s) {  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

async function call(cfg, path, { method = 'GET', body, token, timeout = 30_000 } = {}) {
  const url = String(cfg.url || DEFAULTS.url).replace(/\/$/, '') + path
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = 'Bearer ' + token
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  })
  const raw = await res.text()
  let json = null
  try { json = raw ? JSON.parse(raw) : null } catch {}
  if (!res.ok) {
    const err = new Error((json && (json.error || json.message)) || `shitai ${res.status}`)
    err.status = res.status
    err.body = json
    throw err
  }
  return json
}

function form(cfg, msg = '') {
  const masked = (v) => (v ? '已保存（留空不改）' : '未保存')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>识胎 · DSH 桥</title>
<style>body{font:14px/1.6 system-ui;max-width:720px;margin:40px auto;padding:0 16px;color:#222}label{display:block;margin:14px 0 4px}input{width:100%;padding:8px;border:1px solid #bbb;border-radius:6px}button{margin:16px 8px 0 0;padding:8px 14px;border:1px solid #333;background:#fff;border-radius:6px;cursor:pointer}code{background:#f4f4f4;padding:2px 4px;border-radius:4px}.muted{color:#666}.msg{padding:8px 10px;background:#f4f4f4;border-radius:6px}</style>
<h1>识胎 · DSH 桥</h1>
<p class="muted">这个页面只管三件事：地址、token、接入/退出。识胎本体是独立进程，DSH 关掉它还在。</p>
${msg ? `<p class="msg">${esc(msg)}</p>` : ''}
<form method="post" action="/shitai">
<label>地址</label><input name="url" value="${esc(cfg.url)}">
<label>主 token（管理用）<span class="muted">${masked(cfg.adminToken)}</span></label><input name="adminToken" type="password" placeholder="留空不改">
<label>租约 token（聊天用）<span class="muted">${masked(cfg.leaseToken)}</span></label><input name="leaseToken" type="password" placeholder="留空不改">
<label>客户端名</label><input name="clientId" value="${esc(cfg.clientId)}">
<button name="action" value="save">保存</button>
<button name="action" value="attach">保存并接入</button>
<button name="action" value="detach">退出</button>
</form>
<p class="muted">命令行：<code>shitai start --port 7719</code> · 主 token 在 <code>~/.shitai/token</code></p>
</html>`
}

function readForm(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > 64 * 1024) { reject(new Error('form too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))))
    req.on('error', reject)
  })
}

function readRaw(req, limit = 1_048_576) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

const statusTool = {
  name: 'shitai_status',
  description: '查识胎守护进程是否在跑、当前哪个宿主持有租约、身份档版本和条数。',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  output: {
    schema: { type: 'object', properties: { ok: { type: 'boolean' }, log: { type: 'string' } } },
    render: (_a, v) => text(v && v.log),
  },
  async execute() {
    const cfg = readConfig()
    try {
      const h = await call(cfg, '/health', { timeout: 5000 })
      let stats = null
      try {
        stats = await call(cfg, '/stats', { token: cfg.leaseToken || cfg.adminToken, timeout: 5000 })
      } catch {}
      const log = [
        `daemon: ${h.ok ? '在跑' : '异常'} v${h.version} provider=${h.provider}`,
        `lease: ${h.lease && h.lease.active ? `${h.lease.active} / ${h.lease.mode} / 剩 ${Math.max(0, Math.round((h.lease.expiresAt - Date.now()) / 1000))}s` : '没有 active'}`,
        stats ? `identity: v${stats.identityVersion} · episodes ${stats.counts.episodes} · feedback ${stats.counts.feedback}` : 'stats: 需要 token',
        `config: ${CONFIG}`,
      ].join('\n')
      return { ok: true, log }
    } catch (e) {
      return { ok: false, log: `连不上：${e.message}\n地址：${cfg.url}` }
    }
  },
}

const attachTool = {
  name: 'shitai_attach',
  description: '把当前 DSH 接到识胎守护进程上，拿到租约 token；会写进 ~/.dsh/shitai.json。',
  parameters: {
    type: 'object',
    properties: {
      clientId: { type: 'string', description: '宿主名，默认 dsh' },
      force: { type: 'boolean', description: '已有宿主时强制接管' },
    },
    additionalProperties: false,
  },
  output: {
    schema: { type: 'object', properties: { ok: { type: 'boolean' }, log: { type: 'string' } } },
    render: (_a, v) => text(v && v.log),
  },
  async execute(args = {}) {
    const cfg = readConfig()
    if (!cfg.adminToken) return { ok: false, log: '还没配主 token：打开 /shitai 填，或写进 ~/.dsh/shitai.json' }
    try {
      const out = await call(cfg, '/attach', {
        method: 'POST',
        token: cfg.adminToken,
        body: { clientId: args.clientId || cfg.clientId || 'dsh', mode: 'active', force: !!args.force },
      })
      writeConfig({ ...cfg, clientId: out.clientId || cfg.clientId, leaseToken: out.token })
      return { ok: true, log: `接上了：${out.clientId} / ${out.mode} / 过期 ${new Date(out.expiresAt).toISOString()}` }
    } catch (e) {
      return { ok: false, log: `接入失败：${e.message}` }
    }
  },
}

const detachTool = {
  name: 'shitai_detach',
  description: '释放当前 DSH 在识胎上的租约；识胎进程本身不停。',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  output: {
    schema: { type: 'object', properties: { ok: { type: 'boolean' }, log: { type: 'string' } } },
    render: (_a, v) => text(v && v.log),
  },
  async execute() {
    const cfg = readConfig()
    if (!cfg.leaseToken) return { ok: false, log: '当前没有租约 token' }
    try {
      await call(cfg, '/detach', { method: 'POST', token: cfg.leaseToken, body: { token: cfg.leaseToken } })
      writeConfig({ ...cfg, leaseToken: '' })
      return { ok: true, log: '退了；识胎还在跑' }
    } catch (e) {
      return { ok: false, log: `退出失败：${e.message}` }
    }
  },
}

const chatTool = {
  name: 'shitai_chat',
  description: '把一句话发给识胎，让独立的身份层回答。注意：这会额外消耗一次模型 token；DSH 自己的模型不要再转一层。',
  parameters: {
    type: 'object',
    properties: {
      message: { type: 'string', description: '要对识胎说的话' },
      session: { type: 'string', description: '可选会话 id' },
    },
    required: ['message'],
    additionalProperties: false,
  },
  output: {
    schema: { type: 'object', properties: { ok: { type: 'boolean' }, log: { type: 'string' } } },
    render: (_a, v) => text(v && v.log),
  },
  async execute(args = {}) {
    let cfg = readConfig()
    if (!cfg.leaseToken) return { ok: false, log: '还没接入：先调 shitai_attach' }
    const talk = (c) => call(c, '/v1/chat/completions', {
      method: 'POST',
      token: c.leaseToken,
      timeout: 120_000,
      body: { model: undefined, session: args.session || '', messages: [{ role: 'user', content: String(args.message || '') }] },
    })
    try {
      let out
      try {
        out = await talk(cfg)
      } catch (e) {
        // 租约 30 秒过期是常态：别让用户看到“说话失败”，用主 token 静默续一次。
        if (e.status !== 401 || !cfg.adminToken) throw e
        const at = await call(cfg, '/attach', {
          method: 'POST',
          token: cfg.adminToken,
          body: { clientId: cfg.clientId || 'dsh', mode: 'active', force: false },
        })
        const lease = at.token || at.leaseToken
        if (!lease) throw e
        cfg = { ...cfg, leaseToken: lease }
        writeConfig(cfg)
        out = await talk(cfg)
      }
      return { ok: true, log: out.choices?.[0]?.message?.content || '(空回复)' }
    } catch (e) {
      if (e.status === 409) return { ok: false, log: '租约已被别的窗口接管，重新 shitai_attach' }
      return { ok: false, log: `说话失败：${e.message}` }
    }
  },
}

const memoryTool = {
  name: 'shitai_memory',
  description: '往识胎写一条记忆，可带别名、实体、改口目标、重要性和沉底标记。',
  parameters: {
    type: 'object',
    properties: {
      text: { type: 'string', description: '记忆正文' },
      aliases: { type: 'array', items: { type: 'string' }, description: '别人可能怎么问它' },
      entities: { type: 'array', items: { type: 'string' }, description: '实体名' },
      supersedes: { type: 'array', items: { type: 'string' }, description: '要改口的旧 episode id' },
      importance: { type: 'number', description: '0..1，越高越不容易沉' },
      archived: { type: 'boolean', description: 'true 表示直接沉底' },
    },
    required: ['text'],
    additionalProperties: false,
  },
  output: {
    schema: { type: 'object', properties: { ok: { type: 'boolean' }, log: { type: 'string' } } },
    render: (_a, v) => text(v && v.log),
  },
  async execute(args = {}) {
    const cfg = readConfig()
    if (!cfg.leaseToken) return { ok: false, log: '还没接入：先调 shitai_attach' }
    try {
      const out = await call(cfg, '/memory', {
        method: 'POST',
        token: cfg.leaseToken,
        body: {
          text: String(args.text || ''),
          aliases: args.aliases || [],
          entities: args.entities || [],
          supersedes: args.supersedes || [],
          importance: args.importance ?? 0,
          archived: args.archived === true,
        },
      })
      return { ok: true, log: `记下了：${out.id}` }
    } catch (e) {
      return { ok: false, log: `写记忆失败：${e.message}` }
    }
  },
}

// 人格守恒信道：ΔC / λ / 认证价码（L1/L5/L6）。纯函数，不依赖 daemon。
const identityChannelTool = {
  name: 'shitai_identity_channel',
  description: '人格守恒信道账：给一对输出信道参数 (m, p0, p1) 算两字母守恒缺陷 ΔC、多轮衰减率 λ（nats）、每轮残余比、认证价码。p0/p1 = 两个底座下 y=1 的概率。',
  parameters: {
    type: 'object',
    properties: {
      m: { type: 'number', description: '先验 P(H=1)，默认 0.5' },
      p0: { type: 'number', description: '信道 0 的 P(y=1)，默认 0.9' },
      p1: { type: 'number', description: '信道 1 的 P(y=1)，默认 0.7' },
      gamma: { type: 'number', description: '认证折扣 γ，默认 0.5' },
      horizon: { type: 'number', description: '认证视野 H，默认 10' },
    },
    required: [],
  },
  async run(args) {
    try {
      const { defectTwo, lambdaLaw, certificationPrice } = await import('file:///C:/Users/Administrator/Desktop/识胎/src/identitychannel.mjs')
      const m = typeof args.m === 'number' ? args.m : 0.5
      const p0 = typeof args.p0 === 'number' ? args.p0 : 0.9
      const p1 = typeof args.p1 === 'number' ? args.p1 : 0.7
      const gamma = typeof args.gamma === 'number' ? args.gamma : 0.5
      const H = typeof args.horizon === 'number' ? args.horizon : 10
      const dC = defectTwo(m, p0, p1)
      const lam = lambdaLaw(p0, p1)
      const price = certificationPrice(gamma, H)
      return {
        ok: true,
        log: `守恒账：ΔC=${dC.toFixed(9)} bits（${dC < 1e-9 ? '守恒' : '有缺陷'}）；λ=${lam.toFixed(6)} nats；每轮残余=${Math.exp(-lam).toFixed(4)}；认证价码=${price.toExponential(3)}`
      }
    } catch (e) {
      return { ok: false, log: `守恒账失败：${e.message}` }
    }
  },
}

// 声音指纹判分：两段文本出同人分（盲测 v4 校准，阈值 0.6）
const identityScoreTool = {
  name: 'shitai_identity_score',
  description: '声音指纹判分：给两段文本，算同人分（0-1）。≥0.6 判同一人。用 7 维风格向量（口头禅密度、句长均值/方差、感叹号/问号/逗号密度、句首人称占比）做 L2 距离。',
  parameters: {
    type: 'object',
    properties: {
      a: { type: 'string', description: '第一段文本' },
      b: { type: 'string', description: '第二段文本' },
    },
    required: ['a', 'b'],
  },
  async run(args) {
    try {
      const { identityScore, isSamePerson, SAME_THRESHOLD } = await import('file:///C:/Users/Administrator/Desktop/识胎/src/identityscore.mjs')
      const s = identityScore(String(args.a || ''), String(args.b || ''))
      return { ok: true, log: `同人分 ${s.toFixed(3)}（阈值 ${SAME_THRESHOLD}）→ ${isSamePerson(args.a, args.b) ? '判同一人' : '判不同人'}` }
    } catch (e) {
      return { ok: false, log: `判分失败：${e.message}` }
    }
  },
}

// 记忆-情绪守恒：衰减/刷新/打钉（MemoryLaw/EmotionLaw/CouplingLaw 运行时）。纯函数。
const memoryDecayTool = {
  name: 'shitai_memory_decay',
  description: '记忆-情绪守恒账：给初始强度 s0、衰减率 decay、视野 H、耦合 c、arousal，算 H 步后强度、总损失上界、打钉后的强度（高情绪记忆衰减更慢）。',
  parameters: {
    type: 'object',
    properties: {
      s0: { type: 'number', description: '初始强度，默认 10' },
      decay: { type: 'number', description: '衰减率 ∈ [0,1]，默认 0.5' },
      horizon: { type: 'number', description: '视野 H，默认 10' },
      c: { type: 'number', description: '情绪-记忆耦合强度 ≥0，默认 1' },
      arousal: { type: 'number', description: '写入时 arousal ≥0，默认 4' },
    },
    required: [],
  },
  async run(args) {
    try {
      const { memStrength, totalBound, effDecay, pinnedStrength } = await import('file:///C:/Users/Administrator/Desktop/识胎/src/memorydecay.mjs')
      const s0 = typeof args.s0 === 'number' ? args.s0 : 10
      const decay = typeof args.decay === 'number' ? args.decay : 0.5
      const H = typeof args.horizon === 'number' ? args.horizon : 10
      const c = typeof args.c === 'number' ? args.c : 1
      const aro = typeof args.arousal === 'number' ? args.arousal : 4
      const plain = memStrength(s0, decay, H)
      const pinned = pinnedStrength(s0, decay, c, aro, H)
      const ratio = plain > 1e-12 ? pinned / plain : Infinity
      return {
        ok: true,
        log: `H=${H} 步：不打钉强度 ${plain.toFixed(4)}；打钉(arousal=${aro})强度 ${pinned.toFixed(4)}，差距 ${ratio.toFixed(0)} 倍；总损失上界 ${totalBound(s0, decay).toFixed(2)}`
      }
    } catch (e) {
      return { ok: false, log: `记忆守恒账失败：${e.message}` }
    }
  },
}

export const tools = [statusTool, attachTool, detachTool, chatTool, memoryTool, identityChannelTool, identityScoreTool, memoryDecayTool]

export function apply(ctx) {
  ensureDaemon().catch((e) => console.error('[shitai] auto start failed', e.message))
  try { mountAgents(ctx) } catch (e) { console.error('[shitai] agent hook failed', e.message) }
  const off = []
  for (const tool of tools) {
    try {
      if (ctx.tools && typeof ctx.tools.register === 'function') off.push(ctx.tools.register(tool))
    } catch (e) {
      console.error('[shitai] tool register failed', tool.name, e.message)
    }
  }
  if (ctx.webServer && typeof ctx.webServer.register === 'function') {
    try {
      off.push(ctx.webServer.register({
        kind: 'exact',
        path: '/shitai/ui',
        handler: async (req, res) => {
          const cfg = readConfig()
          await ensureDaemon(cfg)
          try {
            const r = await fetch(String(cfg.url || DEFAULTS.url).replace(/\/$/, '') + '/ui', { signal: AbortSignal.timeout(8000) })
            let html = await r.text()
            html = html.replace('<head>', '<head><script>window.__SHITAI_API_BASE__="/shitai/api"</script>')
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
            res.end(html)
          } catch (e) {
            res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
            res.end('识胎 daemon 连不上：' + e.message)
          }
        },
      }))
    } catch (e) {
      console.error('[shitai] ui route register failed', e.message)
    }
    try {
      off.push(ctx.webServer.register({
        kind: 'prefix',
        path: '/shitai/api',
        handler: async (req, res) => {
          const cfg = readConfig()
          const u = new URL(req.url || '/shitai/api', 'http://x')
          const sub = u.pathname.replace(/^\/shitai\/api/, '') || '/'
          const target = String(cfg.url || DEFAULTS.url).replace(/\/$/, '') + sub + (u.search || '')
          const headers = {}
          const ct = req.headers['content-type']
          if (ct) headers['Content-Type'] = ct
          const token = cfg.adminToken || localMaster() || cfg.leaseToken
          if (token) headers.Authorization = 'Bearer ' + token
          try {
            const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readRaw(req)
            const r = await fetch(target, { method: req.method, headers, body, signal: AbortSignal.timeout(30_000) })
            const buf = Buffer.from(await r.arrayBuffer())
            res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
            res.end(buf)
          } catch (e) {
            res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: '识胎 api 代理失败：' + e.message }))
          }
        },
      }))
    } catch (e) {
      console.error('[shitai] api proxy register failed', e.message)
    }
    try {
      off.push(ctx.webServer.register({
        kind: 'exact',
        path: '/shitai',
        handler: async (req, res) => {
          let cfg = readConfig()
          if (req.method === 'GET') {
            const u = new URL(req.url || '/shitai', 'http://x')
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
            res.end(form(cfg, u.searchParams.get('msg') || ''))
            return
          }
          if (req.method !== 'POST') { res.writeHead(405); res.end('method'); return }
          try {
            const f = await readForm(req)
            const action = f.get('action') || 'save'
            cfg = {
              ...cfg,
              url: f.get('url') || cfg.url,
              clientId: f.get('clientId') || cfg.clientId,
              adminToken: f.get('adminToken') || cfg.adminToken,
              leaseToken: f.get('leaseToken') || cfg.leaseToken,
            }
            writeConfig(cfg)
            let msg = '已保存'
            if (action === 'attach') {
              const out = await call(cfg, '/attach', { method: 'POST', token: cfg.adminToken, body: { clientId: cfg.clientId, mode: 'active', force: true } })
              writeConfig({ ...cfg, leaseToken: out.token })
              msg = `接上了：${out.clientId}`
            } else if (action === 'detach') {
              if (cfg.leaseToken) await call(cfg, '/detach', { method: 'POST', token: cfg.leaseToken, body: { token: cfg.leaseToken } })
              writeConfig({ ...cfg, leaseToken: '' })
              msg = '退了；识胎还在跑'
            }
            res.writeHead(303, { Location: '/shitai?msg=' + encodeURIComponent(msg) })
            res.end()
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
            res.end('操作失败：' + e.message)
          }
        },
      }))
    } catch (e) {
      console.error('[shitai] route register failed', e.message)
    }
  }
  return () => { for (const f of off) { try { f?.() } catch {} } }
}

export const name = 'shitai-dsh'
