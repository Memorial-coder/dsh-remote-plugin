// ---------- 电脑名卡(闸机 /computer-name,2026-12-18) ----------
// 出码 URL 会带上这个名字,App 扫码后设备列表直接显示真名,不再全是「我的电脑」。
// 改名后已配对的旧条目靠 App 端 sysinfo 自动升级,无需重扫。
import { useState, useEffect } from 'react'
import { API_P } from '../const.js'
import { Svg } from '../icons.jsx'
import { Button } from '../ui.jsx'

export function ComputerNameCard({ t, disabled }) {
  const [name, setName] = useState('')
  const [effName, setEffName] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    let alive = true
    fetch(API_P + '/browserctl/api/computer-name', { cache: 'no-store' })
      .then(r => r.json().catch(() => ({})))
      .then(j => {
        if (!alive) return
        if (j && j.ok) {
          setName(j.computer_name || '')
          setEffName(j.name || '')
          setLoaded(true)
        } else {
          setErr((j && j.error) || t('cnFail'))
        }
      })
      .catch(() => { if (alive) setErr(t('cnFail')) })
    return () => { alive = false }
  }, [])
  async function save() {
    if (disabled || busy) return
    setBusy(true); setErr(''); setSaved(false)
    try {
      const r = await fetch(API_P + '/browserctl/api/computer-name?name='
        + encodeURIComponent(name.trim()), { method: 'POST', cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (j && j.ok) {
        setName(j.computer_name || '')
        setEffName(j.name || '')
        setSaved(true)
        setTimeout(() => setSaved(false), 2000)
      } else {
        setErr((j && j.error) || t('cnFail'))
      }
    } catch (e) {
      setErr(t('cnFail'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="dshBrowserCtlCard">
      <div className="dshBrowserCtlCardHead" data-open="true" style={{ cursor: 'default' }}>
        {Svg.lock}
        <span>{t('cnTitle')}</span>
        <span style={{
          fontWeight: 500, fontSize: 12,
          color: 'var(--dsw-alias-label-tertiary,#8b8f98)',
        }}>{loaded && effName ? t('cnCurrent').replace('{n}', effName) : t('sdLoading')}</span>
      </div>
      <div className="dshBrowserCtlCardBody" data-open="true">
        <div className="dshBrowserCtlActions">
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={t('cnPlaceholder')}
            maxLength={40}
            disabled={disabled || busy}
            onKeyDown={e => { if (e.key === 'Enter') save() }}
            style={{
              flex: 1, minWidth: 0, padding: '7px 10px', fontSize: 13,
              borderRadius: 8, border: '1px solid var(--dsw-alias-border-secondary,#3a3f4b)',
              background: 'transparent', color: 'inherit',
            }}
          />
          <Button variant="primary" size="sm" disabled={disabled || busy} onClick={save}>
            {busy ? t('cnSaving') : (saved ? t('cnSaved') : t('cnSave'))}
          </Button>
        </div>
        {err && (
          <p style={{ margin: 0, fontSize: 12, lineHeight: '17px', color: 'var(--dsw-alias-state-error-primary,#e5655c)' }}>{err}</p>
        )}
        <p style={{ margin: 0, fontSize: 12, lineHeight: '17px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
          {t('cnHint')}
        </p>
      </div>
    </div>
  )
}
