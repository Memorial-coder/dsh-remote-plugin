/* waiting-push.test.mjs — host 只读审批/提问旁路提醒。
 * 直接 import src（纯 ESM，无需先构建）；不用真闸机、真网关、真时钟宽限。
 * 重点：原 Promise 原样返回 / 同步 throw 原样抛出 / 通知失败无感 /
 * gateway pending 证据 / 每逻辑请求去重 / abort 与卸载清理。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const MOD = await import(pathToFileURL(path.join(here, '..', 'src', 'host', 'waiting-push.js')).href)
const { installWaitingPush, WAITING_PUSH_GRACE_MS } = MOD

const SID = 'sess_wait_1'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function until(check, timeoutMs = 1200) {
  const started = Date.now()
  for (;;) {
    if (check()) return
    if (Date.now() - started > timeoutMs) throw new Error('waiting-push test: wait timeout')
    await sleep(5)
  }
}

function gatewayFor(entries) {
  return { getPendingRemoteEvents: () => entries }
}

const DEFAULT_PENDING = [
  { event: 'approval/request', agentId: SID },
  { event: 'user-questions/request', agentId: SID },
]

function makeHarness({
  gateway = gatewayFor(DEFAULT_PENDING),
  title = '测试会话',
  fetchBehavior,
  installOptions = {},
} = {}) {
  const handlers = new Map()
  const cleanups = []
  const calls = []

  const ctx = {
    get(name) {
      if (name === 'typertGateway') return gateway
      if (name === 'sessionTitle') {
        if (title === null) return undefined
        return { get: () => ({ title }) }
      }
      return undefined
    },
    on(name, fn, options) {
      if (handlers.has(name)) throw new Error('duplicate handler: ' + name)
      handlers.set(name, { fn, options })
      return () => {
        if (handlers.get(name)?.fn === fn) handlers.delete(name)
      }
    },
    effect(fn) {
      const off = fn()
      if (typeof off === 'function') cleanups.push(off)
      return () => { try { if (typeof off === 'function') off() } catch { /* ignore */ } }
    },
    logger: { debug() {}, info() {}, warn() {}, error() {} },
  }

  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init })
    if (typeof fetchBehavior === 'function') return fetchBehavior(url, init)
    return { text: async () => '{"ok":true,"pushed":false}' }
  }

  const stop = installWaitingPush(ctx, {
    graceMs: 15,
    notifyTimeoutMs: 200,
    gatePort: () => 3080,
    gatePrefix: '/browserctl-gate',
    adminHeaders: () => ({ 'x-bc-admin': 'test-token' }),
    fetchImpl,
    ...installOptions,
  })

  function dispose() {
    for (const off of cleanups.splice(0)) {
      try { off() } catch { /* ignore */ }
    }
  }

  return { ctx, handlers, calls, stop, dispose }
}

function fire(harness, event, req, next) {
  const handler = harness.handlers.get(event)
  assert.ok(handler, '未注册 ' + event)
  return handler.fn(req, next)
}

function approvalReq(overrides = {}) {
  return {
    agent: { id: SID, session: {} },
    toolName: 'bash',
    callId: 'approval-call-1',
    reason: 'need permission',
    ...overrides,
  }
}

function questionReq(overrides = {}) {
  return {
    agent: { id: SID, session: {} },
    questions: [{ id: 'q1', question: '问题全文 SECRET_QUESTION_TEXT' }],
    wait: { callId: 'question-call-1' },
    ...overrides,
  }
}

test('两个 waterfall 各注册一次且 prepend；dispose 后监听注销', (t) => {
  const h = makeHarness()
  t.after(() => h.dispose())
  assert.deepEqual([...h.handlers.keys()].sort(), ['approval/request', 'user-questions/request'])
  assert.equal(h.handlers.get('approval/request').options.prepend, true)
  assert.equal(h.handlers.get('user-questions/request').options.prepend, true)
  assert.equal(WAITING_PUSH_GRACE_MS >= 300 && WAITING_PUSH_GRACE_MS <= 500, true)
  h.dispose()
  assert.equal(h.handlers.size, 0)
})

test('fast allow/reject 立即 resolve：next 只调用一次、返回同一 Promise、不推送', async (t) => {
  const h = makeHarness()
  t.after(() => h.dispose())

  for (const [callId, outcome] of [['fast-allow', 'allowed-once'], ['fast-reject', 'rejected']]) {
    let nextCalls = 0
    const original = Promise.resolve(outcome)
    const returned = fire(h, 'approval/request', approvalReq({ callId }),
      () => { nextCalls++; return original })
    assert.equal(nextCalls, 1)
    assert.equal(returned, original)
    assert.equal(await returned, outcome)
  }

  let qNextCalls = 0
  const qOriginal = Promise.resolve({ answers: [] })
  const qReturned = fire(h, 'user-questions/request', questionReq(),
    () => { qNextCalls++; return qOriginal })
  assert.equal(qNextCalls, 1)
  assert.equal(qReturned, qOriginal)

  await sleep(50)
  assert.equal(h.calls.length, 0, '宽限内已结束的请求不应推送')
})

test('慢返回：立即返回原 Promise；超过宽限只异步推一次，settle 后不再推', async (t) => {
  const h = makeHarness()
  t.after(() => h.dispose())
  const d = deferred()
  let nextCalls = 0
  const returned = fire(h, 'approval/request', approvalReq({ callId: 'slow-1' }),
    () => { nextCalls++; return d.promise })

  assert.equal(nextCalls, 1)
  assert.equal(returned, d.promise)
  assert.equal(h.calls.length, 0, 'handler 不应等待宽限或通知')
  await until(() => h.calls.length === 1)
  assert.equal(h.calls.length, 1)

  d.resolve('allowed-once')
  assert.equal(await returned, 'allowed-once')
  await sleep(50)
  assert.equal(h.calls.length, 1, '结算后不应补发')
})

test('同步 throw 与异步 reject 原样透传，且不安排提醒', async (t) => {
  const h = makeHarness()
  t.after(() => h.dispose())

  const syncErr = new Error('sync-approval-error')
  let syncNextCalls = 0
  assert.throws(
    () => fire(h, 'approval/request', approvalReq({ callId: 'sync-throw' }), () => {
      syncNextCalls++
      throw syncErr
    }),
    (error) => error === syncErr,
  )
  assert.equal(syncNextCalls, 1)

  const d = deferred()
  const asyncErr = new Error('async-approval-error')
  let asyncNextCalls = 0
  const returned = fire(h, 'approval/request', approvalReq({ callId: 'async-reject' }), () => {
    asyncNextCalls++
    return d.promise
  })
  assert.equal(returned, d.promise)
  assert.equal(asyncNextCalls, 1)
  const check = assert.rejects(returned, (error) => error === asyncErr)
  d.reject(asyncErr)
  await check

  await sleep(50)
  assert.equal(h.calls.length, 0)
})

test('通知 fetch 失败/超时不影响挂起中的原审批', async (t) => {
  const h = makeHarness({ fetchBehavior: async () => { throw new Error('gate down') } })
  t.after(() => h.dispose())
  const d = deferred()
  const returned = fire(h, 'approval/request', approvalReq({ callId: 'fetch-fails' }), () => d.promise)

  await until(() => h.calls.length === 1)
  await sleep(30)
  assert.equal(h.calls.length, 1, '失败后不得自动重试')
  d.resolve('allowed-once')
  assert.equal(await returned, 'allowed-once')
  await sleep(50)
  assert.equal(h.calls.length, 1)

  let timeoutSignal
  const slow = makeHarness({
    notifyTimeoutMs: 25,
    fetchBehavior: (url, init) => {
      timeoutSignal = init.signal
      return new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('notify timeout')), { once: true })
      })
    },
  })
  const d2 = deferred()
  const returned2 = fire(slow, 'approval/request', approvalReq({ callId: 'fetch-timeout' }), () => d2.promise)
  await until(() => slow.calls.length === 1)
  await until(() => timeoutSignal.aborted)
  d2.resolve('allowed-once')
  assert.equal(await returned2, 'allowed-once')
  await sleep(30)
  assert.equal(slow.calls.length, 1, '单次通知超时后不得自动重试')
  slow.dispose()
})

test('pending 证据必须匹配 event+agentId；gateway 缺失/抛错时静默不推', async (t) => {
  const cases = [
    ['gateway 缺失', null],
    ['gateway 没有该 API', {}],
    ['getPendingRemoteEvents 抛错', { getPendingRemoteEvents() { throw new Error('old dsh') } }],
    ['getPendingRemoteEvents 返回非数组', { getPendingRemoteEvents: () => null }],
    ['没有 pending', gatewayFor([])],
    ['只有另一个 agent 的 pending', gatewayFor([{ event: 'approval/request', agentId: 'other-session' }])],
    ['只有另一种事件的 pending', gatewayFor([{ event: 'approval/request', agentId: SID }])],
  ]

  for (const [label, gateway] of cases) {
    const h = makeHarness({ gateway })
    const d = deferred()
    const event = label === '只有另一种事件的 pending' ? 'user-questions/request' : 'approval/request'
    const req = event === 'approval/request'
      ? approvalReq({ callId: 'gateway-case', toolName: 'bash' })
      : questionReq({ wait: { callId: 'gateway-case' } })
    fire(h, event, req, () => d.promise)
    await sleep(45)
    assert.equal(h.calls.length, 0, label)
    d.resolve(event === 'approval/request' ? 'allowed-once' : { answers: [] })
    h.dispose()
  }

  // hasLiveClient=false 不是我们的 pending 门槛：gateway 已证实已转发且未结清即可提醒。
  const h = makeHarness({
    gateway: {
      getPendingRemoteEvents: () => [{ event: 'approval/request', agentId: SID }],
      hasLiveClient: () => false,
    },
  })
  const d = deferred()
  fire(h, 'approval/request', approvalReq({ callId: 'no-live-client' }), () => d.promise)
  await until(() => h.calls.length === 1)
  d.resolve('allowed-once')
  h.dispose()
})

test('AbortSignal：宽限前 abort 不推；已推后 abort 不补发', async (t) => {
  const first = makeHarness()
  t.after(() => first.dispose())
  const ac1 = new AbortController()
  const d1 = deferred()
  fire(first, 'approval/request', approvalReq({ callId: 'abort-before', signal: ac1.signal }), () => d1.promise)
  ac1.abort()
  d1.resolve('cancelled')
  await sleep(45)
  assert.equal(first.calls.length, 0)

  const second = makeHarness()
  t.after(() => second.dispose())
  const ac2 = new AbortController()
  const d2 = deferred()
  fire(second, 'approval/request', approvalReq({ callId: 'abort-after', signal: ac2.signal }), () => d2.promise)
  await until(() => second.calls.length === 1)
  ac2.abort()
  d2.resolve('cancelled')
  await sleep(45)
  assert.equal(second.calls.length, 1)
})

test('同 callId 重复回调只推一次；不同 callId 各推一次且标题不同；新请求结束后可再推', async (t) => {
  const h = makeHarness()
  t.after(() => h.dispose())

  const a1 = deferred()
  const a2 = deferred()
  fire(h, 'approval/request', approvalReq({ callId: 'same-call' }), () => a1.promise)
  fire(h, 'approval/request', approvalReq({ callId: 'same-call' }), () => a2.promise)
  await until(() => h.calls.length === 1)
  await sleep(35)
  assert.equal(h.calls.length, 1)
  a1.resolve('allowed-once')
  a2.resolve('allowed-once')
  await sleep(5)

  const b = deferred()
  const c = deferred()
  fire(h, 'approval/request', approvalReq({ callId: 'call-b' }), () => b.promise)
  fire(h, 'approval/request', approvalReq({ callId: 'call-c' }), () => c.promise)
  await until(() => h.calls.length === 3)
  const titles = h.calls.slice(1).map((call) => new URL(call.url).searchParams.get('title'))
  assert.notEqual(titles[0], titles[1], '不同 callId 的标题不能相同（闸机同批按 kind+title 合并）')
  assert.match(titles[0], /#([a-f0-9]{8})$/)
  assert.match(titles[1], /#([a-f0-9]{8})$/)
  b.resolve('allowed-once')
  c.resolve('allowed-once')
  await sleep(5)

  const again = deferred()
  fire(h, 'approval/request', approvalReq({ callId: 'call-b' }), () => again.promise)
  await until(() => h.calls.length === 4)
  again.resolve('allowed-once')
  await sleep(35)
  assert.equal(h.calls.length, 4, '全 settle 后同一 callId 的新逻辑请求应可再次提醒')
})

test('无 id 时用内容指纹回退；user-questions 用 wait/timeout id；一批多问题只推一次', async (t) => {
  const h = makeHarness()
  t.after(() => h.dispose())

  // 两个同一冒号、同 tool/reason 的无 callId 审批：宽限内只推一次。
  const a1 = deferred()
  const a2 = deferred()
  fire(h, 'approval/request', approvalReq({ callId: undefined, toolName: 'same-tool', reason: 'same-reason' }), () => a1.promise)
  fire(h, 'approval/request', approvalReq({ callId: undefined, toolName: 'same-tool', reason: 'same-reason' }), () => a2.promise)
  await until(() => h.calls.length === 1)
  await sleep(35)
  assert.equal(h.calls.length, 1)
  a1.resolve('allowed-once')
  a2.resolve('allowed-once')
  await sleep(5)

  // 一批三个问题：同一个 user-questions 事件只产生一条提醒。
  const q1 = deferred()
  fire(h, 'user-questions/request', questionReq({
    wait: { callId: 'batch-call' },
    questions: [
      { id: 'q1', question: '问题一？' },
      { id: 'q2', question: '问题二？' },
      { id: 'q3', question: '问题三？' },
    ],
  }), () => q1.promise)
  await until(() => h.calls.length === 2)
  await sleep(35)
  assert.equal(h.calls.length, 2)
  q1.resolve({ answers: [] })
  await sleep(5)

  // 没有 wait.callId 时 timeout.id 是 host 唯一 id；两个同 timeout.id 为同一逻辑请求。
  const t1 = deferred()
  const t2 = deferred()
  const noWait = questionReq({ wait: undefined, timeout: { id: 'timeout-id-1' } })
  fire(h, 'user-questions/request', noWait, () => t1.promise)
  fire(h, 'user-questions/request', noWait, () => t2.promise)
  await until(() => h.calls.length === 3)
  await sleep(35)
  assert.equal(h.calls.length, 3)
  t1.resolve({ answers: [] })
  t2.resolve({ answers: [] })
  await sleep(5)

  // blocking 旧式问题没有 wait/timeout id 时，按题目批次内容指纹回退去重。
  const f1 = deferred()
  const f2 = deferred()
  const noIds = questionReq({ wait: undefined, timeout: undefined })
  fire(h, 'user-questions/request', noIds, () => f1.promise)
  fire(h, 'user-questions/request', noIds, () => f2.promise)
  await until(() => h.calls.length === 4)
  await sleep(35)
  assert.equal(h.calls.length, 4)
  f1.resolve({ answers: [] })
  f2.resolve({ answers: [] })
})

test('通知只含会话标题与类别；不带工具参数/题目全文；link 仅合法 sid 才带', async (t) => {
  const h = makeHarness({ title: '我的会话\n第二行 SECRET_TITLE' })
  t.after(() => h.dispose())

  const d1 = deferred()
  fire(h, 'approval/request', approvalReq({
    callId: 'content-call',
    toolName: 'TOOLS_SHOULD_NOT_LEAK',
    reason: 'REASON_SHOULD_NOT_LEAK',
    displayReason: { en: 'DISPLAY_SHOULD_NOT_LEAK' },
  }), () => d1.promise)
  await until(() => h.calls.length === 1)
  const call = h.calls[0]
  const url = new URL(call.url)
  assert.equal(url.origin, 'http://127.0.0.1:3080')
  assert.equal(url.pathname, '/browserctl-gate/notify')
  assert.equal(call.init.method, 'GET')
  assert.equal(call.init.body, undefined)
  assert.equal(call.init.headers['x-bc-admin'], 'test-token')
  assert.equal(url.searchParams.get('kind'), 'need_input')
  assert.equal(url.searchParams.get('link'), 'dshsession:' + SID)
  const title = url.searchParams.get('title')
  const body = url.searchParams.get('body')
  assert.ok(Array.from(title).length <= 120)
  assert.ok(Array.from(body).length <= 500)
  assert.ok(title.includes('我的会话 第二行 SECRET_TITLE'), '标题应归一化换行并保留')
  assert.ok(!title.includes('\n') && !body.includes('\n'))
  for (const forbidden of ['TOOLS_SHOULD_NOT_LEAK', 'REASON_SHOULD_NOT_LEAK', 'DISPLAY_SHOULD_NOT_LEAK']) {
    assert.ok(!title.includes(forbidden) && !body.includes(forbidden) && !url.href.includes(forbidden), forbidden)
  }
  d1.resolve('allowed-once')
  await sleep(5)

  const d2 = deferred()
  fire(h, 'user-questions/request', {
    agent: { id: SID, session: {} },
    questions: [{ id: 'q1', question: 'SECRET_QUESTION_TEXT', options: [{ label: 'SECRET_OPTION' }] }],
    wait: { callId: 'question-content' },
  }, () => d2.promise)
  await until(() => h.calls.length === 2)
  const qUrl = new URL(h.calls[1].url)
  assert.ok(qUrl.searchParams.get('title').includes('需要你回答'))
  const qText = qUrl.searchParams.toString() + '\n' + qUrl.searchParams.get('title') + '\n' + qUrl.searchParams.get('body')
  assert.ok(!qText.includes('SECRET_QUESTION_TEXT'))
  assert.ok(!qText.includes('SECRET_OPTION'))
  d2.resolve({ answers: [] })
  await sleep(5)

  // sid 不符合客户端深链字符集时仍可提醒，但不能带 link。
  const bad = makeHarness({
    gateway: gatewayFor([{ event: 'approval/request', agentId: 'bad sid!' }]),
    title: '坏 sid',
  })
  const d3 = deferred()
  fire(bad, 'approval/request', approvalReq({ agent: { id: 'bad sid!', session: {} }, callId: 'bad-sid-call' }), () => d3.promise)
  await until(() => bad.calls.length === 1)
  const badUrl = new URL(bad.calls[0].url)
  assert.equal(badUrl.searchParams.has('link'), false)
  d3.resolve('allowed-once')
  bad.dispose()
})

test('卸载：宽限中的 timer 不推、已发 fetch 被 abort、监听注销', async (t) => {
  // 宽限中卸载：清 timer，之后绝不推。
  const h1 = makeHarness()
  t.after(() => h1.dispose())
  const d1 = deferred()
  fire(h1, 'approval/request', approvalReq({ callId: 'unload-timer' }), () => d1.promise)
  h1.dispose()
  d1.resolve('allowed-once')
  await sleep(45)
  assert.equal(h1.calls.length, 0)
  assert.equal(h1.handlers.size, 0)

  // 通知已在途时卸载：fetch 的 AbortSignal 立刻 aborted。
  const started = deferred()
  let fetchSignal
  const h2 = makeHarness({
    fetchBehavior: (url, init) => {
      fetchSignal = init.signal
      started.resolve()
      return new Promise((resolve, reject) => {
        if (init.signal.aborted) { reject(new Error('aborted')); return }
        init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
    },
  })
  t.after(() => h2.dispose())
  const d2 = deferred()
  fire(h2, 'approval/request', approvalReq({ callId: 'unload-fetch' }), () => d2.promise)
  await started.promise
  assert.equal(fetchSignal.aborted, false)
  h2.dispose()
  assert.equal(fetchSignal.aborted, true)
  await sleep(20)
  assert.equal(h2.calls.length, 1)
  d2.resolve('allowed-once')
})
