// ---------- 电脑端本机端口只读预览授权 ----------
import { useEffect, useState } from 'react'
import { API_P } from '../const.js'
import { Svg } from '../icons.jsx'
import { Button } from '../ui.jsx'

export function LocalPortsCard({ t }) {
  const [grants, setGrants] = useState([])
  const [port, setPort] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function request(method, query = '') {
    const r = await fetch(API_P + '/browserctl-gate/local-ports' + query, {
      method,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    })
    const text = await r.text()
    let data = null
    try { data = JSON.parse(text) } catch {}
    if (!r.ok || !data || data.ok === false) throw new Error((data && data.error) || ('HTTP ' + r.status))
    return data
  }
  async function load() {
    try {
      const data = await request('GET')
      setGrants(Array.isArray(data.grants) ? data.grants : [])
      setError('')
    } catch (e) { setError(String(e.message || e)) }
  }
  useEffect(() => { if (!API_P) load() }, [])
  async function change(value, enabled) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const data = await request('POST', '?port=' + encodeURIComponent(value) + '&enabled=' + (enabled ? '1' : '0'))
      setGrants(Array.isArray(data.grants) ? data.grants : [])
      if (enabled) setPort('')
    } catch (e) { setError(String(e.message || e)) } finally { setBusy(false) }
  }
  // 授权只能在本机管理面板进行；手机远程页不显示管理入口。
  if (API_P) return null
  return (
    <div className="dshBrowserCtlCard">
      <div className="dshBrowserCtlCardHead" data-open="true" style={{ cursor: 'default' }}>
        {Svg.desk}
        <span>{t('localPortsTitle')}</span>
        <span style={{ fontWeight: 500, fontSize: 12, color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
          {grants.length ? String(grants.length) : t('localPortsOff')}
        </span>
      </div>
      <div className="dshBrowserCtlCardBody" data-open="true">
        <p style={{ margin: 0, fontSize: 12, lineHeight: '17px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
          {t('localPortsHint')}
        </p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            value={port}
            onChange={e => setPort(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            inputMode="numeric"
            placeholder={t('localPortsPlaceholder')}
            aria-label={t('localPortsPlaceholder')}
            disabled={busy}
            style={{ width: 110, height: 34, padding: '0 10px', borderRadius: 7, border: '1px solid var(--dsw-alias-stroke-primary,#3a3f4b)', background: 'var(--dsw-alias-bg-primary,#151517)', color: 'inherit', font: 'inherit' }}
          />
          <Button variant="primary" size="sm" disabled={busy || !/^[0-9]{1,5}$/.test(port)} onClick={() => change(port, true)}>
            {busy ? t('localPortsSaving') : t('localPortsAllow')}
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={load}>{t('pushRefresh')}</Button>
        </div>
        {error ? <p style={{ margin: 0, fontSize: 12, lineHeight: '17px', color: 'var(--dsw-alias-state-error-primary,#e5655c)' }}>{error}</p> : null}
        {grants.map(item => (
          <div key={item.port} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 34, borderTop: '1px solid var(--dsw-alias-stroke-secondary,#2a2c33)', paddingTop: 7 }}>
            <code style={{ flex: '1 1 auto' }}>127.0.0.1:{item.port}</code>
            <a href={'/browserctl-gate/local/' + item.port + '/'} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>{t('localPortsOpen')}</a>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => change(item.port, false)}>{t('localPortsRevoke')}</Button>
          </div>
        ))}
      </div>
    </div>
  )
}
