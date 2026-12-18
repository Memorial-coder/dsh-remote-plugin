// ---------- 右侧「本机预览」标签：受控 iframe + 保留挂载 ----------
import { useEffect, useRef } from 'react'

export function LocalPreviewTab({ useTabInfo }) {
  const { tab } = useTabInfo()
  const url = String((tab.navigation && tab.navigation.params && tab.navigation.params.url) || '')
  const frame = useRef(null)
  useEffect(() => {
    if (frame.current && url && frame.current.src !== url) frame.current.src = url
  }, [url])
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, background: 'var(--dsw-alias-bg-primary,#151517)' }}>
      <iframe
        ref={frame}
        src={url}
        title="本机预览"
        sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        style={{ display: 'block', width: '100%', height: '100%', flex: '1 1 auto', minHeight: 0, border: 0, background: 'transparent' }}
      />
    </div>
  )
}
