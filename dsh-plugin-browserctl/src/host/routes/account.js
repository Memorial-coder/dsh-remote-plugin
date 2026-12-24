/**
 * host/routes/account.js — 官方多用户账号路由(批次②b 自 src/index.js apply() 的 if 链
 * 逐字节纯搬运):server/oauth/{begin,open,poll} / server/logout / server/login(测试插件
 * 账号密码通道) / server/me / server/messages(/read)。
 */
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import path from 'node:path'
import { LOCAL_ONLY_DENY, OAUTH_CLIENT_ID, OFFICIAL_API_BASE, SCRIPT_PATH } from '../const.js'
import { readSecrets, readSecretsForWrite, readState, readStateForWrite, writeSecrets, writeStateFields } from '../state-io.js'
import { isLocalCall, readRawBody, sendJson } from '../auth.js'
import { applyOfficialSession } from '../gate-readers.js'

        // ---- 官方多用户账号(设备授权流:登录/注册走浏览器官网授权页,轮询换 token)----
        // 流程:client → /server/oauth/begin 拿 device_code → /server/oauth/open 打开
        // 浏览器授权页 → 用户在网页登录/注册并确认 → client 轮询 /server/oauth/poll
        // 拿 access token → applyOfficialSession 落 per-user 密钥与分配端口。
const oauthBegin = async (req, res, url) => {
          // 宿主级写操作(审计 P0-2):登录/绑定的是本机官方账号,远程面板不能代发起。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
          try {
            const r = await fetch(OFFICIAL_API_BASE + '/api/oauth/device', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ client_id: OAUTH_CLIENT_ID }),
              signal: AbortSignal.timeout(10000),
            })
            const j = await r.json().catch(() => ({}))
            if (!r.ok || !j.ok) {
              sendJson(res, r.ok ? 400 : r.status, { ok: false, error: j.error || ('官方服务器 HTTP ' + r.status) })
              return
            }
            sendJson(res, 200, {
              ok: true,
              deviceCode: j.device_code,
              userCode: j.user_code,
              verificationUri: j.verification_uri_complete || j.verification_uri,
              expiresIn: Number(j.expires_in) || 900,
              interval: Math.max(3, Number(j.interval) || 5),
            })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

const oauthOpen = async (req, res, url) => {
          // 打开本机默认浏览器 = 桌面操作,远程面板不得代触发(审计 P0-2)。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 打开用户默认浏览器到官网授权页。只放行官方域名,防止被当任意 URL 打开器。
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
          const raw = (url.searchParams.get('url') || '').trim()
          let target
          try { target = new URL(raw) } catch { sendJson(res, 400, { ok: false, error: 'url 参数无效' }); return }
          const host = target.hostname.toLowerCase()
          if (!(host === 'remote.ymzcc.com' || host.endsWith('.ymzcc.com'))) {
            sendJson(res, 400, { ok: false, error: '不允许打开该地址' }); return
          }
          const href = target.toString()
          // 多方法打开默认浏览器:rundll32 → explorer,任一 spawn 成功即可。
          // 不再用 cmd start:cmd.exe 是最常被滥用/被安全软件重点盯防的任意命令执行入口,
          // 纯打开 URL 用 rundll32/explorer 足够;即便全部失败,client 的授权页链接
          // 也能让用户手动打开,这里只上报。
          const candidates = [
            ['rundll32', ['url.dll,FileProtocolHandler', href]],
            ['explorer', [href]],
          ]
          let launched = false
          for (const [bin, args] of candidates) {
            try {
              const child = spawn(bin, args, {
                cwd: path.dirname(SCRIPT_PATH),
                stdio: 'ignore',
                detached: true,
                windowsHide: true,
              })
              child.on('error', () => {}) // 失败静默,由 client 链接兜底
              child.unref()
              launched = true
              // M1(2026-12-10 测试报告):spawn 同步成功几乎必然,不 break 会把两个候选
              // (rundll32 与 explorer)都执行 = 授权页开两个标签。注释语义「任一成功即可」
              // 与实现不符,这里对齐:第一个成功即收工。
              break
            } catch { /* 尝试下一个方法 */ }
          }
          if (!launched) { sendJson(res, 500, { ok: false, error: '无法打开浏览器,请用下方链接手动打开' }); return }
          sendJson(res, 200, { ok: true })
          return
}

const oauthPoll = async (req, res, url) => {
          // 授权轮询成功即落本机账号凭据,与 begin/open 同属本机登录流程(审计 P0-2)。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
          const deviceCode = (url.searchParams.get('device_code') || '').trim()
          if (!deviceCode) { sendJson(res, 400, { ok: false, error: '缺少 device_code 参数' }); return }
          try {
            const r = await fetch(OFFICIAL_API_BASE + '/api/oauth/token', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
                device_code: deviceCode,
                client_id: OAUTH_CLIENT_ID,
              }),
              signal: AbortSignal.timeout(10000),
            })
            const j = await r.json().catch(() => ({}))
            if (!r.ok || !j.ok) {
              const code = j.code || ''
              if (code === 'authorization_pending' || code === 'slow_down') {
                sendJson(res, 200, { ok: false, pending: true, interval: Math.max(3, Number(j.interval) || 5), error: j.error || '等待授权' })
                return
              }
              sendJson(res, 200, { ok: false, pending: false, error: j.error || ('官方服务器 HTTP ' + r.status), code })
              return
            }
            // 成功:落身份与端口(与旧 /server/login 相同),由 client 触发 stop+start 重建隧道
            applyOfficialSession(j)
            sendJson(res, 200, {
              ok: true,
              email: j.email || '',
              uid: j.uid,
              remotePort: Number(j.remotePort) || null,
              panelUrl: j.panelUrl || null,
            })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

const serverLogout = async (req, res, url) => {
          // 宿主级写操作(审计 P0-2):清空官方 token 并把 link_secret 换随机值,
          // 等于断开本机公网入口,仅限本机面板操作。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
          // 写路径严格读:secrets 损坏时拒绝登出写回,避免清空凭据。
          let sec
          try {
            sec = readSecretsForWrite()
          } catch (e) {
            sendJson(res, 500, { ok: false, error: '凭据文件不可读,已拒绝写入:' + String((e && e.message) || e) })
            return
          }
          delete sec.server_uid
          delete sec.server_email
          delete sec.server_token
          delete sec.server_link_secret
          delete sec.server_panel_url
          delete sec.frp_remote_port
          // frp_token 是随官方会话下发的 frps 凭据,登出一并清空:否则凭据残留在 secrets
          // 文件里,/config 的 hasToken 也会继续显示「已配置」。frp_token_official 是它
          // 在模式切换时留的备份,同属派生缓存字段,一起清(重新登录会拿到新 token)。
          delete sec.frp_token
          delete sec.frp_token_official
          try {
            writeSecrets(sec)
          } catch (e) {
            sendJson(res, 500, {
              ok: false,
              error: '登出未能写入凭据文件(权限/磁盘/并发冲突),原登录态可能仍有效:'
                + String((e && e.message) || e),
            })
            return
          }
          // link_secret 换回本机随机值:闸机此后签发的 Cookie 不再匹配注册表,
          // 等于把自己从公网入口断开(账号还在服务器,重新登录即恢复)。
          // (M6:字段级写,只碰 link_secret/gate_kick_seq,不回写整快照)
          try {
            const cur = readStateForWrite()
            writeStateFields({
              link_secret: crypto.randomBytes(16).toString('hex'),
              gate_kick_seq: (cur.gate_kick_seq || 0) + 1,
            })
          } catch (e) {
            sendJson(res, 500, {
              ok: false,
              error: '账号凭据已清理,但状态文件写入失败,旧会话可能仍有效:'
                + String((e && e.message) || e),
            })
            return
          }
          sendJson(res, 200, { ok: true })
          return
}

const serverLogin = async (req, res, url) => {
          // 宿主级写操作(审计 P0-2):账号密码登录会改写本机账号绑定,仅限本机。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 账号密码登录(测试插件):POST {email,password} → 官方 /api/login → 落 secrets。
          // 「设备授权」流程仍然保留,两条路并存。
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
          try {
            let body = {}
            try { body = JSON.parse((await readRawBody(req)).toString('utf-8') || '{}') } catch { body = {} }
            const email = String(body.email || '').trim()
            const password = String(body.password || '')
            if (!email || !password) { sendJson(res, 400, { ok: false, error: '请输入邮箱和密码' }); return }
            const r = await fetch(OFFICIAL_API_BASE + '/api/login', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ login: email, password }),
              signal: AbortSignal.timeout(15000),
            })
            const j = await r.json().catch(() => ({}))
            if (j && j.need2FA) {
              sendJson(res, 401, { ok: false, need2FA: true, error: '该账号开了两步验证,请改用「设备授权」登录' })
              return
            }
            if (!(j && j.token)) {
              sendJson(res, r.ok ? 401 : r.status, { ok: false, error: (j && j.error) || '登录失败,请检查邮箱和密码' })
              return
            }
            const sec = readSecretsForWrite()
            sec.server_mode = 'official'
            sec.server_token = j.token
            sec.server_uid = j.uid || (j.user && j.user.uid) || sec.server_uid
            sec.server_email = j.email || email
            if (j.linkSecret) sec.server_link_secret = j.linkSecret
            if (j.frpToken) sec.frp_token = j.frpToken
            // 对齐 applyOfficialSession:写回本账号的端口/面板地址;新账号没有端口就
            // 清掉旧账号残留,避免旧端口串号(指到别人机器或已释放端口)
            sec.server_panel_url = j.panelUrl || ''
            if (Number(j.remotePort) > 0) sec.frp_remote_port = Number(j.remotePort)
            else delete sec.frp_remote_port
            // S1(2026-12-10 测试报告):密码登录此前不回写 state.link_secret ——
            // 「退出登录→密码重登」后 serverLogout 已把 state.link_secret 换成随机值,
            // 闸机用随机密钥签 bc-gate Cookie,与边缘注册表(按服务端 linkSecret 验签)
            // 永久失配 → 远端配对全 401;且租约复用让「重建隧道」不经过 claim,
            // 没有任何自愈路径。必须与设备授权流(applyOfficialSession)同口径落 state。
            if (j.linkSecret || Number(j.remotePort) > 0) {
              try {
                writeStateFields({
                  ...(j.linkSecret ? { link_secret: j.linkSecret } : {}),
                  ...(Number(j.remotePort) > 0 ? { remote_port: Number(j.remotePort) } : {}),
                })
              } catch (e) { /* state 写失败不阻断登录 */ }
            }
            // P7:对齐 config 切回官方模式——清掉自建覆盖字段,避免残留 ssh_host/frp_server_port
            delete sec.ssh_host
            delete sec.frp_server_port
            writeSecrets(sec)
            sendJson(res, 200, { ok: true, email: sec.server_email, uid: sec.server_uid })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '登录请求失败:' + String((e && e.message) || e) })
          }
          return
}

const serverMe = async (req, res, url) => {
          // 用存下的 token 问服务器「我是谁/还在不在」,面板用来显示登录态
          const sec = readSecrets()
          if (!sec.server_token) { sendJson(res, 200, { ok: false, loggedIn: false }); return }
          try {
            const r = await fetch(OFFICIAL_API_BASE + '/api/me', {
              headers: { authorization: 'Bearer ' + sec.server_token },
              signal: AbortSignal.timeout(8000),
            })
            const j = await r.json().catch(() => ({}))
            if (!r.ok || !j.ok) {
              sendJson(res, 200, { ok: true, loggedIn: false, stale: true })
              return
            }
            sendJson(res, 200, { ok: true, loggedIn: true, email: j.email, uid: j.uid, remotePort: j.remotePort, panelUrl: j.panelUrl, status: j.status })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

const serverMessages = async (req, res, url) => {
          // 面板顶栏「通知中心」数据源(铃铛)。已登录官方账号 → 带 Bearer 拉定向+全员消息
          // (与服务端 /api/messages 同一份数据,未读数跨端同步);未登录/token 过期 → 退回
          // /api/messages/public 只拉全员公告(公告免登录可见)。服务器异常时不硬报错,
          // 也退回公开公告并带 error 提示,通知是弱需求,不让铃铛连累面板。
          const sec = readSecrets()
          if (sec.server_token) {
            try {
              // 分端确认(2026-12-22):带 client=plugin → 服务端只按「插件端」的 ack 算 acked
              // (插件已读归插件已读,手机 App 已读归手机 App,互不顶替)
              const r = await fetch(OFFICIAL_API_BASE + '/api/messages?client=plugin', {
                headers: { authorization: 'Bearer ' + sec.server_token },
                signal: AbortSignal.timeout(8000),
              })
              if (r.status === 401) {
                // token 过期:当未登录处理,退回公开公告(面板账号态由 /server/me 自己负责)
              } else {
                const j = await r.json().catch(() => ({}))
                if (r.ok && j.ok) {
                  sendJson(res, 200, { ok: true, loggedIn: true, messages: Array.isArray(j.messages) ? j.messages : [], unread: Number(j.unread) || 0 })
                  return
                }
                sendJson(res, 200, { ok: false, error: (j && j.error) || ('HTTP ' + r.status) })
                return
              }
            } catch (e) {
              sendJson(res, 200, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
              return
            }
          }
          try {
            const r = await fetch(OFFICIAL_API_BASE + '/api/messages/public', { signal: AbortSignal.timeout(8000) })
            const j = await r.json().catch(() => ({}))
            sendJson(res, 200, { ok: true, loggedIn: false, messages: Array.isArray(j.messages) ? j.messages : [] })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

const serverMessagesRead = async (req, res, url) => {
          // 打开通知列表后「全部已读」:代理服务端 POST /api/messages/read(服务器端已读,
          // 与官网个人中心/App 消息中心跨端同步)。未登录无此语义,直接返回。
          const sec = readSecrets()
          if (!sec.server_token) { sendJson(res, 200, { ok: true, unread: 0 }); return }
          try {
            const r = await fetch(OFFICIAL_API_BASE + '/api/messages/read', {
              method: 'POST',
              headers: { authorization: 'Bearer ' + sec.server_token },
              signal: AbortSignal.timeout(8000),
            })
            const j = await r.json().catch(() => ({}))
            if (!r.ok || !j.ok) { sendJson(res, 200, { ok: false, error: (j && j.error) || ('HTTP ' + r.status) }); return }
            sendJson(res, 200, { ok: true, unread: Number(j.unread) || 0 })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

const serverMessageReadOne = async (req, res, url) => {
          // 逐条已读（2026-12-24）：代理官方 POST /api/messages/:id/read。
          // DSH 会抽干 POST body，id 只走 ?id= 并严格白名单。
          if ((req.method || 'GET') !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
          const id = String(url.searchParams.get('id') || '').trim()
          if (!/^[A-Za-z0-9]+$/.test(id)) { sendJson(res, 400, { ok: false, error: '消息 ID 不合法' }); return }
          const sec = readSecrets()
          if (!sec.server_token) { sendJson(res, 200, { ok: false, loggedIn: false, error: '未登录' }); return }
          try {
            const r = await fetch(OFFICIAL_API_BASE + '/api/messages/' + encodeURIComponent(id) + '/read', {
              method: 'POST',
              headers: { authorization: 'Bearer ' + sec.server_token },
              signal: AbortSignal.timeout(8000),
            })
            const j = await r.json().catch(() => ({}))
            if (!r.ok || !j.ok) { sendJson(res, 200, { ok: false, error: (j && j.error) || ('HTTP ' + r.status) }); return }
            sendJson(res, 200, { ok: true, id: j.id || id, unread: Number(j.unread) || 0 })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

const serverMessagesAck = async (req, res, url) => {
          // 弹窗公告显式确认(2026-12-21,弹窗公告批次二):代理服务端 POST /api/messages/:id/ack。
          // ack 是「点了我已读」的回执,与 /messages/read(打开列表即已读)两套口径。
          // 路由口径=query params(kb/05:DSH 会抽干 POST body),id 走 ?id=;白名单
          // [A-Za-z0-9]+ 防路径注入。未登录无 ack 语义(client 端未登录只弹 normal 档)。
          if ((req.method || 'GET') !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
          const id = String(url.searchParams.get('id') || '').trim()
          if (!/^[A-Za-z0-9]+$/.test(id)) { sendJson(res, 400, { ok: false, error: '消息 ID 不合法' }); return }
          const sec = readSecrets()
          if (!sec.server_token) { sendJson(res, 200, { ok: false, loggedIn: false }); return }
          try {
            // 分端确认(2026-12-22):client=plugin → 只记「插件端」的确认,不影响 App/官网
            const r = await fetch(OFFICIAL_API_BASE + '/api/messages/' + id + '/ack?client=plugin', {
              method: 'POST',
              headers: { authorization: 'Bearer ' + sec.server_token },
              signal: AbortSignal.timeout(8000),
            })
            const j = await r.json().catch(() => ({}))
            if (!r.ok || !j.ok) { sendJson(res, 200, { ok: false, error: (j && j.error) || ('HTTP ' + r.status) }); return }
            sendJson(res, 200, { ok: true, id: j.id || id, acked: true })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

const serverTickets = async (req, res, url) => {
          // 插件「我的工单」只读列表（2026-12-24）：用本机已登录的 server_token 代理官方
          // GET /api/tickets。只转发允许的筛选/页码；不接收 ticket id、不做任何写操作。
          const sec = readSecrets()
          if (!sec.server_token) { sendJson(res, 200, { ok: false, loggedIn: false, error: '请先登录账号' }); return }
          const q = url.searchParams
          const page = Math.max(1, parseInt(q.get('page') || '1', 10) || 1)
          const status = String(q.get('status') || '').trim()
          const u = new URL(OFFICIAL_API_BASE + '/api/tickets')
          u.searchParams.set('page', String(page))
          u.searchParams.set('pageSize', '20')
          if (['pending', 'processing', 'replied', 'completed', 'closed'].includes(status)) u.searchParams.set('status', status)
          try {
            const r = await fetch(u, {
              headers: { authorization: 'Bearer ' + sec.server_token },
              signal: AbortSignal.timeout(8000),
            })
            const j = await r.json().catch(() => ({}))
            if (r.status === 401) { sendJson(res, 200, { ok: false, loggedIn: false, error: '登录已过期，请重新登录账号' }); return }
            if (!r.ok || !j.ok) { sendJson(res, 200, { ok: false, error: (j && j.error) || ('HTTP ' + r.status) }); return }
            sendJson(res, 200, {
              ok: true, loggedIn: true,
              tickets: Array.isArray(j.tickets) ? j.tickets : [],
              total: Number(j.total) || 0, page: Number(j.page) || page,
              pageSize: Number(j.pageSize) || 20, hasMore: j.hasMore === true,
              unread: Number(j.unread) || 0,
            })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

const serverTicketDetail = async (req, res, url) => {
          // 单张工单详情/时间线（只读）。id 白名单，避免把任意路径拼到官方 API。
          const sec = readSecrets()
          if (!sec.server_token) { sendJson(res, 200, { ok: false, loggedIn: false, error: '请先登录账号' }); return }
          const id = String(url.searchParams.get('id') || '').trim()
          if (!/^T-\d{8}-[a-f0-9]{6}$/i.test(id)) { sendJson(res, 400, { ok: false, error: '工单 ID 不合法' }); return }
          try {
            const r = await fetch(OFFICIAL_API_BASE + '/api/tickets/' + encodeURIComponent(id), {
              headers: { authorization: 'Bearer ' + sec.server_token },
              signal: AbortSignal.timeout(8000),
            })
            const j = await r.json().catch(() => ({}))
            if (r.status === 401) { sendJson(res, 200, { ok: false, loggedIn: false, error: '登录已过期，请重新登录账号' }); return }
            if (!r.ok || !j.ok) { sendJson(res, 200, { ok: false, error: (j && j.error) || '工单不存在' }); return }
            sendJson(res, 200, { ok: true, ticket: j.ticket || null })
          } catch (e) {
            sendJson(res, 502, { ok: false, error: '无法连接官方服务器:' + String((e && e.message) || e) })
          }
          return
}

export const ROUTES = {
  '/browserctl/api/server/oauth/begin': oauthBegin,
  '/browserctl/api/server/oauth/open': oauthOpen,
  '/browserctl/api/server/oauth/poll': oauthPoll,
  '/browserctl/api/server/logout': serverLogout,
  '/browserctl/api/server/login': serverLogin,
  '/browserctl/api/server/me': serverMe,
  '/browserctl/api/server/messages': serverMessages,
  '/browserctl/api/server/messages/read': serverMessagesRead,
  '/browserctl/api/server/messages/read-one': serverMessageReadOne,
  '/browserctl/api/server/messages/ack': serverMessagesAck,
  '/browserctl/api/server/tickets': serverTickets,
  '/browserctl/api/server/ticket': serverTicketDetail,
}
