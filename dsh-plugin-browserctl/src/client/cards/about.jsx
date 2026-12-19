// ---------- 「关于」面板 ----------
// 纯搬移自 client.jsx,零逻辑改动。用户协议/隐私政策(2026-12-16)改为外链官网文档页
// (LEGAL_LINKS 见 const.js):三端唯一内容源,插件不再内嵌全文副本(原 ../legal.js 已删)。

import { useEffect, useState } from 'react'
import { IS_TEST, NS, VERSION, ABOUT_LINKS, LEGAL_LINKS, PLUGIN_ADD_CMD, API_P } from '../const.js'
import { Svg } from '../icons.jsx'
import { Button, BaseModal } from '../ui.jsx'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { UpdateApplyButton, UpdateImportButton } from './update.jsx'

/* ---------- 「关于」面板:应用名 + 版本 + 简介 + 外部链接 + 检查更新 ---------- */
export function AboutPanel({ t, onClose, initialResult, onDismissUpdate, onCheckResult }) {
  // 检查更新按钮三态: idle(检查更新) / loading(检查中…) / done(重新检查)
  // initialResult = 打开面板时已自动检查的结果,直接展示,无需再点「检查更新」
  const [checkState, setCheckState] = useState(initialResult ? 'done' : 'idle')
  const [checkResult, setCheckResult] = useState(initialResult || null)
  // 宿主环境行(2026-12-14):/api/config 现带 hostEnv={edition, hostApp, hostAppVersion, dsh}。
  // 让用户在「关于」里就能看到自己跑在哪个 DeepSeek 宿主上(官方/DSH.Next/其他软件+版本号)。
  const [hostEnv, setHostEnv] = useState(null)
  useEffect(() => {
    let alive = true
    fetch(API_P + '/browserctl/api/config', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => { if (alive && j && j.hostEnv) setHostEnv(j.hostEnv) })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  const hostEnvText = hostEnv
    ? t('hostEnvLine')
        .replace('{host}', (hostEnv.editionLabel || '') + (hostEnv.hostAppVersion ? ' ' + hostEnv.hostAppVersion : ''))
        .replace('{dsh}', hostEnv.dsh || '?')
    : null
  const links = [
    { key: 'website', href: ABOUT_LINKS.website, icon: 'globe', label: t('aboutWebsite') },
    { key: 'github', href: ABOUT_LINKS.github, icon: 'link', label: t('aboutGithub') },
    { key: 'app', href: ABOUT_LINKS.app, icon: 'phone', label: t('aboutApp') },
    { key: 'qq', href: ABOUT_LINKS.qq, icon: 'group', label: t('aboutQq') },
  ]
  async function checkUpdate() {
    if (checkState === 'loading') return
    setCheckState('loading')
    setCheckResult(null)
    try {
      const r = await fetch(API_P + '/browserctl/api/update-check', { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      setCheckResult(j)
      // 手动检查结果同步回父层(updateInfo):红点/忽略状态与卡片保持一致
      if (onCheckResult && j && j.ok) onCheckResult(j)
    } catch (e) {
      setCheckResult({ ok: false, error: String((e && e.message) || e) })
    } finally {
      setCheckState('done')
    }
  }
  const err = checkResult && !checkResult.ok ? (checkResult.error || t('updateFailed')) : ''
  const hasUpdate = !!(checkResult && checkResult.ok && checkResult.hasUpdate)
  const upToDate = !!(checkResult && checkResult.ok && !checkResult.hasUpdate)
  const notes = hasUpdate && Array.isArray(checkResult.notes) ? checkResult.notes : []
  const downloadUrl = hasUpdate ? (checkResult.downloadUrl || ABOUT_LINKS.app) : ABOUT_LINKS.app
  // 一键自更新可见性:本地目录形态且非测试副本。下载按钮的主次随它切换:
  // 有一键更新时下载是备用路径(描边 secondary);没有时(测试副本/包安装)下载就是主 CTA(白底 primary)
  const canApplyOneClick = !!(hasUpdate && checkResult.install && checkResult.install.form === 'local' && !IS_TEST)
  // 防呆(2026-12-19):--profile 是 DSH CLI 必填项。host 在 update-check 里下发
  // 本机 profile 名,能拿到就直接展示完整命令;拿不到(旧 host)退回裸命令 + 补法提示。
  const profileSuffix = checkResult && checkResult.profile ? ' --profile ' + checkResult.profile : ''
  return (
    <BaseModal t={t} title={t('about')} onClose={onClose} className="dshBrowserCtlPanelNested">
      <div className="dshBrowserCtlAboutApp">
          <span className="dshBrowserCtlAboutAppName">{t('tab')}</span>
          <span className="dshBrowserCtlAboutAppVersion">v{VERSION}</span>
        </div>
        {/* F3(2026-12-10,防同名仿冒):亮明插件注册 ID,装错插件的用户可自查 */}
        <p style={{ margin: '4px 0 0', fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)', textAlign: 'center' }}>
          {t('aboutPluginId').replace('{id}', NS)}
        </p>
        {hostEnvText && (
          <p style={{ margin: '2px 0 0', fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary,#8b8f98)', textAlign: 'center' }}>
            {hostEnvText}
          </p>
        )}
        <p className="dshBrowserCtlAboutDesc">{t('aboutDesc')}</p>
        <div className="dshBrowserCtlAboutLinks">
          {links.map(l => (
            <a key={l.key} className="dshBrowserCtlAboutLink" href={l.href} target="_blank" rel="noopener noreferrer">
              <span aria-hidden="true">{Svg[l.icon]}</span>
              <span>{l.label}</span>
            </a>
          ))}
        </div>
        <div className="dshBrowserCtlAboutLegal">
          <a className="dshBrowserCtlAboutLegalLink" href={LEGAL_LINKS.terms} target="_blank" rel="noopener noreferrer">
            {t('legalTerms')}
          </a>
          <span className="dshBrowserCtlAboutLegalSep" aria-hidden="true">·</span>
          <a className="dshBrowserCtlAboutLegalLink" href={LEGAL_LINKS.privacy} target="_blank" rel="noopener noreferrer">
            {t('legalPrivacy')}
          </a>
        </div>
        <div className="dshBrowserCtlAboutUpdate">
          <Tooltip label={t('updateRecheckTip')}>
            <Button
              variant="secondary"
              size="sm"
              className="dshBrowserCtlAboutUpdateBtn"
              disabled={checkState === 'loading'}
              onClick={checkUpdate}
            >
              {checkState === 'loading' ? t('updateChecking') : checkState === 'done' ? t('updateRecheck') : t('updateCheck')}
            </Button>
          </Tooltip>
          {/* 导入插件包更新(2026-12-19):独立于检查结果——更新源连不上时也能导入。
              测试副本由 host 半拒绝(覆盖工作区会丢开发态),按钮仍展示以便发现入口。
              位置(用户拍板 2026-12-19):检查按钮与版本对比行之间 */}
          <div className="dshBrowserCtlAboutUpdateSep" aria-hidden="true" />
          <p className="dshBrowserCtlAboutUpdateLabel">{t('updateImportLabel')}</p>
          <UpdateImportButton t={t} />
          {checkState === 'done' && (
            <>
              {(hasUpdate || upToDate) && (
                <>
                  <div className="dshBrowserCtlAboutUpdateRow">
                    <span>{t('updateCur')}</span>
                    <span className="dshBrowserCtlAboutUpdateVal">v{checkResult.current}</span>
                  </div>
                  <div className="dshBrowserCtlAboutUpdateRow">
                    <span>{t('updateLst')}</span>
                    <span className="dshBrowserCtlAboutUpdateVal">v{checkResult.latest}</span>
                  </div>
                </>
              )}
              {hasUpdate && (
                <>
                  <p className="dshBrowserCtlAboutUpdateFound">{t('updateFound').replace('{v}', checkResult.latest)}</p>
                  {/* 一键自更新:仅本地目录(解压/link)形态,测试副本禁用(覆盖工作区会丢开发态) */}
                  {canApplyOneClick && (
                    <UpdateApplyButton t={t} latest={String(checkResult.latest)} />
                  )}
                  <div className="dshBrowserCtlUrlRow">
                    <div className="dshBrowserCtlUrl" title={downloadUrl}>{downloadUrl}</div>
                    <Tooltip label={t('updateDownloadTip')}>
                      <Button variant={canApplyOneClick ? 'secondary' : 'primary'} size="sm" onClick={() => window.open(downloadUrl, '_blank')}>
                        {t('updateDownload')}
                      </Button>
                    </Tooltip>
                  </div>
                  {/* 更新方法按安装形态分:本地目录(link/解压)=覆盖目录;包安装(npm/github)=重跑安装命令 */}
                  <div className="dshBrowserCtlAboutUpdateSep" aria-hidden="true" />
                  {checkResult.install && checkResult.install.form === 'local' && (
                    <p className="dshBrowserCtlAboutUpdateGuide">
                      {t('updateGuideLocal').replace('{dir}', (checkResult.install && checkResult.install.dir) || '')}
                      {IS_TEST ? t('updateGuideTestNote') : ''}
                    </p>
                  )}
                  {checkResult.install && checkResult.install.form === 'package' && (
                    <>
                      <p className="dshBrowserCtlAboutUpdateGuide">{t('updateGuidePackage').replace('{cmd}', PLUGIN_ADD_CMD + profileSuffix)}</p>
                      {!profileSuffix && <p className="dshBrowserCtlAboutUpdateGuide">{t('updateGuideProfileHint')}</p>}
                    </>
                  )}
                  {notes.length > 0 && (
                    <>
                      <p className="dshBrowserCtlAboutUpdateLabel">{t('updateNotesTitle')}</p>
                      <ul className="dshBrowserCtlAboutUpdateNotes">
                        {notes.map((n, i) => <li key={i}>{n}</li>)}
                      </ul>
                    </>
                  )}
                  {onDismissUpdate && (
                    <div className="dshBrowserCtlAboutUpdateIgnoreRow">
                      <Tooltip label={t('updateIgnoreTip')}>
                        <Button variant="secondary" size="sm" onClick={onDismissUpdate}>
                          {t('updateIgnore')}
                        </Button>
                      </Tooltip>
                    </div>
                  )}
                </>
              )}
              {upToDate && <p className="dshBrowserCtlAboutUpdateLatest">{t('updateUpToDate')}</p>}
              {err && <p className="dshBrowserCtlAboutUpdateErr">{err}</p>}
            </>
          )}
        </div>
    </BaseModal>
  )
}
