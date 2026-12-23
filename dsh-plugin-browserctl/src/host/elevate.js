/**
 * host/elevate.js — Python 解释器定位 + Windows UAC 提权(批次②a 自 src/index.js
 * L674-742/926-1006 纯搬运):resolvePython/PY_NOT_FOUND/runElevated/_psQuote/
 * _pythonCandidates/_pythonUsable。_pyResolved 只在本模块使用,留在原处。
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { ROOT, SCRIPT_PATH, coreNotFoundError } from './const.js'
import { ensureDshIdentityEnv, dshDataRootCandidates } from './dsh-identity.js'

// ---- Python 解释器定位 ------------------------------------------------------
// 很多用户机器上**没有装 Python**。但 DSH 自己就带了一个运行时:
//   <DSH_HOME>/dsh-runtimes/<runtime>/dependencies/python/python.exe
//   （默认 ~/.dsh；自定义数据根在 D:\DSH 这类路径，见 dsh-identity.js）
// 而 browserctl.py 只依赖标准库(无第三方包),所以直接复用 DSH 自带解释器即可,
// 用户不需要额外安装任何东西。找不到时才回退到 PATH,并给出可操作的提示。
// 结果缓存:只探测一次,避免每次 start/stop 都去试错(探测要起进程,有开销)。
let _pyResolved = null

function _pythonCandidates() {
  const exe = process.platform === 'win32' ? 'python.exe' : 'python3'
  const list = []
  // 1) 显式覆盖:排障时让用户/我们指定
  const envPy = process.env.BROWSERCTL_PYTHON || process.env.DSHREMOTE_PYTHON
  if (envPy) list.push({ cmd: envPy, pre: [] })
  // 2) 随包内嵌(发行版若带了便携 Python)
  const root = path.dirname(SCRIPT_PATH)
  list.push({ cmd: path.join(root, 'python', exe), pre: [] })
  list.push({ cmd: path.join(root, 'python', 'bin', 'python3'), pre: [] })
  // 3) DSH 自带运行时 —— 没装 Python 的机器主要靠这条
  // 2026-12-23:官方用 dshHomePath('dsh-runtimes', ...)，在 <DSH_HOME> 下；
  // 不能只认 ~/.dsh。候选来自 dsh-identity 的同一套数据根推导（含 profile/env/
  // 安装位置），最后再兜底默认 ~/.dsh。
  const home = process.env.USERPROFILE || process.env.HOME || ''
  const runtimeDirs = dshDataRootCandidates().map((r) => path.join(r, 'dsh-runtimes'))
  if (home) runtimeDirs.push(path.join(home, '.dsh', 'dsh-runtimes'))
  const seen = new Set()
  for (const rtDir of runtimeDirs) {
    const key = rtDir.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    try {
      for (const d of readdirSync(rtDir)) {
        const base = path.join(rtDir, d, 'dependencies', 'python')
        list.push({ cmd: path.join(base, 'python.exe'), pre: [] })
        list.push({ cmd: path.join(base, exe), pre: [] })
        list.push({ cmd: path.join(base, 'bin', 'python3'), pre: [] })
      }
    } catch { /* 目录不存在:忽略 */ }
  }
  // 4) PATH 上的解释器(用户自己装过 Python 的机器)
  list.push({ cmd: 'python', pre: [] })
  list.push({ cmd: 'python3', pre: [] })
  if (process.platform === 'win32') list.push({ cmd: 'py', pre: ['-3'] }) // py 启动器要带 -3
  return list
}

function _pythonUsable(cand) {
  try {
    // 顺便验版本:Windows 商店的 python.exe 占位程序会「成功」启动却打开商店,
    // 因此必须真的跑一段代码确认它能解释 Python。
    const r = spawnSync(cand.cmd, [...cand.pre, '-c',
      'import sys; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)'], {
      stdio: 'ignore', timeout: 8000, windowsHide: true,
    })
    return r && r.status === 0
  } catch { return false }
}

const PY_NOT_FOUND =
  '找不到可用的 Python 解释器。本插件需要 Python 3.8+,但通常**无需手动安装**——DSH 自带运行时。\n' +
  '已尝试:环境变量 BROWSERCTL_PYTHON、包内 python/、DSH 运行时 ' +
  '($DSH_HOME/dsh-runtimes/*/dependencies/python，默认 ~/.dsh)、' +
  'PATH 上的 python/python3/py。\n' +
  '解决办法(任选其一):\n' +
  '  1. 安装 Python 3.10+ 并勾选 "Add python.exe to PATH"(https://www.python.org/downloads/);\n' +
  '  2. 设置环境变量 BROWSERCTL_PYTHON 指向 python.exe 的完整路径;\n' +
  '  3. 确认 DSH 安装完整(自带运行时目录未被清理),然后重启 DSH。'

function resolvePython() {
  if (_pyResolved) return _pyResolved
  for (const c of _pythonCandidates()) {
    // 绝对路径候选先看文件在不在,省一次进程启动
    if (path.isAbsolute(c.cmd) && !existsSync(c.cmd)) continue
    if (_pythonUsable(c)) { _pyResolved = c; return c }
  }
  _pyResolved = { cmd: 'python', pre: [], missing: true }
  return _pyResolved
}

// ---- 提权启动/停止(Windows UAC) -------------------------------------------
// 什么时候真的需要提权(其它情况别用,提权解决不了目录混用/端口不一致):
//   1) Defender / 安全软件把 frpc.exe 按 PUA 拦掉 → WinError 5「拒绝访问」;
//   2) 残留的 fwd/frpc/watch 是上一次以管理员身份起来的,普通权限杀不掉 → 一直重复;
//   3) 核心目录在需要管理员写权限的路径下(状态文件 replace 失败 WinError 5)。
// 做法:让 Windows 自己弹 UAC,用户点「是」后以管理员身份跑 `browserctl.py <action>`。
// 用户点「否」/ 没弹出来时按取消返回,绝不静默当成成功。
const PS_EXE = 'powershell.exe'

function _psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'"
}

/** 以管理员身份运行 browserctl.py <action>;返回 {ok,pid} / {ok:false,error} / {ok:true,pending}。 */
function runElevated(action = 'start') {
  if (process.platform !== 'win32') {
    return Promise.resolve({ ok: false, error: '提权启动只支持 Windows(当前平台 ' + process.platform + ')' })
  }
  if (!ROOT) return Promise.resolve({ ok: false, error: coreNotFoundError() })
  if (!existsSync(SCRIPT_PATH)) {
    return Promise.resolve({ ok: false, error: 'browserctl.py 不存在: ' + SCRIPT_PATH })
  }
  const py = resolvePython()
  if (py.missing) return Promise.resolve({ ok: false, error: PY_NOT_FOUND })
  // 多 DSH 感知(2026-12-19):提权路径也要带「本 app 身份」——Start-Process 继承
  // 当前进程环境,先确保 process.env 里种好了 BC_DSH_*(见 dsh-identity.js)。
  ensureDshIdentityEnv()
  // 用 Start-Process -Verb RunAs 走 Windows 自己的 UAC 流程;参数逐个单引号引用,
  // 路径里有空格/中文都不会被拆。(这里不能用 spawn 的 shell:false 直接提权,
  // CreateProcess 没有「顺便帮我弹 UAC」的开关。)
  const argList = [...py.pre, SCRIPT_PATH, action].map(_psQuote).join(',')
  const cmd = "$ErrorActionPreference='Stop'; try { "
    + '$p = Start-Process -FilePath ' + _psQuote(py.cmd)
    + ' -ArgumentList @(' + argList + ')'
    + ' -WorkingDirectory ' + _psQuote(path.dirname(SCRIPT_PATH))
    + ' -Verb RunAs -WindowStyle Hidden -PassThru; '
    + "Write-Output ('ELEVATED_PID=' + $p.Id) } "
    + "catch { Write-Output ('ELEVATE_ERROR=' + $_.Exception.Message); exit 3 }"
  return new Promise((resolve) => {
    let out = ''
    let err = ''
    let done = false
    let timer = null
    const finish = (v) => {
      if (done) return
      done = true
      if (timer) clearTimeout(timer)
      resolve(v)
    }
    let child = null
    try {
      child = spawn(PS_EXE, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      finish({ ok: false, error: '无法调用 PowerShell: ' + String((e && e.message) || e) })
      return
    }
    child.stdout.on('data', (d) => { out += String(d) })
    child.stderr.on('data', (d) => { err += String(d) })
    child.on('error', (e) => finish({ ok: false, error: '无法调用 PowerShell: ' + String((e && e.message) || e) }))
    // UAC 对话框没人点的时候不能把面板永远卡在 loading:90s 后按「未确认」返回。
    timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish({ ok: true, pending: true })
    }, 90000)
    child.on('exit', (code) => {
      const m = /ELEVATED_PID=(\d+)/.exec(out)
      if (code === 0 && m) {
        finish({ ok: true, elevated: true, pid: Number(m[1]) })
        return
      }
      const reason = (/ELEVATE_ERROR=(.+)/.exec(out) || [])[1] || err.trim() || out.trim()
      finish({
        ok: false,
        canceled: code === 3,
        error: reason
          ? ('提权被拒绝或执行失败:' + reason)
          : '提权被取消(UAC 对话框没有确认)。',
      })
    })
  })
}

/**
 * 以管理员身份跑 fix-antivirus.ps1(解除 MOTW / 给本目录加杀软排除项 / 验证 frpc 能跑)。
 *
 * 为什么要有这个入口(2026-12-02 用户反馈「被杀软拦截能有一个提权运行按钮吗」):
 * 启动失败最常见的原因就是 Defender 把 frpc.exe 判成 PUA:Win32/FRProxy 并拒绝执行,
 * 旧面板只能让用户自己去 kit 目录双击 fix-antivirus.bat——在面板里点一下就解决才是正常体验。
 *
 * 实现要点:
 *   - 用 -EncodedCommand 把「跑脚本 + 把输出重定向到日志」这段命令编成 base64,
 *     绕开 Start-Process 多级引号嵌套(string 里再拼引号极容易炸);
 *   - UAC 取消 = Start-Process 抛错 → 明确回 canceled,绝不静默当成功;
 *   - 脚本带 -NoPause(否则「按任意键退出」会把 -Wait 卡死),输出落到
 *     browserctl_antivirus.log(已被 .gitignore 的 browserctl_*.log 覆盖);
 *   - 超时(默认 3 分钟)按失败返回,不让面板永远转圈。
 */
function runAntivirusFix(timeoutMs = 180000) {
  return runAntivirusFixWithDeps(timeoutMs, null)
}

/**
 * runAntivirusFix 的实现体:依赖可注入,供 test/misc-regression.cjs 离线覆盖
 * 「外层 PowerShell 退出 0 但 FIX_EXIT 非 0」等分支(测试不得真弹 UAC/起 PowerShell)。
 * deps 为 null 时全部使用生产依赖;可注入字段:
 *   platform / root / scriptPath / existsSync / readFileSync / spawn。
 */
function runAntivirusFixWithDeps(timeoutMs = 180000, deps = null) {
  const d = deps || {}
  const platform = d.platform || process.platform
  const root = Object.prototype.hasOwnProperty.call(d, 'root') ? d.root : ROOT
  const scriptPath = Object.prototype.hasOwnProperty.call(d, 'scriptPath') ? d.scriptPath : SCRIPT_PATH
  const exists = d.existsSync || existsSync
  const readFile = d.readFileSync || readFileSync
  const spawnFn = d.spawn || spawn
  if (platform !== 'win32') {
    return Promise.resolve({ ok: false, error: '杀软修复只支持 Windows(当前平台 ' + platform + ')' })
  }
  if (!root) return Promise.resolve({ ok: false, error: coreNotFoundError() })
  const avScript = path.join(root, 'fix-antivirus.ps1')
  if (!exists(avScript)) {
    return Promise.resolve({ ok: false, error: 'fix-antivirus.ps1 不存在: ' + avScript })
  }
  const avLog = path.join(path.dirname(scriptPath), 'browserctl_antivirus.log')
  // 内层命令:elevated 的那个 powershell 负责跑脚本并把全部输出写进日志。
  // 两个坑(2026-12-03 自测):
  //   ① fix-antivirus.ps1 全程用 Write-Host(信息流 6),`2>&1` 在 PS 5.1 里**不包含**
  //      信息流 → 日志是空的;必须用 `*>&1` 把全部流并进成功流再交给 Out-File。
  //   ② PS 5.1 的 `>`/`*>` 直接重定向默认写 UTF-16LE,Node 按 utf8 读全是 \0;
  //      所以必须是「先 *>&1 合流、再 Out-File -Encoding utf8」两步。
  const inner = '& ' + _psQuote(avScript) + ' -NoPause *>&1 | Out-File -FilePath '
    + _psQuote(avLog) + ' -Encoding utf8'
  const b64 = Buffer.from(inner, 'utf16le').toString('base64')
  const cmd = "$ErrorActionPreference='Stop'; try { "
    + '$p = Start-Process -FilePath ' + _psQuote('powershell.exe')
    + ' -ArgumentList @(' + ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', b64].map(_psQuote).join(',') + ')'
    + ' -WorkingDirectory ' + _psQuote(path.dirname(avScript))
    + ' -Verb RunAs -WindowStyle Hidden -PassThru; '
    + "Write-Output ('FIX_PID=' + $p.Id); "
    + '$p.WaitForExit(); Write-Output ' + "('FIX_EXIT=' + $p.ExitCode) } "
    + "catch { Write-Output ('ELEVATE_ERROR=' + $_.Exception.Message); exit 3 }"
  return new Promise((resolve) => {
    let out = ''
    let err = ''
    let done = false
    let timer = null
    let child = null
    const finish = (v) => {
      if (done) return
      done = true
      if (timer) clearTimeout(timer)
      resolve(v)
    }
    const tailLog = (n = 1500) => {
      try {
        // PS 5.1 的 Out-File -Encoding utf8 会带 BOM;若某台机器仍写出 UTF-16LE
        // (老版本/不同 ExecutionPolicy),这里按 BOM 兜底解码,绝不把乱码甩给用户。
        const buf = readFile(avLog)
        let t
        if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) t = buf.toString('utf16le').slice(1)
        else if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) t = buf.toString('utf8').slice(1)
        else t = buf.toString('utf8')
        return t.slice(-n).trim()
      } catch { return '' }
    }
    try {
      child = spawnFn(PS_EXE, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      finish({ ok: false, error: '无法调用 PowerShell: ' + String((e && e.message) || e) })
      return
    }
    child.stdout.on('data', (d) => { out += String(d) })
    child.stderr.on('data', (d) => { err += String(d) })
    child.on('error', (e) => finish({ ok: false, error: '无法调用 PowerShell: ' + String((e && e.message) || e) }))
    timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish({ ok: false, timedOut: true, error: '杀软修复超时(3 分钟未结束),可稍后重试或手动运行 fix-antivirus.bat' })
    }, timeoutMs)
    child.on('exit', (code) => {
      const pid = (/FIX_PID=(\d+)/.exec(out) || [])[1]
      const ex = (/FIX_EXIT=(-?\d+)/.exec(out) || [])[1]
      const exitCode = ex === undefined ? null : Number(ex)
      // P2-1(2026-12-20 审计):外层 PowerShell 退出 0 只代表「命令跑完了」,
      // 不代表提权进程里的 fix-antivirus.ps1 成功。只有 FIX_EXIT=0 且拿到
      // FIX_PID 才算真成功;FIX_EXIT 非 0/缺失一律失败,并把日志尾部作为证据返回。
      if (code === 0 && pid && exitCode === 0) {
        finish({ ok: true, fixed: true, pid: Number(pid), exitCode: 0, log: tailLog() })
        return
      }
      // 外层 PowerShell 成功退出但没有「FIX_EXIT=0 + FIX_PID」的完整成功证据:
      // 结构化失败,把 exitCode 与日志尾部一并带回(含 FIX_EXIT 非 0 / 缺失,或缺 FIX_PID)。
      if (code === 0) {
        const log = tailLog()
        const tail = log ? (' 日志尾部: ' + log.slice(-500)) : ''
        let why
        if (exitCode === null) {
          why = '杀软修复未确认结果:脚本没有回报 FIX_EXIT(提权进程可能被终止或脚本未执行完)'
        } else if (!pid && exitCode === 0) {
          why = '杀软修复未确认结果:脚本退出码 0,但没有回报 FIX_PID(无法确认提权进程已启动)'
        } else {
          why = '杀软修复失败:fix-antivirus.ps1 退出码 ' + exitCode
        }
        const fail = { ok: false, exitCode, log, error: why + tail }
        if (pid) fail.pid = Number(pid)
        finish(fail)
        return
      }
      const reason = (/ELEVATE_ERROR=(.+)/.exec(out) || [])[1] || err.trim() || out.trim()
      finish({
        ok: false,
        canceled: code === 3,
        error: reason ? ('提权被拒绝或执行失败:' + reason) : '提权被取消(UAC 对话框没有确认)。',
      })
    })
  })
}

export { PY_NOT_FOUND, resolvePython, runElevated, runAntivirusFix, runAntivirusFixWithDeps, _pythonCandidates }
