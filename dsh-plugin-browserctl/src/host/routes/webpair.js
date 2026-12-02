/**
 * host/routes/webpair.js — 同账号网页一键配对（面板侧）
 *
 * 契约：docs/notes/同账号网页一键配对-设计.md
 * 面板只做两件事：
 *   GET  /api/webpair → 读闸机状态（开关 / 我已授权的账号 / 待同意申请）
 *   POST /api/webpair → 切开关、同意/拒绝申请（代持管理令牌转闸机 /webpair/admin）
 * 闸机侧校验全在自己身上（本机管理员 + 状态文件），这里只是转发，不缓存、不解释。
 */
import { adminHeaders } from '../const.js'
import { gatePort } from '../tunnel.js'
import { sendJson, readRawBody } from '../auth.js'

const adminUrl = () =>
  'http://127.0.0.1:' + gatePort() + '/browserctl-gate/webpair/admin'

/**
 * H-04 边界（2026-12-02 修）：只有「真正本机」的请求才允许代持闸机管理令牌。
 * 远程请求经 nginx/闸机转发进来必然带 X-Real-IP 或 X-Forwarded-For；
 * 原来这里对 GET/POST 一律 adminHeaders()，等于任何持有效 bc-gate Cookie 的远程
 * 面板会话都能替电脑点「同意」、关总开关、移除别人的授权。
 */
const isLocalCall = (req) => !req.headers['x-real-ip'] && !req.headers['x-forwarded-for']
const DENY_REMOTE = { ok: false, error: '仅限在这台电脑上操作（远程面板不能代点同意）' }

const webpairGet = async (req, res) => {
  if (!isLocalCall(req)) { sendJson(res, 403, DENY_REMOTE); return }
  try {
    const r = await fetch(adminUrl(), {
      method: 'GET',
      headers: adminHeaders(),
      signal: AbortSignal.timeout(5000),
    })
    const j = await r.json().catch(() => ({}))
    if (j && j.ok) { sendJson(res, 200, j); return }
    sendJson(res, r.status === 200 ? 503 : r.status,
      { ok: false, error: (j && j.error) || '闸机未响应' })
  } catch (e) {
    sendJson(res, 503, { ok: false, error: '闸机未运行或不可达' })
  }
}

const webpairPost = async (req, res) => {
  if (!isLocalCall(req)) { sendJson(res, 403, DENY_REMOTE); return }
  let raw = ''
  try { raw = (await readRawBody(req)).toString('utf8') } catch { raw = '' }
  let body = {}
  try { body = raw ? JSON.parse(raw) : {} } catch {
    sendJson(res, 400, { ok: false, error: '请求格式错误' }); return
  }
  if (!body || typeof body !== 'object') {
    sendJson(res, 400, { ok: false, error: '请求格式错误' }); return
  }
  const action = String(body.action || '')
  if (!['toggle', 'approve', 'deny', 'revoke'].includes(action)) {
    sendJson(res, 400, { ok: false, error: '未知操作' }); return
  }
  try {
    const r = await fetch(adminUrl(), {
      method: 'POST',
      headers: { ...adminHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    })
    const j = await r.json().catch(() => ({}))
    sendJson(res, r.status, j && typeof j === 'object' ? j : { ok: false, error: '闸机返回异常' })
  } catch (e) {
    sendJson(res, 503, { ok: false, error: '闸机未运行或不可达' })
  }
}

export const ROUTES = {
  '/browserctl/api/webpair': (req, res) =>
    (req.method === 'POST' ? webpairPost(req, res) : webpairGet(req, res)),
}