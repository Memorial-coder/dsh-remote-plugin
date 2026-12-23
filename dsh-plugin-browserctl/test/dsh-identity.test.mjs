/* 2026-12-23 用户 546944171（官方 DSH 0.3.0-rc.4，自定义数据根 D:\DSH）。
 *
 * 旧代码用 basename(dataRoot).startsWith('.') 当防呆，把非点开头的 DSH_HOME 挡掉
 * → BC_DSH_CRED 不注入 → 闸机回退 ~/.dsh 找不到凭据 → bootstrap/claim SystemExit
 * → DSH 自己返回 401「Connect to this Host」，App 误判配对失效反复重载。
 *
 * 回归：DSH_HOME / DSH_PROFILE_DIR 指向非点开头数据根时都要注入；旧默认点目录
 * 照旧；没有凭据文件不注入；宿主没给 env 时按插件安装位置反推。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const srcFile = path.join(here, '..', 'src', 'host', 'dsh-identity.js')
const tmpRoot = mkdtempSync(path.join(here, '.tmp-dsh-identity-'))
let seq = 0

const ENV_KEYS = ['DSH_HOME', 'DSH_PROFILE_DIR', 'BC_DSH_CRED', 'BC_DSH_PORT', 'BC_DSH_ORIGIN', 'BC_DSH_HOST_PID']

async function withEnv(patch, fn) {
  const saved = {}
  for (const k of ENV_KEYS) saved[k] = process.env[k]
  for (const k of ENV_KEYS) delete process.env[k]
  for (const [k, v] of Object.entries(patch)) process.env[k] = v
  try {
    return await fn()
  } finally {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  }
}

async function loadAndPatch(moduleUrl) {
  seq += 1
  const mod = await import(moduleUrl + (moduleUrl.includes('?') ? '&' : '?') + 'case=' + seq)
  mod.rememberWebServer({ getOrigin: () => 'http://127.0.0.1:59321' })
  return mod
}

function makeDataRoot(name, withCred = true) {
  const root = path.join(tmpRoot, name)
  mkdirSync(path.join(root, 'profiles', 'desktop'), { recursive: true })
  if (withCred) writeFileSync(path.join(root, '.credentials.yaml'), 'client-connection: {}\n')
  return root
}

test.after(() => {
  try { rmSync(tmpRoot, { recursive: true, force: true }) } catch {}
})

test('DSH_HOME 指向非点开头数据根（D:\\DSH 形态）也注入 BC_DSH_CRED', async () => {
  const root = makeDataRoot('custom-dsh')
  await withEnv({ DSH_HOME: root }, async () => {
    const mod = await loadAndPatch(pathToFileURL(srcFile).href)
    assert.equal(process.env.BC_DSH_CRED, path.join(root, '.credentials.yaml'))
    assert.equal(mod.dshBindingInfo().pinned, true)
    assert.equal(mod.dshBindingInfo().credDir, 'custom-dsh')
  })
})

test('DSH_PROFILE_DIR 上两级是非点开头数据根时也注入', async () => {
  const root = makeDataRoot('custom-profile-root')
  const profileDir = path.join(root, 'profiles', 'desktop')
  await withEnv({ DSH_PROFILE_DIR: profileDir }, async () => {
    await loadAndPatch(pathToFileURL(srcFile).href)
    assert.equal(process.env.BC_DSH_CRED, path.join(root, '.credentials.yaml'))
  })
})

test('旧的隐藏目录数据根（~/.dsh 形态）照旧注入', async () => {
  const root = makeDataRoot('.dsh')
  await withEnv({ DSH_HOME: root }, async () => {
    await loadAndPatch(pathToFileURL(srcFile).href)
    assert.equal(process.env.BC_DSH_CRED, path.join(root, '.credentials.yaml'))
  })
})

test('数据根下没有 .credentials.yaml 时不注入', async () => {
  const root = makeDataRoot('no-cred', false)
  await withEnv({ DSH_HOME: root }, async () => {
    await loadAndPatch(pathToFileURL(srcFile).href)
    assert.equal(process.env.BC_DSH_CRED, undefined)
  })
})

test('宿主没给 DSH_HOME/DSH_PROFILE_DIR 时，按插件安装位置（profiles/<id>/node_modules/...）反推', async () => {
  const root = makeDataRoot('module-fallback')
  const pluginLib = path.join(root, 'profiles', 'desktop', 'node_modules', 'dsh-plugin-browserctl', 'lib')
  mkdirSync(pluginLib, { recursive: true })
  const copied = path.join(pluginLib, 'dsh-identity.mjs')
  copyFileSync(srcFile, copied)
  await withEnv({}, async () => {
    await loadAndPatch(pathToFileURL(copied).href)
    assert.equal(process.env.BC_DSH_CRED, path.join(root, '.credentials.yaml'))
  })
})

test('安装位置反推要同时看到 profiles/ 和 .credentials.yaml，不认碰巧存在的凭据文件', async () => {
  const root = path.join(tmpRoot, 'bare-root')
  mkdirSync(root, { recursive: true })
  writeFileSync(path.join(root, '.credentials.yaml'), 'client-connection: {}\n')
  const lib = path.join(root, 'some', 'nested', 'install', 'lib')
  mkdirSync(lib, { recursive: true })
  const copied = path.join(lib, 'dsh-identity.mjs')
  copyFileSync(srcFile, copied)
  await withEnv({}, async () => {
    await loadAndPatch(pathToFileURL(copied).href)
    assert.equal(process.env.BC_DSH_CRED, undefined)
  })
})
