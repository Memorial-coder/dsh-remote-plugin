// 每个消费者独占一条轮询。上一轮完成后才排下一轮；显式刷新取消旧读，
// 不让操作前的迟到结果盖掉操作后的状态。任务返回 false 表示本轮后永久停止。
export function startPoll(intervalMs, task) {
  let stopped = false
  let next = null
  let deadline = null
  let current = null

  function cancel() {
    clearTimeout(next)
    clearTimeout(deadline)
    current?.abort()
    current = null
  }
  function stop() {
    stopped = true
    cancel()
  }
  async function refresh() {
    if (stopped) return
    cancel()
    const req = new AbortController()
    current = req
    // 网络中断时不能因一直等不到响应而冻结后续轮询。
    deadline = setTimeout(() => req.abort(), 20000)
    let keep = true
    try { keep = (await task(req.signal)) !== false } catch { /* 暂时失败，下轮重试 */ }
    if (current !== req) return
    clearTimeout(deadline)
    current = null
    if (!keep) { stop(); return }
    next = setTimeout(refresh, intervalMs)
  }
  refresh()
  return { refresh, stop }
}
