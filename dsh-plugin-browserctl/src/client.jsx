// ============================================================================
// DSH 浏览器控制插件 · client 组合根
// B1.5 纯搬移拆分(2026-11-26)后的入口:imports 聚合 + 侧栏启动器 BrowserCtlButton
// + inject/apply + __demoPanel 导出。
// 依赖分层(只能向下):const/fmt → legal/styles/icons → ui/hooks/actions →
//   cards → overlay → 本文件。smoke.cjs 的 hook #3=tab useState 定位不受影响
// (Overlay 函数体逐字搬移,零逻辑改动)。
// ============================================================================
import { useEffect } from 'react'
import { defineStore } from '@deepseek-ai/dsh-client-store'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { NS, API_P, PANEL_EVT, consumeOpenSessionHash } from './client/const.js'
import { installStyles } from './client/install-styles.js'
import { CtlIcon } from './client/icons.jsx'
import { Button } from './client/ui.jsx'
import { BrowserCtlOverlay } from './client/overlay.jsx'
import { installSwipeSidebars } from './client/swipe-sidebars.js'
import { LocalPreviewTab } from './client/local-preview-tab.jsx'
import { installPathPrefixAdapter } from './client/path-prefix.js'
// 面板文案统一走 locale/{zh,en}.json 的 panel 段（不再内联在本文件）：
// 这两份 JSON 由 esbuild 构建期内联进 lib/client.js，运行时无额外请求。
import LOCALE_ZH from '../locale/zh.json'
import LOCALE_EN from '../locale/en.json'


function BrowserCtlButton({ wide, useStore, actions, t }) {
  const open = useStore(state => state.open)
  // DSH 0.3「one handle, one scope」:按钮(root scope)与面板(session scope)各持独立
  // store,面板关闭时经 PANEL_EVT 回播到这里收起高亮(打开命令在 onClick 里发出)。
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onPanel = (e) => { if (e && e.detail && e.detail.open === false) actions.close() }
    window.addEventListener(PANEL_EVT, onPanel)
    return () => window.removeEventListener(PANEL_EVT, onPanel)
  }, [actions])
  return (
    <Tooltip label={t('tab')} delayMs={500} disabled={wide}>
      <Button
        variant="ghost"
        className="dshBrowserCtlLauncher"
        data-wide={wide ? 'true' : 'false'}
        aria-label={t('tab')}
        aria-haspopup="dialog"
        aria-expanded={open}
        icon={<CtlIcon size={wide ? 16 : 18} />}
        onClick={() => {
          // 点按钮时顺手拉起隧道(不阻塞打开弹窗)
          fetch(API_P + '/browserctl/api/ensure', { cache: 'no-store' }).catch(() => {})
          actions.open()
          try { window.dispatchEvent(new CustomEvent(PANEL_EVT, { detail: { open: true } })) } catch (_) {}
        }}
      >
        {wide ? t('tab') : null}
      </Button>
    </Tooltip>
  )
}


export const inject = ['slots', 'locale', 'uiWorkspace', 'sidebarRight', 'sidebarRightTabs']

export function apply(ctx) {
  // 通用路径前缀适配器(2026-12-20):面板经反向代理(/p/<port>/、/dsh-remote/p/<uid>/)打开时,
  // 第三方插件写死的根绝对请求/静态资源地址会被重写进当前前缀,避免落到边缘网关兜底页。
  // 根路径直开/闸机已注入统一适配器时内部自动跳过(零行为变化);返回的 cleanup 由
  // ctx.effect 在插件禁用/热重载时调用,恢复所有全局补丁(不再有模块顶层永久副作用)。
  // 详见 client/path-prefix.js。
  ctx.effect(() => installPathPrefixAdapter(), 'browserctl: panel path prefix adapter')
  // C7 推送深链：面板（含手机远控页）加载后消费 #dshremote-open=<sessionId>，
  // 用官方 UI 导航服务切到对应会话（找不到/异常静默，不影响面板）。
  ctx.effect(() => consumeOpenSessionHash((sid) => ctx.uiWorkspace.openSession(sid)),
    'browserctl: push deep-link open session')
  ctx.effect(() => {
    // 通用远程适配器只负责计算 URL；这里把它接到官方右侧 Browser tab，
    // 避免本机预览占用聊天主文档、重载会话或破坏右侧已有标签的历史。
    const pending = new Map()
    let timer = null
    const openNow = (url) => {
      if (!ctx.sidebarRight || typeof ctx.sidebarRight.openTab !== 'function') return 'unsupported'
      try {
        ctx.sidebarRight.openTab(previewKind, { params: { url } })
        try {
          window.__bcPreviewDebug = {
            active: ctx.sidebarRight.active && ctx.sidebarRight.active(),
            mounted: ctx.sidebarRight.mounted && ctx.sidebarRight.mounted.getSnapshot(),
          }
        } catch (_) {}
        return 'opened'
      } catch (e) {
        try { window.__bcPreviewDebug = { error: String(e && e.message || e) } } catch (_) {}
        return String(e && e.message || e).includes('no session surface is mounted') ? 'pending' : 'failed'
      }
    }
    const flush = () => {
      for (const [url, since] of pending) {
        const result = openNow(url)
        if (result === 'opened' || result === 'failed' || result === 'unsupported' || Date.now() - since > 30000) {
          if (result !== 'pending') pending.delete(url)
        }
      }
      if (!pending.size && timer !== null) {
        clearInterval(timer)
        timer = null
      }
    }
    const openLocalPreview = (url) => {
      const target = String(url || '')
      const result = openNow(target)
      if (result === 'opened') return true
      if (result === 'pending') {
        pending.set(target, pending.get(target) || Date.now())
        if (timer === null) timer = setInterval(flush, 100)
        // 已接受请求，等会话挂载；不能退化成主页面导航。
        return true
      }
      if (result === 'failed') {
        try { console.error('[bc-preview] openTab failed for an existing session') } catch (_) {}
      }
      return false
    }
    const previous = window.__bcOpenLocalPreview
    window.__bcOpenLocalPreview = openLocalPreview
    return () => {
      if (timer !== null) clearInterval(timer)
      pending.clear()
      if (window.__bcOpenLocalPreview === openLocalPreview) {
        if (previous) window.__bcOpenLocalPreview = previous
        else delete window.__bcOpenLocalPreview
      }
    }
  }, 'browserctl: local preview sidebar tabs')
  // 面板开关 store:DSH 0.3 槽位系统「one handle, one scope」——同一 handle 挂到第二个
  // scope(按钮=root / 面板=session)会在注册时直接抛错,整个插件 client 入口激活失败
  // (右下角按钮+面板一起消失,2026-12-18 实锤)。按钮/面板各持独立 handle,状态经
  // PANEL_EVT 单向同步:按钮点击广播 open:true,面板关闭(遮罩/Esc/子弹窗)回播 open:false。
  const view = defineStore({
    init: () => ({ open: false }),
    actions: {
      open: draft => { draft.open = true },
      close: draft => { draft.open = false },
    },
  })
  const btnView = defineStore({
    init: () => ({ open: false }),
    actions: {
      open: draft => { draft.open = true },
      close: draft => { draft.open = false },
    },
  })
  ctx.effect(() => ctx.locale.register(NS, {
    zh: LOCALE_ZH.panel,
    en: LOCALE_EN.panel,
  }), 'browserctl: dictionaries')
  ctx.effect(() => installStyles(), 'browserctl: styles')
  ctx.effect(() => installSwipeSidebars(ctx), 'browserctl: swipe sidebars')
  const previewKind = NS + '-local-preview'
  ctx.effect(() => ctx.sidebarRightTabs && typeof ctx.sidebarRightTabs.register === 'function'
    && ctx.sidebarRightTabs.register({
    id: previewKind,
    kind: previewKind,
    multiple: true,
    keepMounted: true,
    priority: 'extension',
    title: () => '本机预览',
  }), 'browserctl: local preview tab type')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: previewKind, locale: NS,
  }, LocalPreviewTab)), 'browserctl: local preview body')
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'browserctl',
    order: 30,
    label: () => ctx.locale.bind(NS)('tab'),
    locale: NS,
    store: btnView,
  }, BrowserCtlButton))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'browserctl',
    order: 30,
    locale: NS,
    store: view,
  }, BrowserCtlOverlay))
}

// ---- 演示壳导出（只读复用，不影响 apply/inject 运行） ----
export const __demoPanel = { BrowserCtlOverlay, installStyles }
