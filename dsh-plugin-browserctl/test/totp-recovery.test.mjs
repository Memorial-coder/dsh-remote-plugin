// 插件侧恢复码生成（2026-12-24）：8 个一次性码，落盘记录只有 salt+hash+usedAt。
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { totpRecoveryGenerate, totpRecoveryRemaining } from '../src/host/gate-readers.js'

test('生成 8 个 XXXX-XXXX 恢复码且记录不含明文', () => {
  const { record, codes } = totpRecoveryGenerate()
  assert.equal(codes.length, 8)
  assert.equal(new Set(codes).size, 8)
  assert.ok(codes.every(c => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c)))
  assert.equal(record.codes.length, 8)
  assert.equal(totpRecoveryRemaining(record), 8)
  const dump = JSON.stringify(record)
  for (const c of codes) {
    assert.equal(dump.includes(c), false)
    assert.equal(dump.includes(c.replace('-', '')), false)
  }
})

test('摘要与闸机 Python 的 PBKDF2-HMAC-SHA256 参数及格式一致', () => {
  const { record, codes } = totpRecoveryGenerate()
  const salt = Buffer.from(record.salt, 'hex')
  for (let i = 0; i < codes.length; i++) {
    const norm = codes[i].replace('-', '')
    const got = crypto.pbkdf2Sync(norm, salt, record.iterations, 32, 'sha256').toString('hex')
    assert.equal(record.codes[i].hash, got)
    assert.equal(record.codes[i].usedAt, 0)
  }
  assert.equal(record.version, 1)
})
