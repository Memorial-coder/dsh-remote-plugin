/**
 * host/update.js — 检查更新 + 一键自更新(批次②a 自 src/index.js L108-130/161-219/
 * 221-227/231-238/273-357 纯搬运):fetchLatestRelease/fetchJson/cmpVersion/splitNotes/
 * detectInstallForm/isRuntimeArtifact/findPackageRoot/copyTreeInto/runProcessAsync。
 * updateCheckCache/updateApplying 两个 let 只被 /update-check、/update-apply 路由读写,
 * 留在路由所在文件(拆分计划§3:单模块内部 let 不跨模块)。
 */
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import os from 'node:os'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import {
  GITHUB_RELEASE_API,
  GITHUB_RELEASES_PAGE,
  OFFICIAL_API_BASE,
  PKG_ROOT,
  PLUGIN_VERSION_API,
  PLUGIN_ZIP_RE,
} from './const.js'
import { readSecrets } from './state-io.js'

// 语义化版本比较:相等 0、a>b 正、a<b 负(容忍 'v' 前缀,按数字段逐段比)
function cmpVersion(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(x => Number(x) || 0)
  const pb = String(b || '').replace(/^v/i, '').split('.').map(x => Number(x) || 0)
  const n = Math.max(pa.length, pb.length)
  for (let i = 0; i < n; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d !== 0) return d
  }
  return 0
}

// 安装形态探测:插件真实路径落在 node_modules 里 = 包安装(npm/github `dsh plugin add`),
// 否则 = 本地目录(link:/「选择本地目录」,即用户解压的文件夹)。两类用户更新方式不同:
// 本地目录 → 下载新 zip 覆盖该目录后重启 DSH;包安装 → 重新执行安装命令。探测失败按本地目录兜底。
function detectInstallForm() {
  try {
    const real = realpathSync(PKG_ROOT)
    return { form: /[\\/]node_modules[\\/]/.test(real) ? 'package' : 'local', dir: real }
  } catch {
    return { form: 'local', dir: PKG_ROOT }
  }
}

// 带超时的 GET JSON;非 2xx/超时抛错,由调用方决定降级
async function fetchJson(url, ms, headers) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store', headers: headers || undefined })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return await r.json()
  } finally {
    clearTimeout(timer)
  }
}

// 更新说明长文本(官网 release_notes / GitHub body)→ 条目数组:只留 '- '/'* ' 开头的行,
// 去前缀去空行(标题行「dsh-remote-plugin vX.Y.Z(日期)」丢弃,面板已有「发现新版本 v…」),封顶 20 条
function splitNotes(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^[-*]\s+/.test(s))
    .map((s) => s.replace(/^[-*]\s+/, '').trim())
    .filter(Boolean)
    .slice(0, 20)
}

/** 更新源摘要归一：接受 64-hex 或 GitHub digest 的 "sha256:<64hex>" 形态。 */
function normalizeReleaseSha256(value) {
  const raw = String(value || '').trim().toLowerCase().replace(/^sha256:/, '')
  return /^[0-9a-f]{64}$/.test(raw) ? raw : ''
}

/**
 * R-23：下载物完整性是执行前硬门槛，不是可选的大小对照。
 * 缺摘要、摘要/大小不符全部拒绝；通过后才允许进入解包与覆盖阶段。
 */
function verifyUpdateDownload(buf, release) {
  const expected = normalizeReleaseSha256(release && release.zipSha256)
  if (!expected) return { ok: false, error: '更新源未提供 SHA-256 摘要，为避免执行未校验代码已中止' }
  const actual = crypto.createHash('sha256').update(buf).digest('hex')
  if (actual !== expected) {
    return { ok: false, error: '安装包 SHA-256 校验不符，已放弃（期望 ' + expected + '，实得 ' + actual + '）' }
  }
  if (release.zipSize && buf.length !== release.zipSize) {
    return { ok: false, error: '安装包大小校验不符(期望 ' + release.zipSize + ' 字节,实得 ' + buf.length + ' 字节),已放弃' }
  }
  return { ok: true, sha256: actual }
}

// zip 魔数快检(2026-12-19 导入更新用):合法 zip 头 4 字节是 'PK\x03\x04'(标准包)或
// 'PK\x05\x06'(空包)。导入场景用户可能选错文件(.crdownload 半截下载/聊天工具传的
// 改名 exe),先在这里挡掉,不必等 Python 解包报一屏 traceback。
function looksLikeZip(buf) {
  if (!buf || buf.length < 4) return false
  const sig = buf.subarray(0, 4).toString('latin1')
  return sig === 'PK\x03\x04' || sig === 'PK\x05\x06'
}

// 导入包校验(与 update-apply 第④步同口径,抽成纯函数便于离线测试):
// 找包根 → package.json 版本可解析 → 版本不得比当前旧(回退请走卸载重装) → 关键文件齐。
// currentVersion 传 'dev'(未构建源码)时按 0.0.0 处理,任何正式版本都放行。
// 返回 {ok:true, pkgRoot, pkgVer, sameVersion} 或 {ok:false, error}。
function validatePackageRoot(extDir, currentVersion) {
  const pkgRoot = findPackageRoot(extDir, 0)
  if (!pkgRoot) {
    return { ok: false, error: '安装包里找不到插件包根(package.json + browserctl.py),已中止' }
  }
  let pkgVer = ''
  try {
    pkgVer = String(JSON.parse(readFileSync(path.join(pkgRoot, 'package.json'), 'utf8')).version || '')
  } catch {}
  if (!pkgVer) {
    return { ok: false, error: '安装包 package.json 缺 version 字段或无法解析,已中止' }
  }
  if (cmpVersion(pkgVer, String(currentVersion || '')) < 0) {
    return { ok: false, error: '导入的包版本(v' + pkgVer + ')比当前版本(v' + String(currentVersion || '?') + ')旧,已中止;如需回退请先卸载再手动安装旧版' }
  }
  for (const f of ['lib/index.js', 'lib/client.js', 'browserctl.py', 'cordis.patch.yml']) {
    if (!existsSync(path.join(pkgRoot, f))) {
      return { ok: false, error: '安装包缺关键文件 ' + f + ',已中止' }
    }
  }
  return { ok: true, pkgRoot, pkgVer, sameVersion: cmpVersion(pkgVer, String(currentVersion || '')) === 0 }
}

// 检查更新的登录态（2026-12-19 插件灰度，与 App 检查更新带 Bearer 同构）：
// 官方模式且已登录（secrets.server_token）时带上 Bearer，官网 /api/plugin/version
// 据此解 uid 做灰度分桶；未登录 / token 失效 / 自托管一律不带 → 服务端回稳定版。
// opts.secretToken 仅供测试注入（显式传空串 = 模拟未登录）。
function officialBearerToken(opts) {
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'secretToken')) return String(opts.secretToken || '')
  try {
    const sec = readSecrets()
    if (sec && sec.server_mode === 'official' && sec.server_token) return String(sec.server_token)
  } catch {}
  return ''
}

/** 官网响应里的 zip 元数据挑选（灰度响应必须按 download_url 精确对应，不能照抄 zips[0]）：
 *  ① 顶层 sha256/zip_size（服务端灰度/稳定响应都按有效下载链接给出）；
 *  ② 按 download_url 文件名在 zips[] 里精确匹配；
 *  ③ 都确定不了退回 zips[0]（老行为兜底，服务端已保证 zips[0]=有效 zip）。 */
function pickOfficialZipMeta(j, du) {
  const zips = Array.isArray(j && j.zips) ? j.zips.filter(Boolean) : []
  let meta = null
  const base = String(du || '').split(/[?#]/)[0].split('/').pop() || ''
  if (base) {
    try {
      const want = decodeURIComponent(base)
      meta = zips.find(z => String(z.filename || '') === want) || null
    } catch { meta = null }
  }
  if (!meta && zips.length) meta = zips[0]
  return {
    size: (Number(j && j.zip_size) || 0) || (meta ? Number(meta.size) || 0 : 0),
    sha256: normalizeReleaseSha256(j && j.sha256) || normalizeReleaseSha256(meta && (meta.sha256 || meta.digest)),
  }
}

// 最近一次官网接口成功响应里的强更线。GitHub API 没有 min_supported_version_code，
// 兜底时不能把它当 0（那会让官方接口一抖动强更窗就消失）。官网成功响应（含 0）
// 会覆盖它，进程重启归零；至少同进程内的官网短暂故障不会丢失已知底线。
let lastOfficialMinCode = 0

// 拉最新插件版本:① 官网自动同步接口 → ② GitHub API。成功返回
// { latest, downloadUrl, notes, source },两条源都失败返回 null(调用方回 ok:false)。
async function fetchLatestRelease(opts) {
  const siteOrigin = new URL(OFFICIAL_API_BASE).origin
  const authHeader = officialBearerToken(opts)
  let officialWithoutSha = null
  // ① 官网自动同步接口:{version, download_url(相对), website_download_url, release_notes, zips[]}
  try {
    const j = await fetchJson(PLUGIN_VERSION_API, 5000, authHeader ? { authorization: 'Bearer ' + authHeader } : undefined)
    const latest = String((j && j.version) || '').trim()
    if (latest) {
      // 优先 download_url（管理台语义=「插件内检查更新指向」；灰度响应里 website_download_url
      // 恒为稳定版、download_url 才是灰度包——2026-12-19 起倒转优先级，两者同值时行为不变）
      let du = String((j && (j.download_url || j.website_download_url)) || '')
      const zipMeta = pickOfficialZipMeta(j, du)
      const zipSize = zipMeta.size
      const zipSha256 = zipMeta.sha256
      if (!du && zipSize) du = String((Array.isArray(j && j.zips) && j.zips[0] && j.zips[0].url) || '')
      if (du && du.startsWith('/')) du = siteOrigin + du
      // 插件强更线(2026-12-21 批次二):官网 plugin-config 的 min_supported_version_code
      // (0=不强制);官网成功响应记为已知底线，GitHub 兜底没有该字段时沿用它。
      const minCode = Math.max(0, Number((j && j.min_supported_version_code) || 0)) || 0
      lastOfficialMinCode = minCode
      const rel = { latest, downloadUrl: du, notes: splitNotes(j && j.release_notes), source: 'official-api', zipSize, zipSha256, minCode }
      // 官网旧元数据只有大小、没有摘要时，继续读取带 digest 的 GitHub 资产。
      if (zipSha256) return rel
      officialWithoutSha = rel
    }
  } catch {}
  // ② GitHub API:{tag_name, html_url, body, assets[]};优先取 zip 资产直链,退回 releases 页
  try {
    const j = await fetchJson(GITHUB_RELEASE_API, 6000, {
      'user-agent': 'dsh-plugin-browserctl-update-check',
      accept: 'application/vnd.github+json',
    })
    const latest = String((j && j.tag_name) || '').replace(/^v/i, '').trim()
    if (latest) {
      let du = ''
      const assets = Array.isArray(j && j.assets) ? j.assets : []
      const zip = assets.find((a) => PLUGIN_ZIP_RE.test(String((a && a.name) || '')))
      if (zip) du = String(zip.browser_download_url || '')
      if (!du) du = GITHUB_RELEASES_PAGE
      const rel = { latest, downloadUrl: du, notes: splitNotes(j && j.body), source: 'github',
                    zipSize: zip ? Number(zip.size) || 0 : 0,
                    zipSha256: normalizeReleaseSha256(zip && zip.digest),
                    minCode: lastOfficialMinCode }
      // 官网版本更高时不能用较旧 GitHub Release 顶替，保留官网并 fail-closed。
      if (officialWithoutSha && cmpVersion(officialWithoutSha.latest, latest) > 0) return officialWithoutSha
      return rel
    }
  } catch {}
  return officialWithoutSha
}

// ---- 一键自更新(2026-11-23):仅限「本地目录」(解压/link)安装形态 --------------------
// 流程:停隧道(释放 frpc.exe/browserctl.py 文件锁)→ 下载官网 zip(大小校验)→
// Python zipfile 安全解包(逐条目防 zip-slip)→ 校验包根(版本一致+关键文件在)→
// 逐文件覆盖进插件目录(运行态文件绝不覆盖,先写临时名再原子改名)→ 清理 → 回 restartRequired。
// 三类拒绝:测试副本(覆盖工作区会丢开发态)、包安装(node_modules 用安装命令)、
// git 仓库目录(自更新会弄脏 checkout,用 git pull / 发布工具)。
// 注意:测试判据用 /-test$/ 后缀正则(与 client IS_TEST 同款),镜像改名脚本整串替换后依然成立。

// 运行态文件白名单:除 browserctl.py 外,一切 browserctl_* 文件都是本机运行态/凭据/日志,
// zip 里不该有;万一有(打包事故)也绝不覆盖,防止把用户状态/凭据冲掉
function isRuntimeArtifact(basename) {
  if (basename === 'browserctl.py') return false
  if (/^browserctl_/i.test(basename)) return true
  if (/^__pycache__$/i.test(basename)) return true
  return false
}

// 在解包目录里定位插件包根:同时有 package.json 与 browserctl.py 的目录(最多下探 3 层,
// 兼容「zip 根直出」与「仓库根/子目录」两种打包形态)
function findPackageRoot(dir, depth) {
  if (depth > 3) return null
  try {
    if (existsSync(path.join(dir, 'package.json')) && existsSync(path.join(dir, 'browserctl.py'))) return dir
  } catch {}
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue
      const found = findPackageRoot(path.join(dir, e.name), depth + 1)
      if (found) return found
    }
  } catch {}
  return null
}

// 异步跑子进程并捕获输出(不阻塞 DSH 事件循环);超时 kill 并回 status -1
function runProcessAsync(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    let done = false
    let out = ''
    const child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(() => {
      if (done) return
      done = true
      try { child.kill() } catch {}
      resolve({ status: -1, out: out + '\n[执行超时]' })
    }, timeoutMs)
    child.stdout.on('data', (c) => { out += String(c) })
    child.stderr.on('data', (c) => { out += String(c) })
    child.on('error', (e) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ status: -1, out: out + String((e && e.message) || e) })
    })
    child.on('exit', (code) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ status: code, out })
    })
  })
}

// 收集待覆盖文件。运行态文件一律跳过;skipNames(如内容未变的 frpc.exe)只记
// unchanged,不进入事务。真正写文件放到统一提交阶段。
function collectTreeFiles(srcDir, dstDir, rows, result, skipNames) {
  let entries = []
  try {
    entries = readdirSync(srcDir, { withFileTypes: true })
  } catch (e) {
    result.errors.push({ file: path.basename(srcDir), error: String((e && e.message) || e) })
    return
  }
  for (const entry of entries) {
    const s = path.join(srcDir, entry.name)
    const d = path.join(dstDir, entry.name)
    if (entry.isDirectory()) {
      if (/^__pycache__$/i.test(entry.name)) continue
      try { mkdirSync(d, { recursive: true }) } catch (e) {
        result.errors.push({ file: entry.name, error: String((e && e.message) || e) })
        continue
      }
      collectTreeFiles(s, d, rows, result, skipNames)
    } else if (entry.isFile()) {
      if (isRuntimeArtifact(entry.name)) { result.skipped.push(entry.name); continue }
      if (skipNames && skipNames.has(entry.name)) {
        ;(result.unchanged || (result.unchanged = [])).push(entry.name)
        continue
      }
      rows.push({ src: s, dst: d, file: entry.name })
    }
  }
}

// 把解包出的包根逐文件覆盖进当前插件目录。规则:
//   - 运行态文件(isRuntimeArtifact)与 skipNames 一律跳过;
//   - 两阶段覆盖:先写唯一临时文件,全部准备成功后再统一改名;任一准备失败
//     则清理临时文件并保持原目录不变,避免半安装;
//   - 改名阶段保留旧文件备份;失败时回滚已覆盖文件;
//   - frpc.exe 被占用属于允许的降级(旧版可继续用),不阻断其它文件更新。
async function copyTreeInto(srcDir, dstDir, result, skipNames = null) {
  const rows = []
  collectTreeFiles(srcDir, dstDir, rows, result, skipNames)
  if (result.errors.length) return false
  if (!rows.length) return true

  const backupRoot = mkdtempSync(path.join(os.tmpdir(), 'dshremote-update-backup-'))
  const token = String(process.pid) + '-' + Date.now() + '-' + Math.random().toString(16).slice(2)
  const staged = []
  const backups = []
  const committed = new Set()
  const cleanupTemps = () => {
    for (const f of staged) { try { rmSync(f.tmp, { force: true }) } catch {} }
  }
  try {
    for (const row of rows) {
      const tmp = row.dst + '.updating-' + token
      try {
        copyFileSync(row.src, tmp)
        staged.push({ ...row, tmp })
      } catch (e) {
        try { rmSync(tmp, { force: true }) } catch {}
        result.errors.push({ file: row.file, error: String((e && e.message) || e) })
        if (/^frpc\.exe$/i.test(row.file)) continue
        throw e
      }
    }
    for (const row of staged) {
      if (!existsSync(row.dst)) continue
      const backup = path.join(backupRoot, 'backup-' + backups.length)
      try {
        copyFileSync(row.dst, backup)
        backups.push({ dst: row.dst, backup })
      } catch (e) {
        result.errors.push({ file: row.file, error: '备份失败:' + String((e && e.message) || e) })
        throw e
      }
    }
    for (const row of staged) {
      try {
        renameSync(row.tmp, row.dst)
        committed.add(row.dst)
        result.copied++
      } catch (e) {
        result.errors.push({ file: row.file, error: String((e && e.message) || e) })
        throw e
      }
    }
    // POSIX:Python 安全解包写文件时不保留权限位 → frpc-linux-* 落到 0644,Linux 上
    // exec 会 EACCES。这里补 0755(闸机 spawn 前也会再自愈一次,双保险)。
    if (process.platform !== 'win32') {
      for (const row of staged) {
        if (/^frpc-linux-/.test(row.file)) {
          try { chmodSync(row.dst, 0o755) } catch {}
        }
      }
    }
    try { rmSync(backupRoot, { recursive: true, force: true }) } catch {}
    return true
  } catch (e) {
    cleanupTemps()
    const backupSet = new Set(backups.map((b) => b.dst))
    for (const b of backups.reverse()) {
      if (!committed.has(b.dst)) continue
      try { copyFileSync(b.backup, b.dst) } catch (restoreErr) {
        result.errors.push({ file: path.basename(b.dst), error: '回滚失败:' + String((restoreErr && restoreErr.message) || restoreErr) })
      }
    }
    for (const dst of committed) {
      if (backupSet.has(dst)) continue
      try { rmSync(dst, { force: true }) } catch {}
    }
    try { rmSync(backupRoot, { recursive: true, force: true }) } catch {}
    return false
  }
}

export { cmpVersion, detectInstallForm, fetchJson, splitNotes, fetchLatestRelease, isRuntimeArtifact, findPackageRoot, runProcessAsync, copyTreeInto, normalizeReleaseSha256, verifyUpdateDownload, looksLikeZip, validatePackageRoot, pickOfficialZipMeta }
