// ---------- 同账号网页一键配对卡（webpair） ----------
// 契约：docs/notes/同账号网页一键配对-设计.md
// 面板职责（安全边界）：显示本机总开关、待同意申请、已授权账号；同意/拒绝/移除全部
// 由用户在这里显式点击 —— 网页端永远无法自行完成绑定（「首次同步必须在闸机点同意」）。
// 状态源：闸机 /webpair/admin（host 代持管理令牌转发），服务器是绑定表权威源。

import { useState, useEffect } from 'react'
import { API_P } from '../const.js'
import { Svg } from '../icons.jsx'
import { Button } from '../ui.jsx'

const BASE = API_P + '/browserctl/api/webpair'

export function WebpairCard({ t, reloadToken, disabled }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState('')      // '' | 'toggle' | uid
  const [err, setErr] = useState('')
  const [confirmUid, setConfirmUid] = useState('')   // 移除授权两段式确认

  const load = () => {
    fetch(BASE, { cache: 'no-store' })
      .then(r => r.json().catch(() => ({})))
      .then(j => { if (j && j.ok) setData(j); else setErr((j && j.error) || t('wpLoadFail')) })
      .catch(() => setErr(t('wpLoadFail')))
  }

  // 打开即读 + 12s 轮询：网页点「连接」后电脑端要能自己冒出同意卡
  useEffect(() => {
    let alive = true
    const tick = () => {
      if (!alive) return
      fetch(BASE, { cache: 'no-store' })
        .then(r => r.json().catch(() => ({})))
        .then(j => { if (alive && j && j.ok) { setData(j); setErr('') } })
        .catch(() => {})
    }
    tick()
    const timer = setInterval(tick, 12000)
    return () => { alive = false; clearInterval(timer) }
  }, [reloadToken])

  async function post(body, tag) {
    if (disabled || busy) return
    setBusy(tag); setErr('')
    try {
      const r = await fetch(BASE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
      })
      const j = await r.json().catch(() => ({}))
      if (!j || !j.ok) { setErr((j && j.error) || t('wpActionFail')); return }
      if (body.action === 'toggle') setData(d => ({ ...(d || {}), enabled: !!body.enabled }))
      load()
    } catch (e) {
      setErr(t('wpActionFail'))
    } finally {
      setBusy('')
      setConfirmUid('')
    }
  }

  const enabled = !!(data && data.enabled)
  const pending = (data && Array.isArray(data.pending)) ? data.pending : []
  const bindings = (data && Array.isArray(data.bindings)) ? data.bindings : []

  return (
    <div className="dshBrowserCtlCard">
      <div className="dshBrowserCtlCardHead" data-open="true" style={{ cursor: 'default' }}>
        {Svg.lock}
        <span>{t('wpTitle')}</span>
        <span style={{
          fontWeight: 500, fontSize: 12,
          color: enabled
            ? 'var(--dsw-alias-label-secondary,#b6bac2)'
            : 'var(--dsw-alias-label-tertiary,#8b8f98)',
        }}>{data === null ? t('wpLoading') : (enabled ? t('wpOn') : t('wpOff'))}</span>
        {pending.length > 0 && (
          <span style={{
            marginLeft: 'auto', fontSize: 11, fontWeight: 600, lineHeight: '16px',
            padding: '1px 7px', borderRadius: 8,
            background: 'var(--dsw-alias-state-warning-primary,#e0a33e)',
            color: '#1b1d22',
          }}>{t('wpPendingTag').replace('{n}', pending.length)}</span>
        )}
      </div>
      <div className="dshBrowserCtlCardBody" data-open="true">
        <div className="dshBrowserCtlActions">
          <Button variant={enabled ? 'secondary' : 'primary'} size="sm"
            disabled={disabled || busy === 'toggle'}
            onClick={() => post({ action: 'toggle', enabled: !enabled }, 'toggle')}>
            {busy === 'toggle'
              ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('wpSaving')}</>)
              : (enabled ? t('wpDisable') : t('wpEnable'))}
          </Button>
        </div>

        {/* 待同意申请：网页发起后这里冒出来，必须人工点同意 */}
        {pending.map(p => (
          <div key={p.uid} style={{
            display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
            padding: '8px 0', borderTop: '1px solid var(--dsw-alias-border-l2,#2a2c33)',
          }}>
            <span style={{ flex: '1 1 140px', minWidth: 0, fontSize: 12, lineHeight: '17px',
              color: 'var(--dsw-alias-label-primary,#e7e9ee)', wordBreak: 'break-all' }}>
              {p.email || p.uid.slice(0, 12)}
            </span>
            <Button variant="primary" size="sm" disabled={disabled || !!busy}
              onClick={() => post({ action: 'approve', uid: p.uid }, p.uid)}>
              {busy === p.uid ? t('wpWorking') : t('wpApprove')}
            </Button>
            <Button variant="secondary" size="sm" disabled={disabled || !!busy}
              onClick={() => post({ action: 'deny', uid: p.uid }, p.uid)}>
              {t('wpDeny')}
            </Button>
          </div>
        ))}

        {/* 已授权账号：可在此移除（服务端绑定表权威删除，下次心跳同步） */}
        {bindings.length > 0 && (
          <div style={{ borderTop: '1px solid var(--dsw-alias-border-l2,#2a2c33)', paddingTop: 8 }}>
            <p style={{ margin: '0 0 4px', fontSize: 11, lineHeight: '16px',
              color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
              {t('wpBoundHint').replace('{n}', bindings.length)}
            </p>
            {bindings.map(b => (
              <div key={b.uid} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: '17px',
                  color: 'var(--dsw-alias-label-secondary,#b6bac2)', wordBreak: 'break-all' }}>
                  {b.email || b.uid.slice(0, 12)}
                </span>
                <Button variant="secondary" size="sm" disabled={disabled || !!busy}
                  onClick={() => {
                    if (confirmUid !== b.uid) { setConfirmUid(b.uid); return }
                    post({ action: 'revoke', uid: b.uid }, b.uid)
                  }}>
                  {busy === b.uid ? t('wpWorking')
                    : (confirmUid === b.uid ? t('wpRevokeConfirm') : t('wpRevoke'))}
                </Button>
              </div>
            ))}
          </div>
        )}

        {err && (
          <p style={{ margin: 0, fontSize: 12, lineHeight: '17px',
            color: 'var(--dsw-alias-state-error-primary,#e5655c)' }}>{err}</p>
        )}
        <p style={{ margin: 0, fontSize: 12, lineHeight: '17px',
          color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
          {t('wpHint')}
        </p>
      </div>
    </div>
  )
}