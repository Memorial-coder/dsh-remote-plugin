// 强更线多源兜底回归（2026-12-25）：官网接口短暂失败 → GitHub 兜底时不能把
// 已知 min_supported_version_code 当 0 冲掉；官网明确下发 0 时才允许解除。
import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchLatestRelease } from '../src/host/update.js'

const OFFICIAL = 'https://remote.ymzcc.com/dsh-remote/api/plugin/version'
const GITHUB = 'https://api.github.com/repos/Memorial-coder/dsh-remote-plugin/releases/latest'
const realFetch = globalThis.fetch
test.after(() => { globalThis.fetch = realFetch })

function reply(obj) {
  return { ok: true, status: 200, async json() { return obj } }
}
function officialOk(minCode) {
  return {
    version: '1.1.44',
    download_url: '/dsh-remote/api/plugin/download/dsh-remote-plugin-1.1.44.zip',
    release_notes: '- front',
    sha256: 'a'.repeat(64),
    zip_size: 12,
    min_supported_version_code: minCode,
  }
}
function githubOk() {
  return {
    tag_name: 'v1.1.45',
    body: '- github fallback',
    assets: [{
      name: 'dsh-remote-plugin-1.1.45.zip',
      browser_download_url: 'https://example.invalid/dsh-remote-plugin-1.1.45.zip',
      size: 13,
      digest: 'sha256:' + 'b'.repeat(64),
    }],
  }
}

test('官网成功后官网短暂失败，GitHub 兜底仍保留已下发的强更线', async () => {
  globalThis.fetch = async (url) => reply(url === OFFICIAL ? officialOk(10143) : githubOk())
  let rel = await fetchLatestRelease({ secretToken: '' })
  assert.equal(rel.source, 'official-api')
  assert.equal(rel.minCode, 10143)

  globalThis.fetch = async (url) => {
    if (url === OFFICIAL) throw new Error('official down')
    return reply(githubOk())
  }
  rel = await fetchLatestRelease({ secretToken: '' })
  assert.equal(rel.source, 'github')
  assert.equal(rel.latest, '1.1.45')
  assert.equal(rel.minCode, 10143, '兜底响应不能把官网已下发的强更线冲成 0')
})

test('官网明确下发 0 后才解除强更线，随后兜底保持 0', async () => {
  globalThis.fetch = async (url) => reply(url === OFFICIAL ? officialOk(0) : githubOk())
  let rel = await fetchLatestRelease({ secretToken: '' })
  assert.equal(rel.minCode, 0)

  globalThis.fetch = async (url) => {
    if (url === OFFICIAL) throw new Error('official down')
    return reply(githubOk())
  }
  rel = await fetchLatestRelease({ secretToken: '' })
  assert.equal(rel.source, 'github')
  assert.equal(rel.minCode, 0)
})
