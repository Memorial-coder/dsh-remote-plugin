// ---------- 面板主浮层 BrowserCtlOverlay(7 页签 + 头部 + 弹窗编排) ----------
// 逐字搬移自 client.jsx,零逻辑改动;hook 调用顺序原样保留(smoke.cjs 以
// HOOK_OVERRIDE={3:tabId} 逐页签渲染,顺序即契约,绝不可重排)。

import { useState, useEffect, useRef } from 'react'
import { IS_TEST, NS, lsGet, lsSet, msgIsSeen, msgLocalReadIds, API_P, VERSION, ABOUT_LINKS, LEGAL_LINKS, STAR_ASK_KEY, PANEL_EVT, hostVersionMismatch, HOT_RELOAD_SINCE, cmpVer3, versionCodeOf, PLUGIN_ADD_CMD } from './const.js'
import { useQr, useCountdown, useCtlStatus } from './hooks.js'
import { Svg } from './icons.jsx'
import { Button, BaseModal, MODAL_Z_PROMPT, MODAL_STACK } from './ui.jsx'
import { Tooltip, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { DevicesSection } from './cards/devices.jsx'
import { LogCard } from './cards/log.jsx'
import { HealthCheckCard } from './cards/health.jsx'
// BlacklistCard 已并入设备单卡分区(设备页「已封禁 IP」分区),不再挂载
import { PairLongSegment } from './cards/app-pair.jsx'
import { IosGuideCard } from './cards/ios-guide.jsx'
import { TotpCard } from './cards/totp.jsx'
import { SessionDaysCard } from './cards/session.jsx'
import { ComputerNameCard } from './cards/computer-name.jsx'
import { SigEnforceCard } from './cards/sig-enforce.jsx'
import { WebpairBody, localOnlyNotice } from './cards/webpair.jsx'
import { SysinfoCard } from './cards/sysinfo.jsx'
import { PushCard } from './cards/push.jsx'
import { UpdateApplyButton } from './cards/update.jsx'
import { AboutPanel } from './cards/about.jsx'
import { ConfigPanel } from './cards/config.jsx'
import { AccountLoginModal } from './cards/account.jsx'
import { MsgCenter } from './cards/msg.jsx'
import { TicketModal } from './cards/ticket.jsx'
import { FirstRunGuide } from './cards/first-run-guide.jsx'
import { kindOf } from './fmt.js'
import { copyText } from './clipboard.js'

export function BrowserCtlOverlay({ useStore, actions, t, initialTab }) {
  const open = useStore(state => state.open)
  const [reloadToken, setReloadToken] = useState(0)
  // 设备页独立刷新令牌:设备页踢人/拉黑不该顺手重铸连接页二维码(useQr 只跟 reloadToken)。
  const [deviceToken, setDeviceToken] = useState(0)
  const [copied, setCopied] = useState(false)
  // 全局忙碌标记:任一操作进行中,禁用面板内所有按钮,杜绝连点/排队/误触
  const [busy, setBusy] = useState('')
  // React state 更新不是同步的:同一渲染帧里的第二次点击仍会看到旧的 busy 空串。
  // 用 ref 做同步互斥,补齐 startChain 两个前置 await 造成的双击窗口。
  const busyRef = useRef(false)
  const startPendingRef = useRef(false)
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
  // B2 头部收敛:「设置」弹层三分区(通用配置/关于与更新/协议与隐私)的开关
  const [settingsOpen, setSettingsOpen] = useState(false)
  // 底部「求 star」条是否已关掉(2026-11-29 用户要求):初始态读 localStorage,
  // 关掉即永久隐藏;想让它回来清掉 STAR_ASK_KEY 即可。追加在 hook 链尾,不动 hook#3=tab。
  const [starAskClosed, setStarAskClosed] = useState(() => lsGet(STAR_ASK_KEY) === '1')
  // A2 首用引导(2026-12-10,防同名仿冒):零配对设备时,扫码卡先给三步引导
  // (含官方下载码)而不是直接出码;配对成功或点「直接出码」后不再出现。
  // guideHidden 仅本次会话内生效(不落盘);hasPaired 默认 true=不显示引导,
  // 数据回来才定;取数失败视为「未知」也不显示——引导是增强,绝不能拦住正常出码。
  const [guideHidden, setGuideHidden] = useState(false)
  const [hasPaired, setHasPaired] = useState(true)
  const [pairedKnown, setPairedKnown] = useState(false)
  // 「立即热重载」(2026-12-19,追加链尾不动 hook#3=tab):重启门的替代出路——
  // 调 hmr 重组 profile 换装新插件代码,免重启 DSH。成功后整页重装载新 client
  // bundle,重启门按 hostVersionMismatch 自行消失;失败(旧 host 无此路由/无 hmr)
  // 给明示退路,门照旧。
  const [hotReloading, setHotReloading] = useState(false)
  const [hotReloadMsg, setHotReloadMsg] = useState('')
  const [dshRestarting, setDshRestarting] = useState(false)
  const [unlagAvailable, setUnlagAvailable] = useState(false)
  // 「我已重启」的基线:pid + startedAt 不变 = DSH 根本没有退出(closeToTray)
  const restartBaselineRef = useRef(null)
  const guideVisible = !guideHidden && pairedKnown && !hasPaired
    && !(cfgMode === 'official' && !acctMe)
  // 插件强更线(2026-12-21,弹窗公告批次二):官网 plugin-config 的 min_supported_version_code
  // 高于自身折算码 → 打开面板强更新窗(不可忽略此版本/不可关闭)。与 App 强更同语义。
  // VERSION='dev'/不可解析时折算码为 0 → 不参与判定(绝不能把 dev 版当远古版本恒弹)。
  // 测试副本沿用现有守卫:更新类自动弹窗全禁(工作区被覆盖就丢开发态)。
  const pluginForceUpd = !!(open && !IS_TEST && updateInfo
    && Number(updateInfo.minSupportedCode) > 0
    && versionCodeOf(VERSION) > 0
    && versionCodeOf(VERSION) < Number(updateInfo.minSupportedCode))
  // 插件有新版本 → 弹提示弹窗(与「未登录提示」同款居中面板,不是横幅)
  // 测试副本不弹:清单版本永远 ≥ 正式版,对测试版弹「更新到正式版」是误导
  const pluginUpdPrompt = !!(pluginUpdatePending && open && !IS_TEST && !pluginForceUpd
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
  const { data, error, expiresAt, status, retrying } = useQr(open, reloadToken, uses, t)
  const left = useCountdown(expiresAt)
  const run = async (label, fn) => {
    // P1-6(2026-12-20 审计):必须把 fn() 的结果原样返回——fixAvThenRebuild 依赖
    // true/false 决定是否继续重建。busy 仍保持字符串三态(动作名/空串),不改成布尔。
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(label)
    try { return await fn() } finally {
      busyRef.current = false
      setBusy('')
    }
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
  // A2 引导判定数据:/api/totp 的 sessions 里 kind=app 的即已配对手机
  // (与设备页「已配对的手机」同口径)。挂 reloadToken:刷新/重建隧道后重查。
  useEffect(() => {
    let alive = true
    fetch(API_P + '/browserctl/api/totp', { cache: 'no-store' })
      .then(r => r.text().then(tx => { try { return JSON.parse(tx) } catch { return null } }))
      .then(j => {
        if (!alive) return
        const sessions = j && Array.isArray(j.sessions) ? j.sessions : []
        setHasPaired(sessions.filter(s => kindOf(s) === 'app').length > 0)
        setPairedKnown(true)
      })
      .catch(() => { if (alive) setPairedKnown(false) })
    return () => { alive = false }
  }, [reloadToken])
  // 通知中心:面板打开即拉一次,之后每 60s 轮询红点(与闸机 2 分钟心跳错开也够用);
  // 关闭下拉时再拉一次——刚在列表里标了已读,徽标要立即归零,不等下一轮询。
  const loadMsgs = async () => {
    try {
      const r = await fetch(API_P + '/browserctl/api/server/messages', { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (j && j.ok) {
        const list = Array.isArray(j.messages) ? j.messages : []
        const loggedIn = !!j.loggedIn
        setMsgData({ messages: list, loggedIn, unread: Number(j.unread) || 0 })
        // 弹窗公告判定(2026-12-21 批次二):开面板/轮询数据回来时挑一条未确认的弹;
        // apShownRef 防同会话重弹,强更窗在场时让位(见链尾 apAnnounceCheck)。
        apAnnounceCheck(list, loggedIn)
      }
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
    : (() => {
      const read = msgLocalReadIds()
      return (msgData.messages || []).filter(m => !msgIsSeen(m) && !read.has(m.id)).length
    })()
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
    if (startPendingRef.current || busyRef.current) return false
    startPendingRef.current = true
    try {
    // 官方模式且未登录 → 弹提示先去登录,不直接启动
    try {
      const c = await fetch(API_P + '/browserctl/api/config', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))
      if (c && c.mode === 'official') {
        const m = await fetch(API_P + '/browserctl/api/server/me', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))
        if (!(m && m.loggedIn)) { setLoginPrompt(true); return false }
      }
    } catch {}
    setStartErr('') // 重新启动前清掉上一次的失败原因
    return run('start', async () => {
      // 2026-12-03 防呆重写:与「重建隧道」完全同一套链路——先就地修复(不换端口),
      // 失败才全量重建。旧实现在这里 ensure 重试 3 次 = 一次点击申领 3 个端口、
      // 每轮把上一轮刚拉起的进程杀掉(实测 11:14/11:15 两次注册就是这么来的)。
      // 「开始控制」与「重建隧道」从此是同一个动作的两个入口。
      if (await repairTunnelOnce()) {
        await new Promise(r => setTimeout(r, 400))
        setReloadToken(x => x + 1)
        return
      }
      const lastErr = await fullRebuildTunnel()
      setStartErr(lastErr)
      // 启动失败后把「以管理员身份启动」的入口放出来(典型原因:Defender/杀软按 PUA 拦
      // frpc.exe 导致 WinError 5 拒绝访问、状态文件被管理员进程占用)。只有用户点按钮
      // 才弹 UAC,不是启动时自动弹。
      setElevNeed(lastErr ? 'start' : '')
      await new Promise(r => setTimeout(r, 600))
      setReloadToken(x => x + 1)
    })
    } finally {
      startPendingRef.current = false
    }
  }
  const stopChain = () => run('stop', async () => {
    // 停止浏览器控制:关闭整个穿透隧道(fwd/frpc/watchdog 全部结束),
    // 公网面板 URL 立即不可访问。
    let stopErr = ''
    try {
      const sr = await fetch(API_P + '/browserctl/api/stop', { cache: 'no-store' })
      const sj = await sr.json().catch(() => ({}))
      if (!sr.ok || !sj || sj.ok === false) {
        stopErr = String((sj && sj.error) || ('HTTP ' + sr.status))
      }
    } catch (e) { stopErr = String((e && e.message) || e) }
    // stop 是分离进程,命令返回时闸机可能还没关完(端口未释放)。
    // 必须轮询等到 3080 真正关闭再刷新二维码,否则旧二维码不消失、开始按钮不出现。
    // host 的 stop 现在会先等 browserctl.py 完整退出(可能抢 _ctl_lock 30s+),
    // 12s 会把「启动尚未结束/正在停止」误判成「需要管理员提权」。给足同一量级窗口。
    const deadline = Date.now() + 65000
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
    // 明确的锁冲突/启动未结束错误,不要误导向 UAC;直接把原因摆出来。
    const lockLike = !!(stopErr && /(锁|启动|停止|lock|busy|正在)/i.test(stopErr))
    setElevNeed(still && !lockLike ? 'stop' : '')
    if (stopErr) setStartErr(stopErr)
    else if (still) setStartErr(t('elevateStopHint'))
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
  // ── 就地修复(2026-12-03,治「端口反复跳」的根)────────────────────────────
  // /api/repair-tunnel = browserctl.py start 的幂等语义:不 stop、不 claim 新端口,
  // fwd 复用、frpc 注册端口与期望不一致时由闸机按原端口杀掉重拉、看门狗补位。
  // 覆盖「隧道端口不一致 / frpc 进程退出」的绝大多数场景(10-75s,公网端口不变,
  // 手机收藏的链接继续有效)。旧 host 没有这条路由(404)→ 返回 false,由调用方
  // 决定是否全量重建。
  const repairTunnelOnce = async () => {
    try {
      const r = await fetch(API_P + '/browserctl/api/repair-tunnel', { cache: 'no-store' })
      if (r.status === 404) return false
      const j = await r.json().catch(() => ({}))
      if (j && j.ok) return true
      setStartErr((j && j.error) || ('HTTP ' + r.status))
      return false
    } catch (e) {
      setStartErr(String((e && e.message) || e))
      return false
    }
  }
  // 完整重建(stop → ensure 申领全新端口 → 轮询)。⚠️ 只允许**用户点了按钮**走到这里:
  // 它会换公网端口并杀掉所有隧道进程;自动触发它就是「端口漂移机器」——每轮 2-3 分钟,
  // 中途任何一次重开面板/重试又触发下一轮,端口一路漂移永远追不上(2026-12-03 实测:
  // 17991→20187→20717→19007→16056 全是这么来的)。
  const fullRebuildTunnel = async () => {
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
    // 2) ensure 只跑一次。⚠️ 绝不能盲目重试:官方模式每轮 ensure 都会换端口并杀掉
    //    上一轮刚拉起的进程,重试 = 把「马上就绪」的隧道杀掉从头再来。503 只是
    //    「host 等待窗内没就绪」,不代表失败——由第 3 步 /api/status 实探一锤定音。
    let lastErr = ''
    try {
      const r = await fetch(API_P + '/browserctl/api/ensure', { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!(j && (j.ok || j.pending))) lastErr = (j && j.error) || ('HTTP ' + r.status)
    } catch (e) {
      lastErr = String((e && e.message) || e)
    }
    // 3) 轮询就绪(与横幅同源 /api/status,最长 100s):就绪即清掉之前的失败结论。
    //    ⚠️ 2026-12-03:删掉了「fwd 全程没起来就补试一次 ensure」的兜底——它并不安全:
    //    fwd 冷启动 45-60s 期间 portOpen 一直是 false,兜底会再 ensure 一次 = 再申领一个
    //    新端口 + 杀掉正在冷启动的 fwd(实测 11:14:02→11:15:35 两次注册就是这么来的)。
    //    现在 ensure 一次点到为止;闸机侧 cmd_start 会继续走完,用户再点一次按钮时
    //    命中的已是幂等路径(fwd 复用,秒回)。
    {
      const dl = Date.now() + 100000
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
      // 口径(2026-12-04):本窗口 100s,locale startTimeout/startTimeoutShort 文案里的
      // 秒数必须与这里一致(曾写「30 秒」与实现脱节,用户照文案等待被误导);45s 的
      // elevateStartTimeout 是另一条链路(elevateChain),别混改。
      else if (!lastErr) lastErr = t('startTimeout')
    }
    return lastErr
  }
  const rebuildTunnel = async () => {
    healTriedRef.current += 1
    setStartErr('')
    setElevNeed('')
    // 第 1 步:就地修复(端口不变)。成功即收工。
    if (await repairTunnelOnce()) {
      await new Promise(r => setTimeout(r, 400))
      setReloadToken(x => x + 1)
      return
    }
    // 第 2 步:全量重建(换端口)。只有服务端租约真丢了才走到这。
    const lastErr = await fullRebuildTunnel()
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
  // ⚠️ 转圈分两段(2026-12-03):run('avfix') 只包「跑脚本」;重建隧道单独走
  // run('rebuild'),否则一个 spinner 盖住整条几分钟的链路,用户以为卡死了。
  // 返回 true=脚本跑成功(无论隧道结果),按钮据此决定要不要接着重建。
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
      return false
    }
    setStartErr('')
    return true
  })
  const fixAvThenRebuild = async () => {
    // fixAvChain() 返回 true = 脚本确实执行成功;此时才继续走重建链。
    // 返回前等待重建完成,调用方/测试能观察到真实的 stop→ensure 请求。
    const fixed = await fixAvChain()
    if (fixed) await rebuildChain()
  }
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
  }, [actions, open, aboutOpen, configOpen, accountOpen, loginPrompt, ticketOpen, msgPopOpen, settingsOpen])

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
  // ---- 重启门/热重载(2026-12-20 补强) ----
  const hostVersion = ctl ? String(ctl.hostVersion || '') : ''
  // host 半从 1.1.26 起才注册 /hot-reload;更旧的 host 按钮必然 404。
  // 新 host 还会在 status.host.features 里显式声明能力,优先用能力位。
  const hostSupportsHotReload = !!(ctl && (
    (ctl.hostFeatures && ctl.hostFeatures.hotReload === true)
    || (hostVersion !== '' && cmpVer3(hostVersion, HOT_RELOAD_SINCE) >= 0)))
  const hostSupportsDshRestart = !!(ctl && ctl.hostFeatures && ctl.hostFeatures.dshRestart === true)
  const gateVisible = !!(open && ctl && hostVersionMismatch(VERSION, ctl.hostVersion))

  // 旧 host 没有热重载路由时,dsh-unlag 的刷新按钮是唯一免重启的出路。
  // 只在重启门出现且本机面板时探测;/dsh-unlag/state 是只读端点。
  useEffect(() => {
    if (!gateVisible) { setUnlagAvailable(false); return }
    if (API_P !== '') { setUnlagAvailable(false); return }
    let alive = true
    fetch('/dsh-unlag/state', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (alive) setUnlagAvailable(!!j && typeof j.version === 'string') })
      .catch(() => { if (alive) setUnlagAvailable(false) })
    return () => { alive = false }
  }, [gateVisible, hostVersion, ctl && ctl.hostPid])

  // 基线只在首次看到门时记录;门消失(重启成功)后清空。
  useEffect(() => {
    if (gateVisible && ctl && !restartBaselineRef.current) {
      restartBaselineRef.current = { pid: ctl.hostPid || 0, startedAt: ctl.hostStartedAt || 0 }
    }
    if (!gateVisible) restartBaselineRef.current = null
  }, [gateVisible, ctl && ctl.hostPid, ctl && ctl.hostStartedAt])

  // 轮询 host.version / hotReload 结果:成功换装后再 reload,避免 3s 刷在重组中间态。
  const waitForHostVersion = async (timeoutMs) => {
    const deadline = Date.now() + (timeoutMs || 20000)
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 500))
      try {
        const rr = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store' })
        if (!rr.ok) continue
        const jj = await rr.json().catch(() => ({}))
        const hv = String((jj.host && jj.host.version) || '')
        const hr = (jj.host && jj.host.hotReload) || null
        if (hr && hr.status === 'failed') return { ok: false, error: String(hr.error || t('hotReloadFail')) }
        if (hr && hr.restartReason) return { ok: false, error: t('hotReloadRestartNeeded').replace('{reason}', hr.restartReason) }
        if (hv && hv === VERSION) return { ok: true }
      } catch {}
    }
    return { ok: false, timeout: true }
  }

  const hotReloadNow = async () => {
    if (hotReloading) return
    setHotReloading(true)
    setHotReloadMsg('')
    try {
      const r = await fetch(API_P + '/browserctl/api/hot-reload', { method: 'POST', cache: 'no-store' })
      if (r.status === 404) {
        setHotReloadMsg(hostSupportsHotReload
          ? t('hotReloadRouteMissing')
          : t('hotReloadFail404').replace('{hv}', hostVersion ? ('v' + hostVersion) : t('restartGateHostOld')))
        setHotReloading(false)
        return
      }
      const j = await r.json().catch(() => ({}))
      if (!j || !j.ok) {
        setHotReloadMsg((j && j.error) || t('hotReloadFail'))
        setHotReloading(false)
        return
      }
      const got = await waitForHostVersion(20000)
      if (got.ok) { try { location.reload() } catch (_) {} return }
      setHotReloadMsg(got.timeout ? t('hotReloadTimeout') : (got.error || t('hotReloadFail')))
      setHotReloading(false)
    } catch (e) {
      setHotReloadMsg(t('hotReloadFail') + ' ' + String((e && e.message) || e))
      setHotReloading(false)
    }
  }

  const dshRestartNow = async () => {
    if (dshRestarting || hotReloading) return
    let confirmed = true
    try { confirmed = typeof window === 'undefined' || typeof window.confirm !== 'function' ? true : window.confirm(t('dshRestartConfirm')) } catch { confirmed = false }
    if (!confirmed) return
    setDshRestarting(true)
    setHotReloadMsg('')
    const oldPid = Number(ctl && ctl.hostPid) || 0
    try {
      const r = await fetch(API_P + '/browserctl/api/dsh-restart', { method: 'POST', cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j || !j.ok) {
        setHotReloadMsg((j && j.error) || t('dshRestartFail'))
        setDshRestarting(false)
        return
      }
      setHotReloadMsg(t('dshRestartWaiting'))
      // DSH 重启期间 origin 会短暂不可达;回来后再等 host pid 变化,然后整页刷新。
      const deadline = Date.now() + 90000
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 2000))
        try {
          const rr = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store' })
          if (!rr.ok) continue
          const jj = await rr.json().catch(() => ({}))
          const pid = Number(jj.host && jj.host.pid) || 0
          const hv = String((jj.host && jj.host.version) || '')
          if (hv && hv === VERSION && (!oldPid || !pid || pid !== oldPid)) { try { location.reload() } catch (_) {} return }
        } catch {}
      }
      setHotReloadMsg(t('dshRestartTimeout'))
      setDshRestarting(false)
    } catch (e) {
      setHotReloadMsg(t('dshRestartFail') + ' ' + String((e && e.message) || e))
      setDshRestarting(false)
    }
  }

  const unlagReloadNow = async () => {
    if (hotReloading) return
    setHotReloading(true)
    setHotReloadMsg('')
    try {
      const r = await fetch('/dsh-unlag/reload', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'x-dsh-unlag': 'browserctl' },
      })
      if (!r.ok) {
        setHotReloadMsg(t('unlagReloadFail'))
        setHotReloading(false)
        return
      }
      const got = await waitForHostVersion(20000)
      if (got.ok) { try { location.reload() } catch (_) {} return }
      setHotReloadMsg(got.timeout ? t('hotReloadTimeout') : (got.error || t('hotReloadFail')))
      setHotReloading(false)
    } catch (e) {
      setHotReloadMsg(t('unlagReloadFail') + ' ' + String((e && e.message) || e))
      setHotReloading(false)
    }
  }

  const recheckAfterRestart = () => {
    const pid = Number(ctl && ctl.hostPid) || 0
    const startedAt = Number(ctl && ctl.hostStartedAt) || 0
    const base = restartBaselineRef.current
    if (base && pid && base.pid === pid && base.startedAt === startedAt) {
      setHotReloadMsg(t('restartGateNotRestarted'))
      return
    }
    restartBaselineRef.current = pid ? { pid, startedAt } : null
    setHotReloadMsg('')
    setReloadToken(x => x + 1)
  }
  // ctl===null(首拍未到)时退回旧 data 口径,避免开面板瞬间闪烁
  const ctlFwd = !!(ctl && ctl.forwarder)
  const ctlReady = !!(ctl && ctl.forwarder && ctl.tunnelOk)
  const ctlBuilding = !!(ctl && ctl.forwarder && !ctl.tunnelOk)
  const ctlDown = !!(ctl && !ctl.forwarder)
  // 防呆(2026-12-17 用户反馈「闸机没运行却还显示二维码」):二维码是开面板/换码时
  // 铸出的快照,面板开着期间闸机死掉没有任何机制回收它——旧二维码继续挂着,而
  // App 配对卡/状态横幅按实时探测报「闸机未运行」,两处自相矛盾。现在二维码显示
  // 也挂到 useCtlStatus 实时判据:ctl 已知「闸机端口不通或隧道断」时旧码一律让位
  // (自愈中转圈,死透显示原因+「开始控制」);首拍未到(ctl===null)保持原样防闪烁。
  const qrLive = !ctl || (ctlFwd && ctl.tunnelOk)
  // P-07:隧道建立中(forwarder 已起、tunnel 未就绪)不再给「开始控制」,
  // 只保留「停止控制」作为取消,避免开始/停止同时出现让人重复点或误停。
  // P1-7/P2-8(2026-12-20 审计):startErr 存在时「开始控制」一律隐藏——它与
  // 「重建隧道」是同一条 repair→fullRebuild 链路,同时出现两个 primary 让人无法判断。
  // error 且 ctl 尚未到拍时同样交给「重建隧道」,不与 start 重复。
  const showStart = !startErr && !(error && !ctl)
    && (ctl ? (!ctlReady && !ctlBuilding) : !data)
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
  // 自己从文案里读出来去 kit 目录双击 .bat。三个错误源里取**最新鲜**的判定:
  // 实时状态(ctl.tunnelError)> 最近一次动作失败(startErr)> 二维码接口(error)。
  // 判定覆盖中英文两种主机文案。
  const lastErrText = String((ctl && ctl.tunnelError) || startErr || error || '')
  const avLikely = !!(canFixAv && /杀软|杀毒|Defender|PUA|WinError\s*5|拒绝访问|Access is denied|受保护|权限/i
    .test(lastErrText))
  // 错误区只显示一条(用户报「报错按钮太乱」):优先实时状态,其次动作失败,再次接口。
  const uiErr = (ctl && ctlBuilding && ctl.tunnelError) ? ctl.tunnelError
    : (startErr || error || '')
  // 动作条里的失败原因:startErr 原本只在二维码占位框(data 为空)里出现,
  // 二维码还挂着时用户看不到任何失败原因;这里补一条常驻行,保证失败有据可查。
  const actionErr = startErr || ''
  // ⚠️ 自动自愈已整体移除(2026-12-03 用户拍板「重建好了,再打开它又重建,防呆没做好」):
  // 打开面板从此**绝不自动触发任何重建/修复**——修不修、什么时候修,一律由用户点按钮。
  // 理由:面板开合与隧道生命周期根本无关,自动动作只会制造「每开一次换一个端口」的
  // 漂移风暴;死锁问题(横幅假就绪+按钮缺失)已由 tunnelReady 实证复核 + 常驻的
  // 「重建隧道」按钮解决,自动自愈没有存在的必要。
  // 就绪即清掉上次失败文案:看门狗/闸机后台把隧道救回来后,面板不能再挂着
  // 「启动失败:…」的旧快照吓人(用户报「报错按钮太乱」的一部分)。
  useEffect(() => {
    if (ctlReady && startErr) setStartErr('')
  }, [ctlReady, startErr])

  // ---- 网页一键配对（webpair）状态：3s 轮询（2026-12-03 从安全页迁到连接页第三分段）----
  // 轮询必须挂在 overlay 层：分段角标和顶部页签计数在任何 tab/分段下都要亮。
  // 闸机侧有 5s 直拉服务端的轻量轮询（gate _webpair_poll_tick），这里的 3s 只读闸机
  // 本地 state，网页点「请求配对」≈ 几秒内就能在面板看到（原来 12s 轮询 + 60s 心跳 =
  // 最长迟到一分钟,即用户报的「网页申请不实时」）。
  const [wpData, setWpData] = useState(null)
  const [wpBusy, setWpBusy] = useState('')   // '' | 'toggle' | uid
  const [wpErr, setWpErr] = useState('')
  useEffect(() => {
    if (!open) return
    let alive = true
    let h = null
    const stop = () => { if (h) { clearInterval(h); h = null } }
    const tick = () => {
      fetch(API_P + '/browserctl/api/webpair', { cache: 'no-store' })
        .then(r => {
          // 远程面板按 H-04 必然 403(host/routes/webpair.js DENY_REMOTE:远程不能
          // 代点同意)。拿到 403 立即停轮询——继续拉只会每 3s 刷一条 403 进服务器
          // 流水(工单 T-20261218-930aa1 实测 3 分钟 100+ 条)。本机面板恒 200 不受影响。
          if (r && r.status === 403) {
            stop()
            // P2-6(2026-12-20 审计):停轮询后必须落一个明确的远程限制错误态,
            // 否则 wpData 永远为 null,分段里永久显示「读取中…」。
            if (alive) {
              setWpErr(localOnlyNotice(t))
              setWpData({ remoteDenied: true, enabled: false, pending: [], bindings: [] })
            }
            return null
          }
          return r.json().catch(() => ({}))
        })
        .then(j => {
          if (!alive || !j) return
          if (j.ok) { setWpData(j); setWpErr('') }
          else if (j.error) setWpErr(String(j.error))
        })
        .catch(() => { if (alive) setWpErr(t('wpLoadFail')) })
    }
    h = setInterval(tick, 3000)
    tick()
    return () => { alive = false; stop() }
  }, [open, reloadToken])
  // 「one handle, one scope」配套:面板 store 属 session scope、按钮 store 属 root scope。
  // 按钮发出的打开事件必须在这里落到面板自己的 store;只改按钮 store 会让点击看似无效。
  // 两个 effect 都追加在 hook 链尾,不动 hook#3=tab 契约;监听方只应用不转发,无回环。
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onPanel = (e) => {
      if (e && e.detail && e.detail.open === true) actions.open()
    }
    window.addEventListener(PANEL_EVT, onPanel)
    return () => window.removeEventListener(PANEL_EVT, onPanel)
  }, [actions])
  // 面板关闭后回播给按钮,同步收起按钮高亮。
  useEffect(() => {
    if (open) return
    if (typeof window === 'undefined') return
    try { window.dispatchEvent(new CustomEvent(PANEL_EVT, { detail: { open: false } })) } catch (_) {}
  }, [open])

  // ============ 应用内弹窗公告(2026-12-21,弹窗公告批次二;追加链尾不动 hook#3=tab 契约)============
  // 与 App/官网同构:popup=off/normal/ack/block;候选=发布时间最新一条未确认的;
  // apShownRef 本次页面会话去重(关掉下次开面板再弹,直到已读/确认);强更窗在场时让位。
  // 未登录只弹 normal 档且已读记 localStorage(服务端 ack 需要账号归属)。
  // fail-open 红线:数据拉取失败/异常一律不弹,绝不因公告把面板拦住。
  const [apMsg, setApMsg] = useState(null)
  const [apAckErr, setApAckErr] = useState('')
  const [apAcking, setApAcking] = useState(false)
  const apShownRef = useRef({})
  // 面板 slot 常驻（不随面板关闭卸载）——每次「打开面板」重置会话内已弹记录，
  // 未确认的普通档公告才会再次弹（设计③：每次打开该端就弹，直到已读）。
  // 重置时若还有公告弹窗挂着（上次没点关闭就关面板），保留它自己，避免 dismiss 后立刻重弹。
  useEffect(() => {
    if (!open) return
    const keep = apMsg && apMsg.id
    apShownRef.current = {}
    if (keep) apShownRef.current[keep] = 1
  }, [open])
  const apSeenLocal = (m) => lsGet('dsh_popup_seen_' + NS + '_' + (m && m.id || '')) === '1'
  const apCandidateOf = (list, loggedIn) => {
    let best = null
    let bestTs = 0
    const now = Date.now()
    for (const m of (list || [])) {
      if (!m || !m.popup || m.popup === 'off' || m.acked) continue
      // 设计⑦A/批次二口径：未登录只弹普通档（ack/block 需要账号归属的已读回执；
      // 未登录点「我已读」无服务端归属，强弹会永远关不掉）——2026-12-21 复查补漏。
      if (!loggedIn && m.popup !== 'normal') continue
      if (apShownRef.current[m.id]) continue
      if (!loggedIn && apSeenLocal(m)) continue
      if (m.publishAt && Number(m.publishAt) > now) continue
      if (m.expiresAt && Number(m.expiresAt) <= now) continue
      const ts = Number(m.publishAt) || Number(m.createdAt) || 0
      if (!best || ts > bestTs) { best = m; bestTs = ts }
    }
    return best
  }
  const apShowNext = (list, loggedIn) => {
    const m = apCandidateOf(list, loggedIn)
    if (m) { apShownRef.current[m.id] = 1; setApMsg(m); setApAckErr('') }
    return !!m
  }
  const apAnnounceCheck = (list, loggedIn) => {
    if (pluginForceUpd) return   // 强更新窗优先,公告弹窗让位(关掉强更不可能——更新完自动消失)
    apShowNext(list, loggedIn)
  }
  const apDismiss = (m) => {
    // 未登录的 normal 档:服务端无 ack 归属,已读记 localStorage(NS 隔离双装)
    if (m && !msgData.loggedIn) lsSet('dsh_popup_seen_' + NS + '_' + (m.id || ''), '1')
    setApMsg(null)
  }
  const apAck = async () => {
    const m = apMsg
    if (!m || apAcking) return
    // 未登录：服务端没有 ack 归属（host 代理会回 ok:false/loggedIn:false）。
    // 未登录只会弹普通档（见 apCandidateOf），点「我已读」按本地已读处理，
    // 绝不能弹「确认失败」卡死——与「稍后再说」同一条 apDismiss(localStorage)。
    if (!msgData.loggedIn) { apDismiss(m); return }
    setApAcking(true); setApAckErr('')
    try {
      const r = await fetch(API_P + '/browserctl/api/server/messages/ack?id=' + encodeURIComponent(m.id), { method: 'POST', cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (j && j.ok) {
        m.acked = true
        setApMsg(null)
        // 确认成功后链弹下一条未确认公告(显式确认过的顺延补看;稍后再说不链弹)
        apShowNext(msgData.messages, msgData.loggedIn)
        loadMsgs()
      } else {
        setApAckErr((j && j.error) || t('apAckFail'))
      }
    } catch (e) {
      setApAckErr(t('apAckFailNet'))
    } finally {
      setApAcking(false)
    }
  }

  const gating = !!busy
  // webpair 待同意申请数（分段角标 + 顶部页签计数共用）
  const wpPending = (wpData && Array.isArray(wpData.pending)) ? wpData.pending : []
  // webpair 动作（开关/同意/拒绝/移除）。POST 成功后立即补拉一次——闸机已乐观更新
  // 本地表，不用等下一班 3s 轮询。
  const webpairAct = async (body, tag) => {
    if (gating || wpBusy) return false
    setWpBusy(tag); setWpErr('')
    try {
      const r = await fetch(API_P + '/browserctl/api/webpair', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
      })
      const j = await r.json().catch(() => ({}))
      if (r.status === 403) {
        setWpData({ remoteDenied: true, enabled: false, pending: [], bindings: [] })
        setWpErr(localOnlyNotice(t))
        return false
      }
      if (!j || !j.ok) { setWpErr((j && j.error) || t('wpActionFail')); return false }
      if (body.action === 'toggle') setWpData(d => ({ ...(d || {}), enabled: !!body.enabled }))
      fetch(API_P + '/browserctl/api/webpair', { cache: 'no-store' })
        .then(r => r.json().catch(() => ({})))
        .then(j2 => { if (j2 && j2.ok) { setWpData(j2); setWpErr('') } })
        .catch(() => {})
      return true
    } catch (e) {
      setWpErr(t('wpActionFail'))
      return false
    } finally {
      setWpBusy('')
    }
  }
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
  // 重启门(kb/34.7):status 已返回且 host 半内存版本与 client bundle 不一致才拦。
  // ctl=null(status 未返回/不可达)绝不判门,防止正常开面板闪一下;重启后版本追平,
  // 门自动消失。整面板降级、不挂任何业务卡——错配期新 client 调旧 host 的新路由
  // 全是 404 unknown route,卡片数据形状对不上会直接崩(1.1.20 发版日实测)。
  if (ctl && hostVersionMismatch(VERSION, ctl.hostVersion)) {
    const hv = ctl.hostVersion ? ('v' + ctl.hostVersion) : t('restartGateHostOld')
    return (
      <div className="dshBrowserCtlOverlay" role="dialog" aria-modal="true" aria-label={t('tab')}>
        <button className="dshBrowserCtlOverlayMask" type="button" aria-label={t('close')} onClick={() => actions.close()} />
        <section className="dshBrowserCtlPanel" style={{ maxWidth: 430 }}>
          <div style={{ padding: '22px 18px 20px', textAlign: 'center' }}>
            <p style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 600 }}>{t('restartGateTitle')}</p>
            <p style={{ margin: '0 0 6px', fontSize: 12.5, lineHeight: '19px', color: 'var(--dsw-alias-label-secondary,#a0a4ad)' }}>
              {t('restartGateBody').replace('{cv}', VERSION).replace('{hv}', hv)}
            </p>
            <p style={{ margin: '0 0 16px', fontSize: 11, color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
              {t('restartGateHint')}
            </p>
            {!hostSupportsHotReload && !unlagAvailable && !hostSupportsDshRestart && (
              <p style={{ margin: '0 0 14px', fontSize: 11, lineHeight: '17px', color: 'var(--dsw-alias-label-secondary,#a0a4ad)' }}>
                {t('restartGateOldHostHint')}
              </p>
            )}
            {/* 稍后再说=关整个面板(下次打开门仍在);不放行错配期面板——
                新 client 调旧 host 全 404(kb/34.7 安全门),只给一条明示退路(2026-12-19) */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', alignItems: 'center' }}>
              <Button variant="ghost" size="sm" onClick={() => actions.close()}>
                {t('restartGateLater')}
              </Button>
              <Button variant="ghost" size="sm" onClick={recheckAfterRestart}>
                {t('restartGateRecheck')}
              </Button>
              {hostSupportsHotReload ? (
                <Button variant="primary" size="sm" disabled={hotReloading} onClick={hotReloadNow}>
                  {hotReloading
                    ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('hotReloadDoing')}</>)
                    : t('hotReloadBtn')}
                </Button>
              ) : unlagAvailable ? (
                <Button variant="primary" size="sm" disabled={hotReloading} onClick={unlagReloadNow}>
                  {hotReloading
                    ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('unlagReloadDoing')}</>)
                    : t('unlagReloadBtn')}
                </Button>
              ) : null}
              {hostSupportsDshRestart && (
                <Button variant={hostSupportsHotReload || unlagAvailable ? 'ghost' : 'primary'} size="sm"
                  disabled={dshRestarting || hotReloading} onClick={dshRestartNow}>
                  {dshRestarting
                    ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('dshRestartDoing')}</>)
                    : t('dshRestartBtn')}
                </Button>
              )}
            </div>
            {hotReloadMsg && (
              <p style={{ margin: '10px 0 0', fontSize: 11, lineHeight: '17px', color: 'var(--dsw-alias-status-danger,#e5484d)' }}>
                {hotReloadMsg}
              </p>
            )}
          </div>
        </section>
      </div>
    )
  }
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
              {/* 忙碌指示映射(2026-12-04 补全):此前只认 start/rebuild/stop,
                  avfix/elevate/open 都落进「刷新二维码…」的兜底,文案与实际动作对不上 */}
              {busy === 'start' ? t('starting')
                : busy === 'rebuild' ? t('tunnelRebuilding')
                : busy === 'stop' ? t('stopping')
                : busy === 'avfix' ? t('avFixing')
                : busy === 'elevate' ? t('elevating')
                : busy === 'open' ? t('opening')
                : t('refresh') + '…'}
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
        {/* 通知中心是 fixed 浮层,不能挂在 <header> 里:页头用后代选择器
            (.dshBrowserCtlHeader p / button) 收标题、副标题与图标按钮的样式,
            弹层里的详情正文 <p> 会被连带成 nowrap+ellipsis 压成一行。
            挂到页头外、面板内(与其它浮层同层)即可避开泄漏;锚点仍用 bellRef。 */}
        {msgPopOpen && (
          <MsgCenter t={t} loggedInHint={t('msgGuestHint')} onClose={closeMsgPop} anchorRef={bellRef} />
        )}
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
                  ? (ctl.tunnelPending
                    ? t('statusTunnelStartingNow')
                    : t('statusTunnelStuck'))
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
        <div className="dshBrowserCtlTabs" role="tablist" aria-label={t('tab')}>
          {TABS.map(tb => (
            <button
              key={tb.id}
              type="button"
              id={'dshbc-tab-' + NS + '-' + tb.id}
              role="tab"
              aria-selected={tab === tb.id}
              aria-controls={'dshbc-tabpanel-' + NS}
              tabIndex={tab === tb.id ? 0 : -1}
              className="dshBrowserCtlTab"
              data-active={tab === tb.id ? 'true' : 'false'}
              onClick={() => setTab(tb.id)}
            >
              <span aria-hidden="true">{Svg[tb.icon]}</span>
              <span>{tb.label}</span>
              {/* 网页配对有待同意申请时,连接页签上亮一个计数角标(在任何页签都可见) */}
              {tb.id === 'connect' && wpPending.length > 0 && (
                <span style={{
                  minWidth: 14, height: 14, padding: '0 4px', borderRadius: 7,
                  background: 'var(--dsw-alias-state-warning-primary,#e0a33e)',
                  color: '#1b1d22', fontSize: 10, fontWeight: 700, lineHeight: '14px',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                }}>{wpPending.length}</span>
              )}
            </button>
          ))}
        </div>
        <div
          className="dshBrowserCtlTabBody"
          id={'dshbc-tabpanel-' + NS}
          role="tabpanel"
          aria-labelledby={'dshbc-tab-' + NS + '-' + tab}
        >
          {tab === 'connect' && (
            <>
              {/* ---- 卡 1:扫码连接 ----
                  卡头整行已删(2026-11-27 用户反馈:「扫码连接」标题先删、表头占空间整行也删;
                  倒计时/次数状态在二维码下方本就有一份)。body 自补 12px 上边距顶替原卡头。 */}
              <div className="dshBrowserCtlCard">
                <div className="dshBrowserCtlCardBody dshBrowserCtlCardBodyTall" data-open="true" style={{ paddingTop: 12 }}>
                  {/* 分段切换:临时码(useQr pair,60s 一次性)/ 长期码(pair-long,7 天)/ 网页配对。
                      两个 grant 的 pair-status 轮询不能合并成一次请求(host 无聚合端点):
                      临时码由 useQr 的 1.5s 轮询负责(跨 tab 常跑红线),长期码只在
                      本段激活时挂载轮询(PairLongSegment 卸载即停),节奏各自 1.5s 原样;
                      网页配对的数据由 overlay 层 3s 常驻轮询(第三分段=网页申请的
                      审批入口,2026-12-03 从安全页迁入;角标=待同意申请数)。 */}
                  <div style={{ display: 'flex', background: 'var(--dsw-alias-bg-layer-1,rgba(255,255,255,0.05))', borderRadius: 9, padding: 3, gap: 3 }}>
                    {[
                      ['temp', t('pairSegTemp'), 0],
                      ['long', t('pairSegLong'), 0],
                      ['web', t('pairSegWeb'), wpPending.length],
                    ].map(([id, label, n]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPairSeg(id)}
                        style={{
                          flex: 1, border: 'none',
                          /* 选中态圆角 = 容器 radius 9 − padding 3 = 6px(styles.js .dshBrowserCtlTab 同口径) */
                          borderRadius: 6, padding: '6px 0', fontSize: 12, minHeight: 36,
                          fontWeight: pairSeg === id ? 600 : 500, cursor: 'pointer',
                          background: pairSeg === id ? 'var(--dsw-alias-bg-layer-3,#333947)' : 'transparent',
                          color: pairSeg === id ? 'var(--dsw-alias-label-primary,inherit)' : 'var(--dsw-alias-label-tertiary,#8b8f98)',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                        }}
                      >
                        {label}
                        {n > 0 && (
                          <span style={{
                            minWidth: 14, height: 14, padding: '0 4px', borderRadius: 7,
                            background: 'var(--dsw-alias-state-warning-primary,#e0a33e)',
                            color: '#1b1d22', fontSize: 10, fontWeight: 700, lineHeight: '14px',
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          }}>{n}</span>
                        )}
                      </button>
                    ))}
                  </div>
                  {/* A1 官方渠道提示(2026-12-10,防同名仿冒):三个分段共用一行,
                      指向官网下载页;纯 client 半,改完 node build.mjs 后刷新生效 */}
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center', gap: 4, flexWrap: 'wrap', margin: '8px 0 0', fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
                    <span style={{ textAlign: 'center' }}>{t('officialAppNotice')}</span>
                    <button
                      type="button"
                      onClick={() => window.open(ABOUT_LINKS.website + '#download', '_blank', 'noopener')}
                      style={{
                        border: 'none', background: 'transparent', padding: 0, cursor: 'pointer',
                        fontSize: 11, lineHeight: '16px', whiteSpace: 'nowrap', flex: 'none',
                        color: 'var(--dsw-alias-accent-primary,var(--dshb-accent))', textDecoration: 'underline',
                      }}
                    >{t('officialAppDownload')}</button>
                  </div>
                  {pairSeg !== 'web' && guideVisible ? (
                    /* A2:零配对设备先给三步引导(含官方下载码),点按钮或配对成功后出码 */
                    <div style={{ paddingTop: 12 }}>
                      <FirstRunGuide t={t} onSkip={() => setGuideHidden(true)} />
                    </div>
                  ) : pairSeg === 'temp' ? (
                    data && data.svg && qrLive ? (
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
                        ) : ctl && !qrLive ? (
                          // 实时状态说闸机不在/隧道断:如实说原因,不再「加载中…」装没事
                          ctl.tunnelPending ? (
                            <span className="dshBrowserCtlQrLoading">
                              <span className="dshBrowserCtlSpinner" aria-hidden="true" />
                              {t('statusTunnelStartingNow')}
                            </span>
                          ) : (
                            <span style={{
                              color: 'var(--dsw-alias-state-error-primary,#e5655c)', fontSize: 11,
                              padding: '0 12px', textAlign: 'left', whiteSpace: 'pre-wrap',
                              overflowY: 'auto', maxHeight: 120, lineHeight: 1.5, display: 'block',
                            }}>
                              {ctl.tunnelError || t('qrGateDown')}
                            </span>
                          )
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
                  ) : pairSeg === 'long' ? (
                    <PairLongSegment t={t} reloadToken={reloadToken} />
                  ) : (
                    /* 第三分段「网页配对」：审批入口（总开关 + 待同意申请 + 已授权账号）。
                       数据/动作在 overlay（wpData/webpairAct），这里只呈现。 */
                    <div style={{ paddingTop: 12 }}>
                      <WebpairBody
                        t={t}
                        data={wpData}
                        busy={wpBusy}
                        err={wpErr}
                        disabled={gating}
                        onAct={webpairAct}
                      />
                    </div>
                  )}
                  {pairSeg === 'temp' && data && qrLive && !guideVisible && !(cfgMode === 'official' && !acctMe) && (
                    <div className="dshBrowserCtlUrlRow">
                      <div className="dshBrowserCtlUrl" title={data.url}>{data.url}</div>
                      <Button variant="ghost" size="sm" onClick={() => {
                        copyText(data.url).then(ok => { if (ok) setCopied(true) })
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
                  {showStart && !avLikely && (
                    <Button variant="primary" size="sm" disabled={gating} onClick={startChain}>
                      {busy === 'start'
                        ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('starting')}</>)
                        : t('startCtl')}
                    </Button>
                  )}
                  {/* 重建隧道(2026-12-02):「闸机在跑、隧道没通」是 start 半途被打断后
                      最常见也最难自救的状态——横幅显示就绪/建立中、开始按钮已隐藏,
                      错误文案却让人「点一次开始控制」。把它做成一个可点的动作。
                      2026-12-03 收敛:杀软拦截疑似时只给「修复杀软拦截」(它内部会
                      接着就地修复/重建),不再并排三个主按钮让人不知道点哪个。 */}
                  {/* C1(防呆排查 2026-12-18):建立中但无人自愈(tunnelPending=false,
                      看门狗也缺席)时,错误文案让用户「点开始控制」而两个按钮都被藏起——
                      现在该状态露出「重建隧道」;杀软疑似(avLikely)时保留重建作
                      「修完仍失败」的退路,降为次要变体避免双主按钮打架。 */}
                  {showRebuild && (!ctlBuilding || !ctl.tunnelPending) && (
                    <Button variant={avLikely ? 'secondary' : 'primary'} size="sm" disabled={gating} onClick={rebuildChain}>
                      {busy === 'rebuild'
                        ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('tunnelRebuilding')}</>)
                        : t('tunnelRebuild')}
                    </Button>
                  )}
                  {avLikely && !ctlBuilding && (
                    <Button variant="primary" size="sm" disabled={gating} onClick={fixAvThenRebuild}>
                      {busy === 'avfix'
                        ? (<><span className="dshBrowserCtlSpinner" aria-hidden="true" /> {t('avFixing')}</>)
                        : t('avFix')}
                    </Button>
                  )}
                  {/* P1-7(2026-12-20 审计):启动失败后只要平台支持提权就给出按钮,
                      不再要求错误文案必须像杀软拦截;已有「修复杀软拦截」主按钮时
                      不并列重复(修复脚本内部已含管理员权限)。降为 secondary,
                      保证失败现场仍只有「重建隧道」一个 primary。 */}
                  {elevNeed === 'start' && canElevate && !(avLikely && canFixAv) && (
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
                    <Button
                      variant={(startErr || (ctl && !ctlReady) || avLikely) ? 'secondary' : 'primary'}
                      size="sm"
                      disabled={gating}
                      onClick={openPanelChain}
                    >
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
                  {/* 失败补救说明(2026-12-03 从底部独立区块并入动作条,治「按钮太多不知道点啥」):
                      只保留一行情境提示——按钮已经收敛成「同一时刻最多一个主行动」。
                      flexBasis:100% 让它独占一行,不跟按钮挤。 */}
                  {/* 提示只在对应按钮真实存在时出现(审计 P1-7):
                      - avLikely 且 canFixAv 才有「修复杀软拦截」主按钮;
                      - elevNeed==='start' 且 canElevate 才有提权按钮;
                      - 没有提权入口时不显示「点下面按钮」的空指引。 */}
                  {((avLikely && canFixAv)
                    || elevNeed === 'stop'
                    || (elevNeed === 'start' && canElevate && !(avLikely && canFixAv))) && (
                    <span style={{
                      flexBasis: '100%', fontSize: 11, lineHeight: 1.5, textAlign: 'center',
                      color: 'var(--dsw-alias-state-error-primary,#e5655c)',
                    }}>
                      {(avLikely && canFixAv)
                        ? t('avFixHint')
                        : (elevNeed === 'stop' ? t('elevateStopHint') : t('elevateHint'))}
                    </span>
                  )}
                  {actionErr && (
                    <span className="dshBrowserCtlActionErr" role="alert" title={actionErr}>
                      {t('startFailed')} {actionErr}
                    </span>
                  )}
                </div>
              </div>

              <IosGuideCard t={t} />
            </>
          )}
          {tab === 'devices' && (
            // B2 单卡分区版:在线/历史/已封禁 IP(+添加)/已配对手机 全并入 DevicesSection
            <DevicesSection t={t} reloadToken={deviceToken} onRefresh={() => setDeviceToken(x => x + 1)} disabled={gating} />
          )}
          {tab === 'security' && (
            <>
              <TotpCard t={t} reloadToken={reloadToken} onRefresh={() => setReloadToken(x => x + 1)} disabled={gating} />
              <SessionDaysCard t={t} disabled={gating} />
              <ComputerNameCard t={t} disabled={gating} />
              <SigEnforceCard t={t} reloadToken={reloadToken} />
              {/* 网页一键配对已整体迁到连接页第三分段（2026-12-03 用户反馈：审批是
                  连接动作，不该藏在安全页）——申请卡随「连接 → 网页配对」走 */}
            </>
          )}
          {tab === 'push' && (
            <PushCard t={t} reloadToken={reloadToken} />
          )}
          {tab === 'log' && (
            <>
              <HealthCheckCard t={t} onOpenConnect={() => setTab('connect')} />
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
          通用配置=ConfigPanel / 关于与更新=AboutPanel+UpdateApplyButton / 协议与隐私=外链官网文档页
          (LEGAL_LINKS,2026-12-16 三端统一,不再内嵌全文)。ConfigPanel/AboutPanel 属 B3 写域,
          本批次不内联其内容,先以分区行入口打开既有弹层(嵌套 BaseModal 自动入 MODAL_STACK,Esc 关最上层)。 */}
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
            {[
              { key: 'terms', title: t('legalTerms'), href: LEGAL_LINKS.terms },
              { key: 'privacy', title: t('legalPrivacy'), href: LEGAL_LINKS.privacy },
            ].map(doc => (
              <a
                key={doc.key}
                href={doc.href}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', boxSizing: 'border-box', padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.05))', color: 'inherit', textDecoration: 'none', fontSize: 13, fontWeight: 500, textAlign: 'left' }}
              >
                <span style={{ flex: 1 }}>{doc.title}</span>
                <span aria-hidden="true" style={{ color: 'var(--dsw-alias-label-tertiary,#8b8f98)', display: 'inline-flex' }}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M4.5 2.5 8 6l-3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </a>
            ))}
          </div>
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
          overlayClassName="dshBrowserCtlUpdPrompt"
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
              <div className="dshBrowserCtlLoginPromptActions dshBrowserCtlUpdActions">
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
                {pluginUpdUrl && (
                  <Tooltip label={t('updateDownloadTip')}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setUpdPromptClosed(String(updateInfo.latest))
                        window.open(pluginUpdUrl, '_blank')
                      }}
                    >
                      {t('updateDownload')}
                    </Button>
                  </Tooltip>
                )}
              </div>
            </div>
        </BaseModal>
      )}
      {/* 应用内弹窗公告(2026-12-21 批次二):normal 可关;ack/block 无关闭入口(遮罩/X/Esc 全部无效),
          只能点「我已读」——确认走 host 代理 /server/messages/ack,失败留在弹窗里可重试 */}
      {apMsg && (
        <BaseModal
          t={t}
          title={apMsg.title || t('apTitle')}
          onClose={apMsg.popup === 'normal' ? () => apDismiss(apMsg) : () => {}}
          overlayClassName={apMsg.popup === 'normal' ? 'dshBrowserCtlApPop' : 'dshBrowserCtlApPop dshBrowserCtlNoClose'}
          z={MODAL_Z_PROMPT}
        >
          <div className="dshBrowserCtlLoginPromptBody">
            <p className="dshBrowserCtlLoginPromptText dshBrowserCtlApBody">{apMsg.body || ''}</p>
            {(Array.isArray(apMsg.links) && apMsg.links.length > 0) && (
              <div className="dshBrowserCtlApLinks">
                {apMsg.links.map((l, i) => (
                  <Button key={i} variant="secondary" size="sm" onClick={() => { try { window.open(l.url, '_blank') } catch (_) {} }}>
                    {(l && l.label) || t('apViewLink')}
                  </Button>
                ))}
              </div>
            )}
            {apAckErr && <p className="dshBrowserCtlApErr">{apAckErr}</p>}
            <div className="dshBrowserCtlLoginPromptActions dshBrowserCtlUpdActions">
              {apMsg.popup === 'normal' && (
                <Button variant="secondary" size="sm" onClick={() => apDismiss(apMsg)}>{t('apLater')}</Button>
              )}
              <Button variant="primary" size="sm" disabled={apAcking} onClick={apAck}>{t('apAck')}</Button>
            </div>
          </div>
        </BaseModal>
      )}
      {/* 插件强更新窗(2026-12-21 批次二):低于 min_supported_version_code 时打开面板强弹。
          不可关闭(遮罩/X/Esc 全部无效);本地目录形态给一键自更新,包安装形态给安装命令;
          测试副本不弹(与「忽略此版本」更新弹窗同一守卫口径)。 */}
      {pluginForceUpd && updateInfo && (
        <BaseModal
          t={t}
          title={t('forceUpdTitle')}
          onClose={() => {}}
          overlayClassName="dshBrowserCtlForceUpd"
          z={MODAL_Z_PROMPT}
        >
          <div className="dshBrowserCtlLoginPromptBody">
            <p className="dshBrowserCtlLoginPromptText">
              {t('forceUpdDesc').replace('{cur}', String(updateInfo.current || VERSION)).replace('{min}', String(updateInfo.minSupportedCode))}
            </p>
            {pluginUpdNotes.length > 0 && (
              <ul className="dshBrowserCtlUpdNotes">
                {pluginUpdNotes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            )}
            {updateInfo.install && updateInfo.install.form !== 'local' && (
              <p className="dshBrowserCtlApCmd">{t('forceUpdCopy')}：<code>{PLUGIN_ADD_CMD}{updateInfo.profile ? ' --profile ' + updateInfo.profile : ''}</code></p>
            )}
            {hotReloading && <p className="dshBrowserCtlLoginPromptText">{t('hotReloadDoing')}</p>}
            {hotReloadMsg && <p className="dshBrowserCtlApErr">{hotReloadMsg}</p>}
            <div className="dshBrowserCtlLoginPromptActions dshBrowserCtlUpdActions">
              {updateInfo.install && updateInfo.install.form === 'local' && (
                <UpdateApplyButton t={t} latest={String(updateInfo.latest)} variant="primary" onApplied={() => { hotReloadNow() }} />
              )}
              {pluginUpdUrl && (
                <Button variant="secondary" size="sm" onClick={() => { try { window.open(pluginUpdUrl, '_blank') } catch (_) {} }}>
                  {t('updateDownload')}
                </Button>
              )}
            </div>
          </div>
        </BaseModal>
      )}
    </div>
  )
}
