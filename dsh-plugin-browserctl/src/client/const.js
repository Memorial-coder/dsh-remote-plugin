// ---------- 插件身份与全局常量 ----------
// client 侧依赖分层最底层:唯一允许顶层求值副作用的地方(API_P 的页面路径
// 探测等),其它模块按依赖方向向下引用。纯搬移自 client.jsx,零逻辑改动。

export const NS = 'browserctl'
// 测试副本标记:更新「自动弹窗」与「一键自更新」对测试版禁用(工作区被覆盖就丢开发态),
// 但版本检查/「关于」按钮红点保留——测试副本同样能看到「有新版」提示,手动检查不受影响
export const IS_TEST = /-test$/.test(NS)
// 面板开关同步事件(按 NS 命名空间,双装互不串台):DSH 0.3 槽位系统强制「一个 store
// handle 只能挂一个 scope」(按钮=root / 面板=session),按钮与面板各持独立 store,
// 开关状态经此事件单向同步(监听方只应用、不再转发,无回环)。
export const PANEL_EVT = 'bc:panel:' + NS
// 样式节点 id 按 NS 派生:双装时两份插件各用各的 <style>,不再互相覆盖
export const STYLE_ID = NS + '/styles'
// 插件版本号(「关于」面板展示)。单一来源 = package.json 的 version:
// build.mjs 用 esbuild --define:__DSHREMOTE_VERSION__ 注入,浏览器端只认这个注入值
// (不能 import fs/package.json,浏览器 bundle 里没有 Node 能力);源码未构建时显示 dev。
export const VERSION = typeof __DSHREMOTE_VERSION__ === 'string' ? __DSHREMOTE_VERSION__ : 'dev'
// 「关于」面板外部链接,集中一处管理,日后发布一次改齐
export const ABOUT_LINKS = {
  website: 'https://remote.ymzcc.com/dsh-remote/',
  github: 'https://github.com/Memorial-coder/dsh-remote-plugin',
  app: 'https://github.com/Memorial-coder/dsh-remote-plugin/releases/latest',
  qq: 'https://qm.qq.com/q/K6RXqOKLAu',
}
// 用户协议/隐私政策(2026-12-16):三端唯一内容源=官网文档页,插件/App 只放链接不放全文。
// 以后改协议只改 dsh-remote-server/web-src/docs/,三端入口自动一致,不再多处同步。
export const LEGAL_LINKS = {
  terms: 'https://remote.ymzcc.com/dsh-remote/docs/terms.html',
  privacy: 'https://remote.ymzcc.com/dsh-remote/docs/privacy.html',
}
// 包安装形态(npm/github)用户的更新命令;版本源已定 GitHub Release,更新引导统一指 github: 通道
export const PLUGIN_ADD_CMD = 'dsh plugin add github:Memorial-coder/dsh-remote-plugin'
// 手机端 2FA 需要验证器 App 生成 TOTP 动态码;2FA 卡片提示指向的官方下载页(微软官网)
export const MS_AUTHENTICATOR_URL = 'https://www.microsoft.com/zh-cn/security/authenticator/mobile-app'
// 新版本提醒的「忽略此版本」状态:按版本号记 localStorage,发布新版本后再提醒
export function lsGet(k) { try { return window.localStorage.getItem(k) || '' } catch (e) { return '' } }
export function lsSet(k, v) { try { window.localStorage.setItem(k, v) } catch (e) {} }

// 版本号 x.y.z → 折算码 x*10000+y*100+z（与服务端 app/plugin-config 契约一致）。
// 'dev'/不可解析返回 0——调用方必须把 0 当「未知，不参与强更判定」处理，
// 否则 dev 版会被误判成远古版本而恒弹强更窗（2026-12-21 批次二）。
export function versionCodeOf(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(String(v || '').trim())
  if (!m) return 0
  return (Number(m[1]) * 10000) + (Number(m[2]) * 100) + Number(m[3])
}

// 底部「求 star」条被关掉后记住(键带 NS:双装时正式版/测试版各记各的)。
// 关掉 = 永久不再出现;想让它回来,清掉 localStorage 里这个键即可。
export const STAR_ASK_KEY = 'dsh_star_ask_closed_' + NS

// ---------- 顶栏「通知中心」本地水位(未登录已读判断) ----------
// 键带 NS:双装(正式版+测试版)两份面板各记各的水位,互不干扰。
// 值 = 最后一次打开通知列表时见过的最大 createdAt(毫秒);新于水位即视为未读。
export const MSG_SEEN_KEY = 'dsh_msg_seen_' + NS
export function msgSeenTs() { const v = parseInt(lsGet(MSG_SEEN_KEY), 10); return Number.isFinite(v) ? v : 0 }
export function msgIsSeen(msg) { return (Number(msg && msg.createdAt) || 0) <= msgSeenTs() }
// 未登录访客的逐条已读（2026-12-24）：不再靠水位「打开即全读」。
// 只记消息 id，最多 500 条，避免 localStorage 无限增长；登录态以服务端 read 为准。
export const MSG_LOCAL_READ_KEY = 'dsh_msg_local_read_' + NS
export function msgLocalReadIds() {
  try {
    const a = JSON.parse(lsGet(MSG_LOCAL_READ_KEY) || '[]')
    return new Set(Array.isArray(a) ? a.filter(x => typeof x === 'string' && x) : [])
  } catch (e) { return new Set() }
}
export function msgSaveLocalReadIds(set) {
  try { lsSet(MSG_LOCAL_READ_KEY, JSON.stringify(Array.from(set).slice(-500))) } catch (e) {}
}
// ---------- C7 推送深链：点手机通知直达对应会话（2026-11-20） ----------
// 链路：智能体 /notify?...&link=dshsession:<id> → 闸机通知行 → App push-poll →
// 点通知 → WebConsoleActivity 打开面板页并追加 #dshremote-open=<link>。
// 本函数在插件 apply 里调用：读 location.hash 里的 dshremote-open 参数，
// 通过官方 UI 导航服务（ctx.uiWorkspace.openSession）切换到对应会话，然后清掉
// hash（防刷新重复触发）。
//
// 安全边界：
//  - 只认 #hash（不进服务器日志、不吃 query）；值域只放会话 id 字符（宽松：
//    DSH 会话 id 是 UUID/短 id 形态，这里只放字母数字-_，≤120）；
//  - openSession 找不到会话时官方层静默/抛错，均吞掉，绝不影响面板正常启动；
//  - 不接受任意 URL/JS——插件只是把 id 交给宿主自己的导航 API，没有 eval 通道。
export const DEEPLINK_HASH_KEY = 'dshremote-open'
export const DEEPLINK_SID_RE = /^[A-Za-z0-9_-]{1,120}$/

export function consumeOpenSessionHash(openSession) {
  try {
    const h = String((typeof location !== 'undefined' && location.hash) || '')
    if (!h || h.length < DEEPLINK_HASH_KEY.length + 2) return
    const m = new RegExp('[#&]' + DEEPLINK_HASH_KEY + '=([^&]+)').exec(h)
    if (!m) return
    const raw = decodeURIComponent(m[1] || '')
    // 支持两种形态：dshsession:<sessionId> / 裸 sessionId
    const sid = raw.startsWith('dshsession:') ? raw.slice(11) : raw
    try { history.replaceState(null, '', location.pathname + location.search) } catch (e) {}
    if (!sid || !DEEPLINK_SID_RE.test(sid)) return
    // 会话列表可能尚未就绪（面板刚启动）：延迟到下一拍再试；失败静默
    const tryOpen = (delay) => setTimeout(() => {
      try { openSession(sid) } catch (e) { /* 会话不存在/已归档：忽略 */ }
    }, delay)
    tryOpen(0)
    tryOpen(1500)
  } catch (e) { /* 深链是尽力而为功能，任何异常都不许影响面板 */ }
}

// ---------- API 路径前缀(远程访问适配) ----------
// 面板不只跑在本机(127.0.0.1:<dsh端口>),还会被手机/外网浏览器经隧道访问,页面带路径前缀:
//   /p/<port>/...            → nginx 多用户块(按端口查 registry 验签后转发闸机)
//   /dsh-remote/p/<uid>/...  → 官网服务端 uid 稳定代理(按 uid 解析当前端口转发)
// 本插件所有 fetch 都是绝对路径('/browserctl/api/*'、'/browserctl-gate/*'),不加前缀会
// 落到域名根路径的静态反代 location(proxy_pass 指向生成时的固定端口)→ 端口一变就 502,
// 表现为「桌面正常、扫码进远控端后面板全部接口 502」。所以请求统一带上页面自身的前缀。
//
// 2026-12-20 统一识别(P2-10):前缀只在这里算一次,`apiPrefix()` 与
// client/path-prefix.js 的 `panelPrefix()` 共用 `panelPathPrefix()`,不再各自维护正则
// (此前 apiPrefix 限死官方端口池且区分大小写,panelPrefix 认任意数字且带 i,两套会分叉)。
// 规则:`/p/<digits>` 或 `/dsh-remote/p/<uid>`,后面必须紧跟 `/` 或字符串结束;
// 大小写不敏感匹配,但返回值保留路径里的实际大小写(按实际路径处理),避免远控页
// 请求到大小写不一致的地址。
export function panelPathPrefix(pathname) {
  try {
    const p = String(pathname == null
      ? ((typeof location !== 'undefined' && location.pathname) || '')
      : pathname)
    const m = /^\/(?:p\/[0-9]+|dsh-remote\/p\/[a-z0-9]{8,32})(?=\/|$)/i.exec(p)
    if (!m) return ''
    return m[0].charAt(m[0].length - 1) === '/' ? m[0] : m[0] + '/'
  } catch {
    return ''
  }
}

export function apiPrefix() {
  const p = panelPathPrefix()
  return p ? p.slice(0, -1) : '' // 无尾斜杠形态,供 API_P + '/browserctl/api/*' 拼接
}
export const API_P = apiPrefix()

// ---------- 前后端版本错配判定(重启门,2026-12-19,kb/34.7) ----------
// 自更新把磁盘换成新版 client,但 host 半仍在内存里跑旧版(要 DSH 重启才换):
// 新 client 调新路由 → 旧 host 一律 404「unknown route」,数据形状对不上直接崩
// 面板(1.1.20 发版日实测)。对策=版本握手:host 半 1.1.21 起 /api/status 带
// host.version,client 侧据 hostVersionMismatch 把整面板降级为「重启生效」门,
// 不挂任何业务卡,杜绝错配期的崩溃与 unknown route。
export function cmpVer3(a, b) {
  const pa = String(a).split('.')
  const pb = String(b).split('.')
  for (let i = 0; i < 3; i++) {
    const x = parseInt(pa[i], 10) || 0
    const y = parseInt(pb[i], 10) || 0
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}
// host 半从本版本起在 /api/status 上报 host.version;更旧的 host 响应里没这个字段。
// (1.1.21 号段被并发的灰度批次占用,本字段随 1.1.22 上线)
export const HOST_VERSION_FIELD_SINCE = '1.1.22'
// 「立即热重载」路由从 1.1.26 起才在 host 半注册;低于它的 host 必然 404,
// 界面不能把「重启门」里唯一的活路押在这个按钮上。
export const HOT_RELOAD_SINCE = '1.1.26'
export function hostVersionMismatch(clientVersion, hostVersion) {
  const c = String(clientVersion || '')
  if (!c || c === 'dev') return false // dev 构建/未知版本不判门
  const h = String(hostVersion || '')
  // 旧 host 不报版本(≤1.1.20):client 只要达到字段引入版(自带重启门)= 必然「盘新内存旧」
  if (!h) return cmpVer3(c, HOST_VERSION_FIELD_SINCE) >= 0
  return c !== h
}
