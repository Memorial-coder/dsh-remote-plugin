// 重启门纯逻辑回归(2026-12-19,kb/34.7):版本握手判定的正反例。
// 场景=一键/导入自更新后「磁盘已新、内存还旧」,client 比对 host 版本决定是否降级。
import assert from 'node:assert/strict'
import { hostVersionMismatch, HOST_VERSION_FIELD_SINCE } from '../src/client/const.js'

// 同版本:不拦(正常态)
assert.equal(hostVersionMismatch('1.1.21', '1.1.21'), false)
// client 新、host 旧(带字段):拦 —— 本条修的事故形态
assert.equal(hostVersionMismatch('1.1.21', '1.1.20'), true)
// client 旧、host 新(异常态):版本不等一律拦
assert.equal(hostVersionMismatch('1.1.20', '1.1.21'), true)
// 旧 host 不带字段:client 低于字段引入版(1.1.22)不拦,达到即拦(边界=字段引入版自身)
assert.equal(hostVersionMismatch('1.1.20', ''), false)
assert.equal(hostVersionMismatch('1.1.21', ''), false)
assert.equal(hostVersionMismatch('1.1.22', ''), true)
assert.equal(hostVersionMismatch('1.1.99', ''), true)
assert.equal(hostVersionMismatch('1.2.0', ''), true)
// 进位边界:1.1.21 判定用的阈值就是字段引入版
assert.equal(hostVersionMismatch('1.1.21', '1.1.21'), false)
// dev/空版本不拦(开发构建/未知态)
assert.equal(hostVersionMismatch('dev', ''), false)
assert.equal(hostVersionMismatch('', '1.1.20'), false)
// 字段引入版本常量
assert.equal(HOST_VERSION_FIELD_SINCE, '1.1.22')
console.log('restart-gate: all assertions passed')
