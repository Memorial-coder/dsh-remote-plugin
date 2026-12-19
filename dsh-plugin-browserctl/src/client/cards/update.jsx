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
  // 导入更新路由(共用 host 半 applyProgress)多出的阶段
  validating: 'updPhaseValidate',
}

export function UpdateApplyButton({ t, latest, variant, onApplied, className }) {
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
        className={className}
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
  return (
    <span className={'dshBrowserCtlUpdateApplyWrap' + (state === 'error' && errMsg ? ' dshBrowserCtlUpdateErrWrap' : '')}>
      {btn}
      {bar}
      {state === 'error' && errMsg ? <span className="dshBrowserCtlAboutUpdateErr">{errMsg}</span> : null}
    </span>
  )
}

// ---------- 导入插件包更新(2026-12-19) ----------
// 给「无法在线更新/不会手动解压覆盖」用户的兜底通道:在「关于→检查更新」处选已下载的
// 官方 zip,FileReader 读成 ArrayBuffer 直传 host(POST octet-stream),host 复用一键
// 自更新的解包/校验/覆盖管线。两条路由共用 host 半同一份 applyProgress,所以这里轮询
// 同一个 /update-apply/status 端点;进度条 UI 与 UpdateApplyButton 同款(就地复制一份,
// 不为一处复用去动已发版的下载流)。
const IMPORT_MAX_BYTES = 64 * 1024 * 1024

function readAsArrayBuffer(file) {
  // FileReader 而非 blob.arrayBuffer():远控面板可能跑在旧 WebView(kb/29 polyfill 世界),FileReader 全兼容
  return new Promise((resolve, reject) => {
    try {
      const fr = new FileReader()
      fr.onload = () => resolve(fr.result)
      fr.onerror = () => reject(new Error('读取文件失败'))
      fr.readAsArrayBuffer(file)
    } catch (e) { reject(e) }
  })
}

export function UpdateImportButton({ t }) {
  const [state, setState] = useState('idle') // idle|loading|done|error
  const [errMsg, setErrMsg] = useState('')
  const [doneVer, setDoneVer] = useState('')
  const [prog, setProg] = useState(null)     // { phase, pct } | null
  const inputRef = useRef(null)
  const pollRef = useRef(null)

  const stopPoll = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null } }
  useEffect(() => () => stopPoll(), [])

  async function pollTick() {
    try {
      const r = await fetch(API_P + '/browserctl/api/update-apply/status', { cache: 'no-store' })
      const j = await r.json().catch(() => null)
      if (j && j.ok) setProg({ phase: j.phase || '', pct: typeof j.pct === 'number' ? j.pct : -1 })
    } catch (e) { /* 下一轮再试 */ }
  }

  async function onPick(ev) {
    const file = ev && ev.target && ev.target.files && ev.target.files[0]
    try { ev.target.value = '' } catch (e) { /* 清空以便下次重选同一文件 */ }
    if (state === 'loading' || !file) return
    if (!/\.zip$/i.test(String(file.name || ''))) {
      setState('error'); setErrMsg(t('updateImportNotZip')); return
    }
    if (file.size > IMPORT_MAX_BYTES) {
      setState('error'); setErrMsg(t('updateImportTooBig')); return
    }
    setState('loading'); setErrMsg(''); setDoneVer('')
    setProg({ phase: 'validating', pct: -1 })
    stopPoll()
    pollRef.current = setInterval(pollTick, 600)
    try {
      const buf = await readAsArrayBuffer(file)
      const r = await fetch(API_P + '/browserctl/api/update-import', {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/octet-stream' },
        body: buf,
      })
      const j = await r.json().catch(() => ({}))
      stopPoll(); setProg(null)
      if (j && j.ok) { setDoneVer(String(j.updatedVersion || '')); setState('done') }
      else { setState('error'); setErrMsg((j && j.error) || ('HTTP ' + r.status)) }
    } catch (e) {
      stopPoll(); setProg(null)
      setState('error'); setErrMsg(String((e && e.message) || e))
    }
  }

  const pctText = prog && typeof prog.pct === 'number' && prog.pct >= 0 ? (prog.pct + '%') : ''
  const phaseText = prog ? t(PHASE_KEY[prog.phase] || 'updPhaseValidate') : ''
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
  return (
    <span className={'dshBrowserCtlUpdateApplyWrap' + (state === 'error' && errMsg ? ' dshBrowserCtlUpdateErrWrap' : '')}>
      <Tooltip label={t('updateImportTip')}>
        <Button
          variant="secondary"
          size="sm"
          disabled={state === 'loading' || state === 'done'}
          onClick={() => { if (inputRef.current) inputRef.current.click() }}
        >
          {state === 'loading'
            ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {phaseText || t('updateImportBtn')}{pctText ? ' ' + pctText : ''}</>)
            : state === 'done'
              ? t('updateImportDone').replace('{v}', doneVer)
              : t('updateImportBtn')}
        </Button>
      </Tooltip>
      {bar}
      {state === 'error' && errMsg ? <span className="dshBrowserCtlAboutUpdateErr">{errMsg}</span> : null}
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        style={{ display: 'none' }}
        onChange={onPick}
      />
    </span>
  )
}
