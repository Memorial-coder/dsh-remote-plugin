/**
 * host/waiting-push.js — 等待处理的只读旁路提醒。
 *
 * approval/request 与 user-questions/request 是 waterfall：本模块只在最外层
 * 观察请求是否真的挂到了可转发的 owner Client，再异步推手机；它绝不认领
 * 请求、作答或 abort。原 Promise 原样返回，观察层自行吞错，任何失败都不能
 * 影响审批。
 *
 * pending 证据（当前 DSH 0.3.0-rc.3）：gateway 的 getPendingRemoteEvents()
 * 列出已转发且未结清的远程事件。只依赖同步只读 API，缺失时 fail-closed。
 * 事件本身没有 request id；gateway 列表也只有 event+agentId，因此本地保留
 * 每个请求的状态和去重账本，不能只凭列表成员判断某个具体请求。
 */
import { createHash } from 'node:crypto'
import { GATE_PFX, adminHeaders } from './const.js'
import { gatePort } from './tunnel.js'

/** 宽限：吸收自动放行/不可用等立刻结束的 waterfall，默认 400ms。 */
export const WAITING_PUSH_GRACE_MS = 400
/** 单次本机提醒请求的超时；通知异步执行，不阻塞原 waterfall。 */
export const WAITING_PUSH_NOTIFY_TIMEOUT_MS = 2000

const SID_RE = /^[A-Za-z0-9_-]{1,120}$/
const TITLE_MAX = 120
const BODY_MAX = 500
const LINK_MAX = 200
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g

function asText(value) {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  try { return String(value) } catch { return '' }
}

function oneLine(value) {
  return asText(value).replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim()
}

function clip(value, max) {
  const chars = Array.from(asText(value))
  if (chars.length <= max) return chars.join('')
  if (max <= 1) return '…'
  return chars.slice(0, max - 1).join('') + '…'
}

function fingerprint(value) {
  try {
    const text = JSON.stringify(value)
    if (text === undefined) return ''
    return createHash('sha256').update(text).digest('hex')
  } catch {
    return ''
  }
}

function requestTag(key) {
  try { return createHash('sha256').update(asText(key)).digest('hex').slice(0, 8) } catch { return 'request' }
}

function readSessionTitle(ctx, agent) {
  try {
    if (!agent || !agent.session || typeof ctx.get !== 'function') return ''
    const titles = ctx.get('sessionTitle')
    if (!titles || typeof titles.get !== 'function') return ''
    return oneLine(titles.get(agent.session)?.title)
  } catch {
    return ''
  }
}

/** 生成通知所需的非内容元数据；失败返回 null（不推）。 */
function buildMeta(ctx, event, req) {
  const sid = asText(req?.agent?.id)
  if (!sid) return null
  let key = ''
  let label = ''
  if (event === 'approval/request') {
    const callId = asText(req?.callId)
    if (callId) {
      key = JSON.stringify(['approval', sid, 'call', callId])
    } else {
      const fp = fingerprint([req?.toolName, req?.reason, req?.displayReason])
      if (!fp) return null
      key = JSON.stringify(['approval', sid, 'fp', fp.slice(0, 24)])
    }
    label = '审批'
  } else if (event === 'user-questions/request') {
    const callId = asText(req?.wait?.callId)
    const timeoutId = asText(req?.timeout?.id)
    if (callId) {
      key = JSON.stringify(['user-questions', sid, 'call', callId])
    } else if (timeoutId) {
      key = JSON.stringify(['user-questions', sid, 'timeout', timeoutId])
    } else {
      const fp = fingerprint(req?.questions)
      if (!fp) return null
      key = JSON.stringify(['user-questions', sid, 'fp', fp.slice(0, 24)])
    }
    label = '回答'
  } else {
    return null
  }
  return { event, sid, key, label, title: readSessionTitle(ctx, req.agent) }
}

function notificationText(meta) {
  const prefix = `需要你${meta.label} · `
  const tag = requestTag(meta.key)
  // 标题尾部带请求短码：闸机 push-poll 同批按 (kind,title) 合并，若不区分
  // 会把同一会话里两个不同 callId 的真实待办误合并成一条。
  const suffix = ` · #${tag}`
  const budget = Math.max(1, TITLE_MAX - Array.from(prefix).length - Array.from(suffix).length)
  const title = prefix + clip(oneLine(meta.title) || '未命名会话', budget) + suffix
  // 标题、正文均不携带 toolName、工具入参、题目/选项或 reason 原文。
  const body = clip(`当前会话正在等待你的${meta.label}。请打开 DSH 在对应会话中处理；本提醒不会代你操作。`, BODY_MAX)
  return { title, body }
}

function normalizePrefix(value) {
  let text = asText(value).trim()
  if (!text) return ''
  if (!text.startsWith('/')) text = '/' + text
  return text.replace(/\/+$/, '')
}

/**
 * 装配两个只读 waterfall 监听。返回 stop 仅用于测试/显式清理；生产由
 * ctx.effect 的 disposer 负责。任何装配失败都退回 no-op，不抛出到 apply。
 *
 * options 仅供测试注入（graceMs / fetchImpl / gatePort / gatePrefix /
 * adminHeaders / notifyTimeoutMs）；生产调用不传。
 */
export function installWaitingPush(ctx, options = {}) {
  let stopped = false
  let missingGatewayLogged = false
  const groups = new Map()
  const records = new Set()
  const fetches = new Set()
  const disposers = []

  const graceMs = options.graceMs === undefined
    ? WAITING_PUSH_GRACE_MS
    : Math.max(0, Number(options.graceMs) || 0)
  const notifyTimeoutMs = options.notifyTimeoutMs === undefined
    ? WAITING_PUSH_NOTIFY_TIMEOUT_MS
    : Math.max(1, Number(options.notifyTimeoutMs) || 1)
  const fetchImpl = typeof options.fetchImpl === 'function'
    ? options.fetchImpl
    : (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
  const resolveGatePort = typeof options.gatePort === 'function' ? options.gatePort : gatePort
  const resolveGatePrefix = typeof options.gatePrefix === 'function'
    ? options.gatePrefix
    : () => options.gatePrefix === undefined ? GATE_PFX : options.gatePrefix
  const resolveAdminHeaders = typeof options.adminHeaders === 'function' ? options.adminHeaders : adminHeaders
  const logger = ctx && ctx.logger

  function debug(message) {
    try {
      if (logger && typeof logger.debug === 'function') logger.debug('dshremote: waiting push: ' + message)
    } catch { /* ignore */ }
  }

  function finishRecord(record) {
    if (!record || record.done) return
    record.done = true
    try { if (record.timer) clearTimeout(record.timer) } catch { /* ignore */ }
    try {
      if (record.abortHandler && record.signal && typeof record.signal.removeEventListener === 'function') {
        record.signal.removeEventListener('abort', record.abortHandler)
      }
    } catch { /* ignore */ }
    try { records.delete(record) } catch { /* ignore */ }
    try {
      const group = record.group
      if (group) {
        group.active -= 1
        if (group.active <= 0 && groups.get(record.key) === group) groups.delete(record.key)
      }
    } catch { /* ignore */ }
    record.group = null
    record.signal = null
    record.abortHandler = null
    record.timer = null
  }

  function stop() {
    if (stopped) return
    stopped = true
    for (const record of [...records]) finishRecord(record)
    groups.clear()
    for (const off of disposers.splice(0)) {
      try { if (typeof off === 'function') off() } catch { /* ignore */ }
    }
    for (const job of fetches) {
      try { clearTimeout(job.timeout) } catch { /* ignore */ }
      try { job.controller.abort() } catch { /* ignore */ }
    }
    fetches.clear()
  }

  function gateway() {
    try {
      if (!ctx || typeof ctx.get !== 'function') return undefined
      return ctx.get('typertGateway')
    } catch {
      return undefined
    }
  }

  function pendingEvidence(record) {
    const gw = gateway()
    if (!gw || typeof gw.getPendingRemoteEvents !== 'function') {
      if (!missingGatewayLogged) {
        missingGatewayLogged = true
        debug('typertGateway.getPendingRemoteEvents 不可用，保持静默')
      }
      return false
    }
    // 不把 hasLiveClient() 当门槛：无客户端连接时 gateway 仍可能挂着已转发事件，
    // 此时正需要提醒用户回来；但 pending 也只能证明 gateway 未结清，不等于已渲染。
    let pending
    try { pending = gw.getPendingRemoteEvents() } catch { return false }
    if (!Array.isArray(pending)) return false
    try {
      return pending.some((item) => item && item.event === record.event && item.agentId === record.sid)
    } catch {
      return false
    }
  }

  async function sendPush(meta) {
    if (stopped) return
    let job = null
    try {
      if (typeof fetchImpl !== 'function') return
      const port = Number(resolveGatePort())
      if (!Number.isInteger(port) || port < 1 || port > 65535) return
      const prefix = normalizePrefix(resolveGatePrefix())
      const url = new URL('http://127.0.0.1:' + String(port) + prefix + '/notify')
      let headers = {}
      try {
        const admin = resolveAdminHeaders()
        if (admin && typeof admin === 'object') headers = { ...admin }
      } catch { /* no admin token -> the gate rejects; stay silent */ }

      const { title, body } = notificationText(meta)
      url.searchParams.set('title', clip(title, TITLE_MAX))
      url.searchParams.set('body', clip(body, BODY_MAX))
      url.searchParams.set('kind', 'need_input')
      if (SID_RE.test(meta.sid)) {
        const link = 'dshsession:' + meta.sid
        if (link.length <= LINK_MAX) url.searchParams.set('link', link)
      }

      const controller = new AbortController()
      const timeout = setTimeout(() => {
        try { controller.abort() } catch { /* ignore */ }
      }, notifyTimeoutMs)
      if (timeout && typeof timeout.unref === 'function') timeout.unref()
      job = { controller, timeout }
      fetches.add(job)

      const response = await fetchImpl(url.href, {
        method: 'GET',
        headers,
        signal: controller.signal,
      })
      if (response && typeof response.text === 'function') {
        try { await response.text() } catch { /* ignore response body */ }
      }
    } catch {
      /* 提醒是 best-effort：闸机不在、push 关闭、超时或 fetch 失败都不影响原请求 */
    } finally {
      if (job) {
        try { clearTimeout(job.timeout) } catch { /* ignore */ }
        fetches.delete(job)
      }
    }
  }

  function maybeNotify(record) {
    if (stopped || record.done) return
    const group = record.group
    if (!group || group.notified) return
    if (record.signal && record.signal.aborted) return
    if (!pendingEvidence(record)) return
    if (stopped || record.done || record.group !== group) return
    if (record.signal && record.signal.aborted) return
    // 先标已处理再发：fetch 失败不重试，重复回调也不再发第二条。
    group.notified = true
    void sendPush(record.meta)
  }

  function observe(event, req, pending) {
    if (stopped) return
    let meta
    try { meta = buildMeta(ctx, event, req) } catch { return }
    if (!meta) return

    let group = groups.get(meta.key)
    if (!group) {
      group = { active: 0, notified: false }
      groups.set(meta.key, group)
    }
    group.active += 1
    const signal = req && req.signal
    const record = {
      group,
      key: meta.key,
      meta,
      event,
      sid: meta.sid,
      signal: signal || null,
      abortHandler: null,
      timer: null,
      done: false,
    }
    records.add(record)
    const cleanup = () => finishRecord(record)

    try {
      // 只观测原 Promise 的结算用于回收状态；绝不把它换成另一个返回给上游的 Promise。
      Promise.resolve(pending).then(cleanup, cleanup)

      if (signal && typeof signal.addEventListener === 'function') {
        if (signal.aborted) { cleanup(); return }
        record.abortHandler = cleanup
        signal.addEventListener('abort', cleanup, { once: true })
      }
      if (stopped || record.done) { cleanup(); return }

      const timer = setTimeout(() => {
        record.timer = null
        maybeNotify(record)
      }, graceMs)
      if (timer && typeof timer.unref === 'function') timer.unref()
      record.timer = timer
    } catch {
      cleanup()
    }
  }

  function onApproval(req, next) {
    // 同步、一次、原样返回 next() 的结果；下一行之前不做任何 await。
    const pending = next()
    try { observe('approval/request', req, pending) } catch { /* 观察层永不阻断审批 */ }
    return pending
  }

  function onQuestions(req, next) {
    const pending = next()
    try { observe('user-questions/request', req, pending) } catch { /* 观察层永不阻断提问 */ }
    return pending
  }

  try {
    if (!ctx || typeof ctx.on !== 'function') return stop
    const offApproval = ctx.on('approval/request', onApproval, { prepend: true })
    if (typeof offApproval === 'function') disposers.push(offApproval)
    const offQuestions = ctx.on('user-questions/request', onQuestions, { prepend: true })
    if (typeof offQuestions === 'function') disposers.push(offQuestions)
    if (typeof ctx.effect === 'function') {
      try {
        ctx.effect(() => () => stop(), 'dshremote: waiting push')
      } catch {
        stop()
        return stop
      }
    }
  } catch {
    stop()
  }
  return stop
}
