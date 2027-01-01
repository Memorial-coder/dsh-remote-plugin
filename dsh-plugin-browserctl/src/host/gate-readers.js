/**
 * host/gate-readers.js — 闸机数据文件读取 + TOTP + 面板链接(批次②a 自 src/index.js
 * L588-672/774-851/1008-1084 纯搬运):readSessions/readEvents/readDevices/totpWrite/
 * totpUri/base32Encode/applyOfficialSession/面板 url 系(uidPanelBase/effectivePanelUrl/
 * toUidUrl)/secretLink + 工单诊断日志读取(TICKET_DIAG_LOG_SPECS/tailLogText/diagRedact/exportDir)。
 */
import crypto from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DEVICES_PATH,
  EVENTS_PATH,
  FWD_LOG,
  FRPC_LOG,
  SESSIONS_PATH,
  START_LOG,
  WATCH_LOG,
} from './const.js'
import { readSecrets, readSecretsForWrite, readState, readStateForWrite, writeSecrets, writeStateFields } from './state-io.js'
import { decodeLogBuffer } from './tunnel.js'

// 官方登录/设备授权成功 → 落 per-user 密钥与分配端口(secrets/state)。
// 闸机每次请求都现读 state,热切换立即生效;frp_remote_port 由 client 触发
// stop+start 重建隧道后生效。绝不把 token 明文返回给前端。
function applyOfficialSession(j) {
  if (!j.uid || !(j.access_token || j.token)) throw new Error('账号信息不完整，请重新登录。')
  // 写路径必须用严格读:secrets 损坏/不可读时不能拿空对象重建账号文件。
  const sec = readSecretsForWrite()
  if (sec.server_mode === 'selfhost') {
    if (sec.frp_token_official) sec.frp_token = sec.frp_token_official
    else delete sec.frp_token
  }
  sec.server_mode = 'official'
  sec.server_uid = j.uid
  sec.server_email = j.email || ''
  sec.server_token = j.access_token || j.token
  sec.server_link_secret = j.linkSecret || ''
  sec.server_panel_url = j.panelUrl || ''
  if (Number(j.remotePort) > 0) sec.frp_remote_port = Number(j.remotePort)
  else delete sec.frp_remote_port
  // 官方 frps token 由服务器下发(不进插件源码);服务器没配则保留现值
  if (j.frpToken) sec.frp_token = j.frpToken
  // P7(2026-12-10 测试报告):对齐 config 切回官方模式——清掉自建覆盖字段,
  // 避免残留 ssh_host/frp_server_port 影响后续面板链接与自建隧道判定。
  delete sec.ssh_host
  delete sec.frp_server_host
  delete sec.frp_server_port
  writeSecrets(sec)
  try {
    // M6:字段级写(登录/授权只涉及 link_secret/remote_port)
    const patch = {}
    if (j.linkSecret) patch.link_secret = j.linkSecret
    if (Number(j.remotePort) > 0) patch.remote_port = Number(j.remotePort)
    if (Object.keys(patch).length) writeStateFields(patch)
  } catch (e) {
    // state 写失败(ACL/占用)不算失败,下次重启闸机后 secrets 仍会生效
  }
}

// 面板链接自适应:自建模式 = https://<host>/p/<remotePort>/;
// 官方多用户(已登录)= uid 稳定链接 /dsh-remote/p/<uid>/(端口变化也不失效,
// 服务端按 uid 解析当前端口;App 长期配对存这个,重启换端口后仍能连回自己机器);
// 都没有 = null(绝不回退写死端口,防止未登录用户指向别人的机器)。
function uidPanelBase() {
  try {
    const sec = readSecrets()
    if (sec && sec.server_mode === 'official' && sec.server_uid) {
      return 'https://remote.ymzcc.com/dsh-remote/p/' + sec.server_uid + '/'
    }
  } catch {}
  return null
}

function effectivePanelUrl() {
  try {
    const sec = readSecrets()
    if (sec && sec.server_mode === 'selfhost' && sec.ssh_host) {
      const host = String(sec.ssh_host).replace(/^https?:\/\//, '').replace(/\/+$/, '')
      const rp = Number(sec.frp_remote_port)
      if (host && rp > 0) return 'https://' + host + '/p/' + rp + '/'
    }
    if (sec && sec.server_mode === 'official' && sec.server_uid) {
      const uidBase = uidPanelBase()
      if (uidBase) return uidBase
      if (sec.server_panel_url) return String(sec.server_panel_url)
      const rp = Number(sec.frp_remote_port)
      if (rp > 0) return 'https://remote.ymzcc.com/p/' + rp + '/'
    }
  } catch {}
  return null
}

// 把闸机生成的端口形态链接重写成 uid 稳定形态。App 扫码/配对拿到的一律是
// uid 链接 —— 端口每次重启都变,uid 永不变。
function toUidUrl(url) {
  const base = uidPanelBase()
  if (!base || !url) return url
  const s = String(url)
  // 形态一:配对 claim / 面板链接 https://host/p/<port>/<rest> → /dsh-remote/p/<uid>/<rest>
  if (/^https:\/\/remote\.ymzcc\.com\/p\/\d{4,5}\//.test(s)) {
    return s.replace(/^https:\/\/remote\.ymzcc\.com\/p\/\d{4,5}\//, base)
  }
  // 形态二:引导链接 https://host/dsh-auth.html?p=<port>&k=<token>
  // p= 只给边缘 nginx Lua 路由用;uid 代理取代它 → 直连闸机 bootstrap,只要 k=
  try {
    const u = new URL(s)
    if (u.hostname === 'remote.ymzcc.com' && u.pathname === '/dsh-auth.html') {
      const k = u.searchParams.get('k')
      if (k) return base + 'browserctl-gate/bootstrap?k=' + encodeURIComponent(k)
    }
  } catch {}
  return s
}

function secretLink() {
  // 安全:不再把永久 link_secret 下发给前端。引导链接统一走闸机 /browserctl-gate/link
  // (HMAC + 24h 过期),一次性配对走 /browserctl-gate/pair。
  return null
}

// ---- 工单诊断日志:本机日志尾部 + 脱敏 -------------------------------------
// 与服务端 src/ticketdiag.js 同一套思路(顺序很重要:JWT/Bearer 必须在通用 KV 规则之前,
// 否则 Authorization 整行会被吞掉)。这里的结果会原样展示给用户预览,再随工单上传。
const TICKET_DIAG_LOG_SPECS = [
  { name: 'browserctl_fwd.log', file: FWD_LOG, max: 64 * 1024 },
  { name: 'browserctl_frpc.log', file: FRPC_LOG, max: 48 * 1024 },
  { name: 'browserctl_start.log', file: START_LOG, max: 48 * 1024 },
  { name: 'browserctl_watch.log', file: WATCH_LOG, max: 48 * 1024 },
]

/** 读文件尾部 maxBytes 字节(从行首切,避免半行);返回 {text, truncated}。 */
function tailLogText(file, maxBytes) {
  try {
    const st = statSync(file)
    if (!Number(st.size)) return { text: '', truncated: false }
    const start = Math.max(0, Number(st.size) - maxBytes)
    const fd = openSync(file, 'r')
    try {
      const buf = Buffer.alloc(Number(st.size) - start)
      readSync(fd, buf, 0, buf.length, start)
      let text = decodeLogBuffer(buf)
      if (start > 0) {
        const nl = text.indexOf('\n')
        if (nl >= 0 && nl < text.length - 1) text = text.slice(nl + 1)
        return { text: '…（日志过长，仅保留最后 ' + Math.round(maxBytes / 1024) + ' KB）\n' + text, truncated: true }
      }
      return { text, truncated: false }
    } finally { closeSync(fd) }
  } catch { return { text: '', truncated: false } }
}

/** 日志脱敏:令牌/凭据/签名/IP 末两段/账号目录/他人邮箱。 */
function diagRedact(input) {
  let s = String(input == null ? '' : input)
  // ANSI 颜色控制符
  s = s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
  // JWT
  s = s.replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, '***')
  // Bearer xxx(必须早于通用 KV,否则会把整行吞掉)
  s = s.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1***')
  // 敏感键值:token=xxx / password: xxx / sig=xxx ...
  // R-4：复合键 + JSON 引号键（"access_token":"v"）同口径。
  s = s.replace(/\b(token|access_token|refresh_token|secret|password|passwd|pwd|sig|signature|apikey|api_key|key|code|session|frp_token|server_token|access_key|auth_key|privkey)\b("?|'?)\s*([=:])\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s&,;"'}]{3,})/gi, '$1$2$3"***"')
  // 引导/管理令牌、长期配对 grant、WS 短票、Cookie 会话键。
  s = s.replace(/(?:^|[?&;])(k|at|g|ticket|cookie|sessid)=[^&\s;"'<>]+/gim, '$1$2=***')
  // Cookie / Authorization 头(日志行常带时间戳/模块前缀,所以不能按行首锚定)
  s = s.replace(/(^|[\s\[])(cookie|set-cookie|authorization|x-bc-admin|x-api-key)[ \t]*:[ \t]*[^\r\n]+/gim, '$1$2: ***')
  // sshpass 命令行密码（不能被后面的第二词掩盖）
  s = s.replace(/\b(sshpass\s+-p\s+)(\S+)/gi, '$1***')
  // 裸 base32 TOTP seed（不依赖 key= 前缀）
  s = s.replace(/\b[A-Z2-7]{32}={0,6}\b/g, '***')
  // 长十六进制串 / 长 base64url 串(会话令牌、签名片段)
  s = s.replace(/\b[0-9a-f]{32,}\b/gi, '***')
  s = s.replace(/\b[A-Za-z0-9_-]{40,}\b/g, '***')
  // 账号目录
  s = s.replace(/[A-Z]:\\Users\\[^\\\s"']+/gi, m => m.split('\\').slice(0, 2).join('\\') + '\\***')
  s = s.replace(/\/home\/[^/\s"']+/g, '/home/***')
  // 邮箱:保留域名,本地部分打码
  s = s.replace(/\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, '***@$1')
  // IPv4:保留前两段(回环/未指定不做处理);前后向断言避免把版本号当 IP
  s = s.replace(/(?<![\w./-])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\w/-])/g, (m, a, b, c, d) => {
    const n = [a, b, c, d].map(Number)
    if (n.some(x => x > 255)) return m
    if (m === '127.0.0.1' || m === '0.0.0.0' || m === '255.255.255.255') return m
    return a + '.' + b + '.x.x'
  })
  // 文件名里的 IPv4（dump-203.0.113.5.txt）：允许 '-' 前缀，但要求后面是扩展名，
  // 避免把 UA 的 Chrome/157.0.0.0 误当隐私地址打码。
  s = s.replace(/(?<![\w/])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?=\.[A-Za-z0-9]{1,8}\b)/g, (m, a, b) => a + '.' + b + '.x.x')
  return s
}

// 诊断日志导出的落盘目录:优先桌面(用户最容易找到),其次下载,再退用户主目录。
function exportDir() {
  let base = String(process.env.USERPROFILE || process.env.HOME || '.')
  try { base = os.homedir() } catch { /* 用环境变量兜底 */ }
  const candidates = [
    path.join(base, 'Desktop'),
    path.join(base, 'Downloads'),
    base,
  ]
  for (const dir of candidates) {
    try { if (existsSync(dir) && statSync(dir).isDirectory()) return dir } catch { /* 忽略 */ }
  }
  return base
}

const TOTP_RECOVERY_COUNT = 8
const TOTP_RECOVERY_ITERATIONS = 120000
const TOTP_RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** 和 gate/authcore.py totp_recovery_generate 同一落盘格式与 PBKDF2 口径。 */
function totpRecoveryGenerate() {
  const salt = crypto.randomBytes(16)
  const codes = []
  const plain = []
  for (let i = 0; i < TOTP_RECOVERY_COUNT; i++) {
    let norm = ''
    for (let j = 0; j < 8; j++) norm += TOTP_RECOVERY_ALPHABET[crypto.randomInt(TOTP_RECOVERY_ALPHABET.length)]
    const hash = crypto.pbkdf2Sync(norm, salt, TOTP_RECOVERY_ITERATIONS, 32, 'sha256').toString('hex')
    codes.push({ hash, usedAt: 0 })
    plain.push(norm.slice(0, 4) + '-' + norm.slice(4))
  }
  return {
    record: { version: 1, salt: salt.toString('hex'), iterations: TOTP_RECOVERY_ITERATIONS,
      createdAt: Math.floor(Date.now() / 1000), codes },
    codes: plain,
  }
}

function totpRecoveryRemaining(rec) {
  if (!rec || typeof rec !== 'object' || !Array.isArray(rec.codes)) return 0
  return rec.codes.filter(c => c && typeof c === 'object' && !c.usedAt).length
}

function totpWrite(enabled, reset) {
  // M6:字段级写——2FA 开关只涉及 totp_enabled/totp_secret/gate_kick_seq/gate_kicked_devs,
  // 不回写整快照(避免盖掉闸机刚落的其它字段)。patch 值 undefined = 删除该键。
  let cur
  try {
    cur = readStateForWrite()
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) }
  }
  const patch = {
    totp_enabled: !!enabled,
    gate_kick_seq: (cur.gate_kick_seq || 0) + 1,
  }
  const needNewSecret = !!(enabled && (reset || !cur.totp_secret))
  if (needNewSecret) {
    patch.totp_secret = base32Encode(crypto.randomBytes(20))
  }
  let recoveryCodes = []
  if (!enabled) {
    // 关闭 2FA（不论是否同时 reset）立即作废恢复码；重新启用会另发一组。
    patch.totp_recovery = undefined
    if (reset) patch.totp_secret = undefined
  } else if (needNewSecret || reset || totpRecoveryRemaining(cur.totp_recovery) <= 0) {
    const made = totpRecoveryGenerate()
    patch.totp_recovery = made.record
    recoveryCodes = made.codes
  }
  if (enabled) patch.gate_kicked_devs = undefined // 2FA 启用后由动态码把关,清空"2FA 关闭时"的已踢名单
  try {
    writeStateFields(patch)
  } catch (e) {
    return { ok: false, error: String(e) }
  }
  const fresh = readState()
  const out = { ok: true, enabled: !!enabled, secret: fresh.totp_secret || null,
    recoveryRemaining: enabled ? totpRecoveryRemaining(fresh.totp_recovery) : 0 }
  if (recoveryCodes.length) out.recoveryCodes = recoveryCodes
  return out
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function base32Encode(buf) {
  let bits = 0, value = 0, out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

function readSessions() {
  try {
    let rows = JSON.parse(readFileSync(SESSIONS_PATH, 'utf8'))
    if (!Array.isArray(rows)) return []
    const now = Date.now() / 1000
    // 去重:同一 (ip, name) 只保留最近一条,同时清理超过 30 天的旧会话
    const seen = new Map()
    for (const r of rows) {
      if (!r || !r.dev) continue
      const age = now - (r.ts || r.since || now)
      if (age > 30 * 86400) continue // 超过 30 天不显示了
      const key = (r.ip || '') + '::' + (r.name || '')
      const prev = seen.get(key)
      if (!prev || (r.ts || 0) > (prev.ts || 0)) {
        seen.set(key, r)
      }
    }
    return [...seen.values()]
  } catch {
    return []
  }
}

function readEvents() {
  try {
    const rows = JSON.parse(readFileSync(EVENTS_PATH, 'utf8'))
    return Array.isArray(rows) ? rows.slice(-60) : []
  } catch {
    return []
  }
}

// 设备档案字段白名单(审计 P1-5,2026-12-20):档案里可能留有 legacy 对称密钥
// dev_key(HMAC,可伪造设备签名)与 dev_pubkey(设备公钥)等凭据字段。此前
// readDevices() 原样返回整行并随 /api/totp 下发给面板(含远程已配对会话),
// 等于把设备凭据复制给任何持有效 bc-gate Cookie 的客户端。这里只放行面板
// 展示所需字段,未知/密钥字段一律丢弃;dev_key / dev_pubkey 永不出 host。
const DEVICE_DISPLAY_FIELDS = [
  'key', 'dev', 'name', 'kind', 'ip', 'loc', 'ua',
  'online', 'online_since', 'last_seen', 'first_seen', 'times', 'total_online',
]

function projectDeviceRow(row) {
  const out = {}
  for (const field of DEVICE_DISPLAY_FIELDS) {
    if (row[field] !== undefined) out[field] = row[field]
  }
  return out
}

function readDevices() {
  // 设备历史注册表:在册设备(含当前在线和历史上线),由闸机 housekeeping 维护。
  // 返回值恒为展示字段投影(见 DEVICE_DISPLAY_FIELDS),不携带任何设备密钥。
  try {
    const rows = JSON.parse(readFileSync(DEVICES_PATH, 'utf8'))
    if (!Array.isArray(rows)) return []
    return rows.filter(r => r && typeof r === 'object' && !Array.isArray(r)).map(projectDeviceRow)
  } catch {
    return []
  }
}

function totpUri(secret) {
  // 验证器命名(2026-12-17)：主题=DSH remote panel 区别于官网账号 2FA 的 DSH remote，
  // 副标题=绑定账号邮箱(secrets.server_email)；label 两段 URL 编码（@ → %40）。
  const issuer = 'DSH remote panel'
  let account = 'panel'
  try {
    const email = String(readSecrets().server_email || '').trim()
    if (email) account = email
  } catch {}
  const label = encodeURIComponent(issuer) + ':' + encodeURIComponent(account)
  return 'otpauth://totp/' + label + '?secret=' + secret +
    '&issuer=' + encodeURIComponent(issuer) + '&algorithm=SHA1&digits=6&period=30'}

export { applyOfficialSession, uidPanelBase, effectivePanelUrl, toUidUrl, secretLink, TICKET_DIAG_LOG_SPECS, tailLogText, diagRedact, exportDir, totpWrite, readSessions, readEvents, readDevices, totpUri, totpRecoveryGenerate, totpRecoveryRemaining }
