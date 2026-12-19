// S1 回归(2026-12-10 测试报告):密码登录必须把服务端签发的 linkSecret/remotePort
// 落进 browserctl_state.json(与设备授权流 applyOfficialSession 同口径)。
// 事故口径:「退出登录→密码重登」后 serverLogout 已把 state.link_secret 换成随机值,
// 旧实现只写 secrets → 闸机用随机密钥签 bc-gate Cookie,与边缘注册表永久失配,
// 远端配对全 401 且租约复用使「重建隧道」不经过 claim、无从自愈。
// 本测试直接跑打包产物 lib/index.js,mock 官方 /api/login,断言 state/secrets 双落。
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

let failed = 0
function check(name, cond, detail) {
  if (cond) console.log('  OK   ' + name + (detail ? '  (' + detail + ')' : ''))
  else { failed++; console.log('  FAIL ' + name + (detail ? '  (' + detail + ')' : '')) }
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-login-ls-'))
  fs.mkdirSync(path.join(tmp, 'lib'))
  const pluginDir = path.join(__dirname, '..')
  fs.copyFileSync(path.join(pluginDir, 'lib', 'index.js'), path.join(tmp, 'lib', 'index.js'))
  fs.copyFileSync(path.join(pluginDir, 'package.json'), path.join(tmp, 'package.json'))
  fs.writeFileSync(path.join(tmp, 'browserctl.py'), '# stub\n')

  // 预置:模拟「曾登录→已退出」状态(serverLogout 已把 link_secret 换成随机值),
  // secrets 里残留自建覆盖字段(P7 清理口径)
  const STATE_PATH = path.join(tmp, 'browserctl_state.json')
  const SECRETS_PATH = path.join(tmp, 'browserctl_secrets.json')
  fs.writeFileSync(STATE_PATH, JSON.stringify({ fwd_port: 3080, link_secret: 'OLD_RANDOM_HEX' }))
  fs.writeFileSync(SECRETS_PATH, JSON.stringify({ server_mode: 'selfhost', ssh_host: 'old.example.com', frp_server_port: 17000, frp_token: 'self-tok' }))

  // mock 官方 /api/login:返回 token + linkSecret + remotePort(服务端契约见
  // dsh-remote-server/src/routes/auth.js:linkSecret 只在 fresh 认证时下发)
  let loginCalls = 0
  const realFetch = global.fetch
  global.fetch = async (url) => {
    if (String(url).endsWith('/api/login')) {
      loginCalls++
      return { ok: true, status: 200, json: async () => ({ ok: true, token: 'tok-abc', linkSecret: 'NEW_LINK_SECRET', remotePort: 17090, email: 'a@b.c', uid: 'u123' }) }
    }
    return { ok: false, status: 404, json: async () => ({ error: 'no route' }) }
  }

  try {
    const mod = await import(pathToFileURL(path.join(tmp, 'lib', 'index.js')).href)
    const routes = {}
    const fakeCtx = {
      effect(fn, effectName) {
        if (effectName === 'dshremote: routes') fn()
        return () => {}
      },
      webServer: { register: (r) => { routes[r.path] = r.handler; return () => {} } },
      logger: { info() {}, warn() {}, error() {} },
    }
    mod.apply(fakeCtx, {})
    const handler = routes['/browserctl/api']
    check('host 路由已注册', typeof handler === 'function')

    // 直接调 handler:伪造可读 body 的 req(readRawBody 走 data/end 事件)
    const raw = JSON.stringify({ email: 'a@b.c', password: 'pw-123456' })
    const req = {
      url: '/browserctl/api/server/login',
      method: 'POST',
      headers: { host: '127.0.0.1:61497', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' }, // 本机 loopback → apiAuthorized 放行
      on(ev, fn) {
        if (ev === 'data') queueMicrotask(() => fn(Buffer.from(raw)))
        if (ev === 'end') queueMicrotask(() => fn())
        return req
      },
      removeAllListeners() {},
      destroy() {},
    }
    const res = { statusCode: 0, body: '' }
    res.writeHead = (c) => { res.statusCode = c }
    res.end = (b) => { res.body = b || '' }

    await handler(req, res)
    let j = {}
    try { j = JSON.parse(res.body) } catch {}
    check('登录成功 200 ok:true', res.statusCode === 200 && j.ok === true, 'status=' + res.statusCode)
    check('官方 /api/login 恰好被调一次', loginCalls === 1, String(loginCalls))

    const st = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'))
    const sec = JSON.parse(fs.readFileSync(SECRETS_PATH, 'utf8'))
    // S1 本体:state 必须落 link_secret/remote_port
    check('state.link_secret 已回写为服务端值', st.link_secret === 'NEW_LINK_SECRET', String(st.link_secret))
    check('state.remote_port 已回写', st.remote_port === 17090, String(st.remote_port))
    check('state 原有其它字段未被清掉', st.fwd_port === 3080, String(st.fwd_port))
    // secrets 侧照旧
    check('secrets.server_link_secret 落盘', sec.server_link_secret === 'NEW_LINK_SECRET', String(sec.server_link_secret))
    check('secrets.frp_remote_port 落盘', sec.frp_remote_port === 17090, String(sec.frp_remote_port))
    check('secrets 切回官方模式', sec.server_mode === 'official', String(sec.server_mode))
    // P7:自建覆盖字段必须被清掉
    check('secrets.ssh_host 已清', !('ssh_host' in sec), String(sec.ssh_host))
    check('secrets.frp_server_port 已清', !('frp_server_port' in sec), String(sec.frp_server_port))
  } catch (e) {
    failed++
    console.error('FAIL unexpected error:', e && (e.stack || e))
  } finally {
    global.fetch = realFetch
    fs.rmSync(tmp, { recursive: true, force: true })
  }

  console.log(failed ? ('结论: ' + failed + ' 项失败 (login-linksecret)') : '结论: 全部通过 (login-linksecret)')
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error('login-linksecret 测试异常: ' + (e && e.stack ? e.stack : e)); process.exit(1) })
