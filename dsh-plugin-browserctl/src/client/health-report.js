// 连接体检（2026-12-24）：把 status / sysinfo / sig-health / server/me 四个只读接口
// 合并成逐跳结论。纯函数，方便单测；不碰网络，不输出 token/cookie。

function fill(text, vars) {
  let s = String(text == null ? '' : text)
  for (const k of Object.keys(vars || {})) s = s.split('{' + k + '}').join(String(vars[k]))
  return s
}

function msg(t, key) { return typeof t === 'function' ? t(key) : key }

export function buildHealthReport(sources, t) {
  const status = sources && sources.status || { http: 0, j: {}, error: '' }
  const sysinfo = sources && sources.sysinfo || { http: 0, j: {}, error: '' }
  const health = sources && sources.health || { http: 0, j: {}, error: '' }
  const account = sources && sources.account || { http: 0, j: {}, error: '' }
  const s = status.j || {}
  const h = health.j || {}
  const a = account.j || {}
  const sysHost = sysinfo.j && sysinfo.j.ok === true && sysinfo.j.sysinfo ? sysinfo.j.sysinfo : null
  const link = sysHost && sysHost.link && typeof sysHost.link === 'object' ? sysHost.link : {}
  const checks = []

  const hostOk = status.http === 200 && status.j && typeof status.j.forwarder === 'boolean'
  checks.push({
    key: 'host',
    state: hostOk ? 'ok' : 'fail',
    label: msg(t, 'healthCheckHost'),
    detail: hostOk
      ? fill(msg(t, 'healthHostDetail'), { v: (s.host && s.host.version) || '?' })
      : (status.error || msg(t, 'healthHostFail')),
  })

  const gateReachable = s.forwarder === true
  let gateState = 'fail'
  let gateDetail = s.startError || msg(t, 'healthGateFail')
  if (gateReachable) {
    if (health.http === 200 && h.ok === true) {
      gateState = 'ok'
      gateDetail = fill(msg(t, 'healthGateDetail'), {
        pid: h.pid == null ? '?' : h.pid,
        sessions: h.sessions == null ? '?' : h.sessions,
      })
    } else {
      gateState = 'warn'
      gateDetail = health.error || h.error || msg(t, 'healthGateWarn')
    }
  }
  checks.push({ key: 'gate', state: gateState, label: msg(t, 'healthCheckGate'), detail: gateDetail })

  const tun = s.tunnel || {}
  let tunnelState = tun.ok === true ? 'ok' : (tun.pending ? 'warn' : 'fail')
  let tunnelDetail = fill(msg(t, 'healthTunnelDetail'), {
    port: tun.port || link.remotePort || '?',
  })
  if (tun.ok !== true) tunnelDetail = (tun.pending ? msg(t, 'healthTunnelPending') : (tun.error || msg(t, 'healthTunnelFail'))) + ' · ' + tunnelDetail
  checks.push({ key: 'tunnel', state: tunnelState, label: msg(t, 'healthCheckTunnel'), detail: tunnelDetail })

  let dshState = 'warn'
  let dshDetail = sysinfo.error || msg(t, 'healthDshUnknown')
  if (sysHost) {
    dshState = link.dshOk === true ? 'ok' : 'fail'
    dshDetail = link.dshOk === true ? msg(t, 'healthDshDetail') : msg(t, 'healthDshFail')
  }
  checks.push({ key: 'dsh', state: dshState, label: msg(t, 'healthCheckDsh'), detail: dshDetail })

  const accountReachable = account.http === 200 && a.ok === true
  const accountState = accountReachable ? (a.loggedIn ? 'ok' : 'warn') : 'fail'
  const accountDetail = accountReachable
    ? (a.loggedIn ? msg(t, 'healthAccountLogged') : msg(t, 'healthAccountGuest'))
    : (a.error || account.error || msg(t, 'healthAccountFail'))
  checks.push({ key: 'account', state: accountState, label: msg(t, 'healthCheckAccount'), detail: accountDetail })

  const startup = h.startupDiag && typeof h.startupDiag === 'object' ? h.startupDiag : null
  if (startup) {
    for (const source of Object.keys(startup)) {
      const item = startup[source]
      if (!item || !item.code) continue
      checks.push({
        key: 'startup-' + source,
        state: 'warn',
        label: msg(t, 'healthCheckStartup') + ' (' + source + ')',
        detail: [item.message, item.hint].filter(Boolean).join(' · ') || String(item.code),
      })
    }
  }

  const overall = checks.some(c => c.state === 'fail') ? 'fail'
    : checks.some(c => c.state === 'warn') ? 'warn' : 'ok'
  const at = Number(sources && sources.at) || Date.now()
  const lines = [
    'DSH Remote ' + msg(t, 'healthTitle') + ' ' + new Date(at).toISOString(),
    msg(t, overall === 'ok' ? 'healthOverallOk' : overall === 'warn' ? 'healthOverallWarn' : 'healthOverallFail'),
    '',
    ...checks.map(c => '[' + c.state + '] ' + c.label + ': ' + c.detail),
  ]
  return { at, checks, overall, text: lines.join('\n') }
}
