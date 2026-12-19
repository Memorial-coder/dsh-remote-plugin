/* update-import.cjs — 「导入插件包更新」离线回归(2026-12-19)。
 * 覆盖三层:
 *   ① 纯函数:zip 魔数快检 looksLikeZip、包根校验 validatePackageRoot(版本门槛/关键文件);
 *   ② 路由守卫:GET 405、POST 在测试副本恒 403(工作区 name=browserctl 恒成立,天然可断言);
 *   ③ CSRF 登记:新写路由必须在 CSRF_PROTECTED(双向一致性由 csrf-coverage.cjs 锁,这里只断言在列)。
 * 直接 import src(host 纯 ESM,无需先构建;与 csrf-coverage 同口径)。
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { pathToFileURL } = require('node:url')

const here = __dirname
const tmpRoot = path.join(here, '.tmp-update-import')
let bad = 0

function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) bad++
  console.log((ok ? 'PASS ' : 'FAIL ') + label + '  got=' + JSON.stringify(got) +
              (ok ? '' : '  want=' + JSON.stringify(want)))
}

function checkIncludes(label, text, needle) {
  const ok = String(text || '').indexOf(needle) !== -1
  if (!ok) bad++
  console.log((ok ? 'PASS ' : 'FAIL ') + label + '  text=' + JSON.stringify(String(text || '').slice(0, 120)))
}

function fakeReq(method, body) {
  const req = new EventEmitter()
  req.method = method
  req.headers = {}
  req.socket = { remoteAddress: '127.0.0.1' }
  req.removeAllListeners = () => {}
  req.destroy = () => {}
  process.nextTick(() => {
    if (body != null) req.emit('data', Buffer.isBuffer(body) ? body : Buffer.from(body))
    req.emit('end')
  })
  return req
}

function fakeRes() {
  const res = { code: 0, body: '', writeHead(c) { res.code = c }, end(b) { res.body = String(b || '') } }
  return res
}

function makePkg(dir, version, opts) {
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'dsh-remote-plugin', version }))
  fs.writeFileSync(path.join(dir, 'browserctl.py'), '# stub\n')
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), '# stub\n')
  if (!(opts && opts.noIndex)) fs.writeFileSync(path.join(dir, 'lib', 'index.js'), '// stub\n')
  if (!(opts && opts.noClient)) fs.writeFileSync(path.join(dir, 'lib', 'client.js'), '// stub\n')
}

async function main() {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
  fs.mkdirSync(tmpRoot, { recursive: true })

  const { ROUTES } = await import(pathToFileURL(path.join(here, '..', 'src', 'host', 'routes', 'plugin.js')).href)
  const { looksLikeZip, validatePackageRoot } = await import(pathToFileURL(path.join(here, '..', 'src', 'host', 'update.js')).href)
  const { CSRF_PROTECTED } = await import(pathToFileURL(path.join(here, '..', 'src', 'host', 'const.js')).href)
  const importRoute = ROUTES['/browserctl/api/update-import']

  check('route registered', typeof importRoute, 'function')
  check('route in CSRF_PROTECTED', CSRF_PROTECTED.has('/browserctl/api/update-import'), true)

  // ---- 路由守卫 ----
  {
    const res = fakeRes()
    await importRoute(fakeReq('GET'), res, new URL('http://127.0.0.1/browserctl/api/update-import'))
    check('GET -> 405', res.code, 405)
  }
  {
    const res = fakeRes()
    await importRoute(fakeReq('POST', 'x'), res, new URL('http://127.0.0.1/browserctl/api/update-import'))
    // 正式版身份适配:无「测试副本」分支,git 仓库守卫先触发(kb/28 整包移植)
    check('POST in git repo -> 403', res.code, 403)
    checkIncludes('git repo guard message', res.body, '插件目录位于 git 仓库内')
  }

  // ---- looksLikeZip ----
  check('zip magic PK\\x03\\x04', looksLikeZip(Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])), true)
  check('zip magic PK\\x05\\x06 (empty)', looksLikeZip(Buffer.from([0x50, 0x4b, 0x05, 0x06, 1, 2])), true)
  check('exe garbage', looksLikeZip(Buffer.from([0x4d, 0x5a, 0x90, 0x00, 1])), false)
  check('random text', looksLikeZip(Buffer.from('hello world, not a zip')), false)
  check('empty buffer', looksLikeZip(Buffer.alloc(0)), false)
  check('null', looksLikeZip(null), false)

  // ---- validatePackageRoot ----
  const CUR = '1.0.97'
  {
    const dir = path.join(tmpRoot, 'newer')
    makePkg(dir, '9.9.9')
    const v = validatePackageRoot(dir, CUR)
    check('newer version ok', [v.ok, v.pkgVer, v.sameVersion], [true, '9.9.9', false])
    check('newer version pkgRoot', path.resolve(v.pkgRoot) === path.resolve(dir), true)
  }
  {
    const dir = path.join(tmpRoot, 'same')
    makePkg(dir, CUR)
    const v = validatePackageRoot(dir, CUR)
    check('same version ok(repair)', [v.ok, v.sameVersion], [true, true])
  }
  {
    const dir = path.join(tmpRoot, 'older')
    makePkg(dir, '0.9.0')
    const v = validatePackageRoot(dir, CUR)
    check('older version refused', v.ok, false)
    checkIncludes('older version message', v.error, '比当前版本')
  }
  {
    const dir = path.join(tmpRoot, 'missing-client')
    makePkg(dir, '9.9.9', { noClient: true })
    const v = validatePackageRoot(dir, CUR)
    check('missing lib/client.js refused', v.ok, false)
    checkIncludes('missing key file message', v.error, '缺关键文件 lib/client.js')
  }
  {
    const dir = path.join(tmpRoot, 'empty')
    fs.mkdirSync(dir, { recursive: true })
    const v = validatePackageRoot(dir, CUR)
    check('no package root refused', v.ok, false)
    checkIncludes('no root message', v.error, '找不到插件包根')
  }
  {
    const dir = path.join(tmpRoot, 'badjson')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'package.json'), 'not json {')
    fs.writeFileSync(path.join(dir, 'browserctl.py'), '# stub\n')
    const v = validatePackageRoot(dir, CUR)
    check('broken package.json refused', v.ok, false)
    checkIncludes('broken json message', v.error, 'version')
  }
  {
    // zip「仓库根/子目录」打包形态:包根在下一层
    const dir = path.join(tmpRoot, 'nested', 'pkg-inner')
    makePkg(dir, '9.9.9')
    const v = validatePackageRoot(path.join(tmpRoot, 'nested'), CUR)
    check('nested package root found', [v.ok, v.pkgVer], [true, '9.9.9'])
  }
  {
    // currentVersion='dev'(未构建源码)时任何正式版本都放行
    const dir = path.join(tmpRoot, 'dev-cur')
    makePkg(dir, '1.0.1')
    const v = validatePackageRoot(dir, 'dev')
    check('dev current accepts any version', [v.ok, v.sameVersion], [true, false])
  }

  fs.rmSync(tmpRoot, { recursive: true, force: true })
  if (bad) {
    console.error('[update-import] FAIL: ' + bad + ' 项未过')
    process.exit(1)
  }
  console.log('[update-import] OK: 魔数/包根校验/路由守卫/CSRF 登记全过')
}

main().catch((e) => { console.error('[update-import] FAIL:', e && e.message || e); process.exit(1) })
