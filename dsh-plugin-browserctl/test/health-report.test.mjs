// 连接体检纯函数：逐跳状态与整体结论（2026-12-24）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHealthReport } from '../src/client/health-report.js'

const t = key => ({
  healthGateDetail: 'PID {pid} · active sessions {sessions}',
  healthTunnelDetail: 'Remote port {port}',
}[key] || key)
const good = () => ({
  status: { http: 200, j: { forwarder: true, host: { version: '1.0.97' }, tunnel: { ok: true, port: 12345, pending: false } } },
  sysinfo: { http: 200, j: { ok: true, sysinfo: { link: { dshOk: true, remotePort: 12345 } } } },
  health: { http: 200, j: { ok: true, pid: 4321, sessions: 2, startupDiag: null } },
  account: { http: 200, j: { ok: true, loggedIn: true } },
  at: 1700000000000,
})

test('全链路通过时整体 ok，五跳齐全且诊断文本包含结论', () => {
  const r = buildHealthReport(good(), t)
  assert.equal(r.overall, 'ok')
  assert.deepEqual(r.checks.map(c => c.key), ['host', 'gate', 'tunnel', 'dsh', 'account'])
  assert.ok(r.checks.every(c => c.state === 'ok'))
  assert.match(r.checks[1].detail, /4321/)
  assert.match(r.checks[2].detail, /12345/)
  assert.match(r.text, /healthOverallOk/)
  assert.match(r.text, /healthCheckTunnel/)
})

test('隧道 pending 是注意，闸机/宿主失败是异常', () => {
  const pending = good()
  pending.status.j.tunnel = { ok: false, pending: true, port: 12345 }
  assert.equal(buildHealthReport(pending, t).overall, 'warn')
  assert.equal(buildHealthReport(pending, t).checks.find(c => c.key === 'tunnel').state, 'warn')

  const down = good()
  down.status = { http: 0, j: {}, error: 'offline' }
  const r = buildHealthReport(down, t)
  assert.equal(r.overall, 'fail')
  assert.equal(r.checks.find(c => c.key === 'host').state, 'fail')
  assert.equal(r.checks.find(c => c.key === 'gate').state, 'fail')
})

test('遥测失败不冒充 DSH 正常；未登录只提醒；启动诊断进入清单', () => {
  const noSys = good()
  noSys.sysinfo = { http: 0, j: {}, error: 'timeout' }
  assert.equal(buildHealthReport(noSys, t).checks.find(c => c.key === 'dsh').state, 'warn')

  const guest = good()
  guest.account.j.loggedIn = false
  const rg = buildHealthReport(guest, t)
  assert.equal(rg.overall, 'warn')
  assert.equal(rg.checks.find(c => c.key === 'account').state, 'warn')

  const diag = good()
  diag.health.j.startupDiag = { frpc: { code: 'antivirus_blocked', canRetry: true, message: 'frpc blocked', hint: 'allow in antivirus' } }
  const rd = buildHealthReport(diag, t)
  assert.equal(rd.overall, 'warn')
  assert.equal(rd.checks.some(c => c.key === 'startup-frpc' && c.detail.includes('allow in antivirus')), true)
  assert.ok(!rd.text.includes('token') && !rd.text.includes('cookie'))
})
