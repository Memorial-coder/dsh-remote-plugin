// ---------- UI 基建:按钮包装器 + 弹窗共享壳 ----------
// Button=primitives 二次包装(soft/danger 语义);BaseModal=z 分档 + MODAL_STACK
// Esc 栈(B1)。分层:icons/ui 同层,cards 向下引用本文件。
import { useEffect, useRef, forwardRef } from 'react'
import { Button as DshButton, IconCloseOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'

// ---------- 统一文字按钮(2026-11-25 用户投诉「不带白底的看不出来是按钮」) ----------
// DSH primitives 的 Button 只有 primary/ghost/outline/toolbar 四个变体,没有 secondary——
// clsx 取 css['secondary'] 得 undefined,面板里所有 variant="secondary" 的文字按钮
// 实际都渲染成透明 ghost,和说明文字混在一起分不清是按钮。这里包一层统一修:
//  - primary、纯图标 ghost(头部工具条/侧栏启动器,类名 Header*/Launcher* 跳过):原样透传;
//  - 文字类 ghost/secondary:补 dshBrowserCtlBtnSoft(灰底+细描边,悬停加深),一眼是按钮。
export const BTN_SOFT_SKIP = /^dshBrowserCtl(Header|Launcher)/
export const BTN_DANGER_RE = /dshBrowserCtlBtnDanger/
export const Button = forwardRef(function Button({ variant = 'ghost', className, children, ...rest }, ref) {
  const soft = children != null
    && (variant === 'ghost' || variant === 'secondary')
    && !(typeof className === 'string' && (BTN_SOFT_SKIP.test(className) || BTN_DANGER_RE.test(className)))
  return (
    <DshButton
      ref={ref}
      {...rest}
      variant={variant === 'secondary' ? 'ghost' : variant}
      className={soft ? ('dshBrowserCtlBtnSoft' + (className ? ' ' + className : '')) : className}
    >
      {children}
    </DshButton>
  )
})
/* ---------- BaseModal:面板弹窗共享壳(B1,2026-11-26) ----------
   此前 7 个弹窗(About/Legal/Config/Account/Ticket/未登录提示/新版本提示)各自手写
   Overlay+Mask+Panel+Header 四层重复结构,Esc 关闭硬编码在主面板的 keydown 链里。
   统一为 BaseModal:
   - props: t / title / subtitle / onClose / className(Panel 额外类) /
     overlayClassName(Overlay 额外类) / z(层级分档,见下);
   - 挂载即入 MODAL_STACK,卸载出栈;Esc 由主面板的 keydown 查栈关最上层
     (清单驱动,消除 kb/22.15「谁盖谁看 DOM 顺序」的同型风险);
   - z-index 分档:普通弹窗 1000 / 弹窗内再开的弹窗 1010 / 打断式提示 1020。
   本批次只换壳,弹窗内容与行为完全不变。 */
export const MODAL_Z_BASE = 1000
export const MODAL_Z_NESTED = 1010
export const MODAL_Z_PROMPT = 1020
export const MODAL_STACK = []

// 弹窗内可聚焦元素(焦点陷阱用)。排除 disabled 与 aria-hidden 节点;
// 不依赖 offsetParent——面板里不少元素在动画/滚动容器内,offsetParent 可能为 null。
function modalFocusables(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return []
  try {
    return Array.prototype.slice.call(root.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(el => el && el.getAttribute && el.getAttribute('aria-hidden') !== 'true')
  } catch {
    return []
  }
}

export function BaseModal({ t, title, subtitle, onClose, className, overlayClassName, z, children }) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const panelRef = useRef(null)
  useEffect(() => {
    const entry = { close: () => closeRef.current() }
    MODAL_STACK.push(entry)
    // 焦点陷阱(2026-12-20 审计 P3-2):打开即把焦点移入弹窗;Tab/Shift+Tab 在
    // 弹窗内循环,避免键盘用户把焦点移出遮罩背后。只处理栈顶弹窗,嵌套弹窗互不抢。
    let prevFocus = null
    try { prevFocus = document.activeElement } catch {}
    const focusFirst = () => {
      const nodes = modalFocusables(panelRef.current)
      const target = nodes[0] || panelRef.current
      try { target && target.focus && target.focus({ preventScroll: true }) } catch {}
    }
    focusFirst()
    const onKeyDown = (event) => {
      if (MODAL_STACK[MODAL_STACK.length - 1] !== entry) return
      if (event.key === 'Escape') {
        // 主浮层也有 Esc 栈监听;它先注册先执行并关掉栈顶,这里再判一次栈顶,
        // 不会重复关到下一层(关闭幂等,且关闭后 entry 已不在栈顶)。
        event.preventDefault()
        entry.close()
        return
      }
      if (event.key !== 'Tab') return
      const nodes = modalFocusables(panelRef.current)
      if (!nodes.length) {
        event.preventDefault()
        try { panelRef.current && panelRef.current.focus && panelRef.current.focus() } catch {}
        return
      }
      const active = document.activeElement
      const idx = nodes.indexOf(active)
      if (event.shiftKey) {
        if (idx <= 0) {
          event.preventDefault()
          try { nodes[nodes.length - 1].focus() } catch {}
        }
      } else if (idx === -1 || idx === nodes.length - 1) {
        event.preventDefault()
        try { nodes[0].focus() } catch {}
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const i = MODAL_STACK.indexOf(entry)
      if (i >= 0) MODAL_STACK.splice(i, 1)
      try { prevFocus && prevFocus.focus && prevFocus.focus() } catch {}
    }
  }, [])
  return (
    <div
      className={'dshBrowserCtlOverlay' + (overlayClassName ? ' ' + overlayClassName : '')}
      style={z && z !== MODAL_Z_BASE ? { zIndex: z } : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button className="dshBrowserCtlOverlayMask" type="button" aria-label={t('close')} onClick={onClose} />
      <section ref={panelRef} tabIndex={-1} className={'dshBrowserCtlPanel' + (className ? ' ' + className : '')}>
        <header className="dshBrowserCtlHeader">
          <div>
            <h1>{title}</h1>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <Tooltip label={t('close')}>
            <Button variant="ghost" size="sm" aria-label={t('close')} icon={<IconCloseOutlineRegular />} onClick={onClose} />
          </Tooltip>
        </header>
        {children}
      </section>
    </div>
  )
}
