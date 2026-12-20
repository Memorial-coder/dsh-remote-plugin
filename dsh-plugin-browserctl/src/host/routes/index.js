/**
 * host/routes/index.js — 路由总表(批次②b):
 * 合并五个领域文件为 { 完整路径 → handler } 单表,src/index.js 主 handler 查表分发。
 * 判定顺序与拆分前逐字节等价(审计成果 C-02/C-03、H-04),顺序由主 handler 保证:
 *   解析 URL → apiAuthorized 401 → 尾斜杠归一 → CSRF_PROTECTED 命中则 csrfBlocked 403
 *   → 查表分发 → 兜底 404。五文件互不相交,此后加端点各改各的领域文件零冲突。
 */
import { ROUTES as lifecycleRoutes } from './lifecycle.js'
import { ROUTES as pairingRoutes } from './pairing.js'
import { ROUTES as securityRoutes } from './security.js'
import { ROUTES as accountRoutes } from './account.js'
import { ROUTES as pluginRoutes } from './plugin.js'
import { ROUTES as webpairRoutes } from './webpair.js'
import { ROUTES as desktopRoutes } from './dsh-restart.js'

export const ROUTES = {
  ...lifecycleRoutes,
  ...pairingRoutes,
  ...securityRoutes,
  ...accountRoutes,
  ...pluginRoutes,
  ...webpairRoutes,
  ...desktopRoutes,
}
