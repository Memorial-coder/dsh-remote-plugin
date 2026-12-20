/* hot-reload.cjs — 「立即热重载」离线回归(2026-12-19)。
 * 假 ctx/假 hmr/假 loader 全路径:
 *   GET 405 / 远程 403 / 未绑 ctx 503 / hmr 缺失 503(hotReloadSupported:false) /
 *   正常入队 200(started+diskVersion,required 剔除本插件族与非 running 条目) /
 *   executing(AsyncLocalStorage) 存在时走 .exit 入队路径 / 兜底 runExclusive 路径 /
 *   路由与 CSRF 登记存在。直接 import src(纯 ESM,无需构建)。
 */
const { AsyncLocalStorage } = require('node:async_hooks')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { pathToFileURL } = require('node:url')

const here = __dirname
let bad = 0

function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) bad++
  console.log((ok ? 'PASS ' : 'FAIL ') + label + '  got=' + JSON.stringify(got) +
              (ok ? '' : '  want=' + JSON.stringify(want)))
}

function fakeReq(method, headers) {
  const req = new EventEmitter()
  req.method = method
  req.headers = headers || {}
  req.socket = { remoteAddress: '127.0.0.1' }
  return req
}

function fakeRes() {
  const res = { code: 0, body: '', writeHead(c) { res.code = c }, end(b) { res.body = String(b || '') } }
  return res
}

async function call(handler, method, headers) {
  const res = fakeRes()
  await handler(fakeReq(method, headers), res, new URL('http://127.0.0.1/browserctl/api/hot-reload'))
  let j = null
  try { j = JSON.parse(res.body) } catch {}
  return { code: res.code, j }
}

async function main() {
  const mod = await import(pathToFileURL(path.join(here, '..', 'src', 'host', 'hotreload.js')).href)
  const { hotReload, rememberHostContext } = mod
  const { ROUTES } = await import(pathToFileURL(path.join(here, '..', 'src', 'host', 'routes', 'index.js')).href)
  const { CSRF_PROTECTED } = await import(pathToFileURL(path.join(here, '..', 'src', 'host', 'const.js')).href)

  check('route registered', typeof ROUTES['/browserctl/api/hot-reload'], 'function')
  check('route in CSRF_PROTECTED', CSRF_PROTECTED.has('/browserctl/api/hot-reload'), true)

  // ① GET → 405
  check('GET -> 405', (await call(hotReload, 'GET')).code, 405)

  // ② 远程调用(带转发头)→ 403 本地限定
  {
    const r = await call(hotReload, 'POST', { 'x-real-ip': '1.2.3.4' })
    check('remote POST -> 403', r.code, 403)
  }

  // ③ 未绑 ctx → 503 hotReloadSupported:false
  {
    const r = await call(hotReload, 'POST')
    check('unbound ctx -> 503', r.code, 503)
    check('unbound ctx flag', r.j && r.j.hotReloadSupported, false)
  }

  // ④ hmr 缺 reconcileProfile → 503
  {
    rememberHostContext({ get: () => ({ runExclusive: async (op) => op() }) })
    const r = await call(hotReload, 'POST')
    check('hmr incomplete -> 503', r.code, 503)
  }

  // ⑤ 正常路径(executing=ALS):required = running 且剔除 browserctl* 与非 running;先应答后重组
  {
    const calls = { reconcile: [] }
    const als = new AsyncLocalStorage()
    const fakeHmr = {
      executing: als,
      runExclusive: async (op) => op(),
      reconcileProfile: async (required) => { calls.reconcile.push(required); return { inactive: [] } },
    }
    const fakeLoader = {
      entries: () => ([
        { options: { id: 'some-other-plugin' }, fiber: { state: 2 } },
        { options: { id: 'dsh-plugin-browserctl' }, fiber: { state: 2 } },  // self:剔除
        { options: { id: 'idle-plugin' }, fiber: { state: 1 } },                 // 非 running:剔除
      ]),
    }
    rememberHostContext({ get: (name) => (name === 'hmr' ? fakeHmr : name === 'loader' ? fakeLoader : null) })
    // 在 ALS 上下文里调用,验证 .exit() 逃逸路径真的被走(unlag:从将死上下文入队)
    await als.run({ tag: 'dying-ctx' }, async () => {
      const r = await call(hotReload, 'POST')
      check('happy path -> 200', r.code, 200)
      check('happy path ok+started', r.j && r.j.ok === true && r.j.started === true, true)
      check('diskVersion reported', typeof (r.j && r.j.diskVersion), 'string')
    })
    check('reconcile called once', calls.reconcile.length, 1)
    check('required excludes self+idle', calls.reconcile[0], ['some-other-plugin'])
  }

  // ⑥ 无 executing 且无 ALS 成员 → 直接 runExclusive 兜底路径
  {
    const calls = []
    const fakeHmr = {
      runExclusive: async (op) => { calls.push('run'); return op() },
      reconcileProfile: async () => ({ inactive: [] }),
    }
    rememberHostContext({ get: (name) => (name === 'hmr' ? fakeHmr : null) })
    const r = await call(hotReload, 'POST')
    check('fallback path -> 200', r.code, 200)
    check('fallback used runExclusive', calls, ['run'])
  }

  if (bad) {
    console.error('[hot-reload] FAIL: ' + bad + ' 项未过')
    process.exit(1)
  }
  console.log('[hot-reload] OK: 守卫/降级/入队/required 口径/CSRF 登记全过')
}

main().catch((e) => { console.error('[hot-reload] FAIL:', e && e.message || e); process.exit(1) })
