/**
 * host/state-io.js — 运行态文件读写(批次②a 自 src/index.js L359-405/415-426/549-586 纯搬运):
 * atomicWrite/hardenFileAcl/readState/pidAlive/readBlacklist/writeBlacklist/writeState/
 * readSecrets/writeSecrets。路径常量见 host/const.js。
 */
import { spawn } from 'node:child_process'
import { chmodSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { BLACKLIST_PATH, SECRETS_PATH, STATE_PATH } from './const.js'

// 原子写(tmp + rename):避免外部脚本/看门狗读到半截文件后把 state 覆盖成残缺 dict
function atomicWrite(file, data) {
  const tmp = file + '.tmp'
  writeFileSync(tmp, data, 'utf8')
  try { renameSync(tmp, file) } catch (e) {
    try { rmSync(tmp, { force: true }) } catch {}
    throw e
  }
  // 写后 ACL 收紧（kb/09 P1-3）：rename 出来的新文件继承父目录宽 ACL，
  // 与闸机 harden_file_perms 同语义（Windows: icacls 断继承+仅当前用户；POSIX: 0600）。
  // atomicWrite 只用于 state/secrets/blacklist 三个凭据/运行态文件，在这里收一次全覆盖。
  hardenFileAcl(file)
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
    if (!ip || seen.has(ip)) continue
    seen.add(ip)
    deduped.push({ ...r, ip })
  }
  atomicWrite(BLACKLIST_PATH, JSON.stringify(deduped, null, 2))
  return deduped
}

function writeState(st) {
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

export { atomicWrite, hardenFileAcl, readState, pidAlive, readBlacklist, writeBlacklist, writeState, readSecrets, writeSecrets }
