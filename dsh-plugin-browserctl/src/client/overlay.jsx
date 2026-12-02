// ---------- 面板主浮层 BrowserCtlOverlay(7 页签 + 头部 + 弹窗编排) ----------
// 逐字搬移自 client.jsx,零逻辑改动;hook 调用顺序原样保留(smoke.cjs 以
// HOOK_OVERRIDE={3:tabId} 逐页签渲染,顺序即契约,绝不可重排)。

import { useState, useEffect, useRef } from 'react'
import { IS_TEST, lsGet, lsSet, msgIsSeen, API_P, VERSION, ABOUT_LINKS, STAR_ASK_KEY } from './const.js'
import { useQr, useCountdown, useCtlStatus } from './hooks.js'
import { Svg } from './icons.jsx'
import { Button, BaseModal, MODAL_Z_PROMPT, MODAL_STACK } from './ui.jsx'
import { Tooltip, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { DevicesSection } from './cards/devices.jsx'
import { LogCard } from './cards/log.jsx'
// BlacklistCard 已并入设备单卡分区(设备页「已封禁 IP」分区),不再挂载
import { PairLongSegment } from './cards/app-pair.jsx'
import { IosGuideCard } from './cards/ios-guide.jsx'
import { TotpCard } from './cards/totp.jsx'
import { SessionDaysCard } from './cards/session.jsx'
import { SigEnforceCard } from './cards/sig-enforce.jsx'
import { WebpairCard } from './cards/webpair.jsx'
import { SysinfoCard } from './cards/sysinfo.jsx'
import { PushCard } from './cards/push.jsx'
import { UpdateApplyButton } from './cards/update.jsx'
import { AboutPanel, LegalDialog } from './cards/about.jsx'
import { ConfigPanel } from './cards/config.jsx'
import { LEGAL_TERMS, LEGAL_PRIVACY } from './legal.js'
import { AccountLoginModal } from './cards/account.jsx'
import { MsgCenter } from './cards/msg.jsx'
import { TicketModal } from './cards/ticket.jsx'

export function BrowserCtlOverlay({ useStore, actions, t, initialTab }) {
  const open = useStore(state => state.open)
  const [reloadToken, setReloadToken] = useState(0)
  const [copied, setCopied] = useState(false)
  // 全局忙碌标记:任一操作进行中,禁用面板内所有按钮,杜绝连点/排队/误触
  const [busy, setBusy] = useState('')
  // 顶部功能页签:connect / devices / totp / ban / log
  const [tab, setTab] = useState(initialTab || 'connect')
  // 配对码可用次数:1=一次性(扫完自动换码);>1 可多台设备共用同一个码
  const [uses, setUses] = useState(1)
  // 头部小浮层:关于 / 配置(点击头部图标按钮打开)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  // 顶栏「账号登录」弹窗 + 未登录启动远程时的提示
  const [accountOpen, setAccountOpen] = useState(false)
  const [loginPrompt, setLoginPrompt] = useState(false)
  // 工单反馈弹窗(独立浮层;内部复用 AccountLoginModal 处理未登录)
  const [ticketOpen, setTicketOpen] = useState(false)
  // 启动失败的具体原因(如「找不到 Python」)。以前只 console.error,界面什么都不显示,
  // 用户只看到「点了没反应」,所以这里必须把原因原样呈现出来。
  const [startErr, setStartErr] = useState('')
  // 提权(UAC)通道是否可用(只有 Windows 有);以及「该用提权补偿哪个动作」:
  // '' 不需要 / 'start' 启动失败后重试 / 'stop' 普通权限停不掉。
  // 提权按钮只在失败之后出现,点击才弹 UAC,绝不在启动时自动弹。
  const [canElevate, setCanElevate] = useState(false)
  const [elevNeed, setElevNeed] = useState('')
  // 「修复杀软拦截」入口是否可用(Windows + kit 里真有 fix-antivirus.ps1)。
  // 旧 host 半的 /api/config 不带这个字段 → 保持 false,按钮不出现(向后兼容)。
  const [canFixAv, setCanFixAv] = useState(false)
  // 顶栏账号按钮的登录态(登录后显示邮箱)
  const [acctMe, setAcctMe] = useState(null)
  // 顶栏「通知中心」:消息列表 + 登录态 + 服务端未读数(未登录未读走本地水位)
  const [msgData, setMsgData] = useState({ messages: [], loggedIn: false, unread: 0 })
  const [msgPopOpen, setMsgPopOpen] = useState(false)
  // 当前连接模式(official/selfhost),用于判断未登录时是否显示二维码
  const [cfgMode, setCfgMode] = useState('official')
  // 新版本提醒:打开面板时自动检查一次(只看插件自身版本,不再提示 App)
  const [updateInfo, setUpdateInfo] = useState(null)
  const [updTick, setUpdTick] = useState(0)   // 忽略后强制重渲染,收起弹窗/红点
  // 插件自身有新版本且该版本未被「忽略此版本」→ 关于按钮显示红点
  const pluginUpdatePending = !!(updateInfo && updateInfo.hasUpdate
    && updateInfo.latest && lsGet('dsh_plugin_upd_dismiss_' + updateInfo.latest) !== '1')
  // 本次打开面板已经提示过的版本:点 X / 点遮罩 = 稍后再说(下次打开面板还会提醒)
  const [updPromptClosed, setUpdPromptClosed] = useState('')
  // B2 新增 hooks(追加链尾,hook#3=tab 契约不动):
  // 连接页「扫码连接」卡的分段切换:'temp'=临时码(useQr 60s 一次性) / 'long'=长期码(pair-long 7 天)
  const [pairSeg, setPairSeg] = useState('temp')
  // 停止控制两段式 armed 确认(B2 破坏性动作确认补齐):false → 点一次进确认态 → 再点执行
  const [stopConfirm, setStopConfirm] = useState(false)
  // B2 头部收敛:「设置」弹层三分区(通用配置/关于与更新/协议与隐私)的开关 + 协议文档态
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [legalDoc, setLegalDoc] = useState(null)
  // 底部「求 star」条是否已关掉(2026-11-29 用户要求):初始态读 localStorage,
  // 关掉即永久隐藏;想让它回来清掉 STAR_ASK_KEY 即可。追加在 hook 链尾,不动 hook#3=tab。
  const [starAskClosed, setStarAskClosed] = useState(() => lsGet(STAR_ASK_KEY) === '1')
  // 插件有新版本 → 弹提示弹窗(与「未登录提示」同款居中面板,不是横幅)
  // 测试副本不弹:清单版本永远 ≥ 正式版,对测试版弹「更新到正式版」是误导
  const pluginUpdPrompt = !!(pluginUpdatePending && open && !IS_TEST
    && (!updateInfo || updPromptClosed !== String(updateInfo.latest)))
  const pluginUpdNotes = (updateInfo && Array.isArray(updateInfo.notes) ? updateInfo.notes : []).slice(0, 3)
  const pluginUpdUrl = (updateInfo && updateInfo.downloadUrl) || ''
  const dismissPluginUpdate = () => {
    if (updateInfo && updateInfo.latest) {
      lsSet('dsh_plugin_upd_dismiss_' + updateInfo.latest, '1')
      setUpdTick(x => x + 1)
    }
  }
  const panel = useRef(null)
  const bellRef = useRef(null) // 通知中心铃铛锚点:下拉弹层按它实测坐标做 fixed 定位
  // 本次打开面板已自动「重建隧道」次数(防风暴:最多自动一次,其余靠手动按钮)
  const healTriedRef = useRef(0)
  const { data, error, expiresAt, status, retrying } = useQr(open, reloadToken, uses)
  const left = useCountdown(expiresAt)
  const run = async (label, fn) => {
    if (busy) return
    setBusy(label)
    try { await fn() } finally { setBusy('') }
  }
  const refreshAll = () => run('refresh', async () => {
    await new Promise(r => setTimeout(r, 60))
    setReloadToken(x => x + 1)
  })
  const loadAcctMe = async () => {
    try {
      const r = await fetch(API_P + '/browserctl/api/server/me', { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      setAcctMe(j && j.loggedIn ? j : null)
    } catch { setAcctMe(null) }
  }
  useEffect(() => { if (open) loadAcctMe() }, [open, reloadToken])
  // 通知中心:面板打开即拉一次,之后每 60s 轮询红点(与闸机 2 分钟心跳错开也够用);
  // 关闭下拉时再拉一次——刚在列表里标了已读,徽标要立即归零,不等下一轮询。
  const loadMsgs = async () => {
    try {
      const r = await fetch(API_P + '/browserctl/api/server/messages', { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (j && j.ok) setMsgData({ messages: Array.isArray(j.messages) ? j.messages : [], loggedIn: !!j.loggedIn, unread: Number(j.unread) || 0 })
    } catch {}
  }
  useEffect(() => { if (open) loadMsgs() }, [open, reloadToken])
  useEffect(() => {
    if (!open) return
    const h = setInterval(loadMsgs, 60000)
    return () => clearInterval(h)
  }, [open])
  const closeMsgPop = () => { setMsgPopOpen(false); loadMsgs() }
  // 徽标:登录态用服务端未读数(与官网/App 跨端同步);未登录用本地水位数「新于水位的全员公告」。
  // 下拉开着时不显示红点(列表已在眼前)。
  const msgUnreadCount = msgData.loggedIn
    ? (msgData.unread || 0)
    : (msgData.messages || []).filter(m => !msgIsSeen(m)).length
  const msgShowDot = !msgPopOpen && msgUnreadCount > 0
  // 页面加载即查一次新版本(不等开面板):让「关于」按钮红点开箱可亮。
  // 测试副本同样检查(红点有意义);自动「弹窗」仍仅正式版(见 pluginUpdPrompt 的 !IS_TEST)。
  useEffect(() => {
    let cancelled = false
    fetch(API_P + '/browserctl/api/update-check', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => { if (!cancelled && j) setUpdateInfo(j) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])
  // 打开面板时再查一次(复用「关于」里的 update-check 接口,含 App 发布信息),保证数据新鲜
  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetch(API_P + '/browserctl/api/update-check', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => { if (!cancelled && j) setUpdateInfo(j) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [open])
  // 加载连接模式(用于判断未登录时是否隐藏二维码)
  useEffect(() => {
    if (!open) return
    fetch(API_P + '/browserctl/api/config', { cache: 'no-store' })
      .then(r => r.json().then(j => {
        if (j && j.mode) setCfgMode(j.mode)
        if (j && typeof j.canElevate === 'boolean') setCanElevate(j.canElevate)
        if (j && typeof j.canFixAv === 'boolean') setCanFixAv(j.canFixAv)
      }).catch(() => {}))
      .catch(() => {})
  }, [open])
  const startChain = async () => {
    // 官方模式且未登录 → 弹提示先去登录,不直接启动
    try {
      const c = await fetch(API_P + '/browserctl/api/config', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))
      if (c && c.mode === 'official') {
        const m = await fetch(API_P + '/browserctl/api/server/me', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))
        if (!(m && m.loggedIn)) { setLoginPrompt(true); return }
      }
    } catch {}
    setStartErr('') // 重新启动前清掉上一次的失败原因
    run('start', async () => {
      // Phase 1: 触发 ensure（偶发网络抖动/端口竞争时最多重试 3 次）
      let lastErr = ''
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const r = await fetch(API_P + '/browserctl/api/ensure', { cache: 'no-store' })
          const j = await r.json().catch(() => ({}))
          if (j && (j.ok || j.pending)) { lastErr = ''; break }
          lastErr = (j && j.error) || ('HTTP ' + r.status)
        } catch (e) {
          lastErr = String((e && e.message) || e)
        }
        if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 1000))
      }
      // Phase 2: ensure 已接受（ok 或 pending），轮询直到「闸机 3080 + frp 隧道」都真正就绪。
      // 只判断 forwarder 不够:browserctl.py start 现在会自己等最多 15s 到 frpc 日志出现
      // `start proxy success`,ensure 最长约 26s 才返回;并发点击时拿到 pending 的这一侧
      // 也可能要等到隧道就绪,所以这里给 30s 并把 status.tunnel.ok 一起当就绪条件。
      if (!lastErr) {
        const deadline = Date.now() + 30000
        let fwd = false
        let tunnelErr = ''
        while (Date.now() < deadline) {
          try {
            const r = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store' })
            const j = await r.json().catch(() => ({}))
            fwd = !!j.forwarder
            const tun = j.tunnel
            // 旧闸机没有 tunnel 字段 → 视为就绪(保持旧行为,不拦老环境)
            const tunnelOk = !tun || tun.ok !== false
            if (!tunnelOk && tun && tun.error) tunnelErr = String(tun.error)
            if (fwd && tunnelOk) break
            // 后台 ensure 已经失败:立刻取回原因,不用空等到超时
            if (j.startError) { lastErr = String(j.startError); break }
          } catch { fwd = false }
          await new Promise(r => setTimeout(r, 300))
        }
        // 等满 30 秒还没起来:再探一次把原因取回来(以前这里直接放弃,
        // 面板就永远停在"隧道正在建立",用户看不到任何失败原因)
        if (!lastErr && !fwd) {
          try {
            const r = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store' })
            const j = await r.json().catch(() => ({}))
            lastErr = String(j.startError || '')
              || (j.tunnel && j.tunnel.error ? String(j.tunnel.error) : '')
              || t('startTimeout')
          } catch {
            lastErr = t('startTimeoutShort')
          }
        }
        // 闸机在跑但 frp 隧道没连上:把 tunnel_error(多行中文,可能含 frpc 日志尾部)作为原因
        if (!lastErr && tunnelErr) lastErr = tunnelErr
      }
      if (lastErr) console.error('[browserctl] ensure 全部重试失败:', lastErr)
      setStartErr(lastErr)
      // 启动失败后把「以管理员身份启动」的入口放出来(典型原因:Defender/杀软按 PUA 拦
      // frpc.exe 导致 WinError 5 拒绝访问、状态文件被管理员进程占用)。只有用户点按钮
      // 才弹 UAC,不是启动时自动弹。
      setElevNeed(lastErr ? 'start' : '')
      await new Promise(r => setTimeout(r, 600))
      setReloadToken(x => x + 1)
    })
  }
  const stopChain = () => run('stop', async () => {
    // 停止浏览器控制:关闭整个穿透隧道(fwd/frpc/watchdog 全部结束),
    // 公网面板 URL 立即不可访问。
    try { await fetch(API_P + '/browserctl/api/stop', { cache: 'no-store' }) } catch {}
    // stop 是分离进程,命令返回时闸机可能还没关完(端口未释放)。
    // 必须轮询等到 3080 真正关闭再刷新二维码,否则旧二维码不消失、开始按钮不出现。
    const deadline = Date.now() + 12000
    let still = false
    for (;;) {
      let fwd = true
      try {
        const r = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store' })
        const j = await r.json()
        fwd = !!j.forwarder
      } catch { fwd = false }
      if (!fwd) break
      if (Date.now() >= deadline) { still = true; break }
      await new Promise(r => setTimeout(r, 300))
    }
    // 12 秒了闸机还在跑:最常见原因是这套 fwd/frpc 是「以管理员身份」起的,
    // 普通权限的 DSH 杀不掉它(OpenProcess 拒绝访问 → taskkill 失败但没人报错)。
    // 这种情况下只能再走一次 UAC 提权停止。
    setElevNeed(still ? 'stop' : '')
    if (still) setStartErr(t('elevateStopHint'))
    await new Promise(r => setTimeout(r, 200))
    setReloadToken(x => x + 1)
  })
  // 「重建隧道」(2026-12-02 用户反馈):二维码区报「隧道端口不一致…请点一次开始控制」时,
  // 横幅按 state 快照仍显示「就绪」、动作条只剩「停止控制」——用户无从下手,只能干等。
  // 这里把修复动作直接放进错误现场:停止(清掉半启动态)→ ensure 重新 claim 端口并拉起
  // frpc/看门狗 → 轮询就绪 → 重载二维码。典型诱因:start 半途被打断(冷启动杀软拖慢闸机、
  // ensure_forwarder 探活超时后 start 整支退出),frpc/看门狗没起而 state.tunnel_ok 还是旧 true。
  // 自动触发见下方自愈 effect(最多一次);失败后按钮保留,可反复手动点。
  // 拆成「核心」+「按钮壳」:修复杀软拦截之后也要复用同一套重建流程(见 fixAvChain)。
  const rebuildTunnel = async () => {
    healTriedRef.current += 1
    // 1) 先显式停一次:确保「fwd 活着但 frpc/看门狗没了」的半启动态被真正清掉,
    //    否则 ensure 的幂等门禁(闸机端口实连)可能走复用分支什么都不重建
    try { await fetch(API_P + '/browserctl/api/stop', { cache: 'no-store' }) } catch {}
    // stop 是分离进程,必须等闸机端口真正关闭(与 stopChain 同口径,12s 上限)
    const stopDl = Date.now() + 12000
    for (;;) {
      let fwd = true
      try {
        const j = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store' }).then(r => r.json())
        fwd = !!j.forwarder
      } catch { fwd = false }
      if (!fwd || Date.now() >= stopDl) break
      await new Promise(r => setTimeout(r, 300))
    }
    // 2) ensure 全量重建(与 startChain 同口径:最多 3 次;冷启动 fwd 绑端口可能要 30s+)
    //    注意:ensure 返回 503 不代表真失败——旧 host 半的等待窗口(15s)比闸机冷启动
    //    短,它会先回失败而闸机仍在正常起来。所以这里只记录原因,是否失败由第 3 步的
    //    /api/status 实探决定(与横幅同源)。
    let lastErr = ''
    let ensureRejected = ''
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const r = await fetch(API_P + '/browserctl/api/ensure', { cache: 'no-store' })
        const j = await r.json().catch(() => ({}))
        if (j && (j.ok || j.pending)) { lastErr = ''; break }
        ensureRejected = (j && j.error) || ('HTTP ' + r.status)
      } catch (e) {
        ensureRejected = String((e && e.message) || e)
      }
      if (attempt < 3) await new Promise(r => setTimeout(r, 1500))
    }
    if (ensureRejected) lastErr = ensureRejected
    // 3) 轮询就绪(与横幅同源 /api/status,最大 60s):就绪即清掉之前的失败结论
    {
      const dl = Date.now() + 60000
      let ready = false
      while (Date.now() < dl) {
        try {
          const j = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store' }).then(r => r.json())
          const tun = j.tunnel
          if (j.forwarder && (!tun || tun.ok !== false)) { ready = true; break }
          if (j.startError) { lastErr = String(j.startError); break }
        } catch {}
        await new Promise(r => setTimeout(r, 400))
      }
      if (ready) lastErr = ''
      else if (!lastErr) lastErr = t('startTimeout')
    }
    setStartErr(lastErr)
    // 失败时把提权/杀软修复入口一并放出来(与 startChain 同口径):否则「重建隧道」
    // 失败后只有红字,用户还是不知道下一步能点谁。
    if (lastErr) setElevNeed('start')
    await new Promise(r => setTimeout(r, 400))
    setReloadToken(x => x + 1)
  }
  const rebuildChain = () => run('rebuild', rebuildTunnel)
  // 「修复杀软拦截」(2026-12-02 用户反馈):以管理员身份跑 kit 的 fix-antivirus.ps1
  // (解除 MOTW / 加排除项 / 验证 frpc.exe),完成后自动重建隧道。UAC 由 Windows 弹。
  const fixAvChain = () => run('avfix', async () => {
    let msg = ''
    try {
      const r = await fetch(API_P + '/browserctl/api/fix-av', { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!j || !j.ok) msg = (j && j.error) || ('HTTP ' + r.status)
    } catch (e) {
      msg = String((e && e.message) || e)
    }
    if (msg) {
      // 取消/失败:只显示原因,不继续重建(否则会把「脚本没跑」误报成「隧道起不来」)
      setStartErr(msg)
      await new Promise(r2 => setTimeout(r2, 300))
      setReloadToken(x => x + 1)
      return
    }
    setStartErr('')
    await rebuildTunnel()
  })
  // 「打开面板」:不能直接 window.open(data.panel)。裸面板 URL 在闸机侧是
  // 「裸 URL 一律拒绝」(2026-11-07 安全策略:2FA 关时也必须已配对)——浏览器拿到的是
  // <title>403</title> 的纯黑页,而桌面浏览器没有任何获取会话的入口(手机走扫码、
  // iOS 走引导链接)。这里改为:点击 → 开一个新标签 → 现取一条一次性引导链接
  // (/link → 闸机 bootstrap?k=)写进该标签:闸机种下 30 天会话 Cookie 后 302 回面板根
  // (2FA 开启时先显示动态码验证页,验证一次同样 30 天免登)。
  // 必须先同步 window.open 再异步 fetch:否则经过 await 后再开窗会被弹窗拦截器吞掉。
  const openPanelChain = () => run('open', async () => {
    const w = window.open('', '_blank')
    const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    const fail = (msg) => {
      try {
        if (w && !w.closed) {
          w.document.title = t('openFailed')
          w.document.body.style.cssText = 'margin:0;background:#141519;color:#d8dade;' +
            "font-family:system-ui,'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh"
          w.document.body.innerHTML =
            '<div style="max-width:460px;padding:0 24px;text-align:center">' +
            '<div style="font-size:15px;margin-bottom:10px">' + esc(t('openFailed')) + '</div>' +
            '<div style="font-size:12px;line-height:1.7;opacity:.75;white-space:pre-wrap;text-align:left">' + esc(msg) + '</div>' +
            '</div>'
        }
      } catch {}
    }
    try {
      const r = await fetch(API_P + '/browserctl/api/link?ttl=600&uses=1', { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.url) { fail((j && j.error) || ('HTTP ' + r.status)); return }
      if (w && !w.closed) w.location.href = j.url
      else window.open(j.url, '_blank')
    } catch (e) {
      fail(String((e && e.message) || e))
    }
  })
  // 提权启动/停止:只在用户点按钮后触发,requested 是 'start' 或 'stop'。
  // 提权进程是分离的,接口只回 UAC 的结果;真正是否起来由这里轮询 /status 判断。
  const elevateChain = (requested) => run('elevate', async () => {
    const act = requested === 'stop' ? 'stop' : 'start'
    let lastErr = ''
    try {
      const r = await fetch(API_P + '/browserctl/api/elevate?action=' + act, { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!j || !j.ok) lastErr = (j && j.error) || ('HTTP ' + r.status)
    } catch (e) {
      lastErr = String((e && e.message) || e)
    }
    if (!lastErr) {
      // 管理员进程起来后要重新读 state:start 等 3080 + tunnel 都就绪,stop 等 3080 关闭。
      const wantUp = act === 'start'
      const deadline = Date.now() + 45000
      let fwd = !wantUp
      while (Date.now() < deadline) {
        try {
          const j = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store' }).then(x => x.json())
          fwd = !!j.forwarder
          const tun = j.tunnel
          const tunnelOk = !tun || tun.ok !== false
          if (wantUp ? (fwd && tunnelOk) : !fwd) break
          if (wantUp && j.startError) { lastErr = String(j.startError); break }
        } catch { fwd = false }
        await new Promise(r => setTimeout(r, 400))
      }
      if (!lastErr && wantUp && !fwd) {
        lastErr = t('elevateStartTimeout')
      }
      if (!lastErr && !wantUp && fwd) {
        lastErr = t('elevateStopTimeout')
      }
    }
    setStartErr(lastErr)
    setElevNeed(lastErr ? act : '')
    await new Promise(r => setTimeout(r, 400))
    setReloadToken(x => x + 1)
  })

  useEffect(() => {
    if (!open) return
    panel.current?.querySelector('button')?.focus()
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      // Esc 清单驱动(B1):BaseModal 挂载即入 MODAL_STACK,栈顶 = 最后打开的弹窗,
      // 关掉它即可;不再逐个硬编码弹窗布尔值(新增弹窗忘加分支的老坑消除)。
      if (MODAL_STACK.length) { MODAL_STACK[MODAL_STACK.length - 1].close(); return }
      if (msgPopOpen) { closeMsgPop(); return }
      if (document.querySelectorAll('[role="dialog"]').length > 1) return
      actions.close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [actions, open, aboutOpen, configOpen, accountOpen, loginPrompt, ticketOpen, msgPopOpen, settingsOpen, legalDoc])

  // 心跳保活:面板一打开(任意页签)就每 2 分钟向闸机报一次活动,
  // "在线设备"卡片据此判断谁还在线;关闭面板即停止上报,10 分钟后自动转为历史设备。
  useEffect(() => {
    if (!open) return
    let alive = true
    const beat = () => fetch(API_P + '/browserctl-gate/heartbeat', { cache: 'no-store' }).catch(() => {})
    beat().then(() => { if (alive) setTimeout(() => setReloadToken(x => x + 1), 400) })
    const hb = setInterval(beat, 120000)
    return () => { alive = false; clearInterval(hb) }
  }, [open])

  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(id)
  }, [copied])

  // 停止控制 armed 确认自动复位(与设备卡 kickConfirm 同口径 2.6s)
  useEffect(() => {
    if (!stopConfirm) return
    const id = setTimeout(() => setStopConfirm(false), 2600)
    return () => clearTimeout(id)
  }, [stopConfirm])
  // 隧道实时状态(追加链尾,不动 hook#3=tab 契约):横幅与「开始/停止控制」按钮的
  // 唯一判据。useQr 的 data 是「最后一次配对码请求」的快照,闸机死后不更新;
  // useCtlStatus 每 5s 实探 /api/status,两处判定从此同源(2026-11-29 用户反馈:
  // 「明明显示正在控制了,却显示未开启,这两个好像判定不一样」)。
  const ctl = useCtlStatus(open, reloadToken)
  // ctl===null(首拍未到)时退回旧 data 口径,避免开面板瞬间闪烁
  const ctlFwd = !!(ctl && ctl.forwarder)
  const ctlReady = !!(ctl && ctl.forwarder && ctl.tunnelOk)
  const ctlBuilding = !!(ctl && ctl.forwarder && !ctl.tunnelOk)
  const ctlDown = !!(ctl && !ctl.forwarder)
  // P-07:隧道建立中(forwarder 已起、tunnel 未就绪)不再给「开始控制」,
  // 只保留「停止控制」作为取消,避免开始/停止同时出现让人重复点或误停。
  const showStart = ctl ? (!ctlReady && !ctlBuilding) : !data
  const showStop = ctl ? ctlFwd : !!data
  // 「重建隧道」的显隐(2026-12-02):只在「闸机在跑但隧道没通」或「二维码接口报隧道类错误」
  // 时出现——这正是「开始控制已隐藏、只剩停止控制」的死锁现场。纯停止态(fwd 没在跑、
  // 也没错误)不显示,避免与「开始控制」重复。
  const showRebuild = !!(
    (ctl && ctlFwd && !ctlReady)
    || (startErr && !busy)
    || (error && (!ctl || ctlFwd))
  )
  // 失败原因看起来像「杀软/权限拦截」→ 直接露出「修复杀软拦截」按钮,不用等用户
  // 自己从文案里读出来去 kit 目录双击 .bat。判定覆盖中英文两种主机文案。
  const avLikely = !!(canFixAv && /杀软|杀毒|Defender|PUA|WinError\s*5|拒绝访问|Access is denied|受保护|权限/i
    .test(String(startErr || '')))
  // 隧道类错误自动自愈(2026-12-02):闸机拒绝出码时 host 的 502 若不带 tunnel 字段,
  // useQr 判 retryable=false 红字钉死;而横幅按 state 快照往往还是「就绪」——
  // 即「错误说去点开始控制、按钮却只有停止控制」的死锁。检测到隧道类文案就自动重建
  // 一次(整个面板打开期间最多一次,防风暴)。
  // 约束(别把正常的启动过程打断):
  //   · 只在「闸机确实在跑(ctlFwd)」时出手——闸机没跑说明这是首次启动/已停止,
  //     「开始控制」按钮就在眼前,不该由面板擅自拉起;
  //   · 闸机正在自愈(ctl.tunnelPending)或本面板正在启动(start/rebuild)时不出手,
  //     避免和看门狗/正在跑的 ensure 互踢;
  //   · 其余情况由用户手点「重建隧道」。
  const TUNNEL_ERR_RE = /隧道端口不一致|隧道进程已退出|隧道未连通|隧道未建立|闸机未运行|无法连接浏览器控制闸机/
  useEffect(() => {
    if (!open) { healTriedRef.current = 0; return }
    if (!error || busy) return
    if (!ctl || !ctl.forwarder) return
    if (ctl.tunnelPending) return
    if (!TUNNEL_ERR_RE.test(String(error))) return
    if (healTriedRef.current >= 1) return
    rebuildChain()
  }, [open, error, ctl, busy])

  const gating = !!busy
  // B2 信息架构:7 tab→5 tab(连接/设备/安全/通知/排障)。
  // 原 2FA(App 配对页签)→安全;App 配对→长期码并入连接页 + 已配对手机并入设备页
  // (迁移在后续 commit 逐块完成,此处先保证功能可达);黑名单→设备页;主机遥测→排障页。
  const TABS = [
    { id: 'connect', icon: 'link', label: t('tabConnect') },
    { id: 'devices', icon: 'desk', label: t('tabDevices') },
    { id: 'security', icon: 'lock', label: t('tabSecurity') },
    { id: 'push', icon: 'bell', label: t('tabPush') },
    { id: 'log', icon: 'clip', label: t('tabLog') },
  ]
  if (!open) return null
  return (
    <div className="dshBrowserCtlOverlay" role="dialog" aria-modal="true" aria-label={t('tab')}>
      <button className="dshBrowserCtlOverlayMask" type="button" aria-label={t('close')} onClick={() => actions.close()} />
      <section ref={panel} className="dshBrowserCtlPanel">
        <header className="dshBrowserCtlHeader">
          <div>
            <h1>{t('tab')}</h1>
            <p>{t('subtitle')}</p>
          </div>
          {busy && (
            <span style={{ fontSize: 11.5, color: 'var(--dsw-alias-label-tertiary,#8b8f98)', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span className="dshBrowserCtlSpinner" aria-hidden="true" />
              {busy === 'start' ? t('starting') : busy === 'rebuild' ? t('tunnelRebuilding') : busy === 'stop' ? t('stopping') : t('refresh') + '…'}
            </span>
          )}
          <Tooltip label={acctMe ? (acctMe.email || t('configAcctTitle')) : t('aboutAccount')}>
            <Button
              variant="ghost"
              size="sm"
              className="dshBrowserCtlHeaderAcct"
              aria-label={t('configAcctTitle')}
              data-logged-in={acctMe ? 'true' : 'false'}
              onClick={() => setAccountOpen(true)}
            >
              <span aria-hidden="true">{Svg.person}</span>
              <span className="dshBrowserCtlHeaderAcctLabel">
                {acctMe ? (acctMe.email || t('aboutAccountLogged')) : t('aboutAccount')}
              </span>
            </Button>
          </Tooltip>
          {/* 独立 GitHub 按钮(2026-11-29 用户要求):把藏在「关于」里的仓库链接提到
              头部右上角,一眼可见、一键可达。地址与 AboutPanel 共用 ABOUT_LINKS.github,
              不新增第二份地址;新标签页打开,不打断面板。 */}
          <Tooltip label={t('githubRepo')}>
            <Button
              variant="ghost"
              size="sm"
              className="dshBrowserCtlHeaderGh"
              aria-label={t('githubRepo')}
              icon={Svg.github}
              onClick={() => window.open(ABOUT_LINKS.github, '_blank', 'noopener')}
            />
          </Tooltip>
          <Tooltip label={t('tickets')}>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('tickets')}
              icon={Svg.ticket}
              onClick={() => setTicketOpen(true)}
            />
          </Tooltip>
          <Tooltip label={t('msgCenter')}>
            <span ref={bellRef} className="dshBrowserCtlAboutBtn">
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('msgCenter')}
                aria-haspopup="dialog"
                aria-expanded={msgPopOpen}
                icon={Svg.bellHead}
                onClick={() => (msgPopOpen ? closeMsgPop() : setMsgPopOpen(true))}
              />
              {msgShowDot && <span className="dshBrowserCtlBadgeDot" />}
              {msgPopOpen && (
                <MsgCenter t={t} loggedInHint={t('msgGuestHint')} onClose={closeMsgPop} anchorRef={bellRef} />
              )}
            </span>
          </Tooltip>
          <Tooltip label={t('settingsTitle')}>
            <span className="dshBrowserCtlAboutBtn">
              <Button variant="ghost" size="sm" aria-label={t('settingsTitle')} icon={Svg.gear} onClick={() => setSettingsOpen(true)} />
              {pluginUpdatePending && <span className="dshBrowserCtlBadgeDot" />}
            </span>
          </Tooltip>
          <Tooltip label={t('close')}>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('close')}
              icon={<IconCloseOutlineRegular />}
              onClick={() => actions.close()}
            />
          </Tooltip>
        </header>
        <div
          className="dshBrowserCtlStatus"
          data-ok={(busy === 'start' || busy === 'rebuild' || (retrying && !ctlDown) || (ctlBuilding && ctl.tunnelPending))
            ? 'wait'
            : ((ctl ? ctlReady : !!data) ? 'true' : 'false')}
        >
          {busy === 'start'
            ? t('starting')
            : busy === 'rebuild'
              ? t('tunnelRebuilding')
              : ctl
              ? (ctlReady
                ? t('statusReady')
                : ctlBuilding
                  ? t('statusTunnelStartingNow')
                  : t('statusNoSecret'))
              : (retrying
                ? t('statusTunnelBuilding')
                : (error ? t('statusNoSecret') : (data ? t('statusReady') : t('statusLoading'))))}
          {/* 细节错误:闸机在跑但 frp 未连且不在自愈(卡住)时显示 tunnel_error;
              首拍未到时维持旧行为显示 useQr 的 error。自愈中(pending)不钉红字。 */}
          {(ctl
            ? (ctlBuilding && !ctl.tunnelPending ? (ctl.tunnelError || '') : '')
            : (error && busy !== 'start' && !retrying ? error : ''))
            ? <span title={ctl ? (ctl.tunnelError || '') : error} style={{ opacity: 0.8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ctl ? (ctl.tunnelError || '') : error}</span>
            : null}
        </div>
        <div className="dshBrowserCtlTabs">
          {TABS.map(tb => (
            <button
              key={tb.id}
              type="button"
              className="dshBrowserCtlTab"
              data-active={tab === tb.id ? 'true' : 'false'}
              disabled={gating}
              onClick={() => setTab(tb.id)}
            >
              <span aria-hidden="true">{Svg[tb.icon]}</span>
              <span>{tb.label}</span>
            </button>
          ))}
        </div>
        <div className="dshBrowserCtlTabBody">
          {tab === 'connect' && (
            <>
              {/* ---- 卡 1:扫码连接 ----
                  卡头整行已删(2026-11-27 用户反馈:「扫码连接」标题先删、表头占空间整行也删;
                  倒计时/次数状态在二维码下方本就有一份)。body 自补 12px 上边距顶替原卡头。 */}
              <div className="dshBrowserCtlCard">
                <div className="dshBrowserCtlCardBody dshBrowserCtlCardBodyTall" data-open="true" style={{ paddingTop: 12 }}>
                  {/* 分段切换:临时码(useQr pair,60s 一次性)/ 长期码(pair-long,7 天)。
                      两个 grant 的 pair-status 轮询不能合并成一次请求(host 无聚合端点):
                      临时码由 useQr 的 1.5s 轮询负责(跨 tab 常跑红线),长期码只在
                      本段激活时挂载轮询(PairLongSegment 卸载即停),节奏各自 1.5s 原样。 */}
                  <div style={{ display: 'flex', background: 'var(--dsw-alias-bg-layer-1,rgba(255,255,255,0.05))', borderRadius: 9, padding: 3, gap: 3 }}>
                    {[['temp', t('pairSegTemp')], ['long', t('pairSegLong')]].map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPairSeg(id)}
                        style={{
                          flex: 1, border: 'none',
                          /* 选中态圆角 = 容器 radius 9 − padding 3 = 6px(styles.js .dshBrowserCtlTab 同口径) */
                          borderRadius: 6, padding: '6px 0', fontSize: 12,
                          fontWeight: pairSeg === id ? 600 : 500, cursor: 'pointer',
                          background: pairSeg === id ? 'var(--dsw-alias-bg-layer-3,#333947)' : 'transparent',
                          color: pairSeg === id ? 'var(--dsw-alias-label-primary,inherit)' : 'var(--dsw-alias-label-tertiary,#8b8f98)',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {pairSeg === 'temp' ? (
                    data && data.svg ? (
                      cfgMode === 'official' && !acctMe ? (
                        <div className="dshBrowserCtlQrBox" style={{ height: 128, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                          <span style={{ color: '#666', fontSize: 12, padding: '0 14px', textAlign: 'center' }}>
                            {t('loginRequiredDesc')}
                          </span>
                          {/* P-02:文案说「点击下方按钮」就必须真的有按钮,点击直达登录弹窗 */}
                          <Button variant="primary" size="sm" onClick={() => setAccountOpen(true)}>
                            {t('loginOfficialAccount')}
                          </Button>
                        </div>
                      ) : (
                      <div>
                        <div className="dshBrowserCtlQrBox">
                          <img alt={t('qrAlt')} src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data.svg)} />
                        </div>
                        <p style={{
                          margin: '4px 0 0', fontSize: 12, textAlign: 'center',
                          color: left > 0 ? 'var(--dsw-alias-label-tertiary,#8b8f98)' : 'var(--dsw-alias-state-error-primary,#e5655c)',
                        }}>
                          {left > 0
                            ? <span>
                                {status && status.uses > 1
                                  ? <span style={{ color: 'var(--dsw-alias-label-secondary,#666)' }}>{t('pairUses')} {status.remaining}/{status.uses} · </span>
                                  : <span>{t('pairOnce')} · </span>}
                                <span style={{ color: left <= 10 ? 'var(--dsw-alias-state-error-primary,#e5655c)' : 'inherit' }}>{t('pairLeft')} {left}s</span>
                              </span>
                            : (data.once ? <span>{t('pairExpired')}</span> : <span style={{ color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>{t('pairStatic')}</span>)}
                        </p>
                        {data.once ? (
                          <p style={{ margin: '4px 0 0', fontSize: 11, textAlign: 'center', color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
                            {t('pairAppTempNote')}
                          </p>
                        ) : null}
                      </div>
                      )
                    ) : (
                      <div className="dshBrowserCtlQrBox" style={{ height: 128 }}>
                        {(busy === 'start' || busy === 'rebuild') ? (
                          <span className="dshBrowserCtlQrLoading">
                            <span className="dshBrowserCtlSpinner" aria-hidden="true" />
                            {busy === 'rebuild' ? t('tunnelRebuilding') : t('starting')}
                          </span>
                        ) : retrying ? (
                          // 隧道正在自愈:自动轮询中,二维码一就绪就会出现,不需要用户再点一次
                          <span className="dshBrowserCtlQrLoading">
                            <span className="dshBrowserCtlSpinner" aria-hidden="true" />
                            {t('statusTunnelStartingNow')}
                          </span>
                        ) : startErr ? (
                          <span style={{
                            color: 'var(--dsw-alias-state-error-primary,#e5655c)', fontSize: 11,
                            padding: '0 12px', textAlign: 'left', whiteSpace: 'pre-wrap',
                            overflowY: 'auto', maxHeight: 120, lineHeight: 1.5, display: 'block',
                          }}>
                            {t('startFailed')}{'\n'}{startErr}
                          </span>
                        ) : error ? (
                          // 二维码/配对接口失败(最常见:frp 隧道未连通,host 半直接回 503)时
                          // 把原因原文显示在二维码位置,而不是只显示一句"没有可用链接"让用户猜。
                          <span style={{
                            color: 'var(--dsw-alias-state-error-primary,#e5655c)', fontSize: 11,
                            padding: '0 12px', textAlign: 'left', whiteSpace: 'pre-wrap',
                            overflowY: 'auto', maxHeight: 120, lineHeight: 1.5, display: 'block',
                          }}>
                            {error}
                          </span>
                        ) : (
                          <span style={{ color: '#666', fontSize: 12, padding: '0 14px', textAlign: 'center' }}>
                            {t('statusLoading')}
                          </span>
                        )}
                      </div>
                    )
                  ) : (
                    <PairLongSegment t={t} reloadToken={reloadToken} />
                  )}
                  {pairSeg === 'temp' && data && !(cfgMode === 'official' && !acctMe) && (
                    <div className="dshBrowserCtlUrlRow">
                      <div className="dshBrowserCtlUrl" title={data.url}>{data.url}</div>
                      <Button variant="ghost" size="sm" onClick={() => {
                        navigator.clipboard?.writeText(data.url).then(() => setCopied(true)).catch(() => {})
                      }}>{copied ? t('copied') : t('copyLink')}</Button>
                    </div>
                  )}
                </div>
              </div>
              {/* ---- 卡 2:动作条(P1 btn-grid:开始控制/刷新/打开面板/停止控制) ---- */}
              <div className="dshBrowserCtlCard" style={{ padding: 12 }}>
                <div className="dshBrowserCtlActions">
                  {/* 开始/停止的显隐走 useCtlStatus 实时判据(见横幅注释);
                      打开面板/复制链接/次数仍跟二维码数据(data)走 */}
                  {/* P-07:隧道建立中显示 spinner+「正在启动」,此时「开始控制」已隐藏,
                      只留「停止控制」作为取消 */}
                  {ctlBuilding && (
                    <span className="dshBrowserCtlActionWait" role="status">
                      <span className="dshBrowserCtlSpinner" aria-hidden="true" />
                      {t('starting')}
                    </span>
                  )}
                  {showStart && (
                    <Button variant="primary" size="sm" disabled={gating} onClick={startChain}>
                      {busy === 'start'
                        ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('starting')}</>)
                        : t('startCtl')}
                    </Button>
                  )}
                  {/* 重建隧道(2026-12-02):「闸机在跑、隧道没通」是 start 半途被打断后
                      最常见也最难自救的状态——横幅显示就绪/建立中、开始按钮已隐藏,
                      错误文案却让人「点一次开始控制」。把它做成一个可点的动作。 */}
                  {showRebuild && !ctlBuilding && (
                    <Button variant="primary" size="sm" disabled={gating} onClick={rebuildChain}>
                      {busy === 'rebuild'
                        ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('tunnelRebuilding')}</>)
                        : t('tunnelRebuild')}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" disabled={gating} onClick={refreshAll}>
                    {busy === 'refresh' ? t('refresh') + '…' : t('refresh')}
                  </Button>
                  {/* 扫码次数(2026-11-27 用户反馈:挪进动作条行、挨着刷新二维码;「换一个码」按钮删除)。
                      次数作用于临时码(pair grant);条件与原折叠行同口径(grant 存在与登录)。 */}
                  {data && data.grant && !(cfgMode === 'official' && !acctMe) && (
                    <>
                      <span style={{ fontSize: 12, color: 'var(--dsw-alias-label-tertiary,#8b8f98)', whiteSpace: 'nowrap', alignSelf: 'center' }}>{t('pairUsesLabel')}</span>
                      <select
                        value={uses}
                        disabled={gating}
                        onChange={e => setUses(parseInt(e.target.value, 10) || 1)}
                        style={{
                          fontSize: 12, padding: '2px 4px', borderRadius: 6,
                          border: '1px solid rgba(128,128,128,.35)', background: 'transparent',
                          color: 'inherit', flex: 'none', alignSelf: 'center',
                        }}
                      >
                        {[1, 2, 3, 5, 10].map(n => (
                          <option key={n} value={n}>{n === 1 ? t('pairUsesOne') : n + ' ' + t('pairUsesTimes')}</option>
                        ))}
                      </select>
                    </>
                  )}
                  {data && data.panel && !(cfgMode === 'official' && !acctMe) && (
                    <Button variant="primary" size="sm" disabled={gating} onClick={openPanelChain}>
                      {busy === 'open'
                        ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('opening')}</>)
                        : t('openPanel')}
                    </Button>
                  )}
                  {data && !data.panel && !(cfgMode === 'official' && !acctMe) && (
                    <span style={{ fontSize: 12, color: 'var(--dsw-alias-label-tertiary,#8b8f98)', display: 'inline-flex', alignItems: 'center' }}>{t('loginRequired')}</span>
                  )}
                  {/* 停止控制:闸机进程在跑(fwd 端口实连)就可停——包括「闸机在跑但
                      隧道未连」的半启动态;不再依赖可能过期的二维码快照 */}
                  {/* P-05:破坏性操作两段式——第一次点击先在按钮上方给一行后果说明,第二下才执行 */}
                  {showStop && stopConfirm && (
                    <span className="dshBrowserCtlConfirmHint" role="alert" style={{ textAlign: 'center' }}>
                      {t('stopCtlWarn')}
                    </span>
                  )}
                  {showStop && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="dshBrowserCtlBtnDanger"
                      disabled={gating}
                      onClick={() => {
                        // B2 破坏性动作确认补齐:停止控制两段式 armed(第一次点击进确认态,再点执行)
                        if (!stopConfirm) { setStopConfirm(true); return }
                        setStopConfirm(false)
                        stopChain()
                      }}
                    >
                      {busy === 'stop'
                        ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('stopping')}</>)
                        : (stopConfirm ? t('stopCtlConfirm') : t('stopCtl'))}
                    </Button>
                  )}
                </div>
              </div>

              <IosGuideCard t={t} />
              {/* 失败补救入口(2026-12-02):提权启动 / 修复杀软拦截。
                  放在动作条下方而不是页面最底(iOS 卡之后),失败时一眼能看到。
                  杀软拦截(Defender 把 frpc.exe 判 PUA、管家/360 拦执行)是最常见失败,
                  直接给一个「以管理员身份修复」按钮,不用让用户去 kit 目录找 .bat。 */}
              {canElevate && (elevNeed || avLikely) && (
                <div style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
                  margin: '8px 0 0', flex: '0 0 auto',
                }}>
                  <span style={{
                    fontSize: 11, lineHeight: 1.5, textAlign: 'center',
                    color: 'var(--dsw-alias-state-error-primary,#e5655c)',
                  }}>
                    {elevNeed === 'stop' ? t('elevateStopHint') : (avLikely ? t('avFixHint') : t('elevateHint'))}
                  </span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {canFixAv && (
                      <Button variant="primary" size="sm" disabled={gating} onClick={fixAvChain}>
                        {busy === 'avfix'
                          ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('avFixing')}</>)
                          : t('avFix')}
                      </Button>
                    )}
                    {elevNeed && elevNeed !== 'stop' && (
                      <Button variant="secondary" size="sm" disabled={gating} onClick={() => elevateChain('start')}>
                        {busy === 'elevate'
                          ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('elevating')}</>)
                          : t('elevateStart')}
                      </Button>
                    )}
                    {elevNeed === 'stop' && (
                      <Button variant="secondary" size="sm" disabled={gating} onClick={() => elevateChain('stop')}>
                        {busy === 'elevate'
                          ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('elevating')}</>)
                          : t('elevateStop')}
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
          {tab === 'devices' && (
            // B2 单卡分区版:在线/历史/已封禁 IP(+添加)/已配对手机 全并入 DevicesSection
            <DevicesSection t={t} reloadToken={reloadToken} onRefresh={() => setReloadToken(x => x + 1)} disabled={gating} />
          )}
          {tab === 'security' && (
            <>
              <TotpCard t={t} reloadToken={reloadToken} onRefresh={() => setReloadToken(x => x + 1)} disabled={gating} />
              <SessionDaysCard t={t} disabled={gating} />
              <SigEnforceCard t={t} reloadToken={reloadToken} />
              {/* 同账号网页一键配对：总开关 + 待同意申请 + 已授权账号（电脑侧同意是唯一授权入口） */}
              <WebpairCard t={t} reloadToken={reloadToken} disabled={gating} />
            </>
          )}
          {tab === 'push' && (
            <PushCard t={t} reloadToken={reloadToken} />
          )}
          {tab === 'log' && (
            <>
              <SysinfoCard t={t} />
              <LogCard t={t} reloadToken={reloadToken} />
            </>
          )}
        </div>
        {/* 底部「求 star」条(2026-11-29 用户要求):面板最下方贴底常驻,
            文案整块可点 → 打开 GitHub 仓库;右侧 × 永久关闭(按 NS 记 localStorage)。
            关闭后整条卸载:TabBody 独立滚动,页脚消失后内容区自动补满。 */}
        {!starAskClosed && (
          <div className="dshBrowserCtlStarAsk" role="note">
            <button
              type="button"
              className="dshBrowserCtlStarAskMain"
              title={t('githubRepo')}
              onClick={() => window.open(ABOUT_LINKS.github, '_blank', 'noopener')}
            >
              <span className="dshBrowserCtlStarAskIcon" aria-hidden="true">{Svg.star}</span>
              <span className="dshBrowserCtlStarAskText">{t('starAsk')}</span>
            </button>
            <button
              type="button"
              className="dshBrowserCtlStarAskClose"
              aria-label={t('starAskClose')}
              title={t('starAskClose')}
              onClick={() => { lsSet(STAR_ASK_KEY, '1'); setStarAskClosed(true) }}
            >
              <IconCloseOutlineRegular size={13} />
            </button>
          </div>
        )}
      </section>
      {/* ---- B2 头部收敛:「设置」三分区(P6)----
          通用配置=ConfigPanel / 关于与更新=AboutPanel+UpdateApplyButton / 协议与隐私=LegalDialog。
          ConfigPanel/AboutPanel 属 B3 写域,本批次不内联其内容,先以分区行入口打开既有弹层
          (嵌套 BaseModal 自动入 MODAL_STACK,Esc 关最上层);协议与隐私行直接接 LegalDialog。 */}
      {settingsOpen && (
        <BaseModal t={t} title={t('settingsTitle')} onClose={() => setSettingsOpen(false)} className="dshBrowserCtlPanelNested">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '6px 0 2px', fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>{t('settingsGeneral')}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.05))' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{t('settingsCfgRow')}</div>
                <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-tertiary,#8b8f98)', marginTop: 3 }}>
                  {cfgMode === 'official' ? t('configOfficial') : t('configSelfhost')}
                </div>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setConfigOpen(true)}>{t('config')}</Button>
            </div>
            <div style={{ padding: '8px 0 2px', fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>{t('settingsAboutSec')}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.05))' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{t('updateCur')}</div>
                <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-tertiary,#8b8f98)', marginTop: 3 }}>v{typeof VERSION === 'string' ? VERSION : ''}</div>
              </div>
              <span className="dshBrowserCtlAboutBtn">
                <Button variant="secondary" size="sm" onClick={() => setAboutOpen(true)}>{t('about')}</Button>
                {pluginUpdatePending && <span className="dshBrowserCtlBadgeDot" />}
              </span>
            </div>
            <div style={{ padding: '8px 0 2px', fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>{t('settingsLegalSec')}</div>
            {[LEGAL_TERMS, LEGAL_PRIVACY].map(doc => (
              <button
                key={doc.title}
                type="button"
                onClick={() => setLegalDoc(doc)}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', boxSizing: 'border-box', padding: '10px 0', border: 'none', borderTop: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.05))', background: 'transparent', color: 'inherit', fontSize: 13, fontWeight: 500, cursor: 'pointer', textAlign: 'left' }}
              >
                <span style={{ flex: 1 }}>{doc.title}</span>
                <span aria-hidden="true" style={{ color: 'var(--dsw-alias-label-tertiary,#8b8f98)', display: 'inline-flex' }}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M4.5 2.5 8 6l-3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </button>
            ))}
          </div>
          {legalDoc && <LegalDialog t={t} doc={legalDoc} onClose={() => setLegalDoc(null)} />}
        </BaseModal>
      )}
      {aboutOpen && <AboutPanel t={t} onClose={() => setAboutOpen(false)} initialResult={updateInfo} onDismissUpdate={dismissPluginUpdate} onCheckResult={setUpdateInfo} />}
      {configOpen && <ConfigPanel t={t} onClose={() => setConfigOpen(false)} onSaved={refreshAll} />}
      {accountOpen && (
        <AccountLoginModal t={t} onClose={() => setAccountOpen(false)} onSaved={refreshAll} />
      )}
      {ticketOpen && (
        <TicketModal t={t} onClose={() => setTicketOpen(false)} />
      )}
      {loginPrompt && (
        <BaseModal t={t} title={t('loginRequired')} onClose={() => setLoginPrompt(false)} overlayClassName="dshBrowserCtlLoginPrompt" z={MODAL_Z_PROMPT}>
            <div className="dshBrowserCtlLoginPromptBody">
              <p className="dshBrowserCtlLoginPromptText">{t('loginRequiredDesc')}</p>
              <div className="dshBrowserCtlLoginPromptActions">
                <Button variant="secondary" size="sm" onClick={() => setLoginPrompt(false)}>
                  {t('cancel')}
                </Button>
                <Button variant="primary" size="sm" onClick={() => { setLoginPrompt(false); setAccountOpen(true) }}>
                  {t('aboutAccount')}
                </Button>
              </div>
            </div>
        </BaseModal>
      )}
      {pluginUpdPrompt && updateInfo && (
        <BaseModal
          t={t}
          title={t('pluginUpdTitle').replace('{v}', String(updateInfo.latest))}
          onClose={() => setUpdPromptClosed(String(updateInfo.latest))}
          overlayClassName="dshBrowserCtlLoginPrompt"
          z={MODAL_Z_PROMPT}
        >
            <div className="dshBrowserCtlLoginPromptBody">
              <p className="dshBrowserCtlLoginPromptText">
                {t('pluginUpdDesc').replace('{cur}', String(updateInfo.current || '')).replace('{v}', String(updateInfo.latest))}
              </p>
              {pluginUpdNotes.length > 0 && (
                <ul className="dshBrowserCtlUpdNotes">
                  {pluginUpdNotes.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              )}
              <div className="dshBrowserCtlLoginPromptActions">
                <Tooltip label={t('updateIgnoreTip')}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => { dismissPluginUpdate(); setUpdPromptClosed(String(updateInfo.latest)) }}
                  >
                    {t('updateIgnore')}
                  </Button>
                </Tooltip>
                {updateInfo.install && updateInfo.install.form === 'local' && !IS_TEST && (
                  <UpdateApplyButton t={t} latest={String(updateInfo.latest)} variant="primary" onApplied={dismissPluginUpdate} />
                )}
                <Tooltip label={t('updateDownloadTip')}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setUpdPromptClosed(String(updateInfo.latest))
                      if (pluginUpdUrl) window.open(pluginUpdUrl, '_blank')
                    }}
                  >
                    {t('updateDownload')}
                  </Button>
                </Tooltip>
              </div>
            </div>
        </BaseModal>
      )}
    </div>
  )
}