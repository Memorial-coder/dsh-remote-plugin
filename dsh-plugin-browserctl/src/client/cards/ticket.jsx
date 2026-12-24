// ---------- 工单反馈弹窗(导出日志 → 官网工单/存本地/复制) ----------
// 纯搬移自 client.jsx,零逻辑改动。诊断日志自带服务端脱敏(x-log-consent 双重把关)。

import { useState, useEffect } from 'react'
import { API_P } from '../const.js'
import { fmtAbsolute } from '../fmt.js'
import { Button, BaseModal } from '../ui.jsx'

/* ---------- 工单反馈弹窗(导出日志 → 选去向:官网工单 / 存本地文件夹 / 复制内容) ---------- */
// 插件端不再内嵌提交表单(表单在窄面板里体验差,且官方账号登录态与网页端是两套)。
// 2026-11-09 起:先「生成并导出诊断日志」(host 组装+脱敏,落到桌面/下载,可另存自选目录),
// 再从三个去向里选:
//   1) 打开网页版工单 —— 跳官网 /app.html#tickets;未登录会被登录页接住(?next=),登录后直达工单页
//   2) 存到其他文件夹 —— 浏览器支持目录选择器就直接选目录写入;不支持就退回手填路径(host 校验后写入)
//   3) 复制日志内容 —— 已脱敏全文进剪贴板,可粘到聊天/文本框
// 日志只在本机生成,不会自动上传;何时传、传不传完全由用户在网页端决定。
const TICKET_PAGE_URL = 'https://remote.ymzcc.com/dsh-remote/app.html#tickets'

async function ticketCopyText(s) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(s)
      return true
    }
  } catch (e) { /* 非安全上下文/权限拒绝 → 走 execCommand 兜底 */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = s
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch (e) { return false }
}

export function TicketModal({ t, onClose }) {
  const [busy, setBusy] = useState('')            // '' | export | save | reveal
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const [exported, setExported] = useState(null)  // {name,path,bytes,content?}
  const [pickMode, setPickMode] = useState(false) // 无目录选择器时的路径输入
  const [pickPath, setPickPath] = useState('')
  // 我的工单（2026-12-24，只读）：经 host 用当前官方账号 token 拉取，插件不保存/不直连 token。
  const [myTickets, setMyTickets] = useState(null) // null=加载中，[]=空
  const [myErr, setMyErr] = useState('')
  const [myLoggedIn, setMyLoggedIn] = useState(true)
  const [myOnlyUnread, setMyOnlyUnread] = useState(false)
  const [myPage, setMyPage] = useState(1)
  const [myHasMore, setMyHasMore] = useState(false)
  const [myMoreBusy, setMyMoreBusy] = useState(false)
  const [myDetail, setMyDetail] = useState(null)
  const [myDetailLoading, setMyDetailLoading] = useState(false)
  const [myDetailErr, setMyDetailErr] = useState('')

  const doExport = async (dir, tag) => {
    if (busy) return
    setBusy(tag || 'export'); setErr(''); setInfo('')
    try {
      const q = '?withText=1' + (dir ? '&dir=' + encodeURIComponent(dir) : '')
      const r = await fetch(API_P + '/browserctl/api/ticket/export-diag' + q, { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.ok) {
        // 404 = 宿主还是旧版本(新路由要 DSH 真正重启才会注册),给一句能照做的提示
        setErr(r.status === 404
          ? t('ticketExportHostOld')
          : ((j && j.error) || ('HTTP ' + r.status)))
        return
      }
      setExported(j)
      setPickMode(false)
      if (dir) setInfo(t('ticketSaveOk') + (j.path || ''))
    } catch (e) {
      setErr(String((e && e.message) || e))
    } finally { setBusy('') }
  }
  const openWeb = () => { try { window.open(TICKET_PAGE_URL, '_blank', 'noopener') } catch (e) {} }

  const loadMyTickets = async (page = 1) => {
    const p = Math.max(1, Number(page) || 1)
    if (p === 1) { setMyErr(''); setMyTickets(null) }
    else { if (myMoreBusy) return; setMyMoreBusy(true) }
    try {
      const r = await fetch(API_P + '/browserctl/api/server/tickets?page=' + p, { cache: 'no-store' })
      let j = {}
      try { j = await r.json() } catch (e) {}
      if (!j || !j.ok) {
        setMyLoggedIn(j && j.loggedIn !== false)
        setMyErr((j && j.error) || (r.status === 404 ? t('ticketExportHostOld') : ('HTTP ' + r.status)))
        if (p === 1) setMyTickets([])
        return
      }
      setMyLoggedIn(true)
      const list = Array.isArray(j.tickets) ? j.tickets : []
      setMyTickets(prev => p === 1 ? list : (prev || []).concat(list))
      setMyPage(Number(j.page) || p)
      setMyHasMore(j.hasMore === true)
      setMyErr('')
    } catch (e) {
      if (p === 1) setMyTickets([])
      setMyErr(String((e && e.message) || e))
    } finally {
      if (p === 1) setMyDetail(null)
      else setMyMoreBusy(false)
    }
  }

  const openMyTicket = async id => {
    if (!id) return
    setMyDetail(null)
    setMyDetailErr('')
    setMyDetailLoading(true)
    try {
      const r = await fetch(API_P + '/browserctl/api/server/ticket?id=' + encodeURIComponent(id), { cache: 'no-store' })
      let j = {}
      try { j = await r.json() } catch (e) {}
      if (!j || !j.ok || !j.ticket) {
        setMyDetailErr((j && j.error) || (r.status === 404 ? t('ticketExportHostOld') : ('HTTP ' + r.status)))
        return
      }
      setMyDetail(j.ticket)
      // 官方 GET 详情会把 playerUnread 清零；插件只读，不另外调用写接口。
      setMyTickets(prev => (prev || []).map(x => x.id === id ? { ...x, unread: false } : x))
    } catch (e) {
      setMyDetailErr(String((e && e.message) || e))
    } finally { setMyDetailLoading(false) }
  }

  useEffect(() => { loadMyTickets(1) }, [])

  const revealFolder = async () => {
    if (!exported || busy) return
    setBusy('reveal'); setErr(''); setInfo('')
    try {
      const r = await fetch(API_P + '/browserctl/api/ticket/reveal?path=' + encodeURIComponent(exported.path || ''), { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.ok) setErr((j && j.error) || ('HTTP ' + r.status))
    } catch (e) {
      setErr(String((e && e.message) || e))
    } finally { setBusy('') }
  }

  const copyContent = async () => {
    if (!exported) return
    if (!exported.content) { setErr(t('ticketNoContent')); return }
    const ok = await ticketCopyText(exported.content)
    setErr('')
    setInfo(ok ? t('ticketCopyOk') : t('ticketCopyFail'))
  }

  const copyPath = async () => {
    if (!exported) return
    const ok = await ticketCopyText(exported.path || '')
    if (ok) { setErr(''); setInfo(t('ticketCopyPathOk')) }
  }

  const saveToFolder = async () => {
    if (!exported || busy) return
    if (!exported.content) { setErr(t('ticketNoContent')); return }
    // 优先目录选择器(Chromium/Electron 较新才有;选完直接把文件写进去)
    if (typeof window.showDirectoryPicker === 'function') {
      try {
        const dir = await window.showDirectoryPicker()
        const fh = await dir.getFileHandle(exported.name, { create: true })
        const w = await fh.createWritable()
        await w.write(exported.content || '')
        await w.close()
        setErr(''); setInfo(t('ticketSaveOk') + exported.name)
        return
      } catch (e) {
        if (e && e.name === 'AbortError') return // 用户取消选择,不算错误
        /* 选择器不可用/权限拒绝 → 退回手填路径 */
      }
    }
    setPickMode(true)
  }

  return (
    <BaseModal t={t} title={t('tickets')} subtitle={t('ticketExportSubtitle')} onClose={onClose} className="dshBrowserCtlPanelNested dshBrowserCtlPanelTicket">
        <div className="dshBrowserCtlTicketBody">
          {err ? <p className="dshBrowserCtlCfgErr">{err}</p> : null}
          {info ? <p className="dshBrowserCtlCfgNote">{info}</p> : null}
          <section className="dshBrowserCtlMyTickets" aria-label={t('ticketMineTitle')}>
            <div className="dshBrowserCtlMyTicketsHead">
              <div>
                <div className="dshBrowserCtlMyTicketsTitle">{t('ticketMineTitle')}</div>
                <div className="dshBrowserCtlMyTicketsSub">{t('ticketMineHint')}</div>
              </div>
              <Button variant="secondary" size="sm" onClick={() => loadMyTickets(1)}>{t('ticketMineRefresh')}</Button>
            </div>
            {myErr ? <p className="dshBrowserCtlCfgErr">{myErr}</p> : null}
            {myDetailLoading ? <p className="dshBrowserCtlMyTicketsEmpty">{t('ticketLoading')}</p> : null}
            {myDetailErr ? <p className="dshBrowserCtlCfgErr">{myDetailErr}</p> : null}
            {!myLoggedIn ? <p className="dshBrowserCtlMyTicketsEmpty">{t('ticketMineLoginHint')}</p> : null}
            {myLoggedIn && myDetail ? (
              <div className="dshBrowserCtlMyTicketDetail">
                <button type="button" className="dshBrowserCtlMyTicketsBack" onClick={() => { setMyDetail(null); setMyDetailErr('') }}>
                  ← {t('ticketMineBack')}
                </button>
                <div className="dshBrowserCtlMyTicketsItemHead">
                  <span className="dshBrowserCtlMyTicketsStatus">{myDetail.statusLabel || myDetail.status}</span>
                  <span className="dshBrowserCtlMyTicketsId">#{myDetail.id}</span>
                </div>
                <div className="dshBrowserCtlMyTicketsItemTitle">{myDetail.title}</div>
                <div className="dshBrowserCtlMyTicketsMeta">{fmtAbsolute(myDetail.updatedAt || myDetail.createdAt, 'date')}</div>
                <div className="dshBrowserCtlMyTicketsTimelineTitle">{t('ticketMineTimeline')}</div>
                {(Array.isArray(myDetail.posts) ? myDetail.posts : []).map((p, i) => (
                  <div className="dshBrowserCtlMyTicketsPost" key={p.id || i}>
                    <div className="dshBrowserCtlMyTicketsPostMeta">
                      <span>{p.role === 'admin' ? t('ticketRoleAdmin') : t('ticketRoleMe')}</span>
                      <span>{fmtAbsolute(p.at, 'date')}</span>
                    </div>
                    <div className="dshBrowserCtlMyTicketsPostBody">{p.body || ''}</div>
                    {Array.isArray(p.attachments) && p.attachments.length ? (
                      <div className="dshBrowserCtlMyTicketsMeta">{t('ticketMineAttachments')}: {p.attachments.map(a => a.name || a.fileId || '').join('、')}</div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            {myLoggedIn && !myDetail && !myDetailLoading ? (
              myTickets === null ? <p className="dshBrowserCtlMyTicketsEmpty">{t('ticketLoading')}</p> : (
                <>
                  <div className="dshBrowserCtlMyTicketsTools">
                    <button type="button" className="dshBrowserCtlMyTicketsFilter" data-on={myOnlyUnread ? 'true' : 'false'}
                      aria-pressed={myOnlyUnread} onClick={() => setMyOnlyUnread(v => !v)}>
                      {t('ticketMineUnreadOnly')} {myTickets.filter(x => x.unread).length || ''}
                    </button>
                  </div>
                  {!myTickets.filter(x => !myOnlyUnread || x.unread).length ? (
                    <p className="dshBrowserCtlMyTicketsEmpty">{myOnlyUnread ? t('ticketMineNoUnread') : t('ticketMineEmpty')}</p>
                  ) : myTickets.filter(x => !myOnlyUnread || x.unread).map(tk => (
                    <button type="button" className="dshBrowserCtlMyTicketsItem" data-unread={tk.unread ? 'true' : 'false'}
                      key={tk.id} onClick={() => openMyTicket(tk.id)}>
                      <span className="dshBrowserCtlMyTicketsItemHead">
                        <span className="dshBrowserCtlMyTicketsStatus">{tk.statusLabel || tk.status}</span>
                        <span className="dshBrowserCtlMyTicketsId">#{tk.id}</span>
                      </span>
                      <span className="dshBrowserCtlMyTicketsItemTitle">{tk.title}</span>
                      {tk.unread ? <span className="dshBrowserCtlMyTicketsUnread">{t('ticketMineUnread')}</span> : null}
                      {tk.lastReply ? <span className="dshBrowserCtlMyTicketsMeta">{tk.lastReply}</span> : null}
                    </button>
                  ))}
                  {myHasMore ? (
                    <Button variant="secondary" size="sm" disabled={myMoreBusy} onClick={() => loadMyTickets(myPage + 1)}>
                      {myMoreBusy ? t('ticketLoading') : t('ticketMineMore')}
                    </Button>
                  ) : null}
                </>
              )
            ) : null}
          </section>
          <div className="dshBrowserCtlActions dshBrowserCtlTicketActions">
            <Button variant="primary" size="sm" disabled={!!busy} onClick={() => doExport('', 'export')}>
              {busy === 'export'
                ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('ticketExporting')}</>)
                : (exported ? t('ticketExportAgain') : t('ticketExportDo'))}
            </Button>
          </div>
          {exported ? (
            <div className="dshBrowserCtlTicketDone">
              <div className="dshBrowserCtlTicketDoneTitle">
                {t('ticketExportDone')}
              </div>
              <div className="dshBrowserCtlTicketDonePath">{exported.path}</div>
              <div className="dshBrowserCtlTicketDoneBtns">
                <Button variant="secondary" size="sm" disabled={!!busy} onClick={revealFolder}>
                  {busy === 'reveal'
                    ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('ticketOpening')}</>)
                    : t('ticketOpenFolder')}
                </Button>
                <Button variant="secondary" size="sm" onClick={copyPath}>{t('ticketCopyPath')}</Button>
              </div>
            </div>
          ) : null}
          <p className="dshBrowserCtlTicketDestHead">{t('ticketDestTitle')}</p>
          <button type="button" className="dshBrowserCtlTicketDest" onClick={openWeb}>
            <span className="dshBrowserCtlTicketDestTitle">{t('ticketOpenWeb')}</span>
            <span className="dshBrowserCtlTicketDestDesc">{t('ticketOpenWebDesc')}</span>
          </button>
          <button type="button" className="dshBrowserCtlTicketDest" disabled={!exported} onClick={saveToFolder}>
            <span className="dshBrowserCtlTicketDestTitle">{t('ticketSaveOther')}</span>
            <span className="dshBrowserCtlTicketDestDesc">{t('ticketSaveOtherDesc')}</span>
          </button>
          <button type="button" className="dshBrowserCtlTicketDest" disabled={!exported} onClick={copyContent}>
            <span className="dshBrowserCtlTicketDestTitle">{t('ticketCopyContent')}</span>
            <span className="dshBrowserCtlTicketDestDesc">{t('ticketCopyContentDesc')}</span>
          </button>
          {pickMode ? (
            <div className="dshBrowserCtlTicketPickRow">
              <input
                className="dshBrowserCtlTicketInput dshBrowserCtlTicketPickInput"
                placeholder={t('ticketSavePathPh')}
                value={pickPath}
                onChange={e => setPickPath(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (pickPath.trim()) doExport(pickPath.trim(), 'save') } }}
              />
              <Button variant="secondary" size="sm" disabled={!!busy || !pickPath.trim()} onClick={() => doExport(pickPath.trim(), 'save')}>
                {busy === 'save'
                  ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('ticketSaving')}</>)
                  : t('ticketSaveGo')}
              </Button>
            </div>
          ) : null}
          <p className="dshBrowserCtlCfgNote dshBrowserCtlTicketNoteEnd">{t('ticketExportNote')}</p>
        </div>
    </BaseModal>
  )
}
