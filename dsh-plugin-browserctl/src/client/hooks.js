// ---------- 共享 hooks + 平台名格式化 ----------
// useToast(2.2s 行内反馈)/useQr(配对码+隧道自愈轮询)/useCountdown(秒倒数),
// fmtPlatform(UA→平台名,纯函数)。分层:const → hooks(只向下引用)。
// i18n(2026-12-04):useQr 的错误串、fmtPlatform 的兜底名需要 t(),由调用方传参
// (fmt.js pushKindLabel 同款模式,hooks 层不 import locale)。
import { useState, useEffect, useRef } from 'react'
import { API_P } from './const.js'
import { startPoll } from './poll.js'

// ---------- 行内反馈统一(B1:5 套手写收敛为一个 toast hook) ----------
// 默认 2.2s 自动消失(kb/10 #2 口径),可传时长(copied 类 1.6s、App 配对卡 2.4s);
// 值可以是字符串或 {text, ok} 对象,null = 不显示。各卡就地替换原 useState+定时
// useEffect,渲染位不动。主面板 BrowserCtlOverlay 的 copied 保持原样(hook 索引 3 是
// smoke.cjs 的 tab 定位点,不可动,见测试注释)。
export function useToast(ms) {
  const [toast, setToast] = useState(null)
  const ttl = ms || 2200
  useEffect(() => {
    if (toast === null || toast === false || toast === '') return
    const id = setTimeout(() => setToast(null), ttl)
    return () => clearTimeout(id)
  }, [toast, ttl])
  return [toast, setToast]
}

// 临时码和长期码分别监听各自的 grant。旧码用尽只触发一次换码，
// 新码请求未返回期间不再轮询旧码。
export function watchGrant(grant, onStatus) {
  return startPoll(1500, async signal => {
    const r = await fetch(API_P + '/browserctl/api/pair-status?g=' + encodeURIComponent(grant), { cache: 'no-store', signal })
    const j = await r.json()
    if (signal.aborted || !j?.ok) return
    const remaining = j.exists ? (j.remaining | 0) : 0
    onStatus(remaining, j.uses)
    return remaining > 0
  }).stop
}

export function useQr(open, reloadToken, uses, t) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [expiresAt, setExpiresAt] = useState(0) // >0 表示一次性配对,按秒倒数
  const [status, setStatus] = useState(null)    // { uses, remaining } 配对码剩余次数
  const [retrying, setRetrying] = useState(false) // 隧道自愈中,正在自动重试(不需要用户再点一次)
  const [refreshTick, setRefreshTick] = useState(0)
  const usesRef = useRef(uses)
  usesRef.current = uses || 1
  // 生成配对码(闸机不可达时回退长期链接)
  // ★ 自动重试(2026-11-07):闸机在「frpc 正在启动 / 看门狗重拉 / claim 换端口」的头几秒里
  //   会回 503 + tunnel.pending=true。旧代码只请求一次,失败就把红字钉死在二维码位置,
  //   必须再点一次「开始控制」才能恢复 —— 这就是用户说的"还要再点一次"。
  //   现在遇到隧道类瞬时失败会自动轮询(1.5s × 30 ≈ 45s),隧道一就绪立刻出二维码;
  //   只有真正的硬失败(闸机没启动 / 路由没加载)才立刻放弃,把「开始控制」留给用户。
  useEffect(() => {
    if (!open) return
    let alive = true
    let timer = null
    let stopWatching = null
    const req = new AbortController()
    let tries = 0
    const MAX_TRIES = 30
    setError(null)
    setRetrying(false)
    // 返回 { ok, retryable, error }:retryable = 隧道还没就绪但在自愈中,值得再等一会儿
    async function load() {
      try {
        const r = await fetch(API_P + '/browserctl/api/pair?uses=' + usesRef.current, { method: 'POST', cache: 'no-store', signal: req.signal })
        const tx = await r.text()
        let j
        try { j = JSON.parse(tx) } catch { return { ok: false, retryable: false, error: t('pairRouteGone').replace('{code}', r.status) } }
        if (!alive) return { ok: false, retryable: false }
        if (j.error) {
          // 带 tunnel 字段 = 被隧道门禁拦下:只有 pending(闸机正在自愈/启动中)才值得
          // 自动重试;pending=false 是「闸机已死/从未启动」,没有任何东西会把它救活,
          // 重试 45s 只会让人对着转圈干等,必须立刻交回「开始控制」按钮(2026-11-29)。
          return { ok: false, retryable: !!(j.tunnel && j.tunnel.ok === false && j.tunnel.pending !== false), error: j.error }
        }
        setError(null)
        setData(j)
        setStatus({ uses: j.uses || 1, remaining: j.remaining || 1 })
        setExpiresAt(Date.now() + (j.ttl || 60) * 1000)
        // 只监听本轮申请到的码。重开面板时不能拿保留在 state 里的旧码触发第二次申请。
        if (j.grant) stopWatching = watchGrant(j.grant, (remaining, total) => {
          const n = total || j.uses || 1
          setStatus(prev => prev?.uses === n && prev.remaining === remaining ? prev : { uses: n, remaining })
          if (remaining <= 0) setRefreshTick(x => x + 1)
        })
        return { ok: true }
      } catch (e1) {
        if (!alive) return { ok: false, retryable: false }
        // 配对码端点不可用(老闸机/请求被拒)→ 回退长期链接
        try {
          const r2 = await fetch(API_P + '/browserctl/api/qr', { cache: 'no-store', signal: req.signal })
          const tx2 = await r2.text()
          let j2
          try { j2 = JSON.parse(tx2) } catch { return { ok: false, retryable: false, error: t('pairRouteGone').replace('{code}', r2.status) } }
          if (!alive) return { ok: false, retryable: false }
          if (j2.error) {
            return { ok: false, retryable: !!(j2.tunnel && j2.tunnel.ok === false && j2.tunnel.pending !== false), error: j2.error }
          }
          setError(null)
          setData(j2)
          setExpiresAt(0)
          return { ok: true }
        } catch (e2) {
          if (!alive) return { ok: false, retryable: false }
          return { ok: false, retryable: false, error: String((e2 && e2.message) || e2) }
        }
      }
    }
    async function loop() {
      const res = await load()
      if (!alive) return
      if (res.ok) { setRetrying(false); return }
      // 清掉旧二维码,让"开始控制"按钮出现,避免停止后只剩"停止控制"卡死
      setData(null)
      setError(res.error || null)
      // lease_lost 重建(stop→claim 新端口→start)最长约 2 分钟,普通瞬时自愈 45s 够;
      // 错误文案命中「服务端已回收/密钥失效」时放宽到 150s,避免重建还在跑就把
      // 「开始控制」按钮甩给用户(2026-12-19)。
      const longHeal = !!(res.error && /服务端已回收|密钥失效/.test(res.error))
      if (!res.retryable || tries >= (longHeal ? 100 : MAX_TRIES)) {
        if (res.retryable) {
          // 自愈超时文案走 locale 键(2026-12-04 en 漏翻收口;原为写死中文)
          setError((res.error || '') + '\n' + t('pairHealTimeout'))
        }
        setRetrying(false)
        return
      }
      tries += 1
      setRetrying(true)
      timer = setTimeout(loop, 1500)
    }
    loop()
    return () => { alive = false; req.abort(); stopWatching?.(); clearTimeout(timer) }
  }, [open, reloadToken, refreshTick, uses])
  return { data, error, expiresAt, status, retrying, refresh: () => setRefreshTick(x => x + 1) }
}

export function useCountdown(expiresAt) {
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!expiresAt) { setLeft(0); return }
    const tick = () => setLeft(Math.max(0, Math.round((expiresAt - Date.now()) / 1000)))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [expiresAt])
  return left
}

// ---------- 隧道实时状态轮询(横幅与「开始/停止控制」按钮的唯一判据) ----------
// 旧实现用 useQr 的 data.forwarder 判断是否「正在控制」,但 /api/pair、/api/qr 的
// 响应从来没有 forwarder 字段(死分支),data 又只在开面板/换码时刷新一次——
// 闸机死掉/换端口后横幅仍显示「隧道就绪」、按钮停在「停止控制」,二维码区域却报
// 「先点开始控制」,两处判定互相矛盾(2026-11-29 用户反馈)。
// 现在统一以 /api/status 的实时探测为准(host 半 portOpen 实连闸机端口),面板打开
// 期间每 5s 轮询;开面板/刷新令牌变化时立即拉一拍,启停链路结束后即刻纠正。
export function useCtlStatus(open, reloadToken) {
  const [ctl, setCtl] = useState(null)
  useEffect(() => {
    if (!open) return
    return startPoll(5000, async signal => {
      try {
        const r = await fetch(API_P + '/browserctl/api/status', { cache: 'no-store', signal })
        const j = await r.json().catch(() => ({}))
        if (!signal.aborted) {
          const next = {
            forwarder: !!j.forwarder,
            tunnelOk: !(j.tunnel && j.tunnel.ok === false),
            tunnelPending: !!(j.tunnel && j.tunnel.pending),
            tunnelError: (j.tunnel && j.tunnel.error) || '',
            // 重启门(kb/34.7):host 半自 1.1.21 起上报自己的内存版本
            hostVersion: String((j.host && j.host.version) || ''),
            // 2026-12-20:进程身份(识破「关窗口到托盘」的假重启)与能力/热重载结果
            hostPid: Number(j.host && j.host.pid) || 0,
            hostStartedAt: Number(j.host && j.host.startedAt) || 0,
            hostFeatures: (j.host && j.host.features) || null,
            hotReload: (j.host && j.host.hotReload) || null,
          }
          // 值没变就不换引用,避免每 5s 一次无意义重渲染
          setCtl(prev => (prev && prev.forwarder === next.forwarder && prev.tunnelOk === next.tunnelOk
            && prev.tunnelPending === next.tunnelPending && prev.tunnelError === next.tunnelError
            && prev.hostVersion === next.hostVersion
            && prev.hostPid === next.hostPid && prev.hostStartedAt === next.hostStartedAt
            && JSON.stringify(prev.hostFeatures) === JSON.stringify(next.hostFeatures)
            && JSON.stringify(prev.hotReload) === JSON.stringify(next.hotReload)) ? prev : next)
        }
      } catch {
        // /api/status 本身不可达 = DSH 宿主接口忙/重启中:保留上一拍,下一轮再纠正
      }
    }).stop
  }, [open, reloadToken])
  return ctl
}

export function fmtPlatform(ua, t) {
  const u = (ua || '').toLowerCase()
  if (!u) return 'unknown'
  if (/iphone|ipad|ios/.test(u)) return 'iOS'
  if (/android/.test(u)) return 'Android'
  if (/windows|win64|win32/.test(u)) return 'Windows'
  if (/macintosh|mac os/.test(u)) return 'macOS'
  if (/linux/.test(u)) return 'Linux'
  // 兜底两档是展示文案(en 漏翻收口,2026-12-04):跟随 pushKindLabel(t, kind) 模式由调用方传 t
  if (/curl|wget|python|httpclient|okhttp/.test(u)) return t('platScript')
  return t('platBrowser')
}
