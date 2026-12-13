/**
 * host/state-io.js — 运行态文件读写(批次②a 自 src/index.js L359-405/415-426/549-586 纯搬运):
 * atomicWrite/hardenFileAcl/readState/pidAlive/readBlacklist/writeBlacklist/writeState/
 * readSecrets/writeSecrets。路径常量见 host/const.js。
 */
import { spawn } from 'node:child_process'
import { chmodSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { BLACKLIST_PATH, SECRETS_PATH, STATE_PATH } from './const.js'

// 原子写(tmp + rename):避免外部脚本/看门狗读到半截文件后把 state 覆盖成残缺 dict
// P4(2026-12-10 测试报告):ACL 收紧改在 rename **之前**对 tmp 做——rename 出来的
// 新文件继承父目录宽 ACL,「先 rename 后收紧」存在一个凭据文件带宽 ACL 的窗口;
// 先收紧 tmp 再 rename,权限随文件走,窗口关闭。(注意不能按路径 memoize 跳过:
// 每次写都是新文件,必须每次收紧。)
function atomicWrite(file, data) {
  const tmp = file + '.tmp'
  writeFileSync(tmp, data, 'utf8')
  hardenFileAcl(tmp)
  try { renameSync(tmp, file) } catch (e) {
    try { rmSync(tmp, { force: true }) } catch {}
    throw e
  }
}

// ACL 收紧：异步 fire-and-forget（不阻塞写路径）；失败每文件只告警一次，绝不静默成永无记录。
const _aclWarned = new Set()
function hardenFileAcl(file) {
  try {
    if (process.platform === 'win32') {
      const user = process.env.USERNAME || ''
      if (!user) return
      const child = spawn('icacls', [file, '/inheritance:r', '/grant:r', user + ':F'],
        { stdio: 'ignore', windowsHide: true })
      child.on('error', () => {
        if (!_aclWarned.has(file)) {
          _aclWarned.add(file)
          console.warn('[browserctl] [安全告警] 无法收紧 ' + file + ' 的 ACL（沙箱/权限不足时属预期，真机自动生效）')
        }
      })
    } else {
      try { chmodSync(file, 0o600) } catch (e) {
        if (!_aclWarned.has(file)) {
          _aclWarned.add(file)
          console.warn('[browserctl] [安全告警] 无法收紧 ' + file + ' 的权限: ' + (e && e.message))
        }
      }
    }
  } catch {}
}

function readState() {
  try {
    return JSON.parse(readFileSync(STATE_PATH, 'utf8'))
  } catch {
    return {}
  }
}

function pidAlive(pid) {
  const n = Number(pid) || 0
  if (n <= 0) return false
  try {
    // signal 0 = 只探测存在性,不发信号。Windows 上同样可用。
    process.kill(n, 0)
    return true
  } catch (e) {
    // EPERM = 进程存在但当前进程无权探测(Windows 上可能遇到),同样视为存活
    return !!e && e.code === 'EPERM'
  }
}

function readBlacklist() {
  try {
    const rows = JSON.parse(readFileSync(BLACKLIST_PATH, 'utf8'))
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

function writeBlacklist(rows) {
  const seen = new Set()
  const deduped = []
  for (const r of (rows || [])) {
    const ip = String((r && r.ip) || '').trim()
    const dev = String((r && r.dev) || '').trim()
    // 2026-12-04:dev-only 行(设备行无 ip 时的兜底拉黑)原先被这里静默丢弃,
    // 而路由已回 200——「假成功」(kb/06 #43 同族)。现在 ip 缺失时按 dev 去重保留。
    const key = ip || (dev ? 'dev:' + dev : '')
    if (!key || seen.has(key)) continue
    seen.add(key)
    deduped.push({ ...r, ip })
  }
  atomicWrite(BLACKLIST_PATH, JSON.stringify(deduped, null, 2))
  return deduped
}

function writeState(st) {
  atomicWrite(STATE_PATH, JSON.stringify(st, null, 2))
}

// M6(2026-12-10 测试报告):字段级写。插件与闸机(browserctl.py)共写 browserctl_state.json,
// 旧 writeState 整快照覆盖——插件 readState 与 writeState 之间闸机若写入了其它字段
// (kick 队列/tunnel_ok/config_rev),会被插件的陈旧快照盖回旧值(丢更新)。
// 闸机侧 kb/06 #67 已有字段级 update_state;这里对齐:现读最新 state,只合并本次涉及的键。
// patch 值 === undefined 表示删除该键(如 totpWrite 关闭+重置时删 totp_secret)。
function writeStateFields(patch) {
  const st = readState()
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === undefined) delete st[k]
    else st[k] = v
  }
  atomicWrite(STATE_PATH, JSON.stringify(st, null, 2))
}

// ---- 配置(凭据)文件读写:读改写保留其它键,原子写,绝不向外返回 token 明文 ----
function readSecrets() {
  try {
    return JSON.parse(readFileSync(SECRETS_PATH, 'utf8'))
  } catch {
    return {}
  }
}

function writeSecrets(sec) {
  atomicWrite(SECRETS_PATH, JSON.stringify(sec, null, 2))
}

export { atomicWrite, hardenFileAcl, readState, pidAlive, readBlacklist, writeBlacklist, writeState, writeStateFields, readSecrets, writeSecrets }
