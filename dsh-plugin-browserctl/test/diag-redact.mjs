// R-4：插件诊断导出/复制内容不得泄漏这些 CANARY 形态。
import test from 'node:test'
import assert from 'node:assert/strict'
import { diagRedact } from '../src/host/gate-readers.js'

const cases = [
  ['"access_token":"CANARY_A1"', 'CANARY_A1'],
  ['frp_token=CANARY_A2', 'CANARY_A2'],
  ['refresh_token: CANARY_A3', 'CANARY_A3'],
  ['https://example.invalid/p/1/browserctl-gate/pair/claim?g=CANARY_A4', 'CANARY_A4'],
  ['GET /api/remote.mux?ticket=CANARY_A5', 'CANARY_A5'],
  ['cookie=CANARY_A6', 'CANARY_A6'],
  ['Authorization: Basic CANARY_A7', 'CANARY_A7'],
  ['sshpass -p CANARY_A8', 'CANARY_A8'],
  ['sessid=CANARY_A9', 'CANARY_A9'],
  ['X-BC-Admin: CANARY_A10', 'CANARY_A10'],
  ['x-api-key: CANARY_A11', 'CANARY_A11'],
  ['ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'],
]

test('敏感键/票据/凭据头/base32 全部脱敏', () => {
  for (const [input, canary] of cases) {
    const out = diagRedact(input)
    assert.ok(!out.includes(canary), `${input} -> ${out}`)
  }
})

test('IPv4 尾点与文件名同样打码，UA 版本号不误掩', () => {
  assert.equal(diagRedact('8.8.8.8.'), '8.8.x.x.')
  assert.equal(diagRedact('dump-203.0.113.5.txt'), 'dump-203.0.x.x.txt')
  assert.equal(diagRedact('Chrome/157.0.0.0'), 'Chrome/157.0.0.0')
})
