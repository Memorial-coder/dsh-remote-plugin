/**
 * host/hostver.js — 宿主环境识别与版本采集(2026-12-14,工单诊断「版本信息」三件套之二/三)。
 *
 * 需求(用户 2026-12-14):日志里要能区分「用户的 DeepSeek 版本」到底是
 *   ① DeepSeek 官方(DeepSeek Harness 官方桌面端)
 *   ② DSH.Next(社区/自建 DSH NEXT 桌面壳)
 *   ③ 其他软件在使用该插件(任意宿主)
 * 并带出各自版本号,供诊断日志导出、宿主版本上报官网统计、App/网页端读取。
 *
 * 实现要点:
 *  - 宿主身份:process.execPath 的可执行文件名 + 宿主 package.json 的 name。
 *    本机实测:DSH NEXT 安装布局 <安装目录>/DSH NEXT.exe + resources/app.asar,
 *    asar 内 package.json = { name:"dsh-desktop-next", version:"2.0.27-next",
 *    dependencies:{ "@deepseek-ai/dsh":"0.3.0-rc.1", ... }}。
 *  - asar 读取两级兜底:
 *      ① 直接 readFileSync(join(asar,'package.json')) —— Electron 主进程的 fs
 *        被补丁过,asar 内路径透明可读;
 *      ② 失败(插件跑在 ELECTRON_RUN_AS_NODE 子进程等无 asar 补丁环境)→ 手工解析
 *        asar 头(8B 尺寸 + pickle + JSON 索引,内容区基址 = 8 + headerSize)。
 *  - 版本号一律可能为空:宿主怪异(非 Electron/无 package.json)时返回
 *    { edition:'other', ...空 },绝不让探测异常影响插件路由。
 */
import { closeSync, openSync, readFileSync, readSync } from 'node:fs'
import path from 'node:path'

const EDITION_LABELS = {
  'dsh-next': 'DSH.Next',
  official: 'DeepSeek 官方',
  other: '其他软件',
}

function editionLabel(edition) {
  return EDITION_LABELS[edition] || '其他软件'
}

/** 手工解析 asar 归档内的一个 JSON 文件(无 Electron asar 补丁时的兜底)。失败返回 null。 */
function readAsarJsonManual(asarPath, innerPath) {
  let fd = -1
  try {
    fd = openSync(asarPath, 'r')
    const sizeBuf = Buffer.alloc(8)
    if (readSync(fd, sizeBuf, 0, 8, 0) !== 8) return null
    const headerSize = sizeBuf.readUInt32LE(4)
    if (!headerSize || headerSize > 64 * 1024 * 1024) return null
    const headerBuf = Buffer.alloc(headerSize)
    if (readSync(fd, headerBuf, 0, headerSize, 8) !== headerSize) return null
    // pickle:[4B payloadSize][4B jsonLen][json...](读取时迭代器跳过 payloadSize)
    const jsonLen = headerBuf.readUInt32LE(4)
    if (!jsonLen || jsonLen > headerSize - 8) return null
    const header = JSON.parse(headerBuf.slice(8, 8 + jsonLen).toString('utf8'))
    let node = header
    for (const part of String(innerPath).split('/').filter(Boolean)) {
      const files = node && node.files
      node = files ? (files[part] || null) : null
      if (!node) return null
    }
    if (!node || node.offset === undefined || node.size === undefined || node.files) return null
    const base = 8 + headerSize
    const buf = Buffer.alloc(Number(node.size) || 0)
    if (!buf.length) return null
    if (readSync(fd, buf, 0, buf.length, base + Number(node.offset)) !== buf.length) return null
    return JSON.parse(buf.toString('utf8'))
  } catch {
    return null
  } finally {
    if (fd >= 0) { try { closeSync(fd) } catch {} }
  }
}

/** 依次尝试直接读(Electron 补丁 fs)→ 手工解析。 */
function readPkgJson(asarPath, innerPath) {
  try {
    const txt = readFileSync(path.join(asarPath, innerPath), 'utf8')
    const m = JSON.parse(txt)
    if (m && typeof m === 'object') return m
  } catch { /* 无 asar 补丁/路径不存在 → 手工解析 */ }
  return readAsarJsonManual(asarPath, innerPath)
}

/** 列出候选宿主 asar 路径:① DSH_INSTALL_DIR ② <exe目录>/resources/app.asar ③ macOS 布局。 */
function asarCandidates() {
  const list = []
  const envDir = String(process.env.DSH_INSTALL_DIR || '').trim()
  if (envDir && envDir.toLowerCase().endsWith('.asar')) list.push(envDir)
  try {
    const exeDir = path.dirname(String(process.execPath || ''))
    if (exeDir) {
      list.push(path.join(exeDir, 'resources', 'app.asar'))
      // macOS: <App>.app/Contents/MacOS/<bin> → <App>.app/Contents/Resources/app.asar
      list.push(path.join(exeDir, '..', 'Resources', 'app.asar'))
    }
  } catch { /* execPath 异常(罕见) → 只剩 env 候选 */ }
  return [...new Set(list)]
}

/** 按「宿主壳包名 + 可执行文件名」归类官方/DSH.Next/其他。 */
function classifyEdition(pkgName) {
  const name = String(pkgName || '').toLowerCase()
  let exe = ''
  try { exe = String(process.execPath || '').toLowerCase() } catch { exe = '' }
  if (name.includes('desktop-next') || name.includes('dsh-next') ||
      exe.includes('dsh next') || exe.includes('dsh-next')) return 'dsh-next'
  if (name.includes('deepseek-harness') || exe.includes('deepseek harness')) return 'official'
  return 'other'
}

let _cached = null

/**
 * 探测宿主环境(进程内记忆,只算一次)。
 * @returns {{edition:string, editionLabel:string, hostApp:string, hostAppVersion:string,
 *            dshVersion:string, exe:string}}
 *   - edition: 'dsh-next' | 'official' | 'other'
 *   - hostApp/hostAppVersion: 宿主壳 package.json 的 name/version(如 dsh-desktop-next/2.0.27-next)
 *   - dshVersion: 宿主依赖 @deepseek-ai/dsh 的版本(DSH 运行时,如 0.3.0-rc.1)
 */
export function readHostVersions() {
  if (_cached) return _cached
  const out = { edition: 'other', editionLabel: editionLabel('other'), hostApp: '', hostAppVersion: '', dshVersion: '', exe: '' }
  try { out.exe = path.basename(String(process.execPath || '')) } catch { out.exe = '' }
  for (const asar of asarCandidates()) {
    const m = readPkgJson(asar, 'package.json')
    if (!m || !m.version) continue
    out.hostApp = String(m.name || '').slice(0, 60)
    out.hostAppVersion = String(m.version || '').slice(0, 40)
    out.edition = classifyEdition(out.hostApp)
    out.editionLabel = editionLabel(out.edition)
    // 官方 Desktop 0.4 把运行时放在 app.asar/dsh/，NEXT 等仍在归档根目录。
    const rt = 'node_modules/@deepseek-ai/dsh/package.json'
    const dshPkg = m.name === '@deepseek-ai/dsh-desktop'
      ? (readPkgJson(asar, 'dsh/' + rt) || readPkgJson(asar, rt))
      : readPkgJson(asar, rt)
    if (dshPkg && dshPkg.version) out.dshVersion = String(dshPkg.version).slice(0, 40)
    if (!out.dshVersion && m.dependencies && m.dependencies['@deepseek-ai/dsh']) {
      out.dshVersion = String(m.dependencies['@deepseek-ai/dsh']).slice(0, 40)
    }
    break
  }
  _cached = out
  return out
}

/** 诊断日志文本行(export-diag / 工单诊断用)。 */
export function hostVersionLines() {
  const h = readHostVersions()
  const lines = []
  lines.push('宿主环境: ' + h.editionLabel +
    (h.hostApp ? '（' + h.hostApp + (h.hostAppVersion ? ' ' + h.hostAppVersion : '') + '）' : '') +
    (h.exe && !h.hostApp ? '（' + h.exe + '）' : ''))
  lines.push('DSH 运行时: ' + (h.dshVersion || '-'))
  return lines
}

/**
 * 组装「版本上报」payload(插件自身 + 宿主环境)。给闸机与官网两个出口共用。
 * 字段全部短字符串,闸机/服务端各自再做白名单清洗。
 */
export function versionsPayload(pluginVersion) {
  const h = readHostVersions()
  return {
    plugin: String(pluginVersion || '').slice(0, 40),
    edition: h.edition,
    hostApp: h.hostApp,
    hostAppVersion: h.hostAppVersion,
    dsh: h.dshVersion,
  }
}
