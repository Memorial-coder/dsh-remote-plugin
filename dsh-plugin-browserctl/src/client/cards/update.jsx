// ---------- 一键自更新按钮(本地目录解压/link 安装形态专用) ----------
// 测试副本(IS_TEST)不渲染本按钮(调用点判断)。
// 进度(2026-12-17 用户反馈「更新看不见进度」):POST 仍是一次性结果来源,另开
// GET /update-apply/status 每 600ms 轮询 host 半的进度快照画百分比进度条;
// 面板关了再开时若任务还在跑,挂载时查一次 status 自动续上进度。

import { useEffect, useRef, useState } from 'react'
import { IS_TEST, API_P } from '../const.js'
import { Button } from '../ui.jsx'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'

const PHASE_KEY = {
  stopping: 'updPhaseStop',
  downloading: 'updPhaseDownload',
  unpacking: 'updPhaseVerify',
  copying: 'updPhaseCopy',
}

export function UpdateApplyButton({ t, latest, variant, onApplied }) {
  const [state, setState] = useState('idle') // idle|loading|done|error
  const [errMsg, setErrMsg] = useState('')
  const [prog, setProg] = useState(null)     // { phase, pct } | null
  const pollRef = useRef(null)

  const stopPoll = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null } }
  // 卸载即停轮询(POST 本身继续在 host 半跑完,不受面板开关影响)
  useEffect(() => () => stopPoll(), [])

  async function pollTick() {
    try {
      const r = await fetch(API_P + '/browserctl/api/update-apply/status', { cache: 'no-store' })
      const j = await r.json().catch(() => null)
      if (j && j.ok) setProg({ phase: j.phase || '', pct: typeof j.pct === 'number' ? j.pct : -1 })
    } catch (e) { /* 下一轮再试 */ }
  }

  // 挂载时查一拍:上次面板关掉后任务还在跑 → 直接续上进度,不再傻等丢失的 POST
  useEffect(() => {
    let alive = true
    fetch(API_P + '/browserctl/api/update-apply/status', { cache: 'no-store' })
      .then(r => r.json().catch(() => null))
      .then(j => {
        if (!alive || !j || !j.ok || !j.applying) return
        setState('loading')
        setProg({ phase: j.phase || 'downloading', pct: typeof j.pct === 'number' ? j.pct : -1 })
        if (!pollRef.current) pollRef.current = setInterval(pollTick, 600)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  async function apply() {
    if (state === 'loading') return
    setState('loading')
    setErrMsg('')
    setProg({ phase: 'stopping', pct: 2 })
    stopPoll()
    pollRef.current = setInterval(pollTick, 600)
    try {
      const r = await fetch(API_P + '/browserctl/api/update-apply', { method: 'POST', cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      stopPoll()
      setProg(null)
      if (j && j.ok) {
        setState('done')
        if (onApplied) onApplied(j)
      } else {
        setState('error')
        setErrMsg((j && j.error) || ('HTTP ' + r.status))
      }
    } catch (e) {
      stopPoll()
      setProg(null)
      setState('error')
      setErrMsg(String((e && e.message) || e))
    }
  }

  const pctText = prog && typeof prog.pct === 'number' && prog.pct >= 0 ? (prog.pct + '%') : ''
  const phaseText = prog ? t(PHASE_KEY[prog.phase] || 'updPhaseDownload') : ''
  const btn = (
    <Tooltip label={state === 'done' ? t('updateApplyDone').replace('{v}', latest) : t('updateApplyTip')}>
      <Button
        variant={variant || 'primary'}
        size="sm"
        disabled={state === 'loading' || state === 'done'}
        onClick={apply}
      >
        {state === 'loading'
          ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {phaseText || t('updateApplying')}{pctText ? ' ' + pctText : ''}</>)
          : state === 'done'
            ? t('updateApplyDone').replace('{v}', latest)
            : t('updateApplyBtn').replace('{v}', latest)}
      </Button>
    </Tooltip>
  )
  const bar = state === 'loading' && prog ? (
    <div style={{ marginTop: 6, width: '100%' }}>
      <div style={{ height: 6, borderRadius: 3, background: 'var(--dsw-alias-fill-secondary,#2a2d33)', overflow: 'hidden' }}>
        <div style={{
          height: '100%', borderRadius: 3,
          width: (prog.pct >= 0 ? Math.max(2, Math.min(100, prog.pct)) : 34) + '%',
          background: 'var(--dsw-alias-accent-primary,var(--dshb-accent,#4c8bf5))',
          transition: 'width .25s linear',
        }} />
      </div>
      <div style={{ marginTop: 4, fontSize: 11, color: 'var(--dsw-alias-label-tertiary,#8b8f98)', textAlign: 'center' }}>
        {phaseText}{pctText ? ' · ' + pctText : ''}
      </div>
    </div>
  ) : null
  if (state === 'error' && errMsg) {
    return (
      <span className="dshBrowserCtlUpdateErrWrap">
        {btn}
        <span className="dshBrowserCtlAboutUpdateErr">{errMsg}</span>
      </span>
    )
  }
  return (
    <span style={{ display: 'inline-block', minWidth: 200, textAlign: 'center' }}>
      {btn}
      {bar}
    </span>
  )
}
