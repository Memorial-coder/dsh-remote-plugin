/**
 * host/routes/security.js — 安全路由(批次②b 自 src/index.js apply() 的 if 链
 * 逐字节纯搬运):blacklist-add/remove / session-days / sig / sig-toggle / sig-health /
 * gate-restart / revoke-all(多为本机闸机端点的管理令牌代持转发)。
 */
import { adminHeaders, LOCAL_ONLY_DENY } from '../const.js'
import { readBlacklist, writeBlacklist } from '../state-io.js'
import { gatePort } from '../tunnel.js'
import { isLocalCall, sendJson } from '../auth.js'

const blacklistRemove = async (req, res, url) => {
          const ip = (url.searchParams.get('ip') || '').trim()
          const dev = (url.searchParams.get('dev') || '').trim()
          // P3-1(2026-12-20 审计):blacklistAdd 支持 dev-only 设备行,而 remove 只认 ip,
          // 这类行从 UI 永远解不掉(传空 ip 恒 400)。ip / dev 至少给一个。
          if (!ip && !dev) { sendJson(res, 400, { ok: false, error: '缺少 ip 或 dev 参数' }); return }
          const rows = readBlacklist()
          // 匹配语义与 blacklistAdd 对齐:带 ip 时按 ip 精确匹配(与 dev 无关);
          // 仅 dev 时只删「dev-only 行」(ip 为空),绝不误删同时带 ip 的设备行。
          const next = ip
            ? rows.filter(r => r.ip !== ip)
            : rows.filter(r => !(!(r.ip || '').trim() && (r.dev || '').trim() === dev))
          try { writeBlacklist(next) } catch (e) { sendJson(res, 500, { ok: false, error: String(e) }); return }
          sendJson(res, 200, { ok: true, blacklist: next })
          return
}

const blacklistAdd = async (req, res, url) => {
          const ip = (url.searchParams.get('ip') || '').trim()
          const dev = (url.searchParams.get('dev') || '').trim()
          if (!ip && !dev) { sendJson(res, 400, { ok: false, error: '缺少 ip 或 dev 参数' }); return }
          // P3(2026-12-10 测试报告):IP 形校验与 client addBan 同口径(纯 IPv4、每段≤255),
          // 任意串不再入库污染黑名单;dev-only 条目(ip 空)不受影响。
          if (ip) {
            const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
            if (!m || m.slice(1).some(x => Number(x) > 255)) {
              sendJson(res, 400, { ok: false, error: 'IP 格式不正确(仅支持 IPv4)' })
              return
            }
          }
          const rows = readBlacklist()
          // 2026-12-04:dev-only(ip 空)时按 dev 匹配已有条目——旧行为 find(r=>r.ip===ip)
          // 会命中任意一条历史 dev-only 行,导致改名/改因落错对象。
          const existing = ip
            ? rows.find(r => r.ip === ip)
            : rows.find(r => !(r.ip || '').trim() && (r.dev || '').trim() === dev)
          if (existing) {
            const n = (url.searchParams.get('name') || '').trim()
            const rs = (url.searchParams.get('reason') || '').trim()
            if (n) existing.name = n
            if (rs) existing.reason = rs
          } else {
            rows.push({
              ip,
              dev,
              name: (url.searchParams.get('name') || '未知').trim(),
              reason: (url.searchParams.get('reason') || '管理员封禁').trim(),
              since: Date.now() / 1000,
            })
          }
          try { writeBlacklist(rows) } catch (e) { sendJson(res, 500, { ok: false, error: String(e) }); return }
          sendJson(res, 200, { ok: true, blacklist: readBlacklist() })
          return
}

        // ---- 会话有效期(批次1-C2)+ 主机遥测(批次1-A5):代理本机闸机端点 ----
        // GET 读当前值(闸机放行会话或管理令牌;host 服务端调用带管理令牌),
        // POST 改(闸机侧仅本机管理员,?days=N,1-365)。
const sessionDays = async (req, res, url) => {
          const isPost = req.method === 'POST'
          // M4(2026-12-10 测试报告):改会话有效期属安全姿态变更,仅限本机;
          // GET 读值放行(远程面板要展示当前天数)。
          if (isPost && !isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          try {
            const target = 'http://127.0.0.1:' + gatePort()
              + '/browserctl-gate/session-days'
              + (isPost ? '?days=' + encodeURIComponent(url.searchParams.get('days') || '') : '')
            const r = await fetch(target, {
              method: isPost ? 'POST' : 'GET',
              headers: adminHeaders(),
              signal: AbortSignal.timeout(6000),
            })
            const j = await r.json().catch(() => ({}))
            sendJson(res, r.status, j && j.ok ? j : { ok: false, error: (j && j.error) || ('闸机返回 ' + r.status) })
          } catch (e) {
            sendJson(res, 503, { ok: false, error: '闸机未运行或不可达: ' + String(e) })
          }
          return
}

const sig = async (req, res, url) => {
          // L1 设备签名状态(批次4 ②):转发闸机 sig-toggle GET。
          // 返回 { enforce, devices, devices_with_key, devices_with_pubkey } 供面板卡片展示。
          // 鉴权已由分发入口统一做(apiAuthorized),这里只管转发。
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/sig-toggle', {
              method: 'GET',
              headers: adminHeaders(),
              signal: AbortSignal.timeout(4000),
            })
            const j = await r.json()
            sendJson(res, j && j.ok ? 200 : 503, j)
          } catch (e) {
            sendJson(res, 503, { ok: false, error: '闸机未运行' })
          }
          return
}

const computerName = async (req, res, url) => {
          // 电脑名(2026-12-18):读/改闸机 settings.computer_name;出码 URL 的
          // name 参数与 /sysinfo 的 name 字段都以它为最高优先(缺省=主机名)。
          // POST 属宿主机配置变更,仅限本机(与 session-days 同口径);
          // GET 放行(远程面板要展示当前名)。空 name=恢复默认主机名。
          const isPost = req.method === 'POST'
          if (isPost && !isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          try {
            const nm = encodeURIComponent(url.searchParams.get('name') || '')
            const target = 'http://127.0.0.1:' + gatePort()
              + '/browserctl-gate/computer-name'
              + (isPost ? '?name=' + nm : '')
            const r = await fetch(target, {
              method: isPost ? 'POST' : 'GET',
              headers: adminHeaders(),
              signal: AbortSignal.timeout(6000),
            })
            const j = await r.json().catch(() => ({}))
            sendJson(res, r.status, j && j.ok ? j : { ok: false, error: (j && j.error) || ('闸机返回 ' + r.status) })
          } catch (e) {
            sendJson(res, 503, { ok: false, error: '闸机未运行或不可达: ' + String(e) })
          }
          return
}

const sigToggle = async (req, res, url) => {
          // M4(2026-12-10 测试报告):切 L1 强制开关属安全姿态变更,仅限本机
          // (远程面板的签名卡读值/状态灯照常可用)。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // L1 强制开关切换:闸机侧仅本机管理员可 POST,这里代持令牌转发。
          // 面板先核对「宽容期事件归零」再点;闸机对错签名恒拒,误开也不放大权限。
          // DSH webServer 排空请求体:enforce 走查询串(?enforce=1/0),与 totp-toggle 同口径;
          // 鉴权/CSRF 已在分发入口集中处理(apiAuthorized + CSRF_PROTECTED),无需重复。
          // 2026-11-25:透传 ?force=1(就绪度 409 后面板「仍要开启」的显式出口),
          // 并把闸机状态码原样回传——此前一律改写成 502,前端分不清「未就绪(409
          // 带 readiness)」和「闸机坏了」,强制通道无从谈起。
          const enforce = (url.searchParams.get('enforce') || '').trim() === '1' ? '1' : '0'
          const force = (url.searchParams.get('force') || '').trim() === '1' ? '&force=1' : ''
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/sig-toggle?enforce=' + enforce + force, {
              method: 'POST',
              headers: adminHeaders(),
              signal: AbortSignal.timeout(4000),
            })
            const j = await r.json()
            sendJson(res, r.status, j)
          } catch (e) {
            sendJson(res, 503, { ok: false, error: '闸机未运行' })
          }
          return
}

const sigHealth = async (req, res, url) => {
          // 面板状态灯(防呆):一次拿到「开关是否真生效 / 已授权设备数 / 在线会话数」。
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/healthz', {
              method: 'GET', headers: adminHeaders(), signal: AbortSignal.timeout(4000),
            })
            const j = await r.json()
            sendJson(res, j && j.ok ? 200 : 503, j)
          } catch (e) {
            sendJson(res, 503, { ok: false, error: '闸机未运行' })
          }
          return
}

const gateRestart = async (req, res, url) => {
          // M4(2026-12-10 测试报告):重启闸机=对宿主机进程的运维操作,仅限本机,
          // 防持有效会话的远程设备反复触发(可用性破坏面)。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 一键重启闸机:响应后闸机自退,看门狗 ~5s 内用新代码拉起。
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/gate-restart', {
              method: 'POST', headers: adminHeaders(), signal: AbortSignal.timeout(4000),
            })
            const j = await r.json().catch(() => ({}))
            // P2-2(2026-12-20 审计):只有闸机明确应答「restarting:true」才算确认退出;
            // HTTP 非 2xx / ok 缺失 / restarting 缺失都按失败回 502,绝不假报成功。
            const confirmed = r.ok && j && j.ok === true && j.restarting === true
            if (confirmed) {
              sendJson(res, 200, j)
            } else {
              sendJson(res, 502, {
                ok: false,
                error: (j && j.error) || ('闸机未确认重启(HTTP ' + r.status + ')'),
                gateStatus: r.status,
              })
            }
          } catch (e) {
            // fetch 连接失败通常=闸机根本没在运行,不是「已退出、正在重启」——
            // 旧实现这里回 200 ok:true 是明确的假成功(P2-2)。
            sendJson(res, 503, {
              ok: false,
              error: '闸机未运行或不可达,无法重启: ' + String((e && e.message) || e),
            })
          }
          return
}

const revokeAll = async (req, res, url) => {
          // M4(2026-12-10 测试报告):清除全部授权是毁灭性管理操作,仅限本机
          // (远程已配对面板不能代触发,与 webpair「不能代点同意」同一原则)。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 一键清除所有授权:撤销全部会话 + 全部设备签名密钥 + 作废未用配对码。
          // 危险操作,闸机侧只认本机管理员令牌;面板侧要求二次确认 + 输入框验证。
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/revoke-all', {
              method: 'POST', headers: adminHeaders(), signal: AbortSignal.timeout(15000),
            })
            const j = await r.json()
            sendJson(res, j && j.ok ? 200 : 502, j)
          } catch (e) {
            sendJson(res, 503, { ok: false, error: '闸机未运行' })
          }
          return
}

export const ROUTES = {
  '/browserctl/api/blacklist-remove': blacklistRemove,
  '/browserctl/api/blacklist-add': blacklistAdd,
  '/browserctl/api/session-days': sessionDays,
  '/browserctl/api/computer-name': computerName,
  '/browserctl/api/sig': sig,
  '/browserctl/api/sig-toggle': sigToggle,
  '/browserctl/api/sig-health': sigHealth,
  '/browserctl/api/gate-restart': gateRestart,
  '/browserctl/api/revoke-all': revokeAll,
}
