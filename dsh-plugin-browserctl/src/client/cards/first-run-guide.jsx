// ---------- A2 首用引导(2026-12-10,防同名仿冒) ----------
// 零配对设备时,连接页扫码卡先给三步引导而不是直接出码:
//   ① 电脑端已就绪(本面板即官方插件 v{v})
//   ② 手机从官网下载官方 App —— 右侧下载码指向官网下载页,系统相机即可扫;
//      指下载页而非 APK 直链:下载页自更新,不会像直链那样漂移(kb/30 appDownloadUrl 两次漂移教训)
//   ③ 装好回来扫配对码
// 显隐由 overlay 控制(见 overlay A2 注释);本组件只负责呈现,失败静默(生成不了码就不显示码)。

import { useState, useEffect } from 'react'
import QRCode from 'qrcode'
import { ABOUT_LINKS, VERSION } from '../const.js'
import { Button } from '../ui.jsx'

export function FirstRunGuide({ t, onSkip }) {
  const [qr, setQr] = useState('')
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(ABOUT_LINKS.website + '#download', { margin: 1, width: 220 })
      .then(u => { if (alive) setQr(u) })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', padding: '10px 2px 2px' }}>
      <div style={{ flex: '1 1 auto', minWidth: 0 }}>
        <p style={{ margin: '0 0 6px', fontSize: 12.5, fontWeight: 600 }}>{t('guideTitle')}</p>
        <ol style={{ margin: 0, paddingLeft: 18, fontSize: 11.5, lineHeight: '18px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)' }}>
          <li>{t('guideStep1').replace('{v}', VERSION)}</li>
          <li>{t('guideStep2')}</li>
          <li>{t('guideStep3')}</li>
        </ol>
        <div style={{ marginTop: 10 }}>
          <Button variant="primary" size="sm" onClick={onSkip}>{t('guideSkip')}</Button>
        </div>
      </div>
      {qr ? (
        <div style={{ flex: 'none', width: 128, height: 128, padding: 6, borderRadius: 8, background: '#fff' }}>
          <img alt={t('guideQrAlt')} src={qr} style={{ width: '100%', height: '100%', display: 'block' }} />
        </div>
      ) : null}
    </div>
  )
}
