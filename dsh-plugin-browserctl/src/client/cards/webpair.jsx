// ---------- 同账号网页一键配对（webpair，连接页第三分段） ----------
// 契约：docs/notes/同账号网页一键配对-设计.md
// 2026-12-03 从「安全」页整体迁入连接页分段（用户反馈：审批是连接动作，不该藏在
// 安全页里单独一张卡；且原 12s 轮询 + 60s 心跳让申请迟到一分钟）。现在：
//   - 数据轮询（3s）与动作提交都在 overlay（wpData/wpBusy）——分段角标和顶部页签
//     计数在任何页签/分段下都要亮，所以轮询必须挂在 overlay 层；
//   - 闸机侧另有 5s 直拉服务端的轻量轮询（gate/serve.py _webpair_poll_tick），
//     网页点「请求配对」≈几秒内这里就冒出来；
//   - 本组件只负责呈现：状态行 + 开关 + 待同意申请 + 已授权账号 + 提示。
// 安全边界不变：同意/拒绝/移除全部由用户在这里显式点击，网页端永远无法自行完成绑定。

import { useState } from 'react'
import { Svg } from '../icons.jsx'
import { Button } from '../ui.jsx'

export function WebpairBody({ t, data, busy, err, disabled, onAct }) {
  const [confirmUid, setConfirmUid] = useState('')   // 移除授权两段式确认

  const enabled = !!(data && data.enabled)
  const pending = (data && Array.isArray(data.pending)) ? data.pending : []
  const bindings = (data && Array.isArray(data.bindings)) ? data.bindings : []

  const act = (body, tag) => Promise.resolve(onAct(body, tag)).then(ok => {
    if (ok !== false) setConfirmUid('')
    return ok
  })

  return (
    <div>
      {/* 状态行：标题 + 开关状态 + 待同意角标（原卡头，迁入分段后保留一行轻头） */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        <span style={{ display: 'inline-flex', color: 'var(--dsw-alias-label-secondary,#b6bac2)' }} aria-hidden="true">{Svg.lock}</span>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--dsw-alias-label-primary,#e7e9ee)' }}>{t('wpTitle')}</span>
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

      <div className="dshBrowserCtlActions">
        <Button variant={enabled ? 'secondary' : 'primary'} size="sm"
          disabled={disabled || busy === 'toggle'}
          onClick={() => act({ action: 'toggle', enabled: !enabled }, 'toggle')}>
          {busy === 'toggle'
            ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('wpSaving')}</>)
            : (enabled ? t('wpDisable') : t('wpEnable'))}
        </Button>
      </div>

      {/* 待同意申请：网页发起后这里几秒内冒出来，必须人工点同意 */}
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
            onClick={() => act({ action: 'approve', uid: p.uid }, p.uid)}>
            {busy === p.uid
              ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('wpWorking')}</>)
              : t('wpApprove')}
          </Button>
          <Button variant="secondary" size="sm" disabled={disabled || !!busy}
            onClick={() => act({ action: 'deny', uid: p.uid }, p.uid)}>
            {busy === p.uid
              ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('wpWorking')}</>)
              : t('wpDeny')}
          </Button>
        </div>
      ))}

      {/* 空态：已读到数据且没有待同意申请时给一句，不再是一块空白 */}
      {data && pending.length === 0 && (
        <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: '17px',
          color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>{t('wpNone')}</p>
      )}

      {/* 已授权账号：可在此移除（服务端绑定表权威删除，下次心跳/轮询同步） */}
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
                  act({ action: 'revoke', uid: b.uid }, b.uid)
                }}>
                {busy === b.uid
                  ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('wpWorking')}</>)
                  : (confirmUid === b.uid ? t('wpRevokeConfirm') : t('wpRevoke'))}
              </Button>
            </div>
          ))}
        </div>
      )}

      {err && (
        <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: '17px',
          color: 'var(--dsw-alias-state-error-primary,#e5655c)' }}>{err}</p>
      )}
      <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: '17px',
        color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
        {t('wpHint')}
      </p>
    </div>
  )
}
