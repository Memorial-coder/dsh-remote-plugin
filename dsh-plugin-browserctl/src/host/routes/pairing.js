/**
 * host/routes/pairing.js — 配对/2FA 路由(批次②b 自 src/index.js apply() 的 if 链
 * 逐字节纯搬运):pair / pair-status / pair-long / totp / totp-toggle / totp-kick。
 */
import { adminHeaders, LOCAL_ONLY_DENY } from '../const.js'
import { readState, readStateForWrite, writeStateFields } from '../state-io.js'
import { gatePort, tunnelGuard } from '../tunnel.js'
import { isLocalCall, qrSvg, sendJson } from '../auth.js'
import {
  effectivePanelUrl,
  readDevices,
  readEvents,
  readSessions,
  toUidUrl,
  totpRecoveryRemaining,
  totpUri,
  totpWrite,
} from '../gate-readers.js'

const pair = async (req, res, url) => {
          // 配对码(默认 60s 一次性;?uses=N 可设该码可被扫码次数)。
          // 向闸机 loopback 端点申请 grant;闸机不可用或为老版本时返回明确错误,
          // client 半自动回退到长期链接密钥(/api/qr)。
          // 门禁:隧道未连通时不发配对码(闸机自身也会 503,这里先拦一层给出统一文案)。
          if (!(await tunnelGuard(res))) return
          try {
            const uses = Math.max(1, Math.min(50, parseInt(url.searchParams.get('uses') || '1', 10) || 1))
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/pair?uses=' + uses, {
              method: 'POST',
              headers: adminHeaders(),
              signal: AbortSignal.timeout(4000),
            })
            const j = await r.json()
            if (!j.ok) {
              // 闸机自己判定的隧道状态(2026-12-02)必须透传:前端靠 tunnel.pending
              // 区分「自愈中,自动重试」与「没人会修,把错误和重建按钮摆出来」。
              // 只回 error 会让 useQr 判 retryable=false 把红字钉死。
              sendJson(res, 502, { error: j.error || '闸机拒绝创建配对', tunnel: j.tunnel })
              return
            }
            const uidUrl = toUidUrl(j.url)
            const svg = await qrSvg(uidUrl)
            sendJson(res, 200, {
              url: uidUrl, svg, ttl: j.ttl || 60, panel: effectivePanelUrl(), once: true,
              grant: j.grant || '', uses: j.uses || uses, remaining: j.remaining || uses,
              kind: j.kind || 'pair',
              // 闸机实例(2026-11-29 防呆):remote_port,面板卡片据此提示「码属于本机
              // 实例」,与 App 报错里的实例对照;老闸机无此字段时为 0。
              inst: j.inst || 0,
            })
          } catch (e) {
            // 与 /api/pair-long 同口径(2026-11-29):同一失败必须说同一句话,
            // 否则临时码/长期码两段看起来像两套判定
            sendJson(res, 503, { error: '无法连接浏览器控制闸机:' + String((e && e.message) || e) + ' (先点"开始控制"启动隧道)' })
          }
          return
}

const pairStatus = async (req, res, url) => {
          // 轮询配对码状态:本地面板据此检测"有人扫码"并自动换码。
          const grant = (url.searchParams.get('g') || '').trim()
          if (!grant) { sendJson(res, 400, { ok: false, error: '缺少 g 参数' }); return }
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/pair/status?g=' + encodeURIComponent(grant), {
              headers: adminHeaders(),
              signal: AbortSignal.timeout(4000),
            })
            const j = await r.json()
            sendJson(res, 200, j)
          } catch (e) {
            sendJson(res, 503, { ok: false, error: '闸机未运行' })
          }
          return
}

const pairLong = async (req, res, url) => {
          // 手机 App 长期配对:向本机闸机申请 7 天有效的长期 grant(ttl=long),
          // 二维码指向 /browserctl-gate/pair/claim?g=<grant>。
          // 手机 App 扫码后 WebView 打开该链接 → 闸机签发 30 天 bc-gate cookie → 302 进面板,
          // 之后打开 App 免扫码直连。与 60s 一次性配对互补,同样复用闸机认证/踢下线机制。
          if (!(await tunnelGuard(res))) return
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/pair?ttl=long', {
              method: 'POST',
              headers: adminHeaders(),
              signal: AbortSignal.timeout(6000),
            })
            const j = await r.json().catch(() => ({}))
            if (!r.ok || !j.ok) {
              sendJson(res, r.ok ? 502 : 503, { error: (j && j.error) || ('闸机 HTTP ' + r.status), tunnel: j && j.tunnel })
              return
            }
            // 与 /api/pair、/api/qr、/api/link 一致:转成 uid 稳定形态(/dsh-remote/p/<uid>/...)。
            // official 模式下端口每次重启都变,App 长期配对必须存 uid 形态才能换端口后仍连回。
            const uidUrl = toUidUrl(j.url)
            let svg = ''
            try { svg = await qrSvg(uidUrl) } catch (e) { svg = '' }
            sendJson(res, 200, { ok: true, url: uidUrl, svg, long: true, ttl: j.ttl || 0, panel: effectivePanelUrl(), kind: j.kind || 'long_pair', grant: j.grant || '', uses: j.uses || 1, remaining: j.remaining || 1, inst: j.inst || 0 })
          } catch (e) {
            sendJson(res, 503, { error: '无法连接浏览器控制闸机:' + String((e && e.message) || e) + ' (先点"开始控制"启动隧道)' })
          }
          return
}

// 会话字段白名单:/api/totp 只需要展示用字段。未知字段(将来若往会话里加票据/
// 密钥类数据)不随响应外泄;远程分支同样走这份投影。
const SESSION_DISPLAY_FIELDS = ['dev', 'devid', 'name', 'kind', 'ip', 'ua', 'ts', 'since', 'loc']

function projectSessions(rows) {
  if (!Array.isArray(rows)) return []
  return rows.map((row) => {
    const out = {}
    for (const field of SESSION_DISPLAY_FIELDS) {
      if (row && row[field] !== undefined) out[field] = row[field]
    }
    return out
  })
}

const totp = async (req, res, url) => {
          // 审计 P1-5(2026-12-20):TOTP 种子 / otpauth URI / 二维码 = 可复制到
          // 任意验证器永久生成动态码,只允许本机面板查看(本机 2FA 卡的绑定/重置
          // /二维码展示能力保持不变)。远程已配对会话只拿开关状态与脱敏展示数据。
          const local = isLocalCall(req)
          // 这是只读接口:不能用写路径的严格读把设备页/2FA 卡一起拖死。写入
          // (`totpWrite`)内部仍走 readStateForWrite 并 fail-closed。
          const st = readState()
          const enabled = !!st.totp_enabled
          const recoveryRemaining = enabled ? totpRecoveryRemaining(st.totp_recovery) : 0
          const sessions = projectSessions(readSessions())
          const devices = readDevices() // readDevices 已做展示字段投影,不含 dev_key
          if (!local) {
            sendJson(res, 200, { enabled, local: false, sessions, devices,
              recoveryRemaining, recoveryTotal: 8 })
            return
          }
          const secret = st.totp_secret || null
          const base = { enabled, local: true, secret, sessions, devices, events: readEvents(),
            recoveryRemaining, recoveryTotal: 8 }
          if (enabled && secret) {
            base.uri = totpUri(secret)
            try {
              base.svg = await qrSvg(base.uri)
            } catch {}
          } else if (secret) {
            base.uri = totpUri(secret)
          }
          sendJson(res, 200, base)
          return
}

const totpToggle = async (req, res, url) => {
          // M4(2026-12-10 测试报告):开/关/重置 2FA 属安全姿态变更,仅限本机
          // (远程面板的 2FA 状态展示与设备列表照常可用)。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // DSH webServer 排空请求体:参数走查询串
          const enabled = (url.searchParams.get('enabled') || '').trim()
          const reset = (url.searchParams.get('reset') || '').trim()
          const result = totpWrite(enabled === '1', reset === '1')
          if (result.ok && result.enabled && result.secret) {
            result.uri = totpUri(result.secret)
            try { result.svg = await qrSvg(result.uri) } catch {}
          }
          sendJson(res, 200, result)
          return
}

const totpKick = async (req, res, url) => {
          // 注意:DSH webServer 会在分发前排空请求体,body 读不到。
          // 因此参数一律走查询串(?dev=...),无 dev 即全部踢下线。
          const dev = (url.searchParams.get('dev') || '').trim()
          // 优先同步直调本机闸机:kick 端点会立即弹会话 + 写 sessions.json +
          // 记已踢名单,响应返回时文件已更新,面板刷新就不会看到"踢完又跳回来"。
          // (旧路径只写 state 队列,要等闸机 ≤2s 巡检消费,1.2s 后的列表刷新
          // 会读到旧文件 → 设备"跳回来"。只给真正本机的请求带管理令牌,
          // 判据与 /browserctl-gate 反代一致。)
          const isLocalCall = !req.headers['x-real-ip'] && !req.headers['x-forwarded-for']
          if (isLocalCall) {
            try {
              const target = dev
                ? 'http://127.0.0.1:' + gatePort() + '/browserctl-gate/kick?dev=' + encodeURIComponent(dev)
                : 'http://127.0.0.1:' + gatePort() + '/browserctl-gate/kick-all'
              const r = await fetch(target, {
                method: 'POST',
                headers: adminHeaders(),
                signal: AbortSignal.timeout(6000),
              })
              const j = await r.json().catch(() => ({}))
              if (r.ok && j && j.ok) {
                sendJson(res, 200, { ok: true })
                return
              }
              // 闸机明确拒绝(401/400 等)时不要落回队列重试,直接透传
              if (r.status === 400 || r.status === 401 || r.status === 403) {
                sendJson(res, r.status, { ok: false, error: (j && j.error) || ('闸机拒绝 ' + r.status) })
                return
              }
            } catch {}
          }
          // 闸机未运行/不可达(非本机调用):退回老路径——写进 state 由闸机巡检消费
          // (M6:字段级写,只碰 kick 队列相关键,不回写整快照)
          let st
          try {
            st = readStateForWrite()
          } catch (e) {
            sendJson(res, 500, { ok: false, error: '状态文件不可读,已拒绝写入:' + String((e && e.message) || e) })
            return
          }
          const kickPatch = dev
            ? { gate_kick_devs: [...(st.gate_kick_devs || []), dev] }
            : { gate_kick_seq: (st.gate_kick_seq || 0) + 1 }
          try {
            writeStateFields(kickPatch)
          } catch (e) {
            sendJson(res, 500, { ok: false, error: String(e) })
            return
          }
          sendJson(res, 200, { ok: true })
          return
}

export const ROUTES = {
  '/browserctl/api/pair': pair,
  '/browserctl/api/pair-status': pairStatus,
  '/browserctl/api/pair-long': pairLong,
  '/browserctl/api/totp': totp,
  '/browserctl/api/totp-toggle': totpToggle,
  '/browserctl/api/totp-kick': totpKick,
}
