/* update-import-e2e.cjs — 「导入插件包更新」整链端到端回归(2026-12-19)。
 *
 * 与 update-import.cjs(纯函数+守卫单测)互补:这条对**改名沙箱副本**跑真管线——
 * 上传字节流 → PK 魔数 → 真 Python EXTRACT_PY 解包 → validatePackageRoot →
 * 停隧道(spawn 沙箱桩,绝不碰真实闸机) → copyTreeInto 覆盖。
 *
 * 为什么要在临时目录做沙箱:工作区副本 name=browserctl 恒 403(保护开发态,
 * 这正是被测守卫本身);把 src 拷进系统临时目录、把 const.js 的 name 改成
 * browserctl-e2e(镜像发版改名铁律的同款操作),守卫放行,PKG_ROOT 落在沙箱内,
 * 覆盖目标也全在沙箱内。临时目录不在任何 git 仓库里,git 守卫同样放行。
 *
 * 用法:node test/update-import-e2e.cjs   (需 Python 在 PATH;不在 npm test 链内,
 * CI 无 python 时不得红——发版前手动跑,见 kb/05 #24)
 */
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { pathToFileURL } = require('node:url')

const PLUGIN = path.resolve(__dirname, '..')
// 沙箱嵌套 6 层再放 sandbox:git 守卫从 PKG_ROOT 往上走 8 级查 .git,而本机
// C:\Users\24018(用户主目录)下真实存在 .git——不嵌套的话守卫必然触发(行为正确,
// 是测试环境选错了地方)。嵌套后 8 级游走全部落在临时根目录内,永不逃逸。
const root = path.join(os.tmpdir(), 'dshremote-e2e-' + Date.now(), 'n1', 'n2', 'n3', 'n4', 'n5', 'n6')
const staging = path.join(root, 'staging')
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
  console.log((ok ? 'PASS ' : 'FAIL ') + label + '  text=' + JSON.stringify(String(text || '').slice(0, 140)))
}

function fakeReq(method, buf) {
  const req = new EventEmitter()
  req.method = method
  req.headers = buf ? { 'content-length': String(buf.length) } : {}
  req.socket = { remoteAddress: '127.0.0.1' }
  req.removeAllListeners = () => {}
  req.destroy = () => {}
  process.nextTick(() => {
    if (buf) for (let i = 0; i < buf.length; i += 65536) req.emit('data', buf.subarray(i, Math.min(i + 65536, buf.length)))
    req.emit('end')
  })
  return req
}

function fakeRes() {
  const res = { code: 0, body: '', writeHead(c) { res.code = c }, end(b) { res.body = String(b || '') } }
  return res
}

async function call(handler, method, buf) {
  const res = fakeRes()
  await handler(fakeReq(method, buf), res, new URL('http://127.0.0.1/browserctl/api/update-import'))
  let j = null
  try { j = JSON.parse(res.body) } catch {}
  return { code: res.code, body: res.body, j }
}

// 组一个最小但合法的插件包(可带金丝雀标记/自定义版本),比拷真包快且断言更锐:
// 导入成功后沙箱里能读到金丝雀 = 字节确实走完了 上传→解包→校验→覆盖 全链。
function mkStaging(dir, version, canary) {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true })
  const pkg = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'package.json'), 'utf8'))
  pkg.version = version
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2))
  fs.copyFileSync(path.join(PLUGIN, 'lib', 'index.js'), path.join(dir, 'lib', 'index.js'))
  let client = fs.readFileSync(path.join(PLUGIN, 'lib', 'client.js'), 'utf8')
  if (canary) client += '\n//E2E-CANARY-' + version + '\n'
  fs.writeFileSync(path.join(dir, 'lib', 'client.js'), client)
  fs.copyFileSync(path.join(PLUGIN, 'cordis.patch.yml'), path.join(dir, 'cordis.patch.yml'))
  fs.writeFileSync(path.join(dir, 'browserctl.py'), 'pass\n')
}

function main() {
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(staging, { recursive: true })

  // Python 打包器(os.walk 保证 zip 内是 / 相对路径,与 EXTRACT_PY 的消费形态一致)
  const pyScript = path.join(root, '_zip.py')
  fs.writeFileSync(pyScript, [
    'import os, sys, zipfile',
    'src, out = sys.argv[1], sys.argv[2]',
    'with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:',
    '    for base, _dirs, files in os.walk(src):',
    '        for f in files:',
    '            full = os.path.join(base, f)',
    '            z.write(full, os.path.relpath(full, src))',
    'print("ZIPPED")',
  ].join('\n'))
  const mkZip = (srcDir, outFile) => {
    const r = spawnSync('python', [pyScript, srcDir, outFile], { encoding: 'utf8' })
    if (r.status !== 0 || String(r.stdout || '').indexOf('ZIPPED') === -1) {
      throw new Error('zip failed: ' + (r.stderr || r.stdout))
    }
    return fs.readFileSync(outFile)
  }

  // ---- 沙箱副本:host 半「依赖闭包」逐文件拷 + name 改名 + 桩 ----
  // 不用 fs.cpSync 整树拷:实测在本机 %TEMP% 下 cpSync 递归拷 src 会原生崩溃
  // (exit -1073740791 / 0xC0000409,复现两次,零输出);逐文件 copyFileSync 正常。
  // 拷贝清单不手维护:从 routes/plugin.js 出发,解析相对 import 逐层闭包,自动跟齐
  // (host 半唯一裸依赖是 auth.js 的 qrcode——本链路不调用,给沙箱塞桩包即可)。
  const sandbox = path.join(root, 'sandbox')
  fs.mkdirSync(sandbox, { recursive: true })
  const closure = new Set()
  const queue = ['src/host/routes/plugin.js']
  while (queue.length) {
    const rel = queue.shift()
    if (closure.has(rel)) continue
    closure.add(rel)
    const srcAbs = path.join(PLUGIN, rel)
    const dstAbs = path.join(sandbox, rel)
    fs.mkdirSync(path.dirname(dstAbs), { recursive: true })
    fs.copyFileSync(srcAbs, dstAbs)
    const text = fs.readFileSync(srcAbs, 'utf8')
    const re = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g
    let m
    while ((m = re.exec(text))) {
      if (!m[1].endsWith('.js')) continue
      const abs = path.resolve(path.dirname(srcAbs), m[1])
      const relNorm = path.relative(PLUGIN, abs).replace(/\\/g, '/')
      if (relNorm.startsWith('src/') && !closure.has(relNorm)) queue.push(relNorm)
    }
  }
  const nm = path.join(sandbox, 'node_modules', 'qrcode')
  fs.mkdirSync(nm, { recursive: true })
  fs.writeFileSync(path.join(nm, 'package.json'), JSON.stringify({ name: 'qrcode', version: '0.0.0-e2e-stub', main: 'index.js' }))
  fs.writeFileSync(path.join(nm, 'index.js'), 'module.exports = { toString: async () => "" }')
  const constPath = path.join(sandbox, 'src', 'host', 'const.js')
  const constSrc = fs.readFileSync(constPath, 'utf8')
  if (constSrc.indexOf("const name = 'browserctl'") === -1) throw new Error('const.js name 常量未找到,改名失败')
  fs.writeFileSync(constPath, constSrc.replace("const name = 'browserctl'", "const name = 'browserctl-e2e'"))
  fs.writeFileSync(path.join(sandbox, 'browserctl.py'), 'pass\n') // runBrowserctlAsync('stop') 的无副作用桩
  fs.writeFileSync(path.join(sandbox, 'browserctl_state.json'), '{}')

  ;(async () => {
    globalThis.__DSHREMOTE_VERSION__ = '1.0.97' // src 直跑无构建注入,手动给 VERSION
    const { ROUTES } = await import(pathToFileURL(path.join(sandbox, 'src', 'host', 'routes', 'plugin.js')).href)
    const handler = ROUTES['/browserctl/api/update-import']
    const status = ROUTES['/browserctl/api/update-apply/status']
    check('route registered in sandbox', typeof handler, 'function')

    // ① GET → 405
    check('GET -> 405', (await call(handler, 'GET', null)).code, 405)

    // ② 空 body → 400
    {
      const r = await call(handler, 'POST', Buffer.alloc(0))
      check('empty body -> 400', r.code, 400)
      checkIncludes('empty body message', r.body, '没有收到文件内容')
    }

    // ③ 非 zip 字节 → 422(魔数快检,不进解包)
    {
      const r = await call(handler, 'POST', Buffer.from('MZ.this is definitely not a zip file'))
      check('garbage -> 422', r.code, 422)
      checkIncludes('garbage message', r.body, '不是 zip 安装包')
    }

    // ④ 损坏 zip(PK 魔数但中央目录缺失)→ 真 Python 解包失败 → 500
    {
      const junk = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(2048, 0x41)])
      const r = await call(handler, 'POST', junk)
      check('corrupt zip -> 500', r.code, 500)
      checkIncludes('corrupt zip message', r.body, '解包失败')
    }

    // ⑤ 合法 zip 但无插件包根 → 422
    {
      const dir = path.join(root, 'noroot')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'readme.txt'), 'just a txt')
      const r = await call(handler, 'POST', mkZip(dir, path.join(root, 'noroot.zip')))
      check('no package root -> 422', r.code, 422)
      checkIncludes('no root message', r.body, '找不到插件包根')
    }

    // ⑥ 旧版本包 → 422(版本门槛)
    {
      const dir = path.join(root, 'oldpkg')
      mkStaging(dir, '0.0.9', false)
      const r = await call(handler, 'POST', mkZip(dir, path.join(root, 'old.zip')))
      check('older version -> 422', r.code, 422)
      checkIncludes('older version message', r.body, '比当前版本')
    }

    // ⑦ 合法包(同版本+金丝雀)→ 200,字节走完全链落进沙箱
    {
      const dir = path.join(root, 'okpkg')
      mkStaging(dir, '1.0.97', true)
      const zip = mkZip(dir, path.join(root, 'ok.zip'))
      const r = await call(handler, 'POST', zip)
      check('valid zip -> 200', r.code, 200)
      check('payload ok', r.j && r.j.ok, true)
      check('updatedVersion', r.j && r.j.updatedVersion, '1.0.97')
      check('sameVersion flagged', r.j && r.j.sameVersion, true)
      check('restartRequired', r.j && r.j.restartRequired, true)
      check('filesCopied >= 4', r.j && r.j.filesCopied >= 4, true)
      checkIncludes('sameVersion warning', r.body, '已按修复方式重新安装')
      checkIncludes('canary reached sandbox lib', fs.readFileSync(path.join(sandbox, 'src', 'lib', 'client.js'), 'utf8'), 'E2E-CANARY-1.0.97')
      check('package.json overwritten', JSON.parse(fs.readFileSync(path.join(sandbox, 'src', 'package.json'), 'utf8')).version, '1.0.97')
      check('browserctl.py overwritten', fs.readFileSync(path.join(sandbox, 'src', 'browserctl.py'), 'utf8'), 'pass\n')
    }

    // ⑧ 共享进度快照:done + applying=false(与 /update-apply/status 同源)
    {
      const res = fakeRes()
      await status(fakeReq('GET', null), res, new URL('http://127.0.0.1/browserctl/api/update-apply/status'))
      const j = JSON.parse(res.body)
      check('progress phase done', j.phase, 'done')
      check('progress applying=false', j.applying, false)
    }

    fs.rmSync(root, { recursive: true, force: true })
    if (bad) {
      console.error('[update-import-e2e] FAIL: ' + bad + ' 项未过')
      process.exit(1)
    }
    console.log('[update-import-e2e] OK: 上传→魔数→Python解包→校验→覆盖 全链 8 组通过')
  })().catch((e) => { console.error('[update-import-e2e] FAIL:', e && e.message || e); process.exit(1) })
}

main()
