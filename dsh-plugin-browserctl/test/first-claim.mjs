/* 首次官方登录回归：没有 frp_remote_port 时，不得进入旧租约复用等待。
 *
 * 2026-12-08 新用户现场：applyOfficialSession 已写入 server_token，但新账号尚无
 * remotePort。旧 tryReuseLease 仍先 browserctl.py start，再等待最长 100s；
 * 这次 start 必然报「尚未分配专属端口」，100s 后才真正请求 /api/claim-port。
 *
 * 本测试直接跑打包产物。若没有旧端口，tryReuseLease 必须立即返回 null，且不能
 * 创建 browserctl_start.log（证明没有 spawn start，更没有 100s 空等）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundlePath = process.argv[2] || path.join(here, '..', 'lib', 'index.js')
const tmpRoot = path.join(here, '.tmp-first-claim')
mkdirSync(tmpRoot, { recursive: true })
const dir = mkdtempSync(path.join(tmpRoot, 'case-'))
let bad = 0

function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) bad++
  console.log((ok ? 'PASS ' : 'FAIL ') + label + '  got=' + JSON.stringify(got) +
              (ok ? '' : '  want=' + JSON.stringify(want)))
}

try {
  writeFileSync(path.join(dir, 'browserctl.py'), '# test stub: must not be executed\n')
  writeFileSync(path.join(dir, 'browserctl_state.json'), JSON.stringify({
    fwd_port: 3080,
    remote_port: 0,
    tunnel_ok: false,
    tunnel_error: '尚未分配专属端口',
  }))
  process.env.BROWSERCTL_HOME = dir

  const { tryReuseLease } = await import(pathToFileURL(path.resolve(bundlePath)).href)
  check('bundle exports tryReuseLease', typeof tryReuseLease, 'function')

  for (const value of [undefined, 0, '0']) {
    const secrets = { server_mode: 'official', server_token: 'test-token' }
    if (value !== undefined) secrets.frp_remote_port = value
    writeFileSync(path.join(dir, 'browserctl_secrets.json'), JSON.stringify(secrets))

    let timer = null
    const startedAt = Date.now()
    const outcome = await Promise.race([
      tryReuseLease().then(value => ({ value }), error => ({ error: String(error) })),
      new Promise(resolve => { timer = setTimeout(() => resolve({ timeout: true }), 1200) }),
    ])
    clearTimeout(timer)
    const label = 'frp_remote_port=' + String(value)
    check(label + ' -> no 100s wait', outcome.timeout, undefined)
    check(label + ' -> immediate null', outcome.value, null)
    check(label + ' -> no start spawn', existsSync(path.join(dir, 'browserctl_start.log')), false)
    check(label + ' -> fast return', Date.now() - startedAt < 1000, true)
  }

  const state = JSON.parse(readFileSync(path.join(dir, 'browserctl_state.json'), 'utf8'))
  check('first-claim guard keeps state untouched', state.tunnel_error, '尚未分配专属端口')
} catch (e) {
  bad++
  console.error('FAIL unexpected error:', e && (e.stack || e))
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  try { rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch {}
}

console.log(bad === 0 ? '\n结论: 全部通过' : '\n结论: ' + bad + ' 项失败')
process.exit(bad === 0 ? 0 : 1)
