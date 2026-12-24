/* csrf-coverage.cjs — 「写路由 ⊆ CSRF_PROTECTED」双向一致性断言(2026-12-04)。
   背景:批次②路由表化后新增的 revoke-all / gate-restart / fix-av / repair-tunnel /
   session-days 没同步进 CSRF_PROTECTED,本机恶意网页的跨站请求恰好满足
   apiAuthorized 的本机直连通道,可无 CSRF 直接触发(多端修复计划 20261204 A2)。
   锁两条规则,今后新增路由两头都不沾即红:
   ① ROUTES 里凡不在 READ_ONLY 白名单的路由,必须在 CSRF_PROTECTED 清单里;
   ② CSRF_PROTECTED 里每条都必须真实存在于 ROUTES(防路由改名后清单残留)。 */
const path = require('node:path')
const { pathToFileURL } = require('node:url')

// 只读白名单:纯查询、无副作用、不发放凭据的路由。新增只读路由时在这里登记。
// 2026-12-11(M2/P1,测试报告):export-diag(写文件)与 qr(铸造引导 token)是
// 带副作用的 GET,已移出本清单、纳入 CSRF_PROTECTED——「带写副作用的 GET 不是只读」。
const READ_ONLY = new Set([
  '/browserctl/api/status',
  '/browserctl/api/pair-status',
  '/browserctl/api/totp',
  '/browserctl/api/sig',
  '/browserctl/api/sig-health',
  '/browserctl/api/sysinfo',
  '/browserctl/api/update-check',
  '/browserctl/api/ticket/reveal',
  '/browserctl/api/server/me',
  '/browserctl/api/server/messages',
  // 2026-12-24：我的工单只读列表（分页/状态筛选），不写官方数据。
  '/browserctl/api/server/tickets',
  // 2026-12-17:一键自更新的进度轮询——纯读 host 半的进度快照,无副作用不发放凭据
  '/browserctl/api/update-apply/status',
])

async function main() {
  const routesUrl = pathToFileURL(path.join(__dirname, '..', 'src', 'host', 'routes', 'index.js'))
  const constUrl = pathToFileURL(path.join(__dirname, '..', 'src', 'host', 'const.js'))
  const { ROUTES } = await import(routesUrl.href)
  const { CSRF_PROTECTED } = await import(constUrl.href)

  const routeKeys = Object.keys(ROUTES)
  const missing = routeKeys.filter((k) => !READ_ONLY.has(k) && !CSRF_PROTECTED.has(k))
  const stale = [...CSRF_PROTECTED].filter((k) => !routeKeys.includes(k))

  if (missing.length) {
    console.error('[csrf-coverage] FAIL: 以下路由既不在只读白名单也不在 CSRF_PROTECTED(跨站可触发):')
    for (const k of missing) console.error('  -', k)
  }
  if (stale.length) {
    console.error('[csrf-coverage] FAIL: CSRF_PROTECTED 含已不存在的路由(改名后清单残留):')
    for (const k of stale) console.error('  -', k)
  }
  if (missing.length || stale.length) process.exit(1)

  console.log('[csrf-coverage] OK: 路由 ' + routeKeys.length + ' 条,只读白名单 ' + READ_ONLY.size +
              ' 条,CSRF 清单 ' + CSRF_PROTECTED.size + ' 条,双向一致')
}

main().catch((e) => { console.error('[csrf-coverage] FAIL:', e && e.message || e); process.exit(1) })
