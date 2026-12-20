/**
 * host/auth.js — 插件 API 鉴权与应答工具(批次②a 自 src/index.js L1242-1389 纯搬运):
 * apiAuthorized 四通道放行 + csrfBlocked 跨站识别(判定顺序是审计成果 C-02/C-03、H-04,
 * 由 src/index.js 主 handler 保证顺序不变)+ sendJson/qrSvg/readRawBody/cookie 工具。
 * CSRF_PROTECTED 清单在 host/const.js。
 */
import crypto from 'node:crypto'
import QRCode from 'qrcode'
import { readState } from './state-io.js'

async function qrSvg(text) {
  return QRCode.toString(text, {
    type: 'svg',
    margin: 1,
    width: 220,
    color: { dark: '#101014', light: '#ffffff' },
  })
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

// 版本比较:按点号分段数字比较(支持 0.1.0 vs 0.2.1、1.0 vs 1.0.1)。
// 返回 1 = a 新, -1 = b 新, 0 = 相同。
function compareVersions(a, b) {
  const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0)
  const pb = String(b || '').split('.').map(n => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

/** 读取请求原始 body (Buffer),用于 multipart 转发。
 *  2026-12-04 加 maxBytes 上限(默认 2MB):此前无上限,持有效 Cookie 的客户端可推大 body
 *  让 DSH 进程内存瞬时膨胀(闸机侧同类护栏 MAX_RESPONSE_BYTES 的插件侧对应)。
 *  超限 reject(PAYLOAD_TOO_LARGE),调用方的既有 try/catch 会按空 body 走后续校验——
 *  config/login/webpair 的合法载荷最大是登录表单,2MB 足够。 */
function readRawBody(req, maxBytes) {
  const cap = maxBytes || (2 * 1024 * 1024)
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    let done = false
    req.on('data', chunk => {
      if (done) return
      total += chunk.length
      if (total > cap) {
        done = true
        try { req.removeAllListeners('data'); req.removeAllListeners('end'); req.removeAllListeners('error') } catch (e) {}
        try { req.destroy() } catch (e2) {}
        reject(new Error('PAYLOAD_TOO_LARGE:' + cap))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)) } })
    req.on('error', e => { if (!done) { done = true; reject(e) } })
  })
}

// ---- 插件 API 鉴权(C-02/C-03) ----
// 之前 /browserctl/api/* 完全绕过 DSH 鉴权:本机/同网段直连即可读 TOTP 明文密钥、
// 踢设备、建配对码。现在按"谁在调用"分级放行:
//   1) Host 必须是回环(隧道进来时 nginx/闸机已把 Host 改写成 127.0.0.1;防 DNS rebinding);
//   2) 带有效 bc-gate Cookie(HMAC-SHA256 + 有效期)→ 已配对设备/远程面板;
//   3) 带 DSH 授权 Cookie(与 state 的 cookie_name 同名)→ 面板已授权;
//   4) 本机直连(对端 loopback)且没有任何转发头 → 本地 DSH 面板/CLI。
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

function isLoopbackHost(value) {
  let host = String(value || '').trim().toLowerCase()
  if (!host) return false
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    if (end > 0) host = host.slice(0, end + 1)
  } else {
    const colon = host.lastIndexOf(':')
    if (colon > 0 && host.indexOf(':') === colon) host = host.slice(0, colon)
  }
  return LOOPBACK_HOSTS.has(host)
}

function parseCookies(header) {
  const out = {}
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const k = part.slice(0, idx).trim()
    if (!k || Object.prototype.hasOwnProperty.call(out, k)) continue
    out[k] = part.slice(idx + 1).trim()
  }
  return out
}

function b64u(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
}

// 复刻闸机 gate_check_cookie:bc-gate = v1.<b64u(payload)>.<b64u(HMAC-SHA256(link_secret, body))>
function verifyGateCookie(raw, linkSecret) {
  const parts = String(raw || '').split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return false
  const body = parts[1]
  const sig = parts[2]
  const expect = b64u(crypto.createHmac('sha256', String(linkSecret)).update(body).digest())
  if (sig.length !== expect.length) return false
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return false
  } catch {
    return false
  }
  try {
    const pad = '='.repeat((4 - (body.length % 4)) % 4)
    const payload = JSON.parse(Buffer.from(
      body.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8'))
    if (payload.v !== 1) return false
    if (!payload.exp || Number(payload.exp) <= Date.now()) return false
    return true
  } catch {
    return false
  }
}

function apiAuthorized(req) {
  const host = req.headers.host
  if (host && !isLoopbackHost(host)) return false   // 防 DNS rebinding
  const st = readState()
  const cookies = parseCookies(req.headers.cookie)
  if (cookies['bc-gate'] && st.link_secret &&
      verifyGateCookie(cookies['bc-gate'], st.link_secret)) {
    return true
  }
  if (st.cookie_name && Object.prototype.hasOwnProperty.call(cookies, st.cookie_name)) {
    // P2-1(2026-12-20 审计):此前只比对 Cookie 名,不比对值;任意同名 Cookie
    // 都能穿过远程通道。state 里没有 cookie_value 的旧环境保持兼容(只验证名字),
    // 有值时做常量时间比较。
    const got = String(cookies[st.cookie_name] || '')
    if (!st.cookie_value) return true
    const want = String(st.cookie_value)
    try {
      const a = Buffer.from(got)
      const b = Buffer.from(want)
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true
    } catch { /* 比较失败按未授权处理 */ }
  }
  const peer = String((req.socket && req.socket.remoteAddress) || '')
  const loopback = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1'
  if (loopback && !req.headers['x-real-ip'] && !req.headers['x-forwarded-for']) {
    return true
  }
  return false
}

// 「真正本机」判据(M4,2026-12-10 测试报告):经 nginx/闸机转发进来的请求必带
// X-Real-IP 或 X-Forwarded-For;本机直连两者皆无。此前内联在 index.js 闸机反代/
// totp-kick/webpair 三处,特权路由统一收口到这里,语义与既有实现逐字相同。
function isLocalCall(req) {
  return !req.headers['x-real-ip'] && !req.headers['x-forwarded-for']
}

// ---- CSRF 防御(状态变更路由) -----------------------------------------------
// 背景:apiAuthorized 的「本机直连」通道对「对端 loopback 且无转发头」的请求放行,
// 公网页面向 http://127.0.0.1:<DSH端口>/browserctl/api/* 发的跨站请求同样满足它。
// 状态变更路由必须再加一道跨站识别。信号与取舍:
//   ① Sec-Fetch-Site: cross-site —— 现代浏览器对导航/fetch 一律携带(curl/PowerShell 不带);
//   ② Origin 头存在但与请求 Host 不同源 —— 跨站 fetch/表单必带 Origin,无法伪造;
//   ③ 经 nginx/闸机转发的请求(X-Real-IP/X-Forwarded-For)已过边缘门禁+Cookie 鉴权,不在此列;
//   ④ 无任何信号的本机工具/老内核 → 放行(兼容,防误伤);
//   ⑤ host 自己的反代 upstream fetch 不带 Origin/Sec-Fetch,天然放行,不会被误伤。
// 残余面:既不带 Origin 也不带 Sec-Fetch 的极老浏览器导航型 GET 不在此防御内(可接受)。
const CSRF_LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\]|::1)(?::\d+)?$/i

function csrfBlocked(req) {
  if (req.headers['x-real-ip'] || req.headers['x-forwarded-for']) return false
  const site = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase()
  if (site === 'cross-site') return true
  const origin = String(req.headers.origin || '').trim()
  if (!origin) return false
  let oh = null
  try { oh = new URL(origin) } catch { return true } // Origin 解析不了 = 伪造,拒
  if (oh.host === String(req.headers.host || '')) return false // 同源(含端口)
  // 本机双通道:Origin 与 Host 都是回环(端口可不同)→ 同一台机器,放行
  if (CSRF_LOOPBACK_HOST.test(oh.host) && CSRF_LOOPBACK_HOST.test(String(req.headers.host || ''))) return false
  return true
}

export { qrSvg, sendJson, readRawBody, isLoopbackHost, parseCookies, b64u, verifyGateCookie, apiAuthorized, csrfBlocked, isLocalCall }
