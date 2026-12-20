/**
 * host/routes/dsh-restart.js — 真正重启 DSH 桌面端(2026-12-20)。
 *
 * 背景:DSH NEXT 默认 closeToTray=true,点窗口 X 只是收进托盘,主进程根本没退;
 * 用户以为"已重启",旧 host 半却一直留在内存里——这是 1.1.25→1.1.27 更新
 * 死循环的根源之一。本路由提供的不是插件重载,而是真正结束 DSH 主进程再启动。
 *
 * 安全边界(与 gate-restart / elevate 同级):
 *   - 仅限本机直连(远程面板不能代触发);
 *   - POST + CSRF_PROTECTED;
 *   - 只认 DSH NEXT / DeepSeek Harness 的桌面可执行文件,开发环境的 node 进程拒绝。
 *
 * 实现要点:
 *   - 插件 host 是 DSH 主进程的子进程,process.ppid 就是主进程 PID;
 *   - 直接 spawn 的 helper 会留在 DSH 的进程树里,被 taskkill /T 一起杀掉;
 *   - 所以 helper 必须由 WMI(Win32_Process.Create)创建:它的父进程是 WmiPrvSE,
 *     不在 DSH 进程树中,才能在 DSH 退出后继续执行"等待→结束→重新启动"。
 */
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isLocalCall, sendJson } from '../auth.js'
import { LOCAL_ONLY_DENY } from '../const.js'

const DETACHED_PROCESS = 0x00000008
const CREATE_NEW_PROCESS_GROUP = 0x00000200
const CREATE_BREAKAWAY_FROM_JOB = 0x01000000
const CREATE_NO_WINDOW = 0x08000000
const WIN_FLAGS = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB | CREATE_NO_WINDOW

function psSingleQuote(value) {
  return "'" + String(value || '').replace(/'/g, "''") + "'"
}

function dshExecutable() {
  const exe = String(process.execPath || '')
  const base = path.basename(exe).toLowerCase()
  const lower = exe.toLowerCase()
  if (/dsh next|deepseek harness|dsh-next/.test(base) || /dsh next|deepseek harness/.test(lower)) return exe
  return ''
}

function buildHelper(ppid, exe) {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    'Start-Sleep -Seconds 2',
    'taskkill /PID ' + ppid + ' /T /F | Out-Null',
    'Start-Sleep -Seconds 2',
    'Start-Process -FilePath ' + psSingleQuote(exe) + ' -WorkingDirectory ' + psSingleQuote(path.dirname(exe)),
  ].join('\r\n')
}

function buildLauncher(helperPath) {
  // 这段由普通 powershell 子进程执行:它只负责让 WMI 创建真正的 helper,
  // 随即退出;真正的 helper 不继承 DSH 的 Job,DSH 退出后仍能运行。
  return [
    "$ErrorActionPreference = 'Stop'",
    '$cmd = ' + psSingleQuote('powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + helperPath + '"'),
    'Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd } | Out-Null',
  ].join('\r\n')
}

export const dshRestart = async (req, res, url) => {
  if ((req.method || 'GET') !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
  if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
  const exe = dshExecutable()
  const ppid = Number(process.ppid) || 0
  if (!exe || !ppid) {
    sendJson(res, 501, { ok: false, error: '仅支持在 DSH 桌面端内重启（开发命令行环境请手动重启）' })
    return
  }
  const tmpDir = path.join(os.tmpdir(), 'dshremote-restart-' + ppid + '-' + Date.now())
  const helperPath = path.join(tmpDir, 'restart.ps1')
  const launcherPath = path.join(tmpDir, 'launch.ps1')
  try {
    mkdirSync(tmpDir, { recursive: true })
    writeFileSync(helperPath, buildHelper(ppid, exe), 'utf8')
    writeFileSync(launcherPath, buildLauncher(helperPath), 'utf8')
    const child = spawn('powershell.exe', [
      '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', launcherPath,
    ], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      creationflags: WIN_FLAGS,
    })
    child.on('error', () => {})
    child.unref()
  } catch (e) {
    sendJson(res, 500, { ok: false, error: '准备重启 DSH 失败:' + String((e && e.message) || e) })
    return
  }
  // 临时脚本保留 5 分钟,足够 helper 完成;之后清理,不影响已启动的进程。
  const cleanup = setTimeout(() => { try { rmSync(tmpDir, { recursive: true, force: true }) } catch {} }, 5 * 60 * 1000)
  if (cleanup.unref) cleanup.unref()
  sendJson(res, 200, { ok: true, restarting: true, pid: ppid, exe })
}

export const ROUTES = {
  '/browserctl/api/dsh-restart': dshRestart,
}
