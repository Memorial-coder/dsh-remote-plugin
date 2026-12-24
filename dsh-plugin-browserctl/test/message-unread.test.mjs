// 插件消息未读口径（2026-12-24）：登录态只看服务端 read，不被旧的本地水位顶掉。
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMsgEntries } from '../src/client/fmt.js'
import { MSG_SEEN_KEY, msgLocalReadIds, msgSaveLocalReadIds } from '../src/client/const.js'

const mem = {}
globalThis.window = {
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null },
    setItem(k, v) { mem[k] = String(v) },
  },
}

test('ignoreLocalSeen=true（登录态）不用旧本地水位覆盖服务端 read', () => {
  window.localStorage.setItem(MSG_SEEN_KEY, '10000')
  const msgs = [{ id: 'm1', createdAt: 500, read: false, kind: 'personal' }]
  assert.equal(buildMsgEntries(msgs, [])[0].unread, false)
  assert.equal(buildMsgEntries(msgs, [], true)[0].unread, true)
  assert.equal(buildMsgEntries([{ ...msgs[0], read: true }], [], true)[0].unread, false)
})

test('访客逐条已读 id 列表只认字符串、持久化并可读回', () => {
  msgSaveLocalReadIds(new Set(['m1', 'm2']))
  const ids = msgLocalReadIds()
  assert.equal(ids.has('m1'), true)
  assert.equal(ids.has('m2'), true)
  assert.equal(ids.has('m3'), false)
  window.localStorage.setItem('dsh_msg_local_read_browserctl', '{bad json')
  assert.equal(msgLocalReadIds().size, 0)
})
