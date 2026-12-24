// 连接体检卡（2026-12-24）：只读聚合已有四接口，不新增会改设置的动作。
import { useEffect, useState } from 'react'
import { API_P } from '../const.js'
import { Button } from '../ui.jsx'
import { copyText } from '../clipboard.js'
import { buildHealthReport } from '../health-report.js'

async function readHealthJson(path) {
  try {
    const r = await fetch(API_P + path, { cache: 'no-store' })
    const j = await r.json().catch(() => ({}))
    return { http: r.status, j, error: '' }
  } catch (e) {
    return { http: 0, j: {}, error: String((e && e.message) || e) }
  }
}

export function HealthCheckCard({ t, onOpenConnect }) {
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [copyState, setCopyState] = useState('')

  async function run() {
    if (busy) return
    setBusy(true)
    setCopyState('')
    const [status, sysinfo, health, account] = await Promise.all([
      readHealthJson('/browserctl/api/status'),
      readHealthJson('/browserctl/api/sysinfo'),
      readHealthJson('/browserctl/api/sig-health'),
      readHealthJson('/browserctl/api/server/me'),
    ])
    setReport(buildHealthReport({ status, sysinfo, health, account, at: Date.now() }, t))
    setBusy(false)
  }
  useEffect(() => { run() }, [])

  async function copyDiagnostics() {
    if (!report) return
    const ok = await copyText(report.text)
    setCopyState(ok ? t('healthCopied') : t('healthCopyFail'))
  }

  const overallText = report ? t(report.overall === 'ok' ? 'healthOverallOk'
    : report.overall === 'warn' ? 'healthOverallWarn' : 'healthOverallFail') : ''
  const stateText = s => s === 'ok' ? t('healthStateOk') : s === 'warn' ? t('healthStateWarn') : t('healthStateFail')
  return (
    <div className="dshBrowserCtlCard">
      <div className="dshBrowserCtlCardHead" data-open="true" style={{ cursor: 'default' }}>
        <span>{t('healthTitle')}</span>
        <span className="dshBrowserCtlHealthOverall" data-state={report ? report.overall : ''}>{overallText}</span>
      </div>
      <div className="dshBrowserCtlCardBody" data-open="true">
        <p className="dshBrowserCtlHealthSub">{t('healthSub')}</p>
        {!report ? <p className="dshBrowserCtlHealthSub">{t('healthRunning')}</p> : report.checks.map(c => (
          <div className="dshBrowserCtlHealthRow" data-state={c.state} key={c.key}>
            <span className="dshBrowserCtlHealthState">{stateText(c.state)}</span>
            <span className="dshBrowserCtlHealthLabel">{c.label}</span>
            <span className="dshBrowserCtlHealthDetail">{c.detail}</span>
          </div>
        ))}
        <div className="dshBrowserCtlActions">
          <Button variant="secondary" size="sm" disabled={busy} onClick={run}>{busy ? t('healthRunning') : t('healthRun')}</Button>
          <Button variant="secondary" size="sm" disabled={!report} onClick={copyDiagnostics}>{t('healthCopy')}</Button>
          {report && report.overall !== 'ok' && onOpenConnect
            ? <Button variant="secondary" size="sm" onClick={onOpenConnect}>{t('healthOpenConnect')}</Button> : null}
        </div>
        {copyState ? <p className="dshBrowserCtlHealthSub">{copyState}</p> : null}
      </div>
    </div>
  )
}
