/**
 * host/state-io.js — 运行态文件读写(批次②a 自 src/index.js L359-405/415-426/549-586 纯搬运):
 * atomicWrite/hardenFileAcl/readState/pidAlive/readBlacklist/writeBlacklist/writeState/
 * writeStateFields/writeSecrets。路径常量见 host/const.js。
 *
 * 2026-12-20 审计修复(插件检查点技术审计 P0-1/P1-1/P1-2):
 *  - P0-1: 新增严格读 readStateForWrite/readSecretsForWrite:ENOENT 视为空对象,
 *    JSON 损坏/权限/占用一律抛错。writeStateFields/writeSecrets 走严格读,
 *    读失败时拒绝写回,不再出现「读失败 → 空对象 → 清空凭据」的数据丢失路径。
 *  - P1-1: atomicWrite 改用 PID+随机数唯一临时名(不再撞闸机的 *.json.tmp)。
 *    字段级读改写走「读快照 → 写 tmp → rename 前复核目标文本/stat → 冲突重读重试(≤3)」,
 *    降低与闸机/看门狗跨进程读改写的互相覆盖。
 *  - P1-2: ACL 收紧改为同步等待 icacls/chmod 成功后才 rename,失败即中止落盘并
 *    记录明确错误(不再 fire-and-forget 之后静默 rename)。
 */
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import {
  chmodSync, closeSync, fstatSync, openSync, readFileSync,
  renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { BLACKLIST_PATH, SECRETS_PATH, STATE_PATH } from './const.js'

// 读改写冲突时最多重读重试次数(P1-1)。
const MAX_WRITE_ATTEMPTS = 3
// rename 遇到 Windows 瞬时占用时的短重试(杀软/其它进程扫文件)。
const RENAME_RETRY_DELAYS_MS = [10, 20, 40]

class StateIoError extends Error {
  constructor(message, code, cause) {
    super(message)
    this.name = 'StateIoError'
    this.code = code
    if (cause !== undefined) this.cause = cause
  }
}

/** 严格读失败:权限/占用(E_STATE_READ)或 JSON 损坏/顶层非对象(E_STATE_CORRUPT)。 */
class StateReadError extends StateIoError {
  constructor(message, code = 'E_STATE_READ', cause) {
    super(message, code, cause)
    this.name = 'StateReadError'
  }
}

/** 读改写期间目标文件被其它进程改动;调用方应重读重试。 */
class StateConflictError extends StateIoError {
  constructor(message, cause) {
    super(message, 'E_STATE_CONFLICT', cause)
    this.name = 'StateConflictError'
  }
}

/** 凭据/状态文件 ACL 收紧失败;此时本次落盘必须中止。 */
class AclError extends StateIoError {
  constructor(message, cause) {
    super(message, 'E_ACL', cause)
    this.name = 'AclError'
  }
}

function sleepMs(ms) {
  try {
    // 主线程同步小睡(仅 rename 瞬时冲突重试使用,毫秒级)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch { /* 环境不支持 SharedArrayBuffer 时直接重试 */ }
}

function statSignature(st) {
  if (!st) return 'missing'
  return [st.dev, st.ino, st.size, st.mtimeMs].join(':')
}

// 一次 fd 上的快照:stat 与内容来自同一个句柄,避免「先读文件再 stat 到另一个文件」。
function readRawSnapshot(file) {
  let fd
  try {
    fd = openSync(file, 'r')
  } catch (e) {
    if (e && e.code === 'ENOENT') return { exists: false, raw: null, stat: null, sig: 'missing' }
    throw new StateReadError(
      '无法读取文件(权限/占用): ' + file + ' [' + ((e && e.code) || 'UNKNOWN') + ']',
      'E_STATE_READ', e,
    )
  }
  try {
    const stat = fstatSync(fd)
    const raw = readFileSync(fd, 'utf8')
    return { exists: true, raw, stat, sig: statSignature(stat) }
  } catch (e) {
    throw new StateReadError(
      '读取文件失败(权限/占用): ' + file + ' [' + ((e && e.code) || 'UNKNOWN') + ']',
      'E_STATE_READ', e,
    )
  } finally {
    try { closeSync(fd) } catch { /* 关闭失败不影响已读到的内容 */ }
  }
}

// 严格读:ENOENT 才允许空;损坏/权限/占用/顶层非对象一律抛错。
// 错误信息只带路径与错误码,绝不带文件内容(可能是凭据)。
function readJsonObjectForWrite(file) {
  const snap = readRawSnapshot(file)
  if (!snap.exists) return { ...snap, value: {} }
  let value
  try {
    value = JSON.parse(snap.raw)
  } catch (e) {
    throw new StateReadError('JSON 解析失败,已拒绝写入(原文件保留): ' + file, 'E_STATE_CORRUPT', e)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new StateReadError('顶层不是 JSON 对象,已拒绝写入(原文件保留): ' + file, 'E_STATE_CORRUPT')
  }
  return { ...snap, value }
}

function readStateForWrite() {
  return readJsonObjectForWrite(STATE_PATH).value
}

function readSecretsForWrite() {
  return readJsonObjectForWrite(SECRETS_PATH).value
}

function tempPathFor(file) {
  // 唯一临时名:与闸机的 <file>.tmp(= browserctl_state.json.tmp) 明确区分。
  return file + '.tmp.' + process.pid + '.' + crypto.randomBytes(6).toString('hex')
}

function assertTargetUnchanged(file, expected) {
  // 目标不可读(权限/占用)交给 readRawSnapshot 抛 E_STATE_READ,不当作可重试冲突。
  const cur = readRawSnapshot(file)
  const same = expected.exists === cur.exists &&
    (!expected.exists || (expected.raw === cur.raw && expected.sig === cur.sig))
  if (!same) {
    throw new StateConflictError('目标文件在写入期间被其它进程修改,已放弃本次写入: ' + file)
  }
}

function renameWithRetry(tmp, file) {
  let lastErr
  for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt++) {
    try {
      renameSync(tmp, file)
      return
    } catch (e) {
      lastErr = e
      const transient = e && (e.code === 'EPERM' || e.code === 'EACCES' || e.code === 'EBUSY')
      if (!transient || attempt === RENAME_RETRY_DELAYS_MS.length) throw e
      sleepMs(RENAME_RETRY_DELAYS_MS[attempt])
    }
  }
  throw lastErr
}

// 原子写(tmp + rename):
//  - 临时名唯一(PID+随机),不会与闸机的固定 *.json.tmp 互相踩;
//  - ACL 在 rename 前同步收紧并检查退出码,失败即删 tmp 抛错;
//  - options.expected 给出目标文件快照时,rename 前复核文本/stat,冲突抛
//    StateConflictError;dataOrFactory 为函数时自动重读快照重试(读改写场景)。
function atomicWrite(file, dataOrFactory, options = {}) {
  const maxAttempts = Math.max(1, Math.min(5, Number(options.maxAttempts) || MAX_WRITE_ATTEMPTS))
  let conflict = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let data
    let expected
    if (typeof dataOrFactory === 'function') {
      const built = dataOrFactory(attempt)
      if (built && typeof built === 'object' && typeof built.data === 'string') {
        data = built.data
        expected = built.expected
      } else {
        data = built
        expected = options.expected
      }
    } else {
      data = dataOrFactory
      expected = options.expected
    }
    if (typeof data !== 'string') {
      throw new TypeError('atomicWrite 只接受字符串或返回 {data, expected} 的工厂函数')
    }
    const tmp = tempPathFor(file)
    try {
      writeFileSync(tmp, data, { encoding: 'utf8', mode: 0o600 })
      hardenFileAcl(tmp)
      if (expected) assertTargetUnchanged(file, expected)
      renameWithRetry(tmp, file)
      return
    } catch (e) {
      // 用 unlinkSync 而不是 rmSync:本机 Node 24 的 rmSync 对单文件是 no-op(实测),
      // 会留下带宽 ACL 的临时文件。ENOENT = 写文件前就失败,无需清理。
      try { unlinkSync(tmp) } catch { /* 清理失败不掩盖原始错误 */ }
      if (e instanceof StateConflictError && typeof dataOrFactory === 'function') {
        conflict = e
        continue
      }
      throw e
    }
  }
  throw conflict || new StateConflictError('写入冲突重试耗尽: ' + file)
}

// ---- ACL 收紧:同步等待 icacls/chmod,失败抛 AclError(调用方不得 rename) ----
// 测试/CI 注入点:传 null 恢复平台默认行为。生产代码不修改它。
let _aclRunner = null
function __setAclRunnerForTest(runner) {
  _aclRunner = typeof runner === 'function' ? runner : null
}

const _aclWarned = new Set()

function defaultHardener(file) {
  if (process.platform === 'win32') {
    const user = process.env.USERNAME || ''
    if (!user) throw new AclError('无法收紧 ACL:当前进程缺少 USERNAME 环境变量: ' + file)
    const res = spawnSync(
      'icacls',
      [file, '/inheritance:r', '/grant:r', user + ':F'],
      { windowsHide: true, encoding: 'utf8', timeout: 15000 },
    )
    if (res.error) {
      throw new AclError(
        '无法收紧 ACL(icacls 未能启动/超时): ' + file + ' [' + ((res.error && res.error.code) || 'UNKNOWN') + ']',
        res.error,
      )
    }
    if (res.status !== 0) {
      const detail = String(res.stderr || '').replace(/\s+/g, ' ').trim().slice(0, 200)
      throw new AclError(
        '无法收紧 ACL(icacls 退出码 ' + res.status + '): ' + file + (detail ? ' — ' + detail : ''),
      )
    }
    return
  }
  try {
    chmodSync(file, 0o600)
  } catch (e) {
    throw new AclError(
      '无法收紧文件权限(chmod 0600 失败): ' + file + ' [' + ((e && e.code) || 'UNKNOWN') + ']',
      e,
    )
  }
}

function hardenFileAcl(file) {
  const runner = _aclRunner || defaultHardener
  try {
    runner(file)
  } catch (e) {
    const err = e instanceof AclError
      ? e
      : new AclError('无法收紧文件 ACL: ' + file + ' — ' + ((e && e.message) || String(e)), e)
    // 失败必须留痕(不静默);同类错误只告警一次,但每次写入仍会中止并抛错。
    const key = err.code + '|' + ((err.cause && err.cause.code) || '') + '|' + ((err.cause && err.cause.status) || '')
    if (!_aclWarned.has(key)) {
      _aclWarned.add(key)
      console.error('[browserctl] [安全告警] ' + err.message + '(本次未落盘)')
    }
    throw err
  }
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
  if (!st || typeof st !== 'object' || Array.isArray(st)) {
    throw new TypeError('writeState 只接受 JSON 对象')
  }
  atomicWrite(STATE_PATH, JSON.stringify(st, null, 2))
}

// M6(2026-12-10 测试报告):字段级写。插件与闸机(browserctl.py)共写 browserctl_state.json,
// 旧 writeState 整快照覆盖——插件 readState 与 writeState 之间闸机若写入了其它字段
// (kick 队列/tunnel_ok/config_rev),会被插件的陈旧快照盖回旧值(丢更新)。
// 闸机侧 kb/06 #67 已有字段级 update_state;这里对齐:现读最新 state,只合并本次涉及的键。
// patch 值 === undefined 表示删除该键(如 totpWrite 关闭+重置时删 totp_secret)。
// P0-1:严格读——state 损坏/不可读时抛错,绝不拿空对象当基底写回。
// P1-1:rename 前复核快照,发现闸机/看门狗并发改动就重读重试(≤3 次)。
function writeStateFields(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new TypeError('writeStateFields 只接受对象 patch')
  }
  atomicWrite(STATE_PATH, () => {
    const snap = readJsonObjectForWrite(STATE_PATH)
    const st = snap.value
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete st[k]
      else st[k] = v
    }
    return { data: JSON.stringify(st, null, 2), expected: snap }
  }, { maxAttempts: MAX_WRITE_ATTEMPTS })
}

// ---- 配置(凭据)文件读写:读改写保留其它键,原子写,绝不向外返回 token 明文 ----
function readSecrets() {
  try {
    return JSON.parse(readFileSync(SECRETS_PATH, 'utf8'))
  } catch {
    return {}
  }
}

// P0-1:整份写回前先严格解析现有文件。ENOENT 允许首次写入;
// JSON 损坏/权限/占用一律抛错并保留原文件,调用方得到失败而不是把凭据清空。
// 调用方语义保持兼容:仍是整对象覆盖(允许调用方 delete 字段后写回)。
function writeSecrets(sec) {
  if (!sec || typeof sec !== 'object' || Array.isArray(sec)) {
    throw new TypeError('writeSecrets 只接受 JSON 对象')
  }
  // 既确认现有文件可解析,也把该快照作为 rename 前的复核基线:
  // 若写入窗口内闸机等进程改了 secrets,宁可抛冲突也不盲覆盖。
  const snap = readJsonObjectForWrite(SECRETS_PATH)
  atomicWrite(SECRETS_PATH, JSON.stringify(sec, null, 2), { expected: snap })
}

export {
  atomicWrite, hardenFileAcl, readState, pidAlive, readBlacklist, writeBlacklist,
  writeState, writeStateFields, readSecrets, writeSecrets,
  readStateForWrite, readSecretsForWrite,
  StateIoError, StateReadError, StateConflictError, AclError,
  __setAclRunnerForTest,
}
