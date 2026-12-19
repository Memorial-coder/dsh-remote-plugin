// R-23：自更新下载物必须通过 SHA-256 与大小校验，缺摘要 fail-closed。
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { normalizeReleaseSha256, verifyUpdateDownload, fetchLatestRelease } from '../src/host/update.js'

const body = Buffer.from('signed-test-package-v1')
const good = crypto.createHash('sha256').update(body).digest('hex')

test('normalizeReleaseSha256 接受裸 hex 与 GitHub digest，拒绝畸形值', () => {
  assert.equal(normalizeReleaseSha256(good), good)
  assert.equal(normalizeReleaseSha256('SHA256:' + good.toUpperCase()), good)
  assert.equal(normalizeReleaseSha256('sha1:' + good), '')
  assert.equal(normalizeReleaseSha256('not-a-hash'), '')
  assert.equal(normalizeReleaseSha256(''), '')
})

test('正确摘要与大小允许进入后续解包阶段', () => {
  const r = verifyUpdateDownload(body, { zipSha256: good, zipSize: body.length })
  assert.equal(r.ok, true)
  assert.equal(r.sha256, good)
})

test('大小匹配但更新源没给摘要也必须拒绝', () => {
  const r = verifyUpdateDownload(body, { zipSize: body.length })
  assert.equal(r.ok, false)
  assert.match(r.error, /未提供 SHA-256/)
})

test('摘要被篡改时拒绝，即使大小完全一致', () => {
  const bad = good.slice(0, 63) + (good.endsWith('0') ? '1' : '0')
  const r = verifyUpdateDownload(body, { zipSha256: bad, zipSize: body.length })
  assert.equal(r.ok, false)
  assert.match(r.error, /SHA-256 校验不符/)
})

test('摘要正确但大小不符仍拒绝', () => {
  const r = verifyUpdateDownload(body, { zipSha256: good, zipSize: body.length + 1 })
  assert.equal(r.ok, false)
  assert.match(r.error, /大小校验不符/)
})

test('digest 形态缺失时不会误放行', () => {
  const r = verifyUpdateDownload(body, { zipSha256: 'sha256:not-valid', zipSize: body.length })
  assert.equal(r.ok, false)
})

test('官网 zips[0].sha256 进入 release 元数据', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      version: '9.9.9', download_url: '/api/plugin/download/test.zip',
      zips: [{ size: body.length, sha256: good }],
    }),
  })
  try {
    const rel = await fetchLatestRelease()
    assert.equal(rel.source, 'official-api')
    assert.equal(rel.zipSha256, good)
    assert.equal(rel.zipSize, body.length)
  } finally {
    globalThis.fetch = original
  }
})

test('GitHub 资产 digest 进入 release 元数据', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    if (calls === 1) throw new Error('official unavailable')
    return {
      ok: true,
      json: async () => ({
        tag_name: 'v9.9.9', body: '',
        assets: [{ name: 'dsh-remote-plugin-9.9.9.zip', browser_download_url: 'https://example.invalid/x.zip', size: body.length, digest: 'sha256:' + good }],
      }),
    }
  }
  try {
    const rel = await fetchLatestRelease()
    assert.equal(rel.source, 'github')
    assert.equal(rel.zipSha256, good)
    assert.equal(rel.zipSize, body.length)
  } finally {
    globalThis.fetch = original
  }
})

test('官网缺摘要时回退同版 GitHub digest，不提前返回', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    if (calls === 1) {
      return {
        ok: true,
        json: async () => ({
          version: '9.9.9', download_url: '/api/plugin/download/test.zip',
          zips: [{ size: body.length, url: '/api/plugin/download/test.zip' }],
        }),
      }
    }
    return {
      ok: true,
      json: async () => ({
        tag_name: 'v9.9.9', body: '',
        assets: [{ name: 'dsh-remote-plugin-9.9.9.zip', browser_download_url: 'https://example.invalid/x.zip', size: body.length, digest: 'sha256:' + good }],
      }),
    }
  }
  try {
    const rel = await fetchLatestRelease()
    assert.equal(calls, 2)
    assert.equal(rel.source, 'github')
    assert.equal(rel.zipSha256, good)
    assert.equal(rel.zipSize, body.length)
  } finally {
    globalThis.fetch = original
  }
})

test('官网版本更高且缺摘要时不降级到旧 GitHub Release', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    if (calls === 1) {
      return {
        ok: true,
        json: async () => ({ version: '10.0.0', download_url: '/new.zip', zips: [{ size: body.length }] }),
      }
    }
    return {
      ok: true,
      json: async () => ({
        tag_name: 'v9.9.9', body: '',
        assets: [{ name: 'dsh-remote-plugin-9.9.9.zip', browser_download_url: 'https://example.invalid/old.zip', size: body.length, digest: 'sha256:' + good }],
      }),
    }
  }
  try {
    const rel = await fetchLatestRelease()
    assert.equal(rel.latest, '10.0.0')
    assert.equal(rel.source, 'official-api')
    assert.equal(rel.zipSha256, '')
    assert.equal(verifyUpdateDownload(body, rel).ok, false)
  } finally {
    globalThis.fetch = original
  }
})
