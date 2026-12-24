// ---------- 2FA(TOTP)卡 ----------
// 纯搬移自 client.jsx,零逻辑改动。MS_AUTHENTICATOR_URL 指验证器官方下载页。

import { useState, useEffect } from 'react'
import { MS_AUTHENTICATOR_URL, API_P } from '../const.js'
import { kickViaGate } from '../actions.js'
import { useToast } from '../hooks.js'
import { Svg } from '../icons.jsx'
import { Button } from '../ui.jsx'
import { localOnlyNotice } from './webpair.jsx'
import { copyText } from '../clipboard.js'

export function TotpCard({ t, reloadToken, onRefresh, disabled }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(true) // 独立页签内默认展开
  // P2-3(2026-12-20 审计):以前 toggle 失败只写进 data.error,渲染从不读它——
  // 远程面板点「启用 2FA」收到 403 后界面毫无反馈。独立 err + remoteDenied 两态:
  // 403 = 本机限定,按钮禁用并给出明确文案;其它错误原文展示。
  const [err, setErr] = useState('')
  const [remoteDenied, setRemoteDenied] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const [recoveryCodes, setRecoveryCodes] = useState([])
  const anyBusy = disabled || busy || remoteDenied
  useEffect(() => {
    let alive = true
    fetch(API_P + '/browserctl/api/totp', { cache: 'no-store' })
      .then(r => r.text().then(tx => {
        let j = null
        try { j = JSON.parse(tx) } catch { j = { error: 'HTTP ' + r.status } }
        return { r, j }
      }))
      .then(({ r, j }) => {
        if (!alive) return
        setData(j)
        if (r && r.status === 403) {
          setRemoteDenied(true)
          setErr(localOnlyNotice(t))
        } else if (j && j.local === false) {
          // 远程 /api/totp 现在返回 local:false 的脱敏状态(200),不再靠点击后 403 才知道。
          setRemoteDenied(true)
          setErr(localOnlyNotice(t))
        } else if (j && j.error) {
          setErr(String(j.error))
        } else {
          setRemoteDenied(false)
          setErr('')
        }
      })
      .catch(() => { if (alive) setErr(t('sdLoadFail')) })
    return () => { alive = false }
  }, [reloadToken, retryTick]) // eslint 口径同其它卡:t 由宿主绑定,不参与重拉依赖

  async function toggle(enable, reset) {
    if (remoteDenied) { setErr(localOnlyNotice(t)); return }
    setBusy(true)
    setErr('')
    try {
      // DSH webServer 排空请求体:参数走查询串
      const q = new URLSearchParams({ enabled: enable ? '1' : '0', reset: reset ? '1' : '0' }).toString()
      const r = await fetch(API_P + '/browserctl/api/totp-toggle?' + q, { cache: 'no-store' })
      let j = {}
      try { j = await r.json() } catch { j = { ok: false, error: 'HTTP ' + r.status } }
      if (r.status === 403) {
        setRemoteDenied(true)
        setErr(localOnlyNotice(t))
      } else if (j && j.ok) {
        setErr('')
        if (Array.isArray(j.recoveryCodes) && j.recoveryCodes.length) setRecoveryCodes(j.recoveryCodes)
        else if (!enable) setRecoveryCodes([])
        onRefresh()
      } else {
        setErr((j && j.error) || ('HTTP ' + r.status))
        // 保留原 data.error 兼容路径(旧 host 直接把错误塞进数据对象)
        if (j && j.error) setData(d => ({ ...(d || {}), error: j.error }))
      }
    } catch (e) {
      setErr(String((e && e.message) || e))
    } finally {
      setBusy(false)
    }
  }

  // B1:原 TotpCard.kick() 死代码已删(0 引用,kick 双通道统一走 kickViaGate,见 DevicesSection)

  const errText = err || (data && data.error) || ''
  const sessions = Array.isArray(data?.sessions) ? data.sessions : []
  const status = data
    ? (data.enabled
        ? (sessions.length > 0 ? t('totpOn') + ' · ' + t('devicesOnline').replace('{n}', sessions.length) : t('totpOn'))
        : t('totpOff'))
    : '…'
  const [copiedSecret, setCopiedSecret] = useToast(1600) // B1 useToast
  const [copiedRecovery, setCopiedRecovery] = useToast(1600)
  // P2(2026-12-10 测试报告):关闭 2FA=撤掉 30 天设备信任防线,两段式 armed 确认
  // (与设备卡 kickConfirm/SigEnforce 同口径:2.6s 无二次点击自动复位)
  const [disableConfirm, setDisableConfirm] = useState(false)
  useEffect(() => {
    if (!disableConfirm) return
    const id = setTimeout(() => setDisableConfirm(false), 2600)
    return () => clearTimeout(id)
  }, [disableConfirm])

  return (
    <div className="dshBrowserCtlCard">
      <button
        type="button"
        className="dshBrowserCtlCardHead"
        data-open={open ? 'true' : 'false'}
        onClick={() => setOpen(o => !o)}
      >
        {Svg.lock}
        <span>{t('totpTitle')}</span>
        <span style={{
          fontWeight: 500,
          fontSize: 12,
          color: data?.enabled ? 'var(--dsw-alias-state-success-primary,#34b371)' : 'var(--dsw-alias-label-tertiary,#8b8f98)',
        }}>{status}</span>
        <span className="dshBrowserCtlCardArrow" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M4 2.5 7.5 6 4 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      <div className="dshBrowserCtlCardBody" data-open={open}>
        <p style={{ margin: 0, fontSize: 12, lineHeight: '17px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
          {t('totpHintShort')}
        </p>
        <p style={{ margin: 0, fontSize: 12, lineHeight: '17px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
          {t('totpAppHint')}{' '}
          <a href={MS_AUTHENTICATOR_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--dsw-alias-accent-strong,#4da3ff)' }}>{t('totpAppLink')}</a>
        </p>
        {data?.enabled && (
          <p style={{ margin: 0, fontSize: 12, lineHeight: '17px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
            {t('totpRecoveryRemaining').replace('{n}', String(data.recoveryRemaining == null ? 0 : data.recoveryRemaining)).replace('{total}', String(data.recoveryTotal || 8))}
          </p>
        )}
        {data?.enabled && data?.svg && (
          <div className="dshBrowserCtlTotpQr">
            <img alt={t('totpBind')} src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data.svg)} />
          </div>
        )}
        {data?.secret && (
          <div className="dshBrowserCtlSecretRow">
            <div className="dshBrowserCtlSecret" title={data.secret}>{t('totpSecretLabel')}: {data.secret}</div>
            <Button variant="ghost" size="sm" onClick={() => {
              copyText(data.secret).then(ok => { if (ok) setCopiedSecret(true) })
            }}>{copiedSecret ? t('copied') : t('copySecret')}</Button>
          </div>
        )}
        {disableConfirm && (
          <p style={{ margin: 0, fontSize: 12, lineHeight: '17px', color: 'var(--dsw-alias-state-warning-primary,#c78d33)' }}>
            {t('totpDisableWarn')}
          </p>
        )}
        <div className="dshBrowserCtlActions">
          {data?.enabled ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                className="dshBrowserCtlBtnDangerSoft"
                disabled={anyBusy}
                onClick={() => { if (!disableConfirm) { setDisableConfirm(true); return } setDisableConfirm(false); toggle(false) }}
              >
                {disableConfirm ? t('totpDisableConfirm') : t('totpDisable')}
              </Button>
              <Button variant="secondary" size="sm" disabled={anyBusy} onClick={() => { setDisableConfirm(false); toggle(true, true) }}>{t('totpReset')}</Button>
            </>
          ) : (
            <Button variant="primary" size="sm" disabled={anyBusy || !data} onClick={() => toggle(true)}>{t('totpEnable')}</Button>
          )}
        </div>
        {recoveryCodes.length > 0 && (
          <div className="dshBrowserCtlRecoveryBox" role="note">
            <div style={{ fontSize: 13, fontWeight: 600 }}>{t('totpRecoveryTitle')}</div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-warning-primary,#c78d33)' }}>{t('totpRecoveryOnce')}</p>
            <div className="dshBrowserCtlRecoveryCodes">
              {recoveryCodes.map(c => <code key={c}>{c}</code>)}
            </div>
            <div className="dshBrowserCtlActions">
              <Button variant="secondary" size="sm" onClick={() => {
                copyText(recoveryCodes.join('\n')).then(ok => { if (ok) setCopiedRecovery(true) })
              }}>{copiedRecovery ? t('totpRecoveryCopied') : t('totpRecoveryCopy')}</Button>
              <Button variant="secondary" size="sm" onClick={() => setRecoveryCodes([])}>{t('totpRecoverySaved')}</Button>
            </div>
          </div>
        )}
        {errText && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <p role="alert" style={{
              margin: 0, flex: '1 1 140px', fontSize: 12, lineHeight: '17px',
              color: 'var(--dsw-alias-state-error-primary,#e5655c)',
            }}>{errText}</p>
            {!remoteDenied && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => {
                setErr('')
                setRetryTick(x => x + 1)
              }}>{t('refresh')}</Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
