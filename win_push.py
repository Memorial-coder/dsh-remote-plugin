#!/usr/bin/env python3
"""
Windows 推送驻留 —— 长轮询闸机 push-poll 端点, 以 Windows 通知中心弹窗展示推送。

生命周期: 由插件 index.js 通过 spawn 启动, 随 DSH 进程终止而结束。
鉴权: 使用本机管理令牌 (X-BC-Admin), 无需 bc-gate Cookie (因闸机在本机 127.0.0.1)。

依赖: Python 标准库 + pywin32 (已安装于本机)。
"""

import json
import os
import signal
import subprocess
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path

HERE = Path(__file__).resolve().parent

STATE_FILE = HERE / "browserctl_pushwin_state.json"
ADMIN_TOKEN_FILE = HERE / "browserctl_admin_token"
TOAST_PS1 = HERE / "push_toast.ps1"

def _fwd_port():
    """闸机端口每轮现算:① BC_FWD_PORT 环境变量 → ② 本目录 browserctl_state.json 的 fwd_port → ③ 3080。
    不在 import 时冻结:闸机端口避让/重启换端口后,下一轮轮询自动跟上,通知不再静默失联。"""
    env = os.environ.get("BC_FWD_PORT")
    if env:
        try:
            p = int(str(env).strip())
            if 0 < p < 65536:
                return p
        except (TypeError, ValueError):
            pass
    try:
        p = int(json.loads((HERE / "browserctl_state.json").read_text(encoding="utf-8")).get("fwd_port") or 0)
        if 0 < p < 65536:
            return p
    except Exception:
        pass
    return 3080

# 轮询节奏 —— 与 Android PushService 对齐
POLL_OK_SEC = 15.0       # 正常间隔 (15s)
POLL_SLOW_SEC = 60.0     # push_enabled=false 时慢轮询
BACKOFF_SECS = [30, 60, 120, 300]  # 指数退避

# ---- 状态管理 ----

def read_admin_token():
    """读取本机管理令牌。文件缺失时返回 None (闸机未运行/未初始化)。"""
    try:
        return ADMIN_TOKEN_FILE.read_text(encoding="utf-8").strip()
    except Exception:
        return None


def load_state():
    """加载上次已消费的 push id。"""
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_state(state):
    """原子写入状态。"""
    tmp = STATE_FILE.with_name(STATE_FILE.name + ".tmp")
    try:
        tmp.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
        tmp.replace(STATE_FILE)
        return True
    except Exception:
        try:
            tmp.unlink(missing_ok=True)
        except Exception:
            pass
        return False


# ---- 推送轮询 ----

def poll(last_id):
    """长轮询 push-poll 端点, 返回 (items_list, enabled_bool, since_int) 或 None。"""
    token = read_admin_token()
    if not token:
        return None
    url = f"http://127.0.0.1:{_fwd_port()}/browserctl-gate/push-poll?last={last_id}"
    req = urllib.request.Request(url)
    req.add_header("X-BC-Admin", token)
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            if resp.status != 200:
                return None
            body = resp.read().decode("utf-8")
            j = json.loads(body)
            if not j.get("ok"):
                return None
            return j.get("items", []), j.get("enabled", False), j.get("since", 0)
    except (urllib.error.URLError, urllib.error.HTTPError,
            ConnectionError, TimeoutError, OSError):
        return None
    except json.JSONDecodeError:
        return None


# ---- Windows 原生弹窗 ----

def show_toast(title, body):
    """通过 PowerShell Forms.NotifyIcon 弹窗显示 Windows 原生通知。"""
    if not TOAST_PS1.exists():
        return False
    try:
        done = subprocess.run(
            ["powershell", "-ExecutionPolicy", "Bypass", "-NoProfile", "-STA",
             "-File", str(TOAST_PS1),
             "-Title", str(title or "")[:64],
             "-Body", str(body or "")[:256]],
            timeout=10,
            capture_output=True,
        )
        return done.returncode == 0
    except Exception:
        return False


def _pending_items(raw_items, last_id):
    """只处理水位之后的通知，按 id 升序；水位只在成功显示后推进。"""
    by_id = {}
    for item in raw_items or []:
        if not isinstance(item, dict):
            continue
        try:
            nid = int(item.get("id") or 0)
        except (TypeError, ValueError):
            continue
        if nid > last_id:
            by_id[nid] = item
    return [(nid, by_id[nid]) for nid in sorted(by_id)]


def _compose_toast(items):
    """积压合并成一条摘要，避免每条通知阻塞 PowerShell 3 秒形成数分钟延迟。"""
    if len(items) == 1:
        item = items[0][1] if isinstance(items[0], tuple) else items[0]
        return str(item.get("title") or "")[:64], str(item.get("body") or "")[:256]
    latest = items[-1][1] if isinstance(items[-1], tuple) else items[-1]
    title = "DSH Remote · %d 条新通知" % len(items)
    latest_title = " ".join(str(latest.get("title") or "").split())
    latest_body = " ".join(str(latest.get("body") or "").split())
    recent = latest_title + ("：" if latest_title and latest_body else "") + latest_body
    body = "已合并 %d 条通知" % len(items)
    if recent:
        body += "；最新：" + recent
    return title[:64], body[:256]


# ---- 主循环 ----

LOCK_FILE = HERE / "browserctl_pushwin.lock"


def acquire_lock():
    """单实例守卫:锁文件被占用说明已有驻留在跑,直接退出。返回锁文件句柄或 None。"""
    import msvcrt
    try:
        fh = open(LOCK_FILE, "a+")
        try:
            msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            fh.close()
            return None
        fh.seek(0)
        fh.truncate()
        fh.write(str(os.getpid()))
        fh.flush()
        return fh
    except Exception:
        return None


def main():
    running = True

    def shutdown(_sig, _frame):
        nonlocal running
        running = False

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)

    lock_fh = acquire_lock()
    if lock_fh is None:
        # 已有实例在跑(同机重复 spawn 无害但浪费),静默退出
        return

    state = load_state()
    first_run = "last_id" not in state
    last_id = state.get("last_id", 0)
    saved_id = last_id if not first_run else None
    backoff_idx = 0

    while running:
        result = poll(last_id)

        if result is None:
            # 网络错误 / 鉴权失败 → 指数退避
            wait = BACKOFF_SECS[min(backoff_idx, len(BACKOFF_SECS) - 1)]
            backoff_idx += 1
            _sleep(wait, running_ref=lambda: running)
            continue

        items, enabled, since = result
        backoff_idx = 0  # 成功 → 重置退避

        try:
            since = int(since or 0)
        except (TypeError, ValueError):
            since = 0
        # 闸机状态重置后 since 会回退；以服务端最新游标为准重建基线，
        # 否则客户端一直带更大的 last 请求，新通知永远收不到。
        if since < last_id:
            last_id = since

        if first_run:
            # 首次运行不回放历史推送(否则一启动弹几十条旧通知),只记住当前水位。
            first_run = False
            last_id = since
        elif not enabled:
            # 推送总开关关闭: 慢轮询, 记录最新 seq 但不弹通知
            if since > 0 and since != last_id:
                last_id = since
        else:
            # 一轮积压合并为一次弹窗；失败不推进水位，下一轮仍会从旧水位重试。
            pending = _pending_items(items, last_id)
            if pending:
                title, body = _compose_toast(pending)
                if (title or body) and show_toast(title, body):
                    last_id = pending[-1][0]
                elif title or body:
                    print("[win_push] 通知显示失败，保留水位待重试", flush=True)

        # 公共尾部：本轮推进了水位（或上次写盘失败）就补写；空回包也会重试上次失败的落盘。
        if saved_id is None or last_id != saved_id:
            if save_state({"last_id": last_id}):
                saved_id = last_id

        if not enabled:
            _sleep(POLL_SLOW_SEC, running_ref=lambda: running)
        else:
            _sleep(POLL_OK_SEC, running_ref=lambda: running)


def _sleep(sec, running_ref=None):
    """可中断的睡眠 (每 100ms 检查一次 running 标志)。"""
    steps = int(sec * 10)
    for _ in range(steps):
        if running_ref is not None and not running_ref():
            return
        time.sleep(0.1)


if __name__ == "__main__":
    main()
