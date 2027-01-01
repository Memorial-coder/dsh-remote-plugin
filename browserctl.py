# -*- coding: utf-8 -*-
"""
browserctl.py — DeepSeek 助手 Web 面板穿透工具(DSH 远程助手)

链路: DSH Web(127.0.0.1:随机端口)
      ← 本地闸机(127.0.0.1:3080, TOTP 2FA + 会话 Cookie, 自动探测 DSH 端口)
      → frpc 隧道(服务器 17901)
      → Nginx 反代(https://remote.ymzcc.com/p/17901/)
      → DSH 自带签名 Cookie 鉴权(密钥持久化于 ~/.dsh/.credentials.yaml)

闸机鉴权(仿 Claude 遥控 2FA 体系):
  - RFC 6238 TOTP(30s/6位,±1 窗口),密钥 base32 存 state 的 totp_secret
  - 防重放:同码 90s 内只认一次;防爆破:同 IP 连错 5 次冻结 15 分钟
  - 验证通过种 bc-gate 会话 Cookie(30 天),设备会话可整体踢下线

用法:
  python browserctl.py detect    # 探测当前 DSH Web 端口
  python browserctl.py mint      # 铸造 30 天有效的远程访问 Cookie(打印控制台导入片段)
  python browserctl.py fwd       # 前台运行本地闸机(一般由 start 后台拉起)
  python browserctl.py start     # 一键: 探测+后台闸机+frpc 隧道+打印访问信息
  python browserctl.py pair      # 生成一次性配对链接(60s/仅一次,扫码即配对)
  python browserctl.py status    # 查看各组件状态
  python browserctl.py stop      # 停止闸机与 frpc
  python browserctl.py totp enable|disable|reset|uri   # 2FA 管理(命令行)
  python browserctl.py nginx     # 服务器端安装/更新 密钥链接 + 引导页(幂等)
  python browserctl.py upload    # 仅上传 dsh-auth.html 引导页
"""
import argparse
import base64
import hashlib
import hmac
import http.client
import ipaddress
import json
import os
import platform
import random
import re
import secrets as _secrets
import signal
import socket
import struct
import subprocess
import select
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import zlib
from collections import OrderedDict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import socketserver  # noqa: F401  (保留给历史兼容)

# kb/06 第 39 条(2026-11-18):Windows 控制台/管道默认 GBK,print 含 U+FFFD
# (解码替换符,常见于畸形请求行/UA 的 errors=replace 产物)的内容会抛
# UnicodeEncodeError 直接打死闸机进程——当晚连环重启、公网端口漂移、手机端
# 「设备签名校验失败→配对已失效」的元凶之一。启动即把标准流改成
# errors=replace:编码不了的字符降级为 ? 而不是崩进程。
for _std_stream in (sys.stdout, sys.stderr):
    try:
        _std_stream.reconfigure(errors="replace")
    except Exception:
        pass
del _std_stream

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


def _pick_frpc_binary():
    """按运行平台挑 frpc 可执行文件(Linux 支持,2027-01-01)。

    - Windows: 随包 frpc.exe
    - Linux x86_64 / aarch64: 随包 frpc-linux-amd64 / frpc-linux-arm64
    - 其它平台(或 Linux 其它架构): 用户自备的 frpc
    - BC_FRPC_BIN 可显式覆盖(测试/排障)
    """
    override = os.environ.get("BC_FRPC_BIN")
    if override:
        return Path(override)
    if os.name == "nt":
        return HERE / "frpc.exe"
    arch = (platform.machine() or "").strip().lower()
    arch = {"x86_64": "amd64", "amd64": "amd64",
            "aarch64": "arm64", "arm64": "arm64"}.get(arch, "")
    cands = []
    if arch:
        cands.append(HERE / ("frpc-linux-%s" % arch))
    cands.append(HERE / "frpc")   # 用户自备(macOS / 其它架构)沿用旧约定
    for cand in cands:
        if cand.exists():
            return cand
    return cands[0]


FRPC = _pick_frpc_binary()


def _ensure_frpc_executable():
    """POSIX: 确保 frpc 有执行位(zip 解包 / 网页更新后常见 0644)。失败留给 spawn 报错。"""
    if os.name == "nt":
        return
    try:
        if FRPC.exists() and not os.access(str(FRPC), os.X_OK):
            os.chmod(str(FRPC), 0o755)
    except OSError:
        pass


def _linux_listen_table():
    """Linux /proc/net/tcp(4|6) 的 LISTEN 表 -> [(port, inode, loopback_reachable)]。"""
    out = []
    for fn, fam in (("/proc/net/tcp", 4), ("/proc/net/tcp6", 6)):
        try:
            with open(fn, "r", encoding="ascii", errors="replace") as fh:
                next(fh, None)
                for line in fh:
                    f = line.split()
                    if len(f) < 10 or f[3] != "0A":
                        continue
                    try:
                        addr_hex, port_hex = f[1].rsplit(":", 1)
                        port = int(port_hex, 16)
                        inode = f[9]
                        if fam == 4:
                            raw = struct.pack("<I", int(addr_hex, 16))
                            reach = raw[0] == 127 or raw == b"\x00\x00\x00\x00"
                        else:
                            reach = int(addr_hex, 16) == 0  # [::] 通配
                    except (ValueError, struct.error):
                        continue
                    out.append((port, inode, bool(reach)))
        except OSError:
            continue
    return out


def _linux_pids_for_inodes(inodes):
    """Linux: socket inode 集合 -> 持有它的 pid 集合(扫描 /proc/<pid>/fd)。"""
    wanted = set(str(x) for x in inodes if x)
    pids = set()
    if not wanted:
        return pids
    try:
        names = os.listdir("/proc")
    except OSError:
        return pids
    for name in names:
        if not name.isdigit():
            continue
        fddir = "/proc/%s/fd" % name
        try:
            fds = os.listdir(fddir)
        except OSError:
            continue
        for fd in fds:
            try:
                target = os.readlink(fddir + "/" + fd)
            except OSError:
                continue
            if target.startswith("socket:[") and target[8:-1] in wanted:
                pids.add(int(name))
                break
    return pids


def _linux_ports_of_pid(pid):
    """Linux: 指定 pid 持有的 LISTEN 端口(升序去重)。"""
    try:
        fddir = "/proc/%d/fd" % int(pid)
        inodes = set()
        for fd in os.listdir(fddir):
            try:
                target = os.readlink(fddir + "/" + fd)
                if target.startswith("socket:["):
                    inodes.add(target[8:-1])
            except OSError:
                continue
        return sorted({p for p, i, _r in _linux_listen_table() if i in inodes})
    except Exception:
        return []


def _linux_loopback_listen_ports():
    """Linux 兜底探测候选:127.0.0.1 可达的 LISTEN 端口(升序去重)。"""
    try:
        return sorted({p for p, _i, r in _linux_listen_table() if r})
    except Exception:
        return []


def _kill_pid(pid, timeout=3.0):
    """结束单个进程:Windows 仍走 taskkill /T /F;POSIX 用 SIGTERM → 等 → SIGKILL。"""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return
    if pid <= 0:
        return
    try:
        if os.name == "nt":
            _run_hidden(["taskkill", "/PID", str(pid), "/T", "/F"],
                        capture_output=True, timeout=15)
            return
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            return
        except PermissionError:
            pass
        end = time.time() + timeout
        while time.time() < end:
            if _pid_alive(pid) is False:
                return
            time.sleep(0.05)
        if _pid_alive(pid) is True:
            try:
                os.kill(pid, signal.SIGKILL)
            except OSError:
                pass
            for _ in range(20):
                if _pid_alive(pid) is False:
                    return
                time.sleep(0.05)
    except Exception:
        return
# 多 DSH 感知(2026-12-19):插件宿主半会注入 BC_DSH_CRED 指向「本 app」的凭据文件
# (~/.dsh-harness/.credentials.yaml 等,由 DSH_PROFILE_DIR 上两级推导)。
# 一台机器装多个 DSH(原版 + DSH NEXT)时,写死 ~/.dsh 会把别的 app 的密钥当成
# 自己的——铸出的远程 Cookie 全是别人的身份,手机扫码后看到的是另一个 DSH 的面板
# (kb/2026-12-19 隔离环境扫码事故的第 3 层根因)。未注入时保持旧行为,kit/老环境零影响。
CRED = Path(os.environ.get("BC_DSH_CRED") or (Path.home() / ".dsh" / ".credentials.yaml"))
STATE = HERE / "browserctl_state.json"

# 无窗口运行外部命令(否则无控制台的父进程每次拉起 tasklist/netstat 都会闪 CMD 窗口)
CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0


def _run_hidden(cmd, **kw):
    return subprocess.run(cmd, creationflags=CREATE_NO_WINDOW, **kw)
FWD_LOG = HERE / "browserctl_fwd.log"
FRPC_LOG = HERE / "browserctl_frpc.log"
WATCH_LOG = HERE / "browserctl_watch.log"
# 插件把 start 的 stdout/stderr 落到这份日志里。它含启动横幅（含 dsh-auth 引导链接），
# 必须与其它运行态日志一样收紧 ACL——见 harden_credential_files()。
START_LOG = HERE / "browserctl_start.log"
# win_push.py(Windows 通知驻留)的推送水位文件:含设备/会话指纹,一并纳入 ACL 硬化
PUSHWIN_STATE = HERE / "pushwin_state.json"

# 日志滚动:三份进程日志(fwd/frpc/watch)都是 append 永不清空,会无限膨胀。
# ① 14 天滚动:Windows 下 st_ctime=文件创建时间(append 不改),超龄把当前文件改名 .1 归档
#   (只保留一代,下次滚动覆盖);② 8MB 大小兜底:跨平台(非 Windows 取不到创建时间)和
#   「闸机长期不重启」时保证有界。调用时机=cmd_start 早期(旧进程已被 stop 杀掉、句柄无主,
#   Windows 才允许改名);改名失败(旧进程还活着)静默跳过,下次 start 再滚。start.log 不在此列:
#   它被插件以 append 句柄握着,改不动,且插件侧已有 256KB 截断保护(有界)。
LOG_KEEP_DAYS = 14
LOG_MAX_BYTES = 8 * 1024 * 1024


def _log_age_days(p):
    """日志文件年龄(天)。仅 Windows 能拿到创建时间;非 Windows 返回 0(靠大小兜底)。"""
    try:
        st = os.stat(p)
    except OSError:
        return 0.0
    if os.name == "nt":
        try:
            return (time.time() - st.st_ctime) / 86400.0
        except (OSError, ValueError):
            return 0.0
    return 0.0


def _rotate_logs():
    for p in (FWD_LOG, FRPC_LOG, WATCH_LOG):
        try:
            if not p.exists():
                continue
            aged = _log_age_days(p) > LOG_KEEP_DAYS
            oversized = p.stat().st_size > LOG_MAX_BYTES
            if not (aged or oversized):
                continue
            dst = p.with_name(p.name + ".1")
            try:
                if dst.exists():
                    dst.unlink()
            except OSError:
                return   # 连旧的归档都删不掉,跳过本轮,下次再试
            p.replace(dst)   # os.replace 原子改名;句柄被占用时抛 PermissionError(OSError)
        except OSError:
            pass


PUBLIC_HOST = "remote.ymzcc.com"


def _pick_free_port(preferred=3080):
    """在 preferred..preferred+9 里挑第一个能 bind 的本地端口(被别的程序/另一份副本占了就顺延)。"""
    for port in range(int(preferred), int(preferred) + 10):
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            # Windows 上不能带 SO_REUSEADDR:那会让 bind 成功"抢"走别人已监听的端口
            s.bind(("127.0.0.1", port))
            return port
        except OSError:
            continue
        finally:
            s.close()
    raise SystemExit("本地端口 %d-%d 全部被占用,闸机无法启动" % (int(preferred), int(preferred) + 9))


def _select_fwd_port():
    """确定本次闸机端口:① 已有闸机在跑 → 用 state 里那个;② 否则从 state/默认值往后挑空闲端口。
    结果写回 state.fwd_port 并注入 BC_FWD_PORT,子进程(fwd/watch)读同一个值。"""
    global FWD_PORT
    st = read_state()
    cur = int(st.get("fwd_port") or 0)
    pid = st.get("fwd_pid")
    # 端口还开着就复用(pid 存活 或 压根没记录都算):不要因为找不到 pid 就顺延开第二份,
    # 否则上一份(可能提权)没杀掉时,两份闸机同时写同一个 state 互相覆盖 → 隧道一会好一会坏
    # (2026-11-07 实测「frpc 进程未运行」间歇失败就是这原因)。
    # 例外:pid 记录过但已死、端口还被占 → 可能是别的程序占了我们旧端口,这时才顺延新端口。
    # ⚠️ (2026-11-08 双副本并存)pid 压根没记录时,「端口开着」不再直接复用:必须验明
    # 监听者是本副本(_gate_is_ours 管理令牌探测)。否则绑定竞态输给另一份插件的闸机后,
    # state 会一直指着别人的闸机——隧道照常,配对/踢人却全打到别人那里,插件 QR 恒报
    # 「配对创建仅限本机管理员调用」(2026-11-08 实测,点多少次「开始控制」都好不了)。
    # 端口开着也必须验明是本副本闸机:pid 活着不代表监听者是我们(可能是另一份
    # 副本/别的程序);认错会让配对、踢人、二维码全打到别人闸机上。
    if cur and _port_open(cur) and _gate_is_ours(cur):
        FWD_PORT = cur
        os.environ["BC_FWD_PORT"] = str(cur)
        return cur
    base = int(os.environ.get("BC_FWD_PORT") or cur or 3080)
    port = _pick_free_port(base)
    FWD_PORT = port
    os.environ["BC_FWD_PORT"] = str(port)
    if cur != port:
        # 字段级写:只落 fwd_port(kb/06 第 24 条);cmd_start 持 _ctl_lock 时
        # 别的进程(旧看门狗)仍可能并发写 state,不能整份快照回写。
        update_state(lambda s: {**s, "fwd_port": port})
    return port


def _elevated_taskkill(pids):
    """用 Windows UAC 以管理员身份一次性 taskkill 指定 pid 列表。
    弹窗用户点「是」→ 成功;点「否」/超时/失败 → 返回 False(绝不静默当成功)。"""
    if not pids:
        return True
    pids = [int(p) for p in pids if p]
    if not pids:
        return True
    pid_args = " ".join("/PID %d" % p for p in pids)
    # 单个 UAC 弹窗一次杀全部;ArgumentList 用单个字符串(全是数字/开关,无空格问题)
    script = ("Start-Process -FilePath 'taskkill.exe' -ArgumentList "
              "'%s /T /F' -Verb RunAs -WindowStyle Hidden -Wait; "
              "Write-Output ('EXIT=' + $LASTEXITCODE)" % pid_args)
    try:
        subprocess.run(["powershell", "-NoProfile", "-Command", script],
                       capture_output=True, text=True, errors="replace", timeout=120,
                       creationflags=CREATE_NO_WINDOW)
    except Exception:
        return False
    # kb/06 #58:全部「确认已死」才算清理成功;None(无法验证)按没清掉处理,绝不当成功
    return all(_pid_alive(p) is False for p in pids)


def _clean_elevated_leftovers():
    """cmd_start 持锁时调用:上次以管理员身份启动的提权进程普通权限杀不掉,
    这里自动请求管理员权限(UAC)一次清掉,避免残留闸机/看门狗/frpc 占端口、
    两份闸机互相覆盖 state → 插件间歇报「frpc 进程未运行」(2026-11-07 实测)。"""
    st = read_state()
    # kb/06 #58:只有「确认已死」的残留才从名单剔除;None(无法验证)保留,下次再清
    pids = [int(p) for p in (st.get("elevated_leftovers") or [])
            if p and _pid_alive(int(p)) is not False]
    if not pids:
        # 字段级写:只清 elevated_leftovers(kb/06 第 24 条)
        update_state(lambda s: {k: v for k, v in s.items() if k != "elevated_leftovers"})
        return
    print("检测到上次以管理员身份启动的残留进程(pid=%s),正在请求管理员权限清理..."
          % pids, flush=True)
    print("如果弹出 UAC 窗口,请点「是」;点「否」则残留进程会继续占着端口。", flush=True)
    if _elevated_taskkill(pids):
        print("已通过管理员权限清理: %s" % pids, flush=True)
        dead_keys = set()
        for p in pids:
            for key in ("frpc_pid", "fwd_pid", "watchdog_pid"):
                if st.get(key) == p:
                    dead_keys.add(key)
        dead_keys.add("elevated_leftovers")
        # 字段级写:只 pop 清掉进程对应的 pid 键 + elevated_leftovers
        update_state(lambda s: {k: v for k, v in s.items() if k not in dead_keys})
    else:
        print("[警告] 管理员清理未完成(可能被取消);残留进程仍会占着端口,"
              "可再点一次「开始控制」重试,或手动用任务管理器结束。", flush=True)


AUTHORITY = "127.0.0.1"  # nginx 侧统一改写 Host/Origin 为 loopback,栅栏无条件放行
FWD_PORT = 3080
REMOTE_PORT = 17901
COOKIE_LIFETIME_DAYS = 30
# ---- FRP 入口 ----
# 官方托管模式所有用户的隧道都连官方 frps。这里必须用**域名**而不是硬编码服务器 IP:
#   1) 开源仓库里生产服务器 IP 按约定脱敏,若默认值留空,frpc 会把 serverAddr 写成空串,
#      表现为日志里反复 "connection write timeout",隧道永远连不上 → 手机打开面板 502;
#   2) remote.ymzcc.com 本身就是公开信息(插件/官网都在用),解析到官方 frps。
# 自建模式用 frp_server_host / ssh_host 覆盖;也可用环境变量 BROWSERCTL_FRP_HOST 临时指定。
OFFICIAL_FRP_HOST = os.environ.get("BROWSERCTL_FRP_HOST") or "remote.ymzcc.com"
OFFICIAL_FRP_PORT = 17000
# 启动后等 frpc 真正把远端端口注册到 frps 的最长时间(秒)。只有等到
# "start proxy success" 才算隧道通了 —— 进程起来 ≠ 隧道可用(见 ensure_tunnel)。
# F9(防呆排查 2026-12-18):15s→45s 与 fwd 探活窗口(BC_FWD_PROBE_SEC)对齐。
# 冷启动 frpc 注册实测可达 ~31s,15s 窗口会造成「开始控制先报失败、十几秒后
# 又自动变好」的假失败;真失败(网络不通/token 失效)的代价只是多等 30s 才报错,
# 且失败文案按日志关键词翻译的路径不受影响。
# 2026-12-20:frpc 撞到 frps "proxy already exists" 时会自己重试,实测 33 秒
# 后才成功;60 秒给这个重试周期留足余量,避免 3 秒/45 秒早退把用户引向重复重启。
FRPC_READY_TIMEOUT = 60
# taskkill /F 后旧 KCP 连接在 frps 侧的心跳超时窗口(约 30-33s);start 前等过这段
# 再 spawn frpc,能从源头避免 "proxy already exists"。
FRPC_RELEASE_WAIT_SEC = 40

SERVER_CONF = os.environ.get("BC_SERVER_CONF") or "/www/conf.d/remote.conf"
SERVER_INDEX = os.environ.get("BC_SERVER_INDEX") or "/www/sites/default/index"
SERVER_HTPASSWD = os.environ.get("BC_SERVER_HTPASSWD") or "/www/ssl/dsh.htpasswd"
HTPASSWD_USER = os.environ.get("BC_HTPASSWD_USER") or "dsh"
OPENRESTY = os.environ.get("BC_OPENRESTY") or "openresty"

# ---- 凭据外置(源码中不再出现任何明文密钥) ----
# 优先级:环境变量 > browserctl_secrets.json(0600, 已 gitignore) > 内置默认(仅非敏感项)
SECRETS_FILE = HERE / "browserctl_secrets.json"
KNOWN_HOSTS = HERE / ".ssh_known_hosts"
SECRETS_TEMPLATE = {
    "ssh_host": "",
    "ssh_user": "root",
    "ssh_password": "",
    "ssh_key": "",
    "frp_token": "",
    "frp_server_port": 17000,
    # 隧道入口(不属于 SSH):留空时 official 模式用 OFFICIAL_FRP_HOST,
    # selfhost 模式用 ssh_host。自建用户可只填这一项,不必暴露 SSH 主机。
    "frp_server_host": "",
}


def load_secrets():
    data = dict(SECRETS_TEMPLATE)
    try:
        if SECRETS_FILE.exists():
            data.update(json.loads(SECRETS_FILE.read_text(encoding="utf-8")))
    except Exception:
        pass
    data["ssh_host"] = os.environ.get("BROWSERCTL_SSH_HOST") or data.get("ssh_host") or ""
    data["frp_server_host"] = os.environ.get("BROWSERCTL_FRP_HOST") or data.get("frp_server_host") or ""
    data["ssh_user"] = os.environ.get("BROWSERCTL_SSH_USER") or data.get("ssh_user") or "root"
    data["ssh_password"] = os.environ.get("BROWSERCTL_SSH_PASSWORD") or data.get("ssh_password") or ""
    data["ssh_key"] = os.environ.get("BROWSERCTL_SSH_KEY") or data.get("ssh_key") or ""
    data["frp_token"] = os.environ.get("BROWSERCTL_FRP_TOKEN") or data.get("frp_token") or ""
    try:
        data["frp_server_port"] = int(data.get("frp_server_port") or 17000)
    except Exception:
        data["frp_server_port"] = 17000
    return data


# secrets show 明文白名单(2026-11-08 审计 P2):这些键不是机密(主机/用户名/端口),
# 明文显示便于核对配置;白名单之外的键一律掩码——secrets 文件里历史上可能被塞进
# server_link_secret / totp_secret / cookie 等任何键,不能靠逐个点名来排漏。
SECRETS_PLAINTEXT_KEYS = frozenset((
    "ssh_host", "ssh_user", "ssh_port", "server_addr", "server_port",
    "frp_server_port", "frp_server_host",
))


def _mask_secret(value):
    """secrets show 掩码:前四后二 + 长度,够核对是哪张卡,不足以还原原文。
    空值返回空串;≤6 字符的值没有可安全展示的前缀,整串打星。"""
    s = "" if value is None else str(value)
    if not s:
        return ""
    if len(s) <= 6:
        return "*" * len(s)
    return "%s…%s(len=%d)" % (s[:4], s[-2:], len(s))

# ---- 日志脱敏（红线 #7 的代码级强制）----------------------------------------
# 此前「密钥不打印」只是文档约定：闸机有 60+ 处 print / 日志写入，没有必经出口。
# 这里做一个最小但完整的脱敏层，允许所有日志路径统一调用（_redact_text）。
# 为什么内嵌而不 import docs/tools/log_redact.py：browserctl.py 是**单文件部署单元**
# （kit / 镜像仓直接分发这一个文件），不能依赖仓库里的其它文件。
# 设计取自 DSH logger.ts：敏感 key 名单 + 文本正则 + **永不抛**（日志路径抛异常会
# 直接杀进程，见 kb/06 #39 的 GBK print 事故）。
REDACT_MASK = "***"

_REDACT_QUERY_KEYS = frozenset({
    "at", "k", "token", "access_token", "refresh_token", "g", "grant", "cookie",
    "ws", "password", "passwd", "pwd", "secret", "code", "totp", "otp", "key",
    "sig", "signature", "apikey", "api_key",
})
_REDACT_OBJ_KEYS = frozenset({
    "totp_secret", "link_secret", "secret", "password", "passwd", "pwd", "token",
    "access_token", "refresh_token", "cookie", "set-cookie", "authorization",
    "x-bc-admin", "admin_token", "private_key", "frp_token", "ssh_password",
    "dev_privkey", "pairing_code", "grant", "ws_ticket",
})
_REDACT_QUERY_RE = re.compile(r"([?&])([A-Za-z0-9_\-.]{1,32})=([^&#\s]*)")
_REDACT_BEARER_RE = re.compile(r"\b(Bearer|Basic)\s+([A-Za-z0-9\-._~+/=]{6,})", re.I)
_REDACT_COOKIE_RE = re.compile(
    r"\b(bc-gate|bc-ws|bc-admin|dsh_token)\s*=\s*([^;\s,]{1,4096})", re.I)
_REDACT_HEADER_RE = re.compile(
    r"\b(Authorization|Cookie|Set-Cookie|X-BC-Admin)\s*[:=]\s*([^\r\n]{1,4096})", re.I)
_REDACT_ASSIGN_RE = re.compile(
    r"\b(totp_secret|link_secret|admin_token|frp_token|ssh_password|private_key)"
    r"\s*[:=]\s*['\"]?([A-Za-z0-9+/=_\-.]{6,})['\"]?", re.I)
# 敏感词后跟裸值（无 = 无冒号）：`bad token ABC123... in body`。
# 只在值 ≥8 位时命中，避免误伤「token 已过期」这类中文日志。
_REDACT_BARE_RE = re.compile(
    r"\b(token|cookie|secret|password|passwd|ticket|credential|apikey|api_key)\b"
    r"\s*[:=]?\s+([A-Za-z0-9+/=_\-.]{8,})", re.I)
# 不带 ?/& 前缀的内联 key=value（日志常有「pair claim g=xxx from 1.2.3.4」）。
# 只对**高风险的短键**生效：不把 code/key/sig 放进来，避免误伤 `status code=500`
# 这类诊断信息；query 形式（?k= / &at=）仍走上面的全量键名表。
_REDACT_INLINE_KEYS = frozenset({
    "at", "k", "g", "ws", "token", "access_token", "refresh_token", "cookie",
    "password", "passwd", "pwd", "secret", "grant", "admin_token", "apikey",
    "api_key", "pairing_code",
})
_REDACT_INLINE_RE = re.compile(r"(?<![\w?&])([A-Za-z_][A-Za-z0-9_]{0,31})=([^\s&,;\"']+)")


def _redact_query_sub(m):
    sep, key, val = m.group(1), m.group(2), m.group(3)
    if key.lower() in _REDACT_QUERY_KEYS and val:
        return "%s%s=%s" % (sep, key, REDACT_MASK)
    return m.group(0)


def _redact_inline_sub(m):
    key, val = m.group(1), m.group(2)
    if key.lower() in _REDACT_INLINE_KEYS and val:
        return "%s=%s" % (key, REDACT_MASK)
    return m.group(0)


def _redact_text(text, inner_path=False):
    """日志文本脱敏。inner_path=True 时额外砍掉整段 `?query`。

    永不抛：任何内部异常都退回原文本——宁可漏脱敏，也不能让日志路径杀进程。
    """
    try:
        s = "" if text is None else str(text)
    except BaseException:
        try:
            return type(text).__name__
        except BaseException:
            return "?"
    try:
        if not s:
            return s
        if inner_path:
            s = re.sub(r"(\?|&)[^\s\"']{0,4096}", "", s)
        s = _REDACT_QUERY_RE.sub(_redact_query_sub, s)
        s = _REDACT_INLINE_RE.sub(_redact_inline_sub, s)
        s = _REDACT_BEARER_RE.sub(lambda m: "%s %s" % (m.group(1), REDACT_MASK), s)
        s = _REDACT_COOKIE_RE.sub(lambda m: "%s=%s" % (m.group(1), REDACT_MASK), s)
        s = _REDACT_HEADER_RE.sub(lambda m: "%s: %s" % (m.group(1), REDACT_MASK), s)
        s = _REDACT_ASSIGN_RE.sub(lambda m: "%s=%s" % (m.group(1), REDACT_MASK), s)
        s = _REDACT_BARE_RE.sub(lambda m: "%s %s" % (m.group(1), REDACT_MASK), s)
        return s
    except BaseException:
        return s


def _redact_obj(obj, _depth=0):
    """递归脱敏结构化日志里的敏感键（深度上限 8，防环引用）。永不抛。"""
    try:
        if _depth > 8:
            return obj
        if isinstance(obj, dict):
            out = {}
            for k, v in obj.items():
                if str(k).strip().lower() in _REDACT_OBJ_KEYS and v not in (None, "", 0, False):
                    out[k] = REDACT_MASK
                else:
                    out[k] = _redact_obj(v, _depth=_depth + 1)
            return out
        if isinstance(obj, (list, tuple)):
            return [_redact_obj(v, _depth=_depth + 1) for v in obj]
        if isinstance(obj, str):
            return _redact_text(obj)
        return obj
    except BaseException:
        return obj


def _redact_exc(exc, limit=240):
    """异常的唯一渲染出口：脱敏 + 截断（repr(exc) 可能含请求体/凭据）。"""
    try:
        raw = "%s: %s" % (type(exc).__name__, exc)
    except BaseException:
        raw = type(exc).__name__
    return _redact_text(raw)[:max(16, int(limit))]


# ---- 状态码语义单点（close 语义）--------------------------------------------
# 60+ 个调用点直接把 401/403/409/429/502/503 写死，客户端判断"该做什么"只能靠
# 猜码 + 读文案 → kb/06 反复出现「该重试的不重试、该停的一直狂重连」。
# 这里给出唯一语义表；新增状态码必须先在此登记（自测会核对调用点用的码都已登记）。
# 内嵌而非 import docs/tools/gate_semantics.py：browserctl.py 是单文件部署单元。
GATE_SEMANTICS = {
    200: {"retry": False, "backoff": "none", "terminal": False, "action": "", "why": "正常"},
    206: {"retry": False, "backoff": "none", "terminal": False, "action": "",
          "why": "部分内容（单段 Range 命中）"},
    302: {"retry": False, "backoff": "none", "terminal": False, "action": "", "why": "跳转（配对成功后进面板）"},
    401: {"retry": False, "backoff": "none", "terminal": True,
          "action": "重扫配对二维码或输入 2FA 验证码",
          "why": "未通过验证（无会话/会话失效/2FA 未完成）"},
    403: {"retry": False, "backoff": "none", "terminal": True,
          "action": "重新配对（链接可能已失效或已过期）",
          "why": "已认证但被拒绝（配对链接失效/权限不足/CSRF）"},
    404: {"retry": False, "backoff": "none", "terminal": True,
          "action": "检查地址是否正确", "why": "路径不存在"},
    405: {"retry": False, "backoff": "none", "terminal": True,
          "action": "该端点不接受当前请求方法，换正确的方法/入口",
          "why": "方法不被允许（method not allowed；2026-12-15 补登记，"
                 "调用点 9577 行 method-not-allowed 一直未登记致自测红）"},
    400: {"retry": False, "backoff": "none", "terminal": True,
          "action": "按提示修正请求后重试（通常是参数缺失/格式不对）",
          "why": "请求本身不合法，重试同样的请求不会有不同结果"},
    413: {"retry": False, "backoff": "none", "terminal": True,
          "action": "文件太大，换小一点的文件或压缩后再传",
          "why": "请求体超过上限"},
    415: {"retry": False, "backoff": "none", "terminal": True,
          "action": "该文件类型不支持此操作（缩略图仅支持常见图片格式），换支持的文件",
          "why": "媒体类型不支持（2026-11-28 files/thumb 登记补漏,b445e29 引入时漏登记致 gate_semantics_selftest 红）"},
    416: {"retry": False, "backoff": "none", "terminal": True,
          "action": "检查下载范围，或改为完整下载",
          "why": "Range 非法/越界/多段；响应带 Content-Range: bytes */total"},
    500: {"retry": True, "backoff": "slow", "terminal": False,
          "action": "稍后重试；反复出现请查看电脑端 browserctl_fwd.log",
          "why": "闸机内部错误（区别于 502/503 的链路问题）"},
    409: {"retry": False, "backoff": "none", "terminal": True,
          "action": "按提示先处理冲突状态（如开启强制签名前先让设备拿到密钥）",
          "why": "状态冲突：请求合法但当前状态不允许"},
    429: {"retry": True, "backoff": "slow", "terminal": False,
          "action": "关闭多余标签页/窗口，或等待限流窗口过去",
          "why": "本设备额度用尽或触发限流（只影响这一台，不是全局故障）"},
    502: {"retry": True, "backoff": "slow", "terminal": False,
          "action": "等待几十秒后刷新；持续出现请在电脑端检查隧道",
          "why": "上游不可达（隧道断开 / DSH 未启动）"},
    503: {"retry": True, "backoff": "fast", "terminal": False,
          "action": "等待几十秒自动恢复后再试",
          "why": "暂时不可用（全局并发占满 / 隧道正在建立），会自愈"},
    504: {"retry": True, "backoff": "slow", "terminal": False,
          "action": "稍后重试", "why": "上游超时"},
}


def gate_semantic(code):
    """取状态码语义。未登记的码 **不自动重试**（fail-closed）。

    未知码自动重连只会造成重试风暴，把本就紧张的服务端资源继续打满；
    宁可让用户看到明确提示，也不要让客户端盲目重连。
    """
    try:
        c = int(code)
    except (TypeError, ValueError):
        c = 0
    rec = GATE_SEMANTICS.get(c)
    if rec is not None:
        return dict(rec)
    if 500 <= c < 600:
        return {"retry": True, "backoff": "slow", "terminal": False,
                "action": "稍后重试", "why": "服务端错误（未登记的 5xx）"}
    return {"retry": False, "backoff": "none", "terminal": True,
            "action": "按错误提示处理", "why": "未登记的状态码（不自动重试）"}


_perm_warned = set()


def harden_file_perms(path):
    """权限收紧为仅当前用户可读写:Windows 断继承 + 仅当前用户 F;POSIX 0600。
    失败时明确告警(不静默),因为静默失败等于没有保护。"""
    ok = False
    try:
        if os.name == "nt":
            user = os.environ.get("USERNAME") or ""
            if user:
                r = _run_hidden(["icacls", str(path), "/inheritance:r", "/grant:r", "%s:F" % user],
                                capture_output=True, text=True, errors="replace", timeout=20)
                ok = r.returncode == 0
        else:
            os.chmod(path, 0o600)
            ok = True
    except Exception:
        ok = False
    if not ok and str(path) not in _perm_warned:
        _perm_warned.add(str(path))
        print("[安全告警] 无法收紧 %s 的访问权限(需管理员/非沙箱终端)。请手动执行:\n"
              "  icacls \"%s\" /inheritance:r /grant:r \"%%USERNAME%%:F\"" % (path, path),
              file=sys.stderr, flush=True)
    return ok


def harden_credential_files():
    """H-05:把凭据与运行态文件的 ACL 收紧为仅当前用户(幂等,失败只告警一次)。

    这些文件里有 SSH 口令、FRP token、TOTP 密钥、30 天 DSH Cookie、设备 IP/UA。
    历史上它们的 ACL 继承了 CodexSandboxUsers:(I)(M) 之类的条目,同机其它账户可读。

    2026-11-08 审计(P1 本地 ACL 回宽复发)补充:三个进程日志、frpc 配置(含
    token 明文)与 pushwin 水位文件同样含敏感内容,一并纳入;文件不存在时跳过
    (新机器首次启动前日志/toml 尚未生成,不报错)。
    """
    for p in (SECRETS_FILE, STATE, SESSIONS_FILE, EVENTS_FILE, BLACKLIST_FILE,
              DEVICES_FILE, NOTIFS_FILE, BOOTSTRAP_FILE, ADMIN_TOKEN_FILE, KNOWN_HOSTS,
              GRANTS_FILE,
              # 日志/frpc 配置/pushwin 水位(2026-11-08 补齐,均 HERE 相对路径)
              FWD_LOG, FRPC_LOG, WATCH_LOG, START_LOG, HERE / "browserctl_frpc.toml",
              PUSHWIN_STATE,
              # kb/06 #58(2026-12-07):owner 仲裁记录带回环租约 token(泄漏可被用来
              # 伪装 owner 存活探测),一并收紧;名字运行时定义于 watchdog 域,
              # 函数体内引用不受拼接顺序影响
              OWNER_FILE):
        try:
            if p.exists():
                harden_file_perms(p)
        except Exception:
            pass


# ---- 启动诊断快照(批次② 2026-12-08,借鉴 dsh-bridge-next startupFailure) ----
# 闸机启动受阻时把「人话原因」写成结构化 browserctl_startup_diag.json:
# 错误码 → (code, canRetry, message, hint)。口径:
#   - 每个来源(frpc/fwd/owner/fwd_bind)至多一条,同源覆盖;
#   - 成功重试即清(spawn 成功/启动走完调用 _startup_diag_clear);
#   - 异常原文/路径/凭据永不进快照(面板与手机只见映射后的人话字段);
#   - 写盘失败静默放弃——不依赖日志目录可写,绝不影响启动路径本身。
# 透出:/healthz 附 startupDiag 字段;面板/手机读取展示=待办(kb/06 #65)。
STARTUP_DIAG_FILE = HERE / "browserctl_startup_diag.json"


def _startup_diag_load():
    try:
        d = json.loads(STARTUP_DIAG_FILE.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def _startup_diag_classify(err, exe=""):
    """启动期异常 → (code, canRetry, message, hint)。文案口径复用
    _spawn_error_help(杀软拦截/权限不足);给面板与手机的人话,不带原始异常。"""
    name = os.path.basename(str(exe or "")).lower()
    winerr = getattr(err, "winerror", None)
    eno = getattr(err, "errno", None)
    denied = (winerr == 5) or isinstance(err, PermissionError)
    if denied and "frpc" in name:
        return ("antivirus_blocked", True,
                "frpc 无法启动:被杀毒软件拦截",
                "双击本目录 fix-antivirus.bat 解除拦截(或把闸机目录加入杀软排除项),"
                "然后重新点「开始控制」")
    if denied or eno == 13:
        return ("access_denied", True,
                "启动失败:权限不足",
                "把闸机目录加入杀软排除项,或用管理员身份运行后重试")
    if eno == 28:
        return ("disk_full", True, "启动失败:磁盘空间不足",
                "清理磁盘空间后重试")
    if eno == 30:
        return ("readonly_fs", True, "启动失败:目录只读",
                "恢复目录写入权限后重试")
    return ("start_failed", True, "闸机启动失败",
            "重新点「开始控制」;仍失败请查看 browserctl_fwd.log 最后几行")


def _startup_diag_record(source, err=None, code=None, message=None, hint=None):
    """登记一条启动诊断(source 维度至多一条,同源覆盖)。任何失败静默。"""
    try:
        can_retry = True
        if code is None:
            code, can_retry, message, hint = _startup_diag_classify(
                err if err is not None else Exception(), source)
        d = _startup_diag_load()
        srcs = d.get("sources")
        if not isinstance(srcs, dict):
            srcs = {}
        srcs[str(source)[:24]] = {
            "code": str(code)[:32], "canRetry": bool(can_retry),
            "message": str(message)[:120], "hint": str(hint)[:300],
            "ts": int(time.time()),
        }
        d["sources"] = srcs
        d["updatedAt"] = int(time.time())
        _atomic_json_write(STARTUP_DIAG_FILE, d)
    except Exception:
        pass


def _startup_diag_clear(source=None):
    """清除启动诊断(全部或单源)。成功恢复路径调用;文件不存在是常态,静默返回。"""
    try:
        if not STARTUP_DIAG_FILE.exists():
            return
        if source is None:
            STARTUP_DIAG_FILE.unlink()
            return
        d = _startup_diag_load()
        srcs = d.get("sources")
        if isinstance(srcs, dict) and srcs:
            srcs.pop(str(source)[:24], None)
            if srcs:
                d["sources"] = srcs
                d["updatedAt"] = int(time.time())
                _atomic_json_write(STARTUP_DIAG_FILE, d)
            else:
                STARTUP_DIAG_FILE.unlink()
    except Exception:
        pass


def _startup_diag_payload():
    """给状态端点透出的快照(只有映射后人话字段,无原始异常)。无受阻返回 None。"""
    d = _startup_diag_load()
    srcs = d.get("sources")
    if not isinstance(srcs, dict) or not srcs:
        return None
    out = {}
    for k, v in srcs.items():
        if isinstance(v, dict) and v.get("code"):
            out[k] = {"code": v.get("code"), "canRetry": bool(v.get("canRetry", True)),
                      "message": str(v.get("message") or "")[:120],
                      "hint": str(v.get("hint") or "")[:300], "ts": v.get("ts")}
    return out or None


# 状态文件写锁(跨进程互斥;插件侧 Node 用原子 rename 配合)
def _state_lock_file():
    return STATE.with_suffix(".json.lock")


class _StateLock:
    def __enter__(self):
        self.fh = open(_state_lock_file(), "a+")
        self.locked = False
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(self.fh.fileno(), msvcrt.LK_LOCK, 1)
            else:
                import fcntl
                fcntl.flock(self.fh.fileno(), fcntl.LOCK_EX)
            self.locked = True
        except Exception as e:
            # 锁失败(等锁超时/文件系统异常)不能静默:此刻的读-改-写已退化成
            # 无锁窗口,并发覆盖正是 kb/06 第 24 条症状的来源。打点日志便于归因。
            print("[警告] state 文件锁加锁失败(%r),本次写入退化为无锁窗口" % (e,), flush=True)
        return self

    def __exit__(self, *exc):
        try:
            if self.locked:
                if os.name == "nt":
                    import msvcrt
                    self.fh.seek(0)
                    msvcrt.locking(self.fh.fileno(), msvcrt.LK_UNLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(self.fh.fileno(), fcntl.LOCK_UN)
        except Exception:
            pass
        try:
            self.fh.close()
        except Exception:
            pass
        return False


def state_lock():
    return _StateLock()

DSH_WEB_URL = os.environ.get("DSH_WEB_URL", "")

# DSH 主进程名:预览/开发版叫 DSH NEXT.exe,正式安装版叫 DeepSeek Harness.exe,
# 两个名字都要认——只认一个会让另一版的用户永远探测不到端口,
# 表现为「未探测到 DSH Web 端口」(2026-11-08 实测)。
DSH_PROCESS_NAMES = ("dsh next.exe", "deepseek harness.exe")

# 探测异常节流:同一波失败 60s 只记一次日志(探测在反代热路径上会反复跑,不节流会刷屏)
_dsh_probe_last_err = [0.0]

# ---------------- DSH 端口探测 ----------------

def _env_int(name, maximum=65535):
    """端口最多 65535；Windows 的进程 ID 是 DWORD，不能按端口截断。"""
    try:
        v = int(str(os.environ.get(name, "")).strip())
    except (TypeError, ValueError):
        return 0
    return v if 1 <= v <= maximum else 0


# 宿主绑定(2026-12-19 多 DSH 感知):插件宿主半每次 spawn 闸机时注入——
#   BC_DSH_PORT      本 app 的 DSH Web GUI 端口(插件从 webServer.getOrigin() 解析,最可信);
#   BC_DSH_ORIGIN    同上但带协议形态(http://127.0.0.1:63963),PORT 缺省时从这里解析;
#   BC_DSH_HOST_PID  本插件宿主进程 PID(GUI 监听者,闸机用它做次级候选);
#   BC_DSH_PIN=0     逃生门:关掉宿主绑定退回旧探测链(排障用)。
# 一台机器同时跑原版(DeepSeek Harness)和 DSH NEXT 时,旧探测链会把别的 app 当成自己:
# state 缓存是装另一个 app 之前落下的旧值;全局 netstat 按端口号升序枚举,实测
# 52359 < 63963,原版永远排在后面——用户在原版里扫码,手机被带进 dsh next 的面板。
# 所以只要宿主报了名,就【只信宿主】:已给端口就只探这个端口；缺端口才按 PID 查找。
# 绝不回退 state 缓存/DSH_WEB_URL/全局扫描。GUI 暂时没起来时宁可探测失败(fwd 会按
# 请求热路径重试),也不能错控到另一个 DSH。BC_DSH_* 全缺省时走旧链,老环境逐字节不变。
BC_DSH_PIN = str(os.environ.get("BC_DSH_PIN", "")).strip() != "0"
BC_DSH_PORT = _env_int("BC_DSH_PORT")
if BC_DSH_PIN and not BC_DSH_PORT:
    _m = re.search(r":(\d+)", os.environ.get("BC_DSH_ORIGIN", ""))
    BC_DSH_PORT = int(_m.group(1)) if _m else 0
BC_DSH_HOST_PID = _env_int("BC_DSH_HOST_PID", 0xffffffff) if BC_DSH_PIN else 0
# 仅在启动时选择。实验性 Remote 由官方浏览器配对签发逐设备会话，不复用旧令牌。
_DSH_AUTH_MODE = os.environ.get("BC_DSH_AUTH_MODE", "").strip().lower() or "compat"
if _DSH_AUTH_MODE not in ("compat", "remote"):
    raise SystemExit("BC_DSH_AUTH_MODE 只能为 compat 或 remote")
_DSH_REMOTE = _DSH_AUTH_MODE == "remote"
if _DSH_REMOTE:
    # 禁用 PID 猜测、旧缓存与全局扫描。只支持宿主明确声明的 IPv4 回环 HTTP。
    _origin = os.environ.get("BC_DSH_ORIGIN", "").strip()
    if (not BC_DSH_PIN or not _env_int("BC_DSH_PORT") or not BC_DSH_HOST_PID or
            (_origin and _origin not in ("http://127.0.0.1:%d" % BC_DSH_PORT,
                                         "http://127.0.0.1:%d/" % BC_DSH_PORT))):
        raise SystemExit("官方浏览器配对需要明确绑定当前宿主进程和本机 HTTP 回环端口。")
_dsh_probe_state = {"reason": "", "port": None}


def dsh_candidates():
    """候选端口。

    宿主绑定(BC_DSH_PORT/BC_DSH_HOST_PID 存在且 BC_DSH_PIN≠0)时【只信宿主】:
      优先 BC_DSH_PORT；仅旧环境未提供时才按 PID 查 127.0.0.1 LISTENING。
    绝不回退 state 缓存/DSH_WEB_URL/全局 netstat 扫描——多 DSH 机器上那三条会把
    别的 app 当成自己(缓存陈旧 + netstat 按端口号升序,见上方块注释)。

    无宿主绑定时保持旧行为(逐字节兼容):
    state 缓存 → DSH_WEB_URL 环境变量 → netstat(按 DSH 进程名,兼容 DSH NEXT.exe /
    DeepSeek Harness.exe)。
    """
    if BC_DSH_PIN and BC_DSH_PORT:
        # 同一 PID 可以同时运行官方 Web 和 WorkBuddy 等其他服务，不能把凭据送错。
        return [BC_DSH_PORT]
    if _DSH_REMOTE:
        return []  # 原生配对不能从缓存或端口扫描推断上游
    if BC_DSH_PIN and BC_DSH_HOST_PID:
        ports = []
        if BC_DSH_HOST_PID:
            try:
                if os.name != "nt":
                    # Linux: /proc/<pid>/fd 的 socket inode → /proc/net/tcp 的 LISTEN 端口
                    ports = _linux_ports_of_pid(BC_DSH_HOST_PID)
                else:
                    # 只按 PID 精确匹配本宿主进程的 127.0.0.1 LISTENING,不需要 tasklist——
                    # GUI 监听者就是插件宿主所在进程(实测原版 42072→63963、NEXT 36012→52359)。
                    ns = _run_hidden(
                        ["netstat", "-ano", "-p", "tcp"], capture_output=True, text=True,
                        errors="replace", timeout=15,
                    ).stdout
                    for line in ns.splitlines():
                        f = line.split()
                        if len(f) >= 5 and f[3] == "LISTENING" and f[1].startswith("127.0.0.1:"):
                            try:
                                if int(f[4]) == BC_DSH_HOST_PID:
                                    ports.append(int(f[1].rsplit(":", 1)[1]))
                            except ValueError:
                                pass
            except Exception as e:
                # 不能裸吞,节流记日志,口径同旧链(kb/04 第 12 条)
                now = time.time()
                if now - _dsh_probe_last_err[0] > 60:
                    _dsh_probe_last_err[0] = now
                    print("[port] 宿主 PID 端口枚举异常(60s 内不重复记录): %r" % (e,), flush=True)
        seen, uniq = set(), []
        for p in ports:
            if p not in seen:
                seen.add(p)
                uniq.append(p)
        return uniq
    ports = []
    try:
        st = read_state()
        if st.get("dsh_port"):
            ports.append(int(st["dsh_port"]))
    except Exception:
        pass
    m = re.search(r":(\d+)", DSH_WEB_URL)
    if m:
        ports.append(int(m.group(1)))
    try:
        if os.name != "nt":
            # Linux 兜底(无宿主绑定):/proc/net/tcp 里 127.0.0.1 可达的 LISTEN 端口,
            # 交给 probe_dsh 的 401 登录页特征复核身份。正常插件路径走 BC_DSH_PORT。
            ports.extend(_linux_loopback_listen_ports())
        else:
            # 不用 /FI 按名过滤:一次全列,本地按名字集合筛——两个进程名一次拿全,
            # 也避开 /FI 参数里带空格的名字在不同系统上的引号差异。
            # errors="replace":个别机器 locale 编码对不上时只损显示,不炸整个探测。
            out = _run_hidden(
                ["tasklist", "/FO", "CSV", "/NH"],
                capture_output=True, text=True, errors="replace", timeout=15,
            ).stdout
            pids = set()
            for x in out.splitlines():
                f = x.split('","')
                if len(f) >= 2 and f[0].strip('"').lower() in DSH_PROCESS_NAMES:
                    try:
                        pids.add(int(f[1]))
                    except ValueError:
                        pass
            if pids:
                ns = _run_hidden(
                    ["netstat", "-ano", "-p", "tcp"], capture_output=True, text=True, errors="replace", timeout=15,
                ).stdout
                for line in ns.splitlines():
                    f = line.split()
                    if len(f) >= 5 and f[3] == "LISTENING" and f[1].startswith("127.0.0.1:"):
                        pid = int(f[4])
                        if pid in pids:
                            ports.append(int(f[1].rsplit(":", 1)[1]))
    except Exception as e:
        # 不能裸吞:旧版编码问题炸在这里时,日志只剩「未探测到 DSH Web 端口」,
        # 根因(解码失败/超时/被 AV 拦 tasklist)一条都看不到,只能靠猜。
        # 节流 60s 记一次,热路径反复探测不刷屏,但日志里能拿到原因(kb/04 第 12 条)。
        now = time.time()
        if now - _dsh_probe_last_err[0] > 60:
            _dsh_probe_last_err[0] = now
            print("[port] DSH 端口探测异常(60s 内不重复记录): %r" % (e,), flush=True)
    seen, uniq = set(), []
    for p in ports:
        if p not in seen:
            seen.add(p)
            uniq.append(p)
    return uniq


_DSH_401_MARKERS = (
    b"dsh web authentication",   # 旧版 DSH:纯文本 401
    b"Connect to this Host",     # 2026-12 DSH 更新后:401 改为 HTML 登录页(标题),无旧特征串
)


def _probe_dsh_direct(port, timeout):
    """只直连本机，不带凭据、不跟随重定向。返回空串表示已确认 DSH 身份。"""
    # urllib 默认读取 Windows 系统代理，<local> 并不匹配 127.0.0.1。
    # 与实际反代使用同一传输方式；不改全局 opener 或公网心跳的代理设置。
    deadline = time.monotonic() + timeout
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request("GET", "/", headers={"Connection": "close"})
        with conn.getresponse() as resp:
            if resp.status != 401:
                return "HTTP %d，预期 401" % resp.status
            # 分段读取，标题跨包也能识别；一旦匹配就关闭，不等待整个登录页。
            body = bytearray()
            primary = BC_DSH_PIN and port == BC_DSH_PORT
            mime = (resp.getheader("Content-Type") or "").split(";", 1)[0].strip().lower()
            if mime and mime not in ("text/plain", "text/html"):
                return "HTTP 401，非 DSH 登录页类型"
            limit = 32768 if primary and mime == "text/html" else (4096 if primary else 1024)
            while len(body) < limit:
                if time.monotonic() >= deadline:
                    raise TimeoutError()
                block = resp.read1(limit - len(body))
                if not block:
                    break
                body.extend(block)
                if not _DSH_REMOTE and any(marker in body for marker in _DSH_401_MARKERS):
                    return ""
                # 标题会随版本/语言变化。新版还可由宿主绑定 + 成对出现的官方组件和脚本确认。
                if primary and mime == "text/html" and b"<dsh-device-pairing>" in body \
                        and b'./pairing/client.js' in body:
                    return ""
            if primary and body == b"unauthorized" and mime in ("", "text/plain"):
                return "HTTP 401，未加载 DSH 登录页，请在电脑端运行连接体检"
            return "HTTP 401，登录页特征不匹配（已读 %d 字节）" % len(body)
    finally:
        conn.close()


def probe_dsh(port, timeout=2.0):
    """只对宿主明确提供的端口重试一次瞬时故障，不放宽 401 身份校验。"""
    if not isinstance(port, int) or not 1 <= port <= 65535:
        return False
    started = time.monotonic()
    primary = BC_DSH_PIN and port == BC_DSH_PORT
    timeouts = (timeout, timeout * 1.5) if primary else (timeout,)
    for attempt, seconds in enumerate(timeouts, 1):
        try:
            reason = _probe_dsh_direct(port, seconds)
            if not reason:
                if primary:
                    _dsh_probe_state.update(reason="", port=port)
                return True
        except (socket.timeout, TimeoutError, ConnectionResetError, http.client.RemoteDisconnected) as e:
            if primary and attempt == 1:
                continue
            reason = type(e).__name__
        except (OSError, http.client.HTTPException, ValueError) as e:
            # 不记录原始异常或响应正文，避免错误状态行、Cookie 等进入导出日志。
            code = getattr(e, "winerror", None) or getattr(e, "errno", None)
            reason = type(e).__name__ + (" (%d)" % code if isinstance(code, int) else "")
        break
    if primary:
        _dsh_probe_state.update(reason="auth" if "未加载 DSH 登录页" in reason else "probe", port=port)
    _aux_warn("dsh-probe" if primary else "dsh-candidate",
              "本机直连失败 port=%d attempts=%d elapsed=%dms: %s" %
              (port, attempt, (time.monotonic() - started) * 1000, reason))
    return False


def detect_port():
    for p in dsh_candidates():
        if probe_dsh(p):
            # 字段级写:只更新 dsh_port(kb/06 第 24 条)。这里是热路径
            # (反代每个请求都可能调 resolve_dsh→detect_port),旧整份快照回写
            # 会把 DSH 重启瞬间其它线程/进程写的 frpc_pid/tunnel_ok 覆盖回旧值;
            # 端口没变时完全不写,热路径零 state IO。
            if read_state().get("dsh_port") != p:
                update_state(lambda s: {**s, "dsh_port": p})
            return p
    if BC_DSH_PIN and (BC_DSH_PORT or BC_DSH_HOST_PID):
        raise SystemExit(
            "宿主绑定的 DSH Web 端口未就绪(%s);多 DSH 模式下不回退全局扫描,"
            "以免控制到另一个 DSH。请确认本 app 已完全启动后重试。"
            % (("候选端口 %d" % BC_DSH_PORT) if BC_DSH_PORT
               else "按宿主 PID 未找到 127.0.0.1 LISTENING 端口"))
    raise SystemExit("未探测到 DSH Web 端口;请确认 DeepSeek 助手已启动")


# ---------------- Cookie 铸造 ----------------

def b64url_encode(b):
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def b64url_decode(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def load_secret():
    try:
        text = CRED.read_text(encoding="utf-8")
    except FileNotFoundError:
        # BC_DSH_CRED 是多 DSH 感知(2026-12-19)新增的注入点:路径指错时给可读原因,
        # 而不是裸 FileNotFoundError(traceback 里才看得到路径,面板/日志上一头雾水)。
        raise SystemExit(
            "未找到 DSH 凭据文件: %s\n"
            "(插件宿主注入的 BC_DSH_CRED 指向了不存在的文件;多 DSH 机器请确认"
            "本 app 数据目录里的 .credentials.yaml 存在)" % CRED)
    # 2026-12-19:DSH 0.3(独立版实测 0.3.0-rc.4)把凭据条目改成了 flow 风格——
    # browser-session: 后跟 `{`、kind/payload 各占一行缩进加深,旧正则要求
    # "换行后紧跟 kind: grant"从此永不命中,闸机一重新铸 cookie 就 SystemExit
    # 「未找到 browser-session 密钥」(GUI 重启轮换签名密钥后,状态里的代持
    # cookie 全灭,面板恒 401 登录页,自愈链又被这里卡死,双雷)。改双正则:
    # 旧布局优先(老 DSH 逐字节兼容),失配再用宽松窗(新布局,窗口内第一个
    # secret 即 payload 内层密钥,长度校验兜底防误吞)。
    m = (re.search(r"client-connection/browser-session:\s*\n\s*kind: grant[\s\S]*?secret:\s*(\S+)", text)
         or re.search(r"client-connection/browser-session:[\s\S]{0,400}?secret:\s*(\S+)", text))
    if not m:
        raise SystemExit("未在 %s 找到 browser-session 密钥" % CRED)
    key = b64url_decode(m.group(1))
    if len(key) != 32:
        raise SystemExit("browser-session 密钥长度异常(%d 字节)" % len(key))
    return key


def mint_cookie(days=COOKIE_LIFETIME_DAYS):
    """铸出合法的 dsh-auth Cookie(authority 绑定 remote.ymzcc.com)。"""
    if _DSH_REMOTE:
        raise SystemExit("官方浏览器配对模式不使用兼容登录凭据。")
    key = load_secret()
    now = int(time.time() * 1000)
    payload = {"version": 1, "authority": AUTHORITY, "issuedAt": now,
               "expiresAt": now + days * 86400_000}
    body = b64url_encode(json.dumps(payload, separators=(",", ":")).encode())
    sig = b64url_encode(hmac.new(key, body.encode(), hashlib.sha256).digest())
    value = "v%d.%s.%s" % (payload["version"], body, sig)
    name = "dsh-auth-" + b64url_encode(hashlib.sha256(AUTHORITY.encode()).digest())
    return name, value, payload


# ---- 代持 Cookie 保活(2026-12-19,DSH 0.3 密钥轮换根治) ----
# DSH 0.3 会随时轮换 .credentials.yaml 的 browser-session secret,state 里代持的
# dsh-auth 用旧密钥铸 → GUI 验签必败;反代又用 state 值整体替换请求同名 cookie
# → 全员 401「连接到此 Host」,直到有人手动点停止/开始。fwd housekeeping 每 2s
# 调本 tick:密钥变化(或首拍)就用**当前密钥**重铸并字段级写回 state,把失效窗压到 ~2s。
# 安全阀:只在 BC_DSH_CRED 已注入的进程里跑——没有注入的进程回退 ~/.dsh(可能
# 是另一份 app 的凭据),重铸只会写错密钥,绝不执行。
#
# 2026-12-23:改用「browser-session secret 的 sha256」当判据,不再看凭据文件 mtime。
# 原实现任何凭据写入(DSH 每新增一条 device-credentials 都会重写整份 YAML)都会
# 触发重铸;新 cookie 的 issuedAt/签名不同 → DSH 把旧式 v1 cookie 视为新设备并再
# 写一条 device-credentials → mtime 又变 → 再重铸,形成死循环(实测 17 小时多出
# 5800+ 条、.credentials.yaml 涨到 1.2MB)。只比较密钥指纹即可切断这条反馈环。
_cookie_refresh_key_sig = [None]


def _dsh_cookie_refresh_tick():
    if _DSH_REMOTE or not os.environ.get("BC_DSH_CRED"):
        return
    try:
        sig = hashlib.sha256(load_secret()).digest()
    except SystemExit as e:
        print("[gate] 代持 cookie 重铸失败(凭据读取): %s" % str(e)[:160], flush=True)
        return
    except Exception as e:
        print("[gate] 代持 cookie 重铸失败: %r" % (e,), flush=True)
        return
    if sig == _cookie_refresh_key_sig[0]:
        return
    try:
        name, value, payload = mint_cookie()
        update_state(lambda s: {**s, "cookie_name": name, "cookie_value": value,
                                "cookie_expires": payload["expiresAt"]})
        _cookie_refresh_key_sig[0] = sig
        print("[gate] 代持 dsh cookie 已按当前密钥重铸(secret=%s)" %
              hashlib.sha256(sig).hexdigest()[:8], flush=True)
    except SystemExit as e:
        print("[gate] 代持 cookie 重铸失败(凭据读取): %s" % str(e)[:160], flush=True)
    except Exception as e:
        print("[gate] 代持 cookie 重铸失败: %r" % (e,), flush=True)
# ---- Office 在线预览：复用 DSH 随附 LibreOffice Kit 转 PDF -----------------
#
# DSH 原生 documentpreview 对 Word/PowerPoint 先转 PDF；这里也对 XLS 用同法兜底。
# XLSX 仍在统一预览页里走工作表表格，不经过本模块。
# 这里不安装、不搜索系统 LibreOffice，而是调用当前 DSH 安装里的同一套引擎；
# 引擎不可用时明确回 503，原有的 xlsx/docx 轻量解析端点仍可使用。

_OFFICE_EXTS = {".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx"}
_OFFICE_MAX_INPUT = 50 * 1024 * 1024
_OFFICE_MAX_OUTPUT = 100 * 1024 * 1024
_OFFICE_CACHE_MAX_BYTES = 64 * 1024 * 1024
_OFFICE_CACHE = OrderedDict()
_OFFICE_CACHE_LOCK = threading.Lock()
_OFFICE_CONVERT_SLOTS = threading.BoundedSemaphore(2)
_OFFICE_RUNTIME = None
_OFFICE_RUNTIME_LOCK = threading.Lock()

_OFFICE_HELPER_JS = r"""
import { createConverter } from __KIT_IMPORT__;

const [inputPath, outputPath] = process.argv.slice(2);
let converter = null;
try {
  converter = await createConverter({
    timeoutMs: 120000,
    maxInputBytes: 52428800,
    maxOutputBytes: 104857600,
    resolveEnginePackage(name) {
      return __ENGINE_ROOT__ + '/node_modules/' + name + '/package.json';
    },
  });
  const result = await converter.render({ inputPath, outputPath });
  console.log(JSON.stringify({ ok: true, pageCount: result.pageCount || 0 }));
} catch (error) {
  console.error(JSON.stringify({ code: (error && error.code) || 'failed' }));
  process.exitCode = 1;
} finally {
  if (converter) await converter.dispose();
}
"""


class _OfficePreviewError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def _office_dsh_exes():
    """找当前 DSH 的 Electron 可执行文件，不读写 DSH 配置或凭据。"""
    found = []

    def add(value):
        if not value:
            return
        try:
            p = Path(value).expanduser()
            if p.is_file() and str(p) not in found:
                found.append(str(p))
        except OSError:
            pass

    add(os.environ.get("DSH_NODE_EXECUTABLE"))
    if os.name != "nt":
        return found
    # 闸机生产进程通常没有 DSH_NODE_EXECUTABLE。tasklist 只负责找 PID，
    # 真正的完整路径用 Win32 QueryFullProcessImageNameW 取，避免写死安装目录。
    try:
        out = _run_hidden(["tasklist", "/FO", "CSV", "/NH"],
                          capture_output=True, text=True, errors="replace",
                          timeout=15).stdout
        pids = []
        for line in out.splitlines():
            fields = line.split('","')
            if len(fields) >= 2 and fields[0].strip('"').lower() in DSH_PROCESS_NAMES:
                try:
                    pids.append(int(fields[1]))
                except ValueError:
                    pass
        if pids:
            import ctypes
            from ctypes import wintypes
            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            open_process = k32.OpenProcess
            open_process.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            open_process.restype = wintypes.HANDLE
            query = k32.QueryFullProcessImageNameW
            query.argtypes = [wintypes.HANDLE, wintypes.DWORD,
                              wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
            query.restype = wintypes.BOOL
            close = k32.CloseHandle
            close.argtypes = [wintypes.HANDLE]
            close.restype = wintypes.BOOL
            for pid in pids:
                handle = open_process(0x1000, False, pid)  # QUERY_LIMITED_INFORMATION
                if not handle:
                    continue
                try:
                    size = wintypes.DWORD(32768)
                    buf = ctypes.create_unicode_buffer(size.value)
                    if query(handle, 0, buf, ctypes.byref(size)):
                        add(buf.value)
                finally:
                    close(handle)
    except Exception:
        pass
    return found


def _office_runtime():
    """返回 Electron + asar 内 Kit + asar.unpacked 引擎根；只缓存成功结果。"""
    global _OFFICE_RUNTIME
    with _OFFICE_RUNTIME_LOCK:
        if _OFFICE_RUNTIME is not None:
            return _OFFICE_RUNTIME
        candidates = []
        install = os.environ.get("DSH_INSTALL_DIR") or ""
        if install:
            ip = Path(install)
            if ip.name.lower() == "app.asar":
                candidates.append((None, ip))
            else:
                candidates.append((None, ip / "resources" / "app.asar"))
        for exe in _office_dsh_exes():
            ep = Path(exe)
            candidates.append((ep, ep.parent / "resources" / "app.asar"))
            candidates.append((ep, ep.parent.parent / "Resources" / "app.asar"))
        for exe, asar in candidates:
            try:
                if not asar.is_file():
                    continue
                unpacked = Path(str(asar).replace(".asar", ".asar.unpacked", 1))
                engine_scope = unpacked / "node_modules" / "@deepseek-ai"
                if not engine_scope.is_dir():
                    continue
                engines = [p for p in engine_scope.glob("libreoffice-kit-*")
                           if p.is_dir() and p.name != "libreoffice-kit-wasm"]
                if not engines:
                    continue
                kit = asar / "node_modules" / "@deepseek-ai" / "libreoffice-kit" / "lib" / "index.js"
                if exe is None:
                    exes = _office_dsh_exes()
                    if not exes:
                        continue
                    exe = Path(exes[0])
                _OFFICE_RUNTIME = {"exe": str(exe), "kit": kit, "engine_root": unpacked}
                return _OFFICE_RUNTIME
            except OSError:
                continue
        raise _OfficePreviewError(
            503, "当前 DSH 未携带可用的 Office 转换引擎，请下载后查看")


def _office_cache_get(key):
    with _OFFICE_CACHE_LOCK:
        hit = _OFFICE_CACHE.get(key)
        if hit is not None:
            _OFFICE_CACHE.move_to_end(key)
        return hit


def _office_cache_put(key, data):
    if len(data) > _OFFICE_CACHE_MAX_BYTES:
        return
    with _OFFICE_CACHE_LOCK:
        _OFFICE_CACHE.pop(key, None)
        _OFFICE_CACHE[key] = data
        _OFFICE_CACHE.move_to_end(key)
        while sum(len(v) for v in _OFFICE_CACHE.values()) > _OFFICE_CACHE_MAX_BYTES:
            _OFFICE_CACHE.popitem(last=False)


def _office_convert_pdf(target):
    """源文件 → PDF bytes；只读源文件，临时目录退出即整体删除。"""
    import tempfile
    try:
        before = target.stat()
    except OSError:
        raise _OfficePreviewError(404, "文件不存在或不可预览")
    if before.st_size > _OFFICE_MAX_INPUT:
        raise _OfficePreviewError(413, "Office 文件超过 50MB，不支持在线预览")
    key = (str(target), before.st_mtime_ns, before.st_size)
    cached = _office_cache_get(key)
    if cached is not None:
        return cached
    if not _OFFICE_CONVERT_SLOTS.acquire(blocking=False):
        raise _OfficePreviewError(503, "Office 转换队列正忙，请稍后重试")
    try:
        runtime = _office_runtime()
        tmp_parent = HERE / "_dsh_tmp" / "office-preview"
        tmp_parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="job-", dir=str(tmp_parent)) as td:
            td = Path(td)
            output = td / "preview.pdf"  # Kit 要求输出事先不存在（独占创建）
            helper = td / "convert.mjs"
            source = _OFFICE_HELPER_JS.replace(
                "__KIT_IMPORT__", json.dumps(runtime["kit"].as_uri(), ensure_ascii=False))
            source = source.replace(
                "__ENGINE_ROOT__", json.dumps(str(runtime["engine_root"]), ensure_ascii=False))
            with open(helper, "w", encoding="utf-8", newline="\n") as f:
                f.write(source)
            env = os.environ.copy()
            env["ELECTRON_RUN_AS_NODE"] = "1"
            try:
                with open(td / "stdout.log", "wb") as out, open(td / "stderr.log", "wb") as err:
                    proc = _run_hidden([runtime["exe"], str(helper), str(target), str(output)],
                                       env=env, stdout=out, stderr=err, timeout=135)
            except subprocess.TimeoutExpired:
                raise _OfficePreviewError(504, "Office 转换超时，请稍后重试或下载后查看")
            if proc.returncode != 0 or not output.is_file():
                raise _OfficePreviewError(415, "Office 转换失败，文件可能损坏或格式不受支持")
            if output.stat().st_size > _OFFICE_MAX_OUTPUT:
                raise _OfficePreviewError(413, "转换后的 PDF 超过 100MB，不支持在线预览")
            data = output.read_bytes()
        try:
            after = target.stat()
            if (after.st_mtime_ns, after.st_size) != (before.st_mtime_ns, before.st_size):
                raise _OfficePreviewError(409, "文件正在变化，请保存完成后重试")
        except OSError:
            raise _OfficePreviewError(404, "文件不存在或不可预览")
        if not data.startswith(b"%PDF-"):
            raise _OfficePreviewError(415, "Office 转换结果无效，请下载后查看")
        _office_cache_put(key, data)
        return data
    finally:
        _OFFICE_CONVERT_SLOTS.release()
# ---------------- 本地闸机(TOTP 2FA + 反代) ----------------

GATE_COOKIE = "bc-gate"
# A1(2026-11-25)cookie 滑动续期:剩余寿命低于该阈值时,在已验证响应里顺手换发
# 新 bc-gate(同 dev 重签)。否则 30 天不开面板的设备必然掉进 401 死路——App 端
# 以前只在打开面板时才持久化新 cookie,15s 一次的 push-poll 从不续期。
GATE_COOKIE_RENEW_AHEAD_SEC = 15 * 86400
GATE_PREFIX = "/browserctl-gate/"
# 同一台机器上可以并存「正式版」和「测试副本」两份插件,它们各自拉起一个闸机进程
# (端口由 _select_fwd_port 自动避让,互不干扰)。测试副本的插件 host 用的是
# /browserctl-test-gate/ 前缀,而闸机这边的端点实现是同一套,所以路由入口同时认两个前缀。
# 只影响「路由匹配」这一层:_serve_gate() 内部按后缀分发,鉴权(X-BC-Admin / 2FA 会话)
# 与业务逻辑完全共用,不会因为换了前缀而放宽任何检查。
GATE_PREFIXES = (GATE_PREFIX, "/browserctl-test-gate/")

# ---- PWA:面板「添加到主屏幕」静态资源与注入标签(见 _serve_pwa/_inject_pwa_tags) ----
PWA_DIR = HERE / "browserctl_pwa"
PWA_MANIFEST = """{
  "name": "DSH 远程助手",
  "short_name": "DSH 助手",
  "description": "DeepSeek 助手远程控制面板",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#121316",
  "theme_color": "#121316",
  "icons": [
    {"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
    {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"}
  ]
}"""

# ---- 移动端工具条：注入面板根 HTML 的悬浮条(返回 / 全屏 / 视口宽度 / 清缓存刷新 / 工单) ----
# 背景：手机浏览器(尤其"添加到主屏幕"的 standalone 模式)里打开面板后,
# ①没有浏览器后退键可用(无法返回官网/上一页) ②没有全屏入口 ③没有 App 那样的
# 视口宽度调节 ④页面显示异常时没有"清缓存重来"的入口(standalone 连刷新按钮都
# 没有) ⑤出问题时没有顺手的上传工单入口。电脑版有浏览器工具栏,这些都不是
# 问题,所以本工具条只在触屏设备(any-pointer: coarse)显示,桌面版零改动。
# 「清除缓存并刷新」语义对齐 App 的「清缓存并重连」(2026-11-09):清 Cache
# Storage + 主文档绕 HTTP 缓存重取一遍后整页 reload;**绝不动** Cookie(bc-gate
# 登录)、localStorage(视口设置等)、IndexedDB(SW 设备签名密钥)和 Service Worker
# 本身——PWA SW 是设备签名代理,注销它反而会把好好的登录搞成 401 重装死循环。
# 「上传工单」= 就地弹窗提交(2026-12-19 用户拍板,替代"跳官网工单页"方案——
# 跳走会丢掉面板页的现场诊断,弹窗在本页采集 console/报错/失败请求环形缓冲,
# 预览+勾选确认后随工单直提官网 /api/tickets(dsh_session 双通道鉴权,面板与官网
# 同源,同源 POST 天然过 CSRF 守卫);未登录官网账号时 401 → 弹层内引导新窗口登录,
# 回本页再提交,已捕获的诊断不丢。捕获层在页面加载第一刻装好(注入位置紧跟 <head>,
# 早于 DSH 全部脚本):console 打补丁 + window.error/unhandledrejection + fetch 包装
# (只记 ≥400/超 8s/网络错,URL 剥 query 防凭据进诊断),sessionStorage 镜像跨重载接续;
# 诊断仅在弹窗里点「生成并预览」且勾选确认后才随提交上行(自愿+可预览+显式勾选,
# kb/22 硬约定),不点不传。官网工单页保留为弹层底部小链接(查看历史进度)。
# 视口宽度用「− / 数值 / +」加减步进器在 400–3200px 间调节(每按一次 ±20px,
# App 同款交互;点中间数字可直接手输任意值,长按数值恢复自适应——不放"自适应"
# 按钮,那个位置挨着加减号,最容易误触)。
# 横竖屏各记一套宽度(dsh_mb_vp_p / dsh_mb_vp_l,旧版单值 dsh_mb_vp 首次运行
# 自动迁移到两套),旋转屏幕时自动切到该方向记住的宽度;方向判定必须用
# screen.orientation,不能比较 innerWidth/innerHeight——固定视口宽度会把布局
# 视口撑宽,竖屏也会被误判成横屏。选了固定宽度后用 MutationObserver 纠正页面
# 自身对 viewport meta 的改写;该方向没设固定宽度就完全不碰页面 meta。
# App(UA 含 DshRemote/)不注入本工具条,自有原生导航。
# 长按 FAB 0.6s 可隐藏整个工具条;但「添加到主屏幕」的 standalone 窗口没有刷新按钮,
# iOS 重新点开图标又常是冻结恢复旧页面而非重新加载,隐藏状态会被一直带走。
# 所以隐藏不是永久的:切回前台(visibilitychange)或 pageshow(persisted) 自动恢复显示。
# 返回逻辑 = history.back();若 900ms 后仍停留在本页(无历史可退)则兜底跳官网 /app。
# ---- 旧内核兼容层(2026-12-01,工单 T-20261130-0fefbe / c4d0c8) ----
# 内容 = shared/bc-polyfill.js 逐字副本(docs/tools/check_polyfill_sync.py 校验)。
# 为什么它必须最先注入:DSH 2.0.24-next 的连接层(@deepseek-ai/dsh-api-gateway)
# 直接用 AbortSignal.any(Chrome 116)/Promise.withResolvers(Chrome 119),而页面里
# 更早的执行点有两处——body 收尾前的内联 boot-ready 脚本、head 里 parser-blocking
# 的 /plugins/?? 组合包——所以任何 client 插件形式的 polyfill 都来不及。华为 ArkWeb
# (UA 自报 Chrome/114)这类旧内核一进面板就抛 TypeError,事件流建不起来 -> 无限重连
# + 自动整页重载,用户看到的就是「没法连接 / 显示有问题」。
# 与 App 侧 ShimInjector 注入同一份,靠 window.__bcPolyfill 幂等,重复注入无害。
_BC_POLYFILL_JS = r"""
/* bc-polyfill.js — 旧内核兼容层（Chromium < 119 / Safari < 17.4），2026-12-01。
 *
 * 为什么需要它：DSH 2.0.24-next 的 @deepseek-ai/dsh-api-gateway 客户端在**连接层**
 * 直接调用 Promise.withResolvers（Chrome 119）和 AbortSignal.any（Chrome 116）。
 * 华为 / 荣耀 ArkWeb（UA 自报 Chrome/114.0.5735.196）、长期未升级的 Android System
 * WebView、iOS 17.4 之前的 Safari 进远控页就会抛
 *   TypeError: AbortSignal.any is not a function
 *   TypeError: Promise.withResolvers is not a function
 * 前者让远端事件流永远建不起来 → [connection] connection lost 无限重试 →
 * 「回前台重连卡死，两轮复查无恢复，已自动重载兜底」→ 整页重载死循环，
 * 用户看到的就是「没法连接 / 显示有问题」（工单 T-20261130-0fefbe / T-20261130-c4d0c8）。
 *
 * 为什么必须注入在**文档最前面**：出错的两个位置
 *   1) dsh-host-webserver 在 body 收尾前塞的内联脚本
 *      (globalThis.__DSH_BOOT_READY__ ??= Promise.withResolvers()).resolve()
 *   2) <head> 里 parser-blocking 的 /plugins/?? 组合包
 * 都早于任何 client 插件执行，所以 dsh-plugin-js-polyfills 这类插件永远来不及。
 * 注入点只有两处能赢：App 的 ShimInjector（<head> 之后）与闸机的 _inject_pwa_tags。
 *
 * 嵌入约定（改本文件前先读）：
 *   - 本文件被逐字嵌入 mobile/.../BcPolyfill.java 的文本块与 gate/inject_html.py 的
 *     字面量，**禁止出现反斜杠字符**（Java 文本块会当转义符，编译直接炸），
 *     **禁止出现脚本闭合标签的尖括号序列**（会把注入用的 script 元素提前截断）。
 *     字符串换行一律用 String.fromCharCode(10)。
 *   - 语法保持 ES5（var / function），不用箭头函数 / 模板字符串 / class，
 *     以便连更老的内核也能安全解析。
 *   - 全部特性检测：新内核上一个原型都不碰，完全 inert。
 *   - pdf.js 的预览 Worker 是 new Blob([pdf.worker 源, marker]) 拼出来的独立 realm，
 *     这里沿用 dsh-plugin-js-polyfills 的办法：真打了补丁才包一层 Blob，把同一份
 *     bcPatch 源码前置进带 dsh-pdf-worker-ready 标记的 Blob。
 *
 * 用 python docs/tools/check_polyfill_sync.py 校验两份嵌入副本与本文件一致。
 */
(function () {
  'use strict';
  if (window.__bcPolyfill) return;
  window.__bcPolyfill = 1;

  /* 只在 realm 无关的全局上工作：这段源码还会被塞进 pdf.js 的 Worker Blob，
     所以绝不能引用 window / document / location。 */
  function bcPatch() {
    var needs = false;

    function def(target, name, value) {
      try {
        Object.defineProperty(target, name, {
          value: value, writable: true, configurable: true, enumerable: false
        });
      } catch (e) {
        try { target[name] = value; } catch (e2) {}
      }
    }

    function each(iterable, fn) {
      if (iterable == null) return;
      if (typeof iterable[Symbol.iterator] === 'function') {
        for (var it = iterable[Symbol.iterator](), st = it.next(); !st.done; st = it.next()) fn(st.value);
        return;
      }
      for (var i = 0; i < iterable.length; i++) fn(iterable[i]);
    }

    /* ---- 连接层两个致命缺口的本体 ---- */
    if (typeof Promise === 'function' && typeof Promise.withResolvers !== 'function') {
      def(Promise, 'withResolvers', function withResolvers() {
        var out = {};
        out.promise = new Promise(function (resolve, reject) {
          out.resolve = resolve;
          out.reject = reject;
        });
        return out;
      });
      needs = true;
    }
    if (typeof Promise === 'function' && typeof Promise.try !== 'function') {
      def(Promise, 'try', function (fn) {
        var args = Array.prototype.slice.call(arguments, 1);
        return new Promise(function (resolve) { resolve(fn.apply(undefined, args)); });
      });
      needs = true;
    }
    if (typeof AbortSignal === 'function' && typeof AbortSignal.any !== 'function') {
      def(AbortSignal, 'any', function any(signals) {
        var out = new AbortController();
        var list = [];
        each(signals, function (s) { if (s) list.push(s); });
        for (var i = 0; i < list.length; i++) {
          if (list[i].aborted) {
            try { out.abort(list[i].reason); } catch (e) { out.abort(); }
            return out.signal;
          }
        }
        var onAbort = function () {
          for (var j = 0; j < list.length; j++) {
            try { list[j].removeEventListener('abort', onAbort); } catch (e) {}
          }
          try { out.abort(this.reason); } catch (e2) { out.abort(); }
        };
        for (var k = 0; k < list.length; k++) list[k].addEventListener('abort', onAbort);
        return out.signal;
      });
      needs = true;
    }
    if (typeof AbortSignal === 'function' && typeof AbortSignal.timeout !== 'function') {
      def(AbortSignal, 'timeout', function timeout(ms) {
        var out = new AbortController();
        setTimeout(function () { try { out.abort(); } catch (e) {} }, ms);
        return out.signal;
      });
      needs = true;
    }

    /* ---- 分组工具（Chrome 117） ---- */
    function groupBy(plainObject, collection, iteratee) {
      var out = plainObject ? Object.create(null) : new Map();
      var index = 0;
      each(collection, function (item) {
        var key = iteratee(item, index);
        index = index + 1;
        if (plainObject) {
          if (!Object.prototype.hasOwnProperty.call(out, key)) out[key] = [];
          out[key].push(item);
        } else {
          var bucket = out.get(key);
          if (bucket === undefined) { bucket = []; out.set(key, bucket); }
          bucket.push(item);
        }
      });
      return out;
    }
    if (typeof Object.groupBy !== 'function') {
      def(Object, 'groupBy', function (collection, iteratee) {
        return groupBy(true, collection, iteratee);
      });
      needs = true;
    }
    if (typeof Map === 'function' && typeof Map.groupBy !== 'function') {
      def(Map, 'groupBy', function (collection, iteratee) {
        return groupBy(false, collection, iteratee);
      });
      needs = true;
    }

    /* ---- Set 集合运算（Chrome 122；DSH 的 remote-access / remotes 客户端在用） ---- */
    if (typeof Set === 'function') {
      var sp = Set.prototype;
      if (typeof sp.union !== 'function') {
        def(sp, 'union', function (other) {
          var out = new Set(this);
          each(other, function (v) { out.add(v); });
          return out;
        });
        needs = true;
      }
      if (typeof sp.intersection !== 'function') {
        def(sp, 'intersection', function (other) {
          var out = new Set();
          var self = this;
          each(other, function (v) { if (self.has(v)) out.add(v); });
          return out;
        });
        needs = true;
      }
      if (typeof sp.difference !== 'function') {
        def(sp, 'difference', function (other) {
          var out = new Set(this);
          each(other, function (v) { out.delete(v); });
          return out;
        });
        needs = true;
      }
      if (typeof sp.symmetricDifference !== 'function') {
        def(sp, 'symmetricDifference', function (other) {
          var out = new Set(this);
          var self = this;
          each(other, function (v) {
            if (self.has(v)) out.delete(v); else out.add(v);
          });
          return out;
        });
        needs = true;
      }
      if (typeof sp.isSubsetOf !== 'function') {
        def(sp, 'isSubsetOf', function (other) {
          var target = other instanceof Set ? other : new Set(other);
          var ok = true;
          this.forEach(function (v) { if (!target.has(v)) ok = false; });
          return ok;
        });
        needs = true;
      }
      if (typeof sp.isSupersetOf !== 'function') {
        def(sp, 'isSupersetOf', function (other) {
          var self = this;
          var ok = true;
          each(other, function (v) { if (!self.has(v)) ok = false; });
          return ok;
        });
        needs = true;
      }
      if (typeof sp.isDisjointFrom !== 'function') {
        def(sp, 'isDisjointFrom', function (other) {
          var target = other instanceof Set ? other : new Set(other);
          var ok = true;
          this.forEach(function (v) { if (target.has(v)) ok = false; });
          return ok;
        });
        needs = true;
      }
    }

    /* ---- 不可变数组方法（Chrome 110；老 Safari 仍缺） ---- */
    if (typeof Array.prototype.toSorted !== 'function') {
      def(Array.prototype, 'toSorted', function (compare) {
        var copy = Array.prototype.slice.call(this);
        copy.sort(compare);
        return copy;
      });
      needs = true;
    }
    if (typeof Array.prototype.toReversed !== 'function') {
      def(Array.prototype, 'toReversed', function () {
        return Array.prototype.slice.call(this).reverse();
      });
      needs = true;
    }
    if (typeof Array.prototype.toSpliced !== 'function') {
      def(Array.prototype, 'toSpliced', function (start, deleteCount) {
        var copy = Array.prototype.slice.call(this);
        var extra = Array.prototype.slice.call(arguments, 2);
        var args = [start, deleteCount].concat(extra);
        Array.prototype.splice.apply(copy, args);
        return copy;
      });
      needs = true;
    }
    if (typeof Array.prototype.with !== 'function') {
      def(Array.prototype, 'with', function (index, value) {
        var copy = Array.prototype.slice.call(this);
        var i = index < 0 ? copy.length + index : index;
        if (i < 0 || i >= copy.length) throw new RangeError('Array.with: index out of range');
        copy[i] = value;
        return copy;
      });
      needs = true;
    }
    if (typeof Array.prototype.findLast !== 'function') {
      def(Array.prototype, 'findLast', function (fn, thisArg) {
        for (var i = this.length - 1; i >= 0; i--) {
          if (fn.call(thisArg, this[i], i, this)) return this[i];
        }
        return undefined;
      });
      needs = true;
    }
    if (typeof Array.prototype.findLastIndex !== 'function') {
      def(Array.prototype, 'findLastIndex', function (fn, thisArg) {
        for (var i = this.length - 1; i >= 0; i--) {
          if (fn.call(thisArg, this[i], i, this)) return i;
        }
        return -1;
      });
      needs = true;
    }
    if (typeof Object.hasOwn !== 'function') {
      def(Object, 'hasOwn', function (object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
      });
      needs = true;
    }

    /* ---- pdf.js 预览链路（Chrome 140/147） ---- */
    if (typeof Math === 'object' && Math && typeof Math.sumPrecise !== 'function') {
      def(Math, 'sumPrecise', function sumPrecise(numbers) {
        if (numbers == null || typeof numbers[Symbol.iterator] !== 'function') {
          throw new TypeError('Math.sumPrecise: argument must be iterable');
        }
        var sum = 0;
        for (var it = numbers[Symbol.iterator](), st = it.next(); !st.done; st = it.next()) {
          var n = st.value;
          if (typeof n !== 'number') throw new TypeError('Math.sumPrecise: non-number element');
          sum = sum + n;
        }
        return sum;
      });
      needs = true;
    }
    if (typeof Map === 'function' && typeof Map.prototype.getOrInsert !== 'function') {
      def(Map.prototype, 'getOrInsert', function (key, value) {
        if (!this.has(key)) this.set(key, value);
        return this.get(key);
      });
      needs = true;
    }
    if (typeof Map === 'function' && typeof Map.prototype.getOrInsertComputed !== 'function') {
      def(Map.prototype, 'getOrInsertComputed', function (key, callback) {
        if (typeof callback !== 'function') throw new TypeError('Map.getOrInsertComputed: callback must be a function');
        if (!this.has(key)) this.set(key, callback(key));
        return this.get(key);
      });
      needs = true;
    }
    if (typeof WeakMap === 'function' && typeof WeakMap.prototype.getOrInsert !== 'function') {
      def(WeakMap.prototype, 'getOrInsert', function (key, value) {
        if (!this.has(key)) this.set(key, value);
        return this.get(key);
      });
      needs = true;
    }
    if (typeof WeakMap === 'function' && typeof WeakMap.prototype.getOrInsertComputed !== 'function') {
      def(WeakMap.prototype, 'getOrInsertComputed', function (key, callback) {
        if (typeof callback !== 'function') throw new TypeError('WeakMap.getOrInsertComputed: callback must be a function');
        if (!this.has(key)) this.set(key, callback(key));
        return this.get(key);
      });
      needs = true;
    }

    var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    if (typeof Uint8Array === 'function' && typeof Uint8Array.fromBase64 !== 'function') {
      def(Uint8Array, 'fromBase64', function fromBase64(source) {
        var s = String(source);
        var out = [];
        var buffer = 0;
        var bits = 0;
        for (var i = 0; i < s.length; i++) {
          var code = s.charCodeAt(i);
          if (code <= 32 || code === 61) continue;              /* 空白与 '=' 填充 */
          var ch = s.charAt(i);
          var v;
          if (ch === '+' || ch === '-') v = 62;
          else if (ch === '/' || ch === '_') v = 63;
          else v = B64.indexOf(ch);
          if (v < 0) throw new SyntaxError('Uint8Array.fromBase64: invalid character');
          buffer = ((buffer & 0x3f) << 6) | v;
          bits = bits + 6;
          buffer = buffer & 0xfff;
          if (bits >= 8) {
            bits = bits - 8;
            out.push((buffer >> bits) & 0xff);
          }
        }
        if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) {
          throw new SyntaxError('Uint8Array.fromBase64: invalid final bits');
        }
        return new Uint8Array(out);
      });
      needs = true;
    }
    var HEX_DIGITS = '0123456789abcdefABCDEF';
    if (typeof Uint8Array === 'function' && typeof Uint8Array.fromHex !== 'function') {
      def(Uint8Array, 'fromHex', function fromHex(source) {
        var s = String(source);
        if (s.length % 2 !== 0) throw new SyntaxError('Uint8Array.fromHex: odd length');
        var out = [];
        for (var i = 0; i < s.length; i += 2) {
          var hi = HEX_DIGITS.indexOf(s.charAt(i));
          var lo = HEX_DIGITS.indexOf(s.charAt(i + 1));
          if (hi < 0 || lo < 0) throw new SyntaxError('Uint8Array.fromHex: invalid character');
          out.push(((hi % 16) << 4) | (lo % 16));
        }
        return new Uint8Array(out);
      });
      needs = true;
    }
    if (typeof Uint8Array === 'function' && typeof Uint8Array.prototype.toHex !== 'function') {
      def(Uint8Array.prototype, 'toHex', function toHex() {
        var HEX = '0123456789abcdef';
        var out = '';
        for (var i = 0; i < this.length; i++) out += HEX[this[i] >> 4] + HEX[this[i] & 15];
        return out;
      });
      needs = true;
    }
    if (typeof Uint8Array === 'function' && typeof Uint8Array.prototype.toBase64 !== 'function') {
      def(Uint8Array.prototype, 'toBase64', function toBase64() {
        var binary = '';
        for (var i = 0; i < this.length; i++) binary += String.fromCharCode(this[i]);
        if (typeof btoa === 'function') return btoa(binary);
        var out = '';
        for (var j = 0; j < this.length; j += 3) {
          var a = this[j];
          var b = j + 1 < this.length ? this[j + 1] : -1;
          var c = j + 2 < this.length ? this[j + 2] : -1;
          out += B64.charAt(a >> 2);
          out += B64.charAt(((a & 3) << 4) | (b < 0 ? 0 : b >> 4));
          out += b < 0 ? '=' : B64.charAt(((b & 15) << 2) | (c < 0 ? 0 : c >> 6));
          out += c < 0 ? '=' : B64.charAt(c & 63);
        }
        return out;
      });
      needs = true;
    }

    return needs;
  }

  var patched = bcPatch();
  if (!patched) return;   /* 新内核：一个原型都不碰 */

  /* pdf.js 的预览 Worker 是 new Blob([pdf.worker 源, dsh-pdf-worker-ready 标记]) 拼出来的
     独立 realm，页面里的补丁进不去。只有真打过补丁才包 Blob：带标记的 Blob 把同一份
     bcPatch 前置，其它 Blob（HTML/Excel/媒体/下载）原样放行。 */
  var MARKER = 'dsh-pdf-worker-ready';
  var WORKER_TEXT = '(' + bcPatch.toString() + ')();';
  if (typeof Blob === 'function') {
    var NativeBlob = Blob;
    if (!NativeBlob.__bcPolyfillWrapped) {
      var PatchedBlob = function bcPatchedBlob(parts, options) {
        if (Array.isArray(parts)) {
          for (var i = 0; i < parts.length; i++) {
            var part = parts[i];
            if (typeof part === 'string' && part.indexOf(MARKER) !== -1) {
              var copy = parts.slice();
              copy[0] = WORKER_TEXT + (copy.length > 0 ? copy[0] : '');
              return new NativeBlob(copy, options);
            }
          }
        }
        return new NativeBlob(parts, options);
      };
      PatchedBlob.prototype = NativeBlob.prototype;
      PatchedBlob.__bcPolyfillWrapped = true;
      try { window.Blob = PatchedBlob; } catch (e) {}
    }
  }
})();
"""

_BC_POLYFILL_TAG = b"<script>" + _BC_POLYFILL_JS.encode("utf-8") + b"</script>"

_MOBILE_TOOLBAR_JS = """(function(){
try{
if (window.__dshMbBar) return;
window.__dshMbBar = 1;
if (!matchMedia('(any-pointer: coarse)').matches) return;

// ---- 工单诊断捕获层:console/error/fetch 环形缓冲,页面加载即装(注入位置早于 DSH 全部脚本) ----
// 只进本页内存+sessionStorage 环形缓冲,绝不主动上行;弹窗里「生成并预览」+勾选后才随工单提交。
var mbRing={console:[],errors:[],net:[]};
var mbCap={console:400,errors:100,net:300};
var mbTot={console:0,errors:0,net:0};
function mbClip(s,n){ s=String(s==null?'':s); return s.length>n ? s.slice(0,n) : s }
function mbPush(kind,row){ mbTot[kind]++; row.t=Date.now(); var a=mbRing[kind]; a.push(row); if (a.length>mbCap[kind]) a.splice(0,a.length-mbCap[kind]) }
function mbFmt(args){
  var out=[];
  for (var i=0;i<args.length;i++){
    var a=args[i], t=typeof a;
    if (t==='string') out.push(a);
    else if (a instanceof Error) out.push(mbClip((a&&a.message)||a,200)+' | '+mbClip(a&&a.stack,300));
    else if (t==='object' && a!==null){ try{ out.push(mbClip(JSON.stringify(a),300)) }catch(e){ out.push('[object]') } }
    else out.push(String(a));
  }
  return mbClip(out.join(' '),500);
}
(function(){
  try{
    var names=['log','info','warn','error'];
    for (var i=0;i<names.length;i++){
      (function(name){
        var orig=console[name];
        if (typeof orig!=='function') return;
        console[name]=function(){
          try{ mbPush('console',{ level:name==='info'?'log':name, msg:mbFmt(arguments) }) }catch(e){}
          return orig.apply(console,arguments);
        };
      })(names[i]);
    }
  }catch(e){}
  try{
    window.addEventListener('error',function(ev){
      try{ mbPush('errors',{ msg:mbClip(ev&&ev.message,500), src:mbClip(ev&&ev.filename,200), stack:mbClip(ev&&ev.error&&ev.error.stack,1200) }) }catch(e){}
    },true);
    window.addEventListener('unhandledrejection',function(ev){
      try{
        var r=ev&&ev.reason;
        mbPush('errors',{ msg:mbClip('unhandledrejection: '+((r&&r.message)||r),500), src:'', stack:mbClip(r&&r.stack,1200) });
      }catch(e){}
    });
  }catch(e){}
  try{
    if (typeof window.fetch==='function' && !window.fetch.__dshMbWrapped){
      var mbOf=window.fetch;
      var mbWrapped=function(){
        var args=arguments, url='', method='GET';
        try{
          var inp=args[0];
          url=(typeof inp==='string')?inp:((inp&&inp.url)||'');
          method=String((args[1]&&args[1].method)||(inp&&inp.method)||'GET').toUpperCase();
        }catch(e){}
        var t0=Date.now();
        return mbOf.apply(this,arguments).then(function(resp){
          try{
            if (resp && (resp.status>=400 || Date.now()-t0>8000)){
              mbPush('net',{ url:mbClip(String(url).split('?')[0],400), method:method, status:resp.status, ms:Date.now()-t0 });
            }
          }catch(e){}
          return resp;
        },function(err){
          try{
            mbPush('net',{ url:mbClip(String(url).split('?')[0],400), method:method, status:0, ms:Date.now()-t0, err:mbClip((err&&err.message)||err,200) });
          }catch(e){}
          throw err;
        });
      };
      mbWrapped.__dshMbWrapped=1;
      window.fetch=mbWrapped;
    }
  }catch(e){}
})();
// sessionStorage 镜像:整页重载(面板自动重载兜底)后接续,时间戳保留
var mbSS='dsh_mb_diag';
function mbSave(){
  try{ sessionStorage.setItem(mbSS, JSON.stringify({ c:mbRing.console.slice(-160), e:mbRing.errors.slice(-40), n:mbRing.net.slice(-100), t:mbTot })) }catch(e){}
}
function mbLoad(){
  try{
    var raw=sessionStorage.getItem(mbSS);
    if (!raw) return;
    var d=JSON.parse(raw);
    if (!d || typeof d!=='object') return;
    if (Array.isArray(d.c)) mbRing.console=d.c.concat(mbRing.console).slice(-mbCap.console);
    if (Array.isArray(d.e)) mbRing.errors=d.e.concat(mbRing.errors).slice(-mbCap.errors);
    if (Array.isArray(d.n)) mbRing.net=d.n.concat(mbRing.net).slice(-mbCap.net);
    if (d.t && typeof d.t==='object') mbTot={ console:Number(d.t.console)||0, errors:Number(d.t.errors)||0, net:Number(d.t.net)||0 };
  }catch(e){}
}
mbLoad();
setInterval(mbSave,10000);
try{ window.addEventListener('pagehide',mbSave) }catch(e){}

var LS_OLD='dsh_mb_vp', LS_P='dsh_mb_vp_p', LS_L='dsh_mb_vp_l';
var VP_FIT='width=device-width, initial-scale=1, viewport-fit=cover';
var VP_MIN=400, VP_MAX=3200;
function isLandscape(){
  try{
    var so=window.screen&&screen.orientation;
    if (so&&so.type) return so.type.indexOf('landscape')===0;
  }catch(e){}
  try{
    if (typeof window.orientation==='number') return Math.abs(window.orientation)===90||Math.abs(window.orientation)===270;
  }catch(e){}
  try{ if (screen.width&&screen.height) return screen.width>screen.height }catch(e){}
  return (window.innerWidth||0)>(window.innerHeight||0);
}
function keyFor(land){ return land?LS_L:LS_P }
function getPreset(){ try{return localStorage.getItem(keyFor(isLandscape()))||''}catch(e){return ''} }
// 旧版单值(dsh_mb_vp)迁移:两个方向各存一份,迁移完删旧键,之后各方向独立。
(function migrate(){
  try{
    var old=localStorage.getItem(LS_OLD);
    if (old===null) return;
    if (localStorage.getItem(LS_P)===null) localStorage.setItem(LS_P,old);
    if (localStorage.getItem(LS_L)===null) localStorage.setItem(LS_L,old);
    localStorage.removeItem(LS_OLD);
  }catch(e){}
})();

var applying=false, vpObs=null, vpMeta=null;
function findMeta(){
  if (vpMeta && vpMeta.isConnected) return vpMeta;
  var m=document.querySelector('meta[name="viewport"]');
  if(!m){ m=document.createElement('meta'); m.setAttribute('name','viewport');
    (document.head||document.documentElement).appendChild(m); }
  vpMeta=m; return m;
}
function applyVp(c){
  var m=findMeta(); applying=true;
  try{ m.setAttribute('content',c) }catch(e){}
  setTimeout(function(){ applying=false }, 80);
}
function enforceVp(on){
  if (vpObs){ vpObs.disconnect(); vpObs=null }
  if (on){
    var m=findMeta();
    vpObs=new MutationObserver(function(){
      if (applying) return;
      var want=getPreset();
      if (want && m.getAttribute('content')!==want) applyVp(want);
    });
    vpObs.observe(m,{attributes:true,attributeFilter:['content']});
  }
}
(function(){ var s=getPreset(); if(s){ applyVp(s); enforceVp(true) } })();

var css='#dsh-mb-bar{position:fixed;right:calc(12px + env(safe-area-inset-right,0px));'
 +'bottom:calc(86px + env(safe-area-inset-bottom,0px));z-index:2147483000;'
 +'font-family:system-ui,-apple-system,"Segoe UI","PingFang SC",sans-serif;'
 +'-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}'
 +'#dsh-mb-bar .fab{width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;'
 +'margin-left:auto;border:1px solid rgba(255,255,255,.22);background:rgba(24,26,30,.88);color:#fff;cursor:pointer;'
 +'-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 4px 18px rgba(0,0,0,.35)}'
 +'#dsh-mb-bar .fab svg{width:20px;height:20px;stroke:#fff;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}'
 +'#dsh-mb-bar .card{display:none;flex-direction:column;gap:4px;margin-bottom:8px;padding:8px;min-width:200px;'
 +'max-height:calc(100vh - 156px);overflow-y:auto;-webkit-overflow-scrolling:touch;box-sizing:border-box;'
 +'border-radius:16px;border:1px solid rgba(255,255,255,.16);background:rgba(24,26,30,.92);'
 +'-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 10px 34px rgba(0,0,0,.45)}'
 +'#dsh-mb-bar .card > *{flex:0 0 auto}'
 +'#dsh-mb-bar.open .card{display:flex}'
 +'#dsh-mb-bar .row{display:flex;align-items:center;gap:10px;height:42px;padding:0 12px;border:0;border-radius:10px;'
 +'background:transparent;color:#fff;font-size:13.5px;font-weight:600;cursor:pointer;text-align:left;font-family:inherit}'
 +'#dsh-mb-bar .row:active{background:rgba(255,255,255,.12)}'
 +'#dsh-mb-bar .row svg{width:18px;height:18px;flex:0 0 18px;stroke:#fff;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}'
 +'#dsh-mb-bar .vp{display:none;flex-direction:column;gap:6px;padding:2px 4px 6px}'
 +'#dsh-mb-bar .vp.open{display:flex}'
 +'#dsh-mb-bar .vp .lbl{font-size:11px;color:rgba(255,255,255,.55);padding:2px 8px}'
 +'#dsh-mb-bar .stat{display:flex;align-items:center;gap:8px;height:30px;padding:0 8px;'
 +'color:rgba(255,255,255,.55);font-size:11.5px;font-weight:600}'
 +'#dsh-mb-bar .stat svg{width:15px;height:15px;flex:0 0 15px;stroke:rgba(255,255,255,.7);fill:none;'
 +'stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}'
 +'#dsh-mb-bar .hint{padding:0 8px;color:rgba(255,255,255,.36);font-size:11px;line-height:1.4}'
 +'#dsh-mb-bar .vp .stepper{display:flex;align-items:center;gap:8px}'
 +'#dsh-mb-bar .vp .stp{width:46px;height:46px;flex:0 0 46px;border-radius:12px;border:1px solid rgba(255,255,255,.22);'
 +'background:transparent;color:#fff;font-size:22px;font-weight:600;line-height:1;cursor:pointer;font-family:inherit;padding:0}'
 +'#dsh-mb-bar .vp .stp:active{background:rgba(255,255,255,.12)}'
 +'#dsh-mb-bar .vp .stp[disabled]{opacity:.3;pointer-events:none}'
 +'#dsh-mb-bar .vp .val{flex:1;min-width:0;text-align:center;font-size:14px;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;cursor:pointer}'
 +'#dsh-mb-bar .vp .vpin{width:100%;height:32px;padding:0 6px;text-align:center;border-radius:8px;'
 +'border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.25);color:#fff;'
 +'font-size:14px;font-weight:600;font-family:inherit;outline:none;-webkit-appearance:none;appearance:none}'
 +'#dsh-mb-bar .vp .vpin::-webkit-outer-spin-button,#dsh-mb-bar .vp .vpin::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}'
 +'#dsh-mb-bar .vp .vpin{-moz-appearance:textfield}'
 +'#dsh-mb-bar .vp .fit{margin-top:4px}'
 +'#dsh-mb-bar .toast{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(146px + env(safe-area-inset-bottom,0px));'
 +'max-width:78vw;background:rgba(24,26,30,.94);color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:10px;'
 +'padding:9px 14px;font-size:12.5px;line-height:1.5;box-shadow:0 6px 22px rgba(0,0,0,.4);opacity:0;'
 +'transition:opacity .18s;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 +'#dsh-mb-bar .toast.show{opacity:1}'
 +'#dsh-mb-bar .scrim{position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.45);opacity:0;pointer-events:none;transition:opacity .18s}'
 +'#dsh-mb-bar.open-sheet .scrim{opacity:1;pointer-events:auto}'
 +'#dsh-mb-bar.open-sheet .card,#dsh-mb-bar.open-sheet .fab{visibility:hidden}'
 +'#dsh-mb-bar .sheet{position:fixed;left:0;right:0;bottom:0;max-height:82vh;display:none;flex-direction:column;overflow-y:auto;-webkit-overflow-scrolling:touch;'
  +'padding:12px 14px calc(14px + env(safe-area-inset-bottom,0px));box-sizing:border-box;border-radius:18px 18px 0 0;'
  +'border:1px solid rgba(255,255,255,.16);background:rgba(24,26,30,.97);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);'
  +'box-shadow:0 -10px 34px rgba(0,0,0,.5)}'
 +'#dsh-mb-bar.open-sheet .sheet{display:flex}'
 +'#dsh-mb-bar .sheet > *{flex:0 0 auto}'
 +'#dsh-mb-bar .sh-row{display:flex;align-items:center;gap:8px;margin-bottom:6px}'
 +'#dsh-mb-bar .sh-title{flex:1;font-size:15px;font-weight:700;color:#fff}'
 +'#dsh-mb-bar .sh-x{width:32px;height:32px;border:0;border-radius:8px;background:transparent;color:rgba(255,255,255,.7);font-size:18px;cursor:pointer;font-family:inherit;line-height:1}'
 +'#dsh-mb-bar .sh-x:active{background:rgba(255,255,255,.12)}'
 +'#dsh-mb-bar .sh-lbl{margin:4px 2px;font-size:11px;color:rgba(255,255,255,.55);font-weight:600}'
 +'#dsh-mb-bar .sh-in{width:100%;box-sizing:border-box;margin-bottom:4px;padding:9px 10px;border-radius:10px;'
  +'border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.25);color:#fff;font-size:13.5px;font-family:inherit;outline:none;-webkit-appearance:none;appearance:none}'
 +'#dsh-mb-bar textarea.sh-in{min-height:72px;max-height:140px;resize:none;line-height:1.5}'
 +'#dsh-mb-bar select.sh-in{height:38px;padding:0 8px}'
 +'#dsh-mb-bar select.sh-in option{background:#181a1e;color:#fff}'
 +'#dsh-mb-bar .sh-btn{width:100%;height:42px;border:0;border-radius:10px;background:#2f6fed;color:#fff;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit}'
 +'#dsh-mb-bar .sh-btn.ghost{background:transparent;border:1px solid rgba(255,255,255,.3);font-weight:600}'
 +'#dsh-mb-bar .sh-btn:disabled{opacity:.45}'
 +'#dsh-mb-bar .sh-btn:active{filter:brightness(1.15)}'
 +'#dsh-mb-bar .sh-pre{display:none;margin:2px 0 4px;padding:8px;max-height:170px;overflow:auto;-webkit-overflow-scrolling:touch;box-sizing:border-box;'
  +'border-radius:10px;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.35);color:rgba(255,255,255,.85);'
  +'font-size:10.5px;line-height:1.45;white-space:pre-wrap;word-break:break-all;font-family:monospace}'
 +'#dsh-mb-bar .sh-pre.show{display:block}'
 +'#dsh-mb-bar .sh-ck{display:flex;align-items:flex-start;gap:8px;margin:2px 0 6px;font-size:12px;color:#fff;line-height:1.45;cursor:pointer}'
 +'#dsh-mb-bar .sh-ck input{width:17px;height:17px;flex:0 0 17px;margin:1px 0 0;accent-color:#2f6fed}'
 +'#dsh-mb-bar .sh-ck.dim{opacity:.5}'
 +'#dsh-mb-bar .sh-err{display:none;margin:2px 0 6px;padding:7px 9px;border-radius:8px;background:rgba(200,80,60,.18);'
  +'border:1px solid rgba(230,120,90,.4);color:#ffb4a0;font-size:12px;line-height:1.45}'
 +'#dsh-mb-bar .sh-err.show{display:block}'
 +'#dsh-mb-bar .sh-foot{margin-top:4px;text-align:center;line-height:2}'
 +'#dsh-mb-bar .sh-link{color:rgba(255,255,255,.55);font-size:11.5px;text-decoration:underline;cursor:pointer;margin:0 8px}';
var st=document.createElement('style'); st.textContent=css; document.head.appendChild(st);

var I_FAB='<svg viewBox="0 0 24 24"><path d="M4 8h9"/><path d="M17 8h3"/><circle cx="15" cy="8" r="2.2"/>'
 +'<path d="M4 16h3"/><path d="M11 16h9"/><circle cx="9" cy="16" r="2.2"/></svg>';
var I_BACK='<svg viewBox="0 0 24 24"><path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/></svg>';
var I_FS='<svg viewBox="0 0 24 24"><path d="M4 9V5h4"/><path d="M15 4h5v5"/><path d="M20 15v5h-5"/><path d="M9 20H4v-5"/></svg>';
var I_VP='<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M9 21h6"/></svg>';
var I_ROT='<svg viewBox="0 0 24 24"><path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M20.5 3.5v4.5H16"/></svg>';
var I_CACHE='<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
var I_TICKET='<svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>';

var root=document.createElement('div'); root.id='dsh-mb-bar';
var card=document.createElement('div'); card.className='card';
var fab=document.createElement('button'); fab.className='fab'; fab.setAttribute('aria-label','工具'); fab.innerHTML=I_FAB;
var toastEl=document.createElement('div'); toastEl.className='toast';
var tTimer=0;
function toast(msg){
  toastEl.textContent=msg; toastEl.classList.add('show');
  clearTimeout(tTimer); tTimer=setTimeout(function(){ toastEl.classList.remove('show') },2200);
}
function row(icon,label,fn){
  var b=document.createElement('button'); b.className='row';
  b.innerHTML=icon+'<span>'+label+'</span>';
  b.addEventListener('click',function(ev){ ev.stopPropagation(); fn() });
  return b;
}
function goBack(){
  var here=location.href;
  // 兜底跳 App 下载页:本页在 /p/<port>/ 下,下载页是 /p/<port>/app。
  // 注意域名根路径的 /app 是 nginx 自己的 gateway 页,不是下载页。
  // 用 split 而非正则:本脚本是 Python 非 raw 字符串,正则转义斜杠会触发 SyntaxWarning。
  var seg=location.pathname.split('/');
  var appUrl='/app';
  if (seg[1]==='p' && seg[2]) appUrl='/p/'+seg[2]+'/app';
  if (history.length>1){
    history.back();
    setTimeout(function(){
      if (!document.hidden && location.href===here){ try{ location.href=appUrl }catch(e){} }
    },900);
  }else{ try{ location.href=appUrl }catch(e){} }
}
var fsRow=row(I_FS,'全屏',function(){
  var d=document.documentElement;
  var cur=document.fullscreenElement||document.webkitFullscreenElement;
  if (cur){
    (document.exitFullscreen||document.webkitExitFullscreen||function(){}).call(document);
    return;
  }
  var fn=d.requestFullscreen||d.webkitRequestFullscreen;
  if (!fn){ toast('此浏览器不支持网页全屏（iOS Safari 可用「添加到主屏幕」全屏打开）'); return }
  try{
    var r=fn.call(d);
    if (r && r.catch) r.catch(function(){ toast('浏览器拒绝了全屏请求') });
  }catch(e){ toast('浏览器拒绝了全屏请求') }
});
function syncFs(){
  var on=!!(document.fullscreenElement||document.webkitFullscreenElement);
  var sp=fsRow.querySelector('span'); if (sp) sp.textContent=on?'退出全屏':'全屏';
}
document.addEventListener('fullscreenchange',syncFs);
document.addEventListener('webkitfullscreenchange',syncFs);

// 「清除缓存并刷新」:对齐 App 端同款操作——只清缓存,不动登录/设置/设备密钥。
// Cache Storage 平时是空的(SW 纯透传不写缓存),清它只为兜底第三方代码的写入;
// fetch(cache:'reload') 让浏览器把主文档的 HTTP 缓存条目换成网络新鲜版,再 reload。
var cacheRow=row(I_CACHE,'清除缓存并刷新',function(){
  toast('正在清除缓存并刷新…');
  var done=false;
  function go(){ if (done) return; done=true; try{ location.reload() }catch(e){} }
  try{
    if (window.caches && caches.keys){
      caches.keys().then(function(ks){
        return Promise.all(ks.map(function(k){ return caches.delete(k) }));
      }).catch(function(){}).then(go);
    }
  }catch(e){}
  try{ fetch(location.href,{cache:'reload'}).catch(function(){}).then(go) }catch(e){}
  setTimeout(go,1200);
});
// 「上传工单」= 就地弹窗提交(2026-12-19 用户拍板,替代跳官网方案——跳走丢现场诊断)。
// 捕获层在页面加载第一刻已装好(见本段开头),弹窗里「生成并预览」就地把缓冲序列化,
// 勾选确认后随工单直提官网 /api/tickets;未登录(401)新窗口登录,回本页再提交不丢缓冲。
var TICKET_URL='https://remote.ymzcc.com/dsh-remote/app.html#tickets';
function mbVersionsMeta(){
  try{
    var m=document.querySelector('meta[name="bc-versions"]');
    return m ? JSON.parse(m.getAttribute('content')||'{}') : {};
  }catch(e){ return {} }
}
function mbPort(){
  var seg=location.pathname.split('/');
  for (var i=0;i<seg.length-1;i++){
    if (seg[i]==='p' && seg[i+1]){ var n=parseInt(seg[i+1],10); return isNaN(n)?0:n }
  }
  return 0;
}
function mbEnv(){
  var v=mbVersionsMeta();
  var env={ platform:'web', ua:mbClip(navigator.userAgent,400), screen:(screen.width||0)+'x'+(screen.height||0),
    dpr:window.devicePixelRatio||1, tz:'', locale:'', online:!!navigator.onLine, cores:navigator.hardwareConcurrency||0 };
  try{ env.tz=mbClip(Intl.DateTimeFormat().resolvedOptions().timeZone,60) }catch(e){}
  try{ env.locale=mbClip(navigator.language,40) }catch(e){}
  env.pluginVersion=mbClip(v.plugin,40);
  env.dshVersion=mbClip(v.dsh,40);
  env.hostApp=mbClip(v.hostApp,60);
  env.hostAppVersion=mbClip(v.hostAppVersion,40);
  env.dshEdition=mbClip(v.edition,20);
  return env;
}
function mbDiagObj(){
  var v=mbVersionsMeta();
  return {
    source:'web',
    env:mbEnv(),
    gate:{ version:mbClip(v.gate,40), port:mbPort() },
    session:{ host:mbClip(location.host,120), path:mbClip(location.pathname,200), mode:'web', loaded:document.readyState==='complete' },
    console:mbRing.console, errors:mbRing.errors, net:mbRing.net, totals:mbTot,
  };
}
// 服务端 readJson 上限 32KB:超了按「先丢 console/net 旧条目,再不够剥错误堆栈」逐级收缩
function mbDiagJson(){
  var obj=mbDiagObj();
  var s=JSON.stringify(obj);
  var cs=400, ns=300;
  while (s.length>24000 && cs>40){ cs=(cs>100)?100:Math.floor(cs/2); obj.console=mbRing.console.slice(-cs); s=JSON.stringify(obj) }
  while (s.length>24000 && ns>30){ ns=(ns>75)?75:Math.floor(ns/2); obj.net=mbRing.net.slice(-ns); s=JSON.stringify(obj) }
  if (s.length>24000){
    obj.errors=mbRing.errors.slice(-30).map(function(x){ return { t:x.t, msg:x.msg } });
    obj.console=mbRing.console.slice(-40); obj.net=mbRing.net.slice(-30);
    s=JSON.stringify(obj);
  }
  return s;
}
var scrim=document.createElement('div'); scrim.className='scrim';
var sheet=document.createElement('div'); sheet.className='sheet';
var shRow=document.createElement('div'); shRow.className='sh-row';
var shTitle=document.createElement('div'); shTitle.className='sh-title'; shTitle.textContent='上传工单';
var shX=document.createElement('button'); shX.className='sh-x'; shX.setAttribute('aria-label','关闭'); shX.textContent='×';
shRow.appendChild(shTitle); shRow.appendChild(shX);
var lblT=document.createElement('div'); lblT.className='sh-lbl'; lblT.textContent='标题';
var inTitle=document.createElement('input'); inTitle.className='sh-in'; inTitle.maxLength=80; inTitle.placeholder='一句话说清问题（必填）';
var lblC=document.createElement('div'); lblC.className='sh-lbl'; lblC.textContent='分类';
var inCat=document.createElement('select'); inCat.className='sh-in';
var mbCats=[['connect','连接/访问问题'],['bug','Bug/故障'],['feature','功能建议'],['account','账号/充值问题'],['other','其他']];
for (var mci=0; mci<mbCats.length; mci++){
  var mOpt=document.createElement('option'); mOpt.value=mbCats[mci][0]; mOpt.textContent=mbCats[mci][1]; inCat.appendChild(mOpt);
}
var lblB=document.createElement('div'); lblB.className='sh-lbl'; lblB.textContent='问题描述';
var inBody=document.createElement('textarea'); inBody.className='sh-in'; inBody.maxLength=2000; inBody.placeholder='做了什么、期望什么、实际发生什么（必填）';
var lblD=document.createElement('div'); lblD.className='sh-lbl'; lblD.textContent='诊断信息（本页控制台/报错/失败请求，打开页面起已自动记录，可选）';
var genBtn=document.createElement('button'); genBtn.className='sh-btn ghost'; genBtn.textContent='生成并预览';
var preEl=document.createElement('pre'); preEl.className='sh-pre';
var ckRow=document.createElement('label'); ckRow.className='sh-ck dim';
var ckEl=document.createElement('input'); ckEl.type='checkbox'; ckEl.disabled=true;
var ckTx=document.createElement('span'); ckTx.textContent='我已预览，确认不含敏感信息';
ckRow.appendChild(ckEl); ckRow.appendChild(ckTx);
var errEl=document.createElement('div'); errEl.className='sh-err';
var subBtn=document.createElement('button'); subBtn.className='sh-btn'; subBtn.textContent='提交工单';
var shFoot=document.createElement('div'); shFoot.className='sh-foot';
var linkLogin=document.createElement('span'); linkLogin.className='sh-link'; linkLogin.style.display='none'; linkLogin.textContent='打开官网登录（新窗口）';
var linkPage=document.createElement('span'); linkPage.className='sh-link'; linkPage.textContent='打开官网工单页（新窗口，查看进度）';
shFoot.appendChild(linkLogin); shFoot.appendChild(linkPage);
sheet.appendChild(shRow); sheet.appendChild(lblT); sheet.appendChild(inTitle);
sheet.appendChild(lblC); sheet.appendChild(inCat);
sheet.appendChild(lblB); sheet.appendChild(inBody);
sheet.appendChild(lblD); sheet.appendChild(genBtn); sheet.appendChild(preEl);
sheet.appendChild(ckRow); sheet.appendChild(errEl); sheet.appendChild(subBtn); sheet.appendChild(shFoot);
root.appendChild(scrim); root.appendChild(sheet);

var shBusy=0, genBusy=0, diagText='';
function showErr(msg){ errEl.textContent=mbClip(msg,300); errEl.classList.add('show') }
function hideErr(){ errEl.classList.remove('show') }
function openSheet(){ root.classList.remove('open'); root.classList.add('open-sheet'); hideErr() }
function closeSheet(){ root.classList.remove('open-sheet') }
function mbOpenTab(url){
  var w=null;
  try{ w=window.open(url,'_blank','noopener') }catch(e){}
  if (!w){ try{ location.href=url }catch(e2){} }
}
function setGen(txt,dis){ genBtn.textContent=txt; genBtn.disabled=!!dis }
function mbGen(){
  if (genBusy) return;
  genBusy=1; setGen('生成中…',true); preEl.classList.remove('show');
  ckEl.checked=false; ckEl.disabled=true; ckRow.classList.add('dim'); hideErr();
  setTimeout(function(){
    try{
      diagText=mbDiagJson();
      preEl.textContent=diagText;
      preEl.classList.add('show');
      ckEl.disabled=false; ckRow.classList.remove('dim');
      setGen('重新生成预览',false);
      try{ ckRow.scrollIntoView({block:'nearest'}) }catch(e){}
    }catch(e){
      setGen('生成并预览',false); showErr('诊断生成失败：'+mbClip(e,120));
    }
    genBusy=0;
  },30);
}
function mbPayload(){
  var title=inTitle.value.trim();
  var body=inBody.value.trim();
  if (!title){ showErr('请填写工单标题'); return null }
  if (!body){ showErr('请填写问题描述'); return null }
  if (title.length>80 || body.length>2000){ showErr('内容超长：标题最多 80 字，描述最多 2000 字'); return null }
  var p={ title:title, body:body, category:inCat.value||'other', source:'web' };
  if (ckEl.checked && diagText){
    try{ p.clientDiag=JSON.parse(diagText); p.diagConsent=true }
    catch(e){ showErr('诊断数据异常，请重新生成预览'); return null }
  }
  return p;
}
function mbSubmit(){
  if (shBusy) return;
  var p=mbPayload();
  if (!p) return;
  shBusy=1; subBtn.textContent='提交中…'; subBtn.disabled=true; hideErr();
  linkLogin.style.display='none';
  fetch('/dsh-remote/api/tickets',{ method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(p), credentials:'same-origin' })
    .then(function(r){ return r.json().catch(function(){ return {} }).then(function(j){ return { status:r.status, j:j } }) })
    .then(function(res){
      shBusy=0; subBtn.textContent='提交工单'; subBtn.disabled=false;
      if (res.status===200 && res.j && res.j.ok){ closeSheet(); toast('工单已提交，感谢反馈'); return }
      if (res.status===401){
        showErr('尚未登录官网账号：点下方「打开官网登录」在新窗口登录，回到本页再点「提交工单」，本页已捕获的诊断不会丢。');
        linkLogin.style.display='';
        try{ linkLogin.scrollIntoView({block:'nearest'}) }catch(e){}
        return;
      }
      showErr((res.j && res.j.error) || ('提交失败（HTTP '+res.status+'）'));
    })
    .catch(function(){
      shBusy=0; subBtn.textContent='提交工单'; subBtn.disabled=false;
      showErr('网络异常，提交没发出去，请稍后再试（已捕获的诊断不会丢）');
    });
}
shX.addEventListener('click',function(ev){ ev.stopPropagation(); closeSheet() });
scrim.addEventListener('click',function(){ closeSheet() });
linkPage.addEventListener('click',function(){ mbOpenTab(TICKET_URL) });
linkLogin.addEventListener('click',function(){ mbOpenTab('/dsh-remote/login') });
genBtn.addEventListener('click',function(ev){ ev.stopPropagation(); mbGen() });
subBtn.addEventListener('click',function(ev){ ev.stopPropagation(); mbSubmit() });
var tkRow=row(I_TICKET,'上传工单',function(){ openSheet() });

var vpWrap=document.createElement('div'); vpWrap.className='vp';
var lbl=document.createElement('div'); lbl.className='lbl'; lbl.textContent='视口宽度（模拟屏幕宽度）';
var stepRow=document.createElement('div'); stepRow.className='stepper';
var minus=document.createElement('button'); minus.className='stp'; minus.textContent='−'; minus.setAttribute('aria-label','减小视口宽度');
var val=document.createElement('div'); val.className='val';
var plus=document.createElement('button'); plus.className='stp'; plus.textContent='+'; plus.setAttribute('aria-label','增大视口宽度');
var orientRow=document.createElement('div'); orientRow.className='stat';
orientRow.innerHTML=I_ROT+'<span>屏幕方向 · 竖屏</span>';
var hint=document.createElement('div'); hint.className='hint'; hint.textContent='长按中间数值恢复自适应';
stepRow.appendChild(minus); stepRow.appendChild(val); stepRow.appendChild(plus);
vpWrap.appendChild(lbl); vpWrap.appendChild(stepRow); vpWrap.appendChild(orientRow); vpWrap.appendChild(hint);
var VP_STEP=20;
function clampW(n){ if (!n || n<VP_MIN) return VP_MIN; if (n>VP_MAX) return VP_MAX; return n }
function curW(){
  var s=getPreset();
  if (!s) return clampW(parseInt(window.innerWidth||'0',10)||768);
  var m=s.match(/[0-9]+/);
  return clampW(m?parseInt(m[0],10):768);
}
function setW(n){
  n=clampW(n);
  var c='width='+n;
  try{ localStorage.setItem(keyFor(isLandscape()),c) }catch(e){}
  applyVp(c); enforceVp(true); syncVp();
  toast('视口已设为 '+n+'px 宽');
}
// 长按中间数值 = 恢复自适应。只清当前方向那一份,另一个方向记住的宽度不受影响。
function resetVp(){
  try{ localStorage.removeItem(keyFor(isLandscape())) }catch(e){}
  applyVp(VP_FIT); enforceVp(false); syncVp();
  toast('已恢复自适应视口');
}
function syncVp(){
  var s=getPreset();
  var n=curW();
  if (s){
    lbl.textContent='视口宽度（固定）';
    val.textContent=n+' px';
  }else{
    lbl.textContent='视口宽度 · 自适应';
    val.textContent='自适应';
  }
  hint.style.display=s?'':'none';   // 自适应时没有可恢复的东西,不摆提示占位
  minus.disabled=(n<=VP_MIN);
  plus.disabled=(n>=VP_MAX);
}
function syncOrient(){
  var land=isLandscape();
  var sp=orientRow.querySelector('span');
  if (sp) sp.textContent='屏幕方向 · '+(land?'横屏':'竖屏');
  return land;
}
var lastLand=syncOrient();
// 旋转:切到该方向记住的宽度;该方向没设过就回到自适应(不碰页面自己的 meta)。
function onOrient(){
  var land=syncOrient();
  if (land===lastLand){ syncVp(); return }
  lastLand=land;
  var s=getPreset();
  if (s){ applyVp(s); enforceVp(true) } else { applyVp(VP_FIT); enforceVp(false) }
  syncVp();
  toast(land?'已切到横屏 · 视口跟随横屏设置':'已切到竖屏 · 视口跟随竖屏设置');
}
try{ if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change',onOrient) }catch(e){}
try{ window.addEventListener('orientationchange',onOrient) }catch(e){}
var rzTimer=0;
try{
  window.addEventListener('resize',function(){
    clearTimeout(rzTimer); rzTimer=setTimeout(onOrient,180);
  });
}catch(e){}
minus.addEventListener('click',function(ev){ ev.stopPropagation(); setW(curW()-VP_STEP) });
plus.addEventListener('click',function(ev){ ev.stopPropagation(); setW(curW()+VP_STEP) });
// 点中间数值：就地换成数字输入框(回车/失焦确认)；长按：恢复自适应
var lpT=0, resetAt=0;
function lpStart(){
  clearTimeout(lpT);
  lpT=setTimeout(function(){ resetAt=Date.now(); resetVp() },600);
}
function lpEnd(){ clearTimeout(lpT) }
val.addEventListener('touchstart',lpStart,{passive:true});
['touchend','touchcancel','touchmove'].forEach(function(t){ val.addEventListener(t,lpEnd,{passive:true}) });
val.addEventListener('mousedown',lpStart);
['mouseup','mouseleave'].forEach(function(t){ val.addEventListener(t,lpEnd) });
val.addEventListener('click',function(ev){
  ev.stopPropagation();
  if (Date.now()-resetAt<800) return;   // 长按刚触发过,别把输入框也弹出来
  if (val.querySelector('input')) return;
  var inp=document.createElement('input');
  inp.type='number'; inp.className='vpin';
  inp.min=String(VP_MIN); inp.max=String(VP_MAX);
  inp.value=String(curW());
  val.textContent=''; val.appendChild(inp);
  inp.focus(); inp.select();
  function commit(){
    var n=parseInt(inp.value,10);
    if (n) setW(n); else syncVp();
  }
  inp.addEventListener('keydown',function(e){
    e.stopPropagation();
    if (e.key==='Enter') inp.blur();
    if (e.key==='Escape') inp.value='';
  });
  inp.addEventListener('blur',commit);
});
syncVp();

card.appendChild(row(I_BACK,'返回',goBack));
card.appendChild(fsRow);
card.appendChild(row(I_VP,'视口大小',function(){ vpWrap.classList.toggle('open') }));
card.appendChild(vpWrap);
card.appendChild(cacheRow);
card.appendChild(tkRow);
root.appendChild(card); root.appendChild(fab); root.appendChild(toastEl);

fab.addEventListener('click',function(ev){ ev.stopPropagation(); root.classList.toggle('open') });
root.addEventListener('pointerdown',function(e){ e.stopPropagation() });
root.addEventListener('touchstart',function(e){ e.stopPropagation() },{passive:true});
var lp=0;
fab.addEventListener('touchstart',function(){
  lp=setTimeout(function(){ root.style.display='none'; toast('工具条已隐藏，切到后台再回来或刷新可恢复') },600);
},{passive:true});
['touchend','touchcancel','touchmove'].forEach(function(t){
  fab.addEventListener(t,function(){ clearTimeout(lp) },{passive:true});
});
// 隐藏的自动恢复保险:standalone 没有刷新按钮,iOS 冻结恢复会把隐藏状态一直带走,
// 所以隐藏只在「本次前台会话」内有效,切回前台立即放回来,不会再永久藏丢。
document.addEventListener('visibilitychange',function(){
  if (!document.hidden) root.style.display='';
});
window.addEventListener('pageshow',function(e){ if (e.persisted) root.style.display='' });

document.documentElement.appendChild(root);
new MutationObserver(function(){
  if (!root.isConnected){ root.style.display=''; document.documentElement.appendChild(root); }
}).observe(document.documentElement,{childList:true});
}catch(e){}
})();"""
_MOBILE_TOOLBAR_TAG = b'<script>' + _MOBILE_TOOLBAR_JS.encode('utf-8') + b'</script>'
# ---- 主机状态面板(2026-11-16):只注入进 App 远控页(UA 含 DshRemote/) ----
# 用户要求:远控页原生顶栏的「切换」改成「状态」,点开就是当前电脑的状态面板。
# 面板代码由闸机下发(以后调面板不用重发 App);数据走页面同源相对路径
# browserctl-gate/sysinfo(会话 Cookie 鉴权;闸机自报本机信息,无需设备 id)。
# 手机浏览器(非 App UA)不注入——用户明确「网页端远控就不用了,只在 app 里面留」。
# App 原生顶栏按钮经 evaluateJavascript 调 window.__dshSysToggle();老闸机没注入
# 时探测不到该函数,原生侧会给出「先重启闸机」的提示。
_SYS_PANEL_JS = r"""(function(){
try{
if (window.__dshSysReady) return;
window.__dshSysReady = true;
var opened=false, timer=null, busy=false, lastLink=null;
/* ============ 主题(亮/暗双套,暗色=#101013 App 调色板) ============ */
var css='#dshSysMask{--bg:#f8fafc;--card:#ffffff;--line:#eef2f7;--line2:#f1f5f9;--tx:#0f172a;--tx2:#64748b;--tx3:#94a3b8;'
 +'--btn:#f1f5f9;--btnTx:#334155;--acc:#3b82f6;--inputbg:#ffffff;--inputbd:#e2e8f0;'
 +'--maskbg:rgba(15,23,42,.45);--sheetbg:#f8fafc;--headbg:#ffffff;--tipbg:#0f172a;--tiptx:#ffffff;'
 +'--ici:rgba(59,130,246,.12);--ictx-i:#3b82f6;--ico:rgba(16,185,129,.12);--ictx-o:#10b981;'
 +'--icc:rgba(245,158,11,.14);--ictx-c:#f59e0b;--ick:rgba(139,92,246,.12);--ictx-k:#8b5cf6;'
 +'--grid:rgba(100,116,139,.16);--ax:rgba(100,116,139,.55);'
 +'--gfill-i-a:rgba(59,130,246,.20);--gfill-i-b:rgba(59,130,246,0);'
 +'--gfill-o-a:rgba(16,185,129,.15);--gfill-o-b:rgba(16,185,129,0);'
 +'--stpricedbg:#ecfdf5;--stpricedtx:#059669;--stunprbg:#fffbeb;--stunprtx:#d97706;'
 +'--stambbg:#eff6ff;--stambtx:#2563eb;--stunsbg:#fef2f2;--stunstx:#dc2626;'
 +'--errbg:#fef2f2;--errbd:#fecaca;--errtx:#b91c1c;'
 +'position:fixed;inset:0;z-index:2147483000;background:var(--maskbg);'
 +'opacity:0;pointer-events:none;transition:opacity .22s;'
 +'font-family:system-ui,-apple-system,"Segoe UI","PingFang SC",sans-serif}'
 +'#dshSysMask.dk{--bg:#101013;--card:#1d1d22;--line:#28282f;--line2:#26262c;--tx:#ECECEF;--tx2:#9b9ba6;--tx3:#6f6f7a;'
 +'--btn:#24242a;--btnTx:#c9c9d2;--inputbg:#16161b;--inputbd:#34343c;'
 +'--maskbg:rgba(0,0,0,.62);--sheetbg:#101013;--headbg:#16161b;--tipbg:#2c2c34;--tiptx:#ECECEF;'
 +'--ici:rgba(59,130,246,.18);--ictx-i:#7cabf8;--ico:rgba(16,185,129,.18);--ictx-o:#4ade80;'
 +'--icc:rgba(245,158,11,.18);--ictx-c:#fbbf24;--ick:rgba(139,92,246,.18);--ictx-k:#a78bfa;'
 +'--grid:rgba(236,236,239,.10);--ax:rgba(236,236,239,.45);'
 +'--gfill-i-a:rgba(59,130,246,.30);--gfill-i-b:rgba(59,130,246,0);'
 +'--gfill-o-a:rgba(16,185,129,.24);--gfill-o-b:rgba(16,185,129,0);'
 +'--stpricedbg:rgba(16,185,129,.16);--stpricedtx:#34d399;--stunprbg:rgba(245,158,11,.16);--stunprtx:#fbbf24;'
 +'--stambbg:rgba(59,130,246,.16);--stambtx:#7cabf8;--stunsbg:rgba(239,68,68,.16);--stunstx:#f87171;'
 +'--errbg:rgba(239,68,68,.12);--errbd:rgba(239,68,68,.35);--errtx:#f87171}'
  +'#dshSysMask.open{opacity:1;pointer-events:auto}'
  /* 宽度策略(2026-12-19 起,头部 ⋯ 菜单可调):默认仍是 600px 定宽居中(2026-11-16
     「视口无关」形态不变,无存储时走这里的 600px 兜底);⋯菜单里可选「自适应」
     (width:100%,跟随视口/窗口变化)或 320–2000px 任意宽度,选择记入 localStorage
     (dsh_sys_sheet_auto / dsh_sys_sheet_px)。sheet 的实际宽度由 applySheetWidth()
     写内联 style。各种宽度下的内容适配走 #dshSysMask 上的 sw-n/sw-m/sw-w/sw-x 类
     (syncSheetClass 按 sheet 渲染宽度切换;不能用媒体查询——媒体查询跟的是视口,
     跟 sheet 宽度是两回事)。 */
  +'#dshSysMask .sheet{position:fixed;left:50%;right:auto;bottom:0;width:600px;max-width:100%;max-height:88vh;display:flex;flex-direction:column;overscroll-behavior:contain;'
 +'-webkit-overflow-scrolling:touch;box-sizing:border-box;border-radius:20px 20px 0 0;background:var(--sheetbg);color:var(--tx);'
 +'transform:translate(-50%,100%);transition:transform .26s cubic-bezier(.2,.7,.3,1);'
 +'box-shadow:0 -12px 40px rgba(0,0,0,.35)}'
 +'#dshSysMask.open .sheet{transform:translate(-50%,0)}'
 +'#dshSysMask .sheet>*{flex:0 0 auto}'
 +'#dshSysMask .phead{display:flex;align-items:center;gap:8px;padding:12px 16px 8px;background:var(--headbg);border-radius:20px 20px 0 0;border-bottom:1px solid var(--line)}'
 +'#dshSysMask .pdot{width:8px;height:8px;border-radius:50%;background:#10b981;flex:0 0 auto}'
 +'#dshSysMask .pname{font-size:15px;font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshSysMask .plat{font-size:11px;color:var(--tx2);background:var(--btn);border-radius:999px;padding:3px 9px;flex:0 0 auto}'
 +'#dshSysMask .pmore{width:30px;height:30px;border-radius:9px;border:0;background:var(--btn);color:var(--btnTx);'
 +'font-size:16px;line-height:1;cursor:pointer;flex:0 0 auto;font-family:inherit}'
 +'#dshSysMask .px{width:30px;height:30px;border-radius:9px;border:0;background:var(--btn);color:var(--btnTx);'
 +'font-size:14px;line-height:1;cursor:pointer;flex:0 0 auto}'
 +'#dshSysMask .ptabs{display:flex;gap:6px;padding:8px 16px 0;background:var(--headbg)}'
 +'#dshSysMask .ptabs button{flex:1;height:36px;border:0;border-radius:10px;background:var(--btn);'
 +'color:var(--tx2);font-size:13px;font-weight:600;cursor:pointer;font-family:inherit}'
 +'#dshSysMask .ptabs button.on{background:var(--acc);color:#fff}'
 +'#dshSysMask .pbody{flex:1 1 auto;overflow-y:auto;padding:12px 16px 4px;min-height:0}'
 +'#dshSysMask .pbody>*{flex:0 0 auto}'
 +'#dshSysMask .pfoot{display:flex;align-items:center;gap:8px;padding:8px 16px calc(10px + env(safe-area-inset-bottom,0px));background:var(--headbg);border-top:1px solid var(--line);border-radius:0 0 0 0}'
 +'#dshSysMask .pfoot .hint{flex:1;font-size:10.5px;color:var(--tx3);line-height:1.5;min-width:0}'
 +'#dshSysMask .pab{flex:0 0 auto;height:34px;padding:0 14px;border:0;border-radius:9px;'
 +'background:var(--acc);color:#fff;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit}'
 +'#dshSysMask .pab.ghost{background:var(--btn);color:var(--btnTx)}'
 +'#dshSysMask .pab.on{opacity:.55}'
 +'#dshSysMask .pab.ok{background:#10b981}'
 /* 更多菜单 */
 +'#dshSysMask .menu{position:fixed;right:10px;top:52px;z-index:2147483100;background:var(--card);border-radius:12px;'
  +'box-shadow:0 8px 30px rgba(15,23,42,.18);border:1px solid var(--line);min-width:244px;max-height:72vh;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;display:none}'
 +'#dshSysMask .menu.open{display:block}'
 +'#dshSysMask .menu button{display:block;width:100%;text-align:left;border:0;background:none;padding:11px 14px;'
 +'font-size:13px;color:var(--btnTx);cursor:pointer;font-family:inherit}'
 +'#dshSysMask .menu button:active{background:var(--btn)}'
  /* ⋯菜单「面板宽度」区(2026-12-19):交互对齐移动端工具条视口步进器
     (−/数值/+,±20;点数值就地输入;长按数值恢复自适应)。本段必须排在
     .menu button 之后——同优先级靠后者胜,否则会被 11px 14px 的通用按钮内边距盖掉。 */
  +'#dshSysMask .mhr{height:1px;background:var(--line);margin:4px 12px}'
  +'#dshSysMask .mwt{padding:8px 14px 0;font-size:10.5px;font-weight:600;color:var(--tx3)}'
  +'#dshSysMask .mchips{display:flex;flex-wrap:wrap;gap:6px;padding:7px 12px 0}'
  +'#dshSysMask .mchips button{flex:0 0 auto;height:30px;padding:0 11px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--btnTx);font-size:11.5px;font-weight:600;cursor:pointer;font-family:inherit}'
  +'#dshSysMask .mchips button.on{background:var(--acc);border-color:var(--acc);color:#fff}'
  +'#dshSysMask .mstep{display:flex;align-items:center;gap:8px;padding:8px 12px 10px}'
  +'#dshSysMask .mstep .sd{width:40px;height:32px;flex:0 0 40px;padding:0;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--btnTx);font-size:17px;line-height:1;cursor:pointer;font-family:inherit}'
  +'#dshSysMask .mstep .sd:active{background:var(--btn)}'
  +'#dshSysMask .mstep .sd[disabled]{opacity:.35;pointer-events:none}'
  +'#dshSysMask .mstep .sv{flex:1;min-width:0;height:32px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:0 6px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--tx);font-size:12.5px;font-weight:600;font-variant-numeric:tabular-nums;cursor:pointer;user-select:none;-webkit-user-select:none;overflow:hidden;white-space:nowrap}'
  +'#dshSysMask .mstep .sv input{width:100%;height:28px;box-sizing:border-box;padding:0;text-align:center;border:0;border-radius:6px;background:var(--inputbg);color:var(--tx);font-size:12.5px;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;outline:none;-webkit-appearance:none;appearance:none}'
  +'#dshSysMask .mstep .sv input::-webkit-outer-spin-button,#dshSysMask .mstep .sv input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}'
  /* sheet 实际宽度档位(sw-* 类挂在 #dshSysMask,由 syncSheetClass 按渲染宽度切换;
     sw-n(<480)不加分规则——手机窄屏本来就一直是今天这套压缩形态,不动零回归) */
  +'#dshSysMask.sw-w .stats,#dshSysMask.sw-x .stats{grid-template-columns:repeat(4,1fr)}'
  +'#dshSysMask.sw-w .stat.wide,#dshSysMask.sw-x .stat.wide{grid-column:span 2}'
  +'#dshSysMask.sw-w .fgrid2{grid-template-columns:repeat(5,1fr)}'
  +'#dshSysMask.sw-x .fgrid2{grid-template-columns:repeat(7,1fr)}'
  +'#dshSysMask.sw-x .lgc .meta{grid-template-columns:1fr 1fr 1fr}'
 /* 通用卡片/区块 */
 +'#dshSysMask .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px;margin-bottom:10px}'
 +'#dshSysMask .ct{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:var(--tx2);margin-bottom:8px}'
 +'#dshSysMask .ct .sp{flex:1}'
 +'#dshSysMask .seg{display:flex;gap:4px;background:var(--btn);border-radius:8px;padding:2px}'
 +'#dshSysMask .seg button{border:0;background:none;border-radius:6px;padding:4px 10px;font-size:11.5px;font-weight:600;color:var(--tx2);cursor:pointer;font-family:inherit}'
 +'#dshSysMask .seg button.on{background:var(--card);color:var(--tx);box-shadow:0 1px 3px rgba(15,23,42,.1)}'
 /* 统计卡(New API stat-card) */
 +'#dshSysMask .stats{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}'
 +'#dshSysMask .stat{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:10px 12px;min-height:86px;display:flex;flex-direction:column;justify-content:space-between}'
 +'#dshSysMask .stat .lb{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--tx2);font-weight:500}'
 +'#dshSysMask .stat .ic{width:16px;height:16px;border-radius:5px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}'
 +'#dshSysMask .stat .ic svg{width:9px;height:9px}'
 +'#dshSysMask .stat .ic.i{background:var(--ici);color:var(--ictx-i)}'
 +'#dshSysMask .stat .ic.o{background:var(--ico);color:var(--ictx-o)}'
 +'#dshSysMask .stat .ic.c{background:var(--icc);color:var(--ictx-c)}'
 +'#dshSysMask .stat .ic.k{background:var(--ick);color:var(--ictx-k)}'
 +'#dshSysMask .stat .ic.t{background:var(--ici);color:var(--ictx-i)}'
 +'#dshSysMask .stat.wide{grid-column:1/-1}'
 +'#dshSysMask .stat .v{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:19px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;margin-top:3px}'
 +'#dshSysMask .stat .v small{font-size:12px;color:var(--tx3)}'
 +'#dshSysMask .stat .d{font-size:10.5px;color:var(--tx3);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 /* 日期档 chips */
 +'#dshSysMask .chips{display:flex;gap:6px;margin-bottom:10px}'
 +'#dshSysMask .chips button{flex:1;height:32px;border:1px solid var(--line);border-radius:9px;background:var(--card);'
 +'color:var(--tx2);font-size:12px;font-weight:600;cursor:pointer;font-family:inherit}'
 +'#dshSysMask .chips button.on{background:var(--acc);border-color:var(--acc);color:#fff}'
 /* 趋势图 */
 +'#dshSysMask .trend{position:relative}'
 +'#dshSysMask .trend svg{width:100%;height:auto;display:block}'
 +'#dshSysMask .ttip{position:absolute;pointer-events:none;background:var(--tipbg);color:var(--tiptx);font-size:10.5px;'
 +'padding:4px 8px;border-radius:7px;white-space:nowrap;display:none;z-index:2;line-height:1.5;'
 +'box-shadow:0 4px 14px rgba(0,0,0,.25);border:1px solid var(--line)}'
 /* 趋势图 SVG 内部元素(CSS 变量可作用于 SVG 表现属性) */
 +'#dshSysMask .gline{stroke:var(--grid);stroke-width:1}'
 +'#dshSysMask .axt{fill:var(--ax);font-size:8.5px;font-family:ui-monospace,monospace}'
 +'#dshSysMask .tipx{stroke:var(--acc);stroke-width:1;opacity:.45}'
 +'#dshSysMask .gi-a{stop-color:var(--gfill-i-a)}'
 +'#dshSysMask .gi-b{stop-color:var(--gfill-i-b)}'
 +'#dshSysMask .go-a{stop-color:var(--gfill-o-a)}'
 +'#dshSysMask .go-b{stop-color:var(--gfill-o-b)}'
 /* 模型榜 */
 +'#dshSysMask .mb{display:flex;align-items:center;gap:8px;min-height:40px}'
 +'#dshSysMask .mb .n{flex:1;min-width:0;font-size:12px;font-weight:600;color:var(--tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshSysMask .mb .s{flex:0 0 auto;font-size:10.5px;color:var(--tx2);font-variant-numeric:tabular-nums;white-space:nowrap}'
 +'#dshSysMask .mb .bar{height:5px;border-radius:3px;background:var(--line2);overflow:hidden;margin:-4px 0 6px 0}'
 +'#dshSysMask .mb .bar i{display:block;height:100%;border-radius:3px;background:linear-gradient(90deg,#3b82f6,#06b6d4)}'
 /* 指标 kv 行 */
 +'#dshSysMask .kv{display:flex;align-items:center;gap:8px;min-height:32px;font-size:12.5px}'
 +'#dshSysMask .kv em{font-style:normal;color:var(--tx2);flex:0 0 auto}'
 +'#dshSysMask .kv b{font-weight:600;margin-left:auto;text-align:right;word-break:break-all;color:var(--tx);font-variant-numeric:tabular-nums}'
 +'#dshSysMask .kv b.bad{color:#ef4444}'
 +'#dshSysMask .kv b.good{color:#10b981}'
  +'#dshSysMask .hr{height:1px;background:var(--line);margin:6px 0}'
 /* 用量子页签 */
 +'#dshSysMask .subtabs{display:flex;gap:4px;background:var(--line2);border-radius:9px;padding:3px;margin-bottom:10px}'
 +'#dshSysMask .subtabs button{flex:1;height:30px;border:0;background:none;border-radius:7px;font-size:12px;font-weight:600;color:var(--tx2);cursor:pointer;font-family:inherit}'
 +'#dshSysMask .subtabs button.on{background:var(--card);color:var(--tx);box-shadow:0 1px 3px rgba(15,23,42,.08)}'
 /* 日志卡片(New API mobile card) */
 +'#dshSysMask .lgc{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:11px 12px;margin-bottom:8px}'
 +'#dshSysMask .lgc .r1{display:flex;align-items:flex-start;gap:8px}'
 +'#dshSysMask .lgc .mdl{flex:1;min-width:0;font-size:12.5px;font-weight:600;color:var(--tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshSysMask .lgc .mdl small{display:block;font-size:10px;color:var(--tx3);font-weight:500;margin-top:1px}'
 +'#dshSysMask .lgc .cost{flex:0 0 auto;font-family:ui-monospace,monospace;font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--tx)}'
 +'#dshSysMask .lgc .r2{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:11px;color:var(--tx2)}'
 +'#dshSysMask .lgc .st{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px}'
 +'#dshSysMask .lgc .st i{width:5px;height:5px;border-radius:50%;background:currentColor;display:inline-block}'
 +'#dshSysMask .st.priced{background:var(--stpricedbg);color:var(--stpricedtx)}'
 +'#dshSysMask .st.unpriced{background:var(--stunprbg);color:var(--stunprtx)}'
 +'#dshSysMask .st.ambiguous{background:var(--stambbg);color:var(--stambtx)}'
 +'#dshSysMask .st.unsupported{background:var(--stunsbg);color:var(--stunstx)}'
 +'#dshSysMask .lgc .tm{margin-left:auto;font-variant-numeric:tabular-nums}'
 +'#dshSysMask .lgc .meta{display:grid;grid-template-columns:1fr 1fr;gap:2px 12px;margin-top:6px;font-size:11px;color:var(--tx2);min-width:0}'
 +'#dshSysMask .lgc .meta span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshSysMask .lgc .tok{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin-top:8px}'
 +'#dshSysMask .lgc .tk{background:var(--bg);border-radius:7px;padding:5px 2px;text-align:center}'
 +'#dshSysMask .lgc .tk b{display:block;font-family:ui-monospace,monospace;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums}'
 +'#dshSysMask .lgc .tk span{display:block;font-size:9px;color:var(--tx3);margin-top:1px}'
 +'#dshSysMask .lmore{width:100%;height:36px;border:0;border-radius:9px;background:var(--btn);color:var(--btnTx);font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;margin-top:2px}'
 /* 模型筛选下拉 */
 +'#dshSysMask .usel{width:100%;box-sizing:border-box;height:32px;border:1px solid var(--inputbd);border-radius:8px;font-size:12px;color:var(--btnTx);background:var(--inputbg);padding:0 8px;margin-bottom:10px;outline:none;font-family:inherit}'
 /* 价格编辑 */
 +'#dshSysMask .pr{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:11px 12px;margin-bottom:8px}'
 +'#dshSysMask .pr .hd{display:flex;align-items:center;gap:8px}'
 +'#dshSysMask .pr .nm{flex:1;min-width:0;font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshSysMask .pr .tag{flex:0 0 auto;font-size:9.5px;font-weight:600;padding:2px 7px;border-radius:5px}'
 +'#dshSysMask .pr .tag.manual{background:var(--stambbg);color:var(--stambtx)}'
 +'#dshSysMask .pr .tag.cat{background:var(--btn);color:var(--tx2)}'
 +'#dshSysMask .pr .tag.none{background:var(--stunprbg);color:var(--stunprtx)}'
 +'#dshSysMask .pr .rates{font-size:11px;color:var(--tx2);margin-top:4px;font-variant-numeric:tabular-nums}'
 +'#dshSysMask .pr .ed{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}'
 +'#dshSysMask .pr .ed label{font-size:10px;color:var(--tx3);display:block;margin-bottom:2px}'
 +'#dshSysMask .pr .ed input{width:100%;box-sizing:border-box;height:32px;border:1px solid var(--inputbd);border-radius:8px;'
 +'padding:0 8px;font-size:12.5px;font-family:ui-monospace,monospace;color:var(--tx);background:var(--inputbg);outline:none}'
 +'#dshSysMask .pr .ed input:focus{border-color:var(--acc)}'
 +'#dshSysMask .pr .ops{display:flex;gap:6px;margin-top:8px}'
 +'#dshSysMask .pr .ops button{flex:1;height:32px;border:0;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer;font-family:inherit}'
 /* 文件网格 */
 +'#dshSysMask .fbar2{display:flex;gap:6px;margin-bottom:10px;align-items:center}'
 +'#dshSysMask .fbar2 .seg{flex:0 0 auto}'
 +'#dshSysMask .fbar2 .crumb2{flex:1;min-width:0;font-size:11px;color:var(--tx2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right}'
 +'#dshSysMask .fgrid2{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}'
 +'#dshSysMask .ftile{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;text-decoration:none;color:var(--tx);display:block;-webkit-tap-highlight-color:transparent}'
 +'#dshSysMask .ftile .th{height:78px;background:var(--line2);display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden}'
 +'#dshSysMask .ftile .th img{width:100%;height:100%;object-fit:cover;display:block}'
 +'#dshSysMask .ftile .th .fico{font-size:10px;font-weight:700;color:var(--tx3);letter-spacing:.02em}'
 +'#dshSysMask .ftile .th .dirco{width:34px;height:26px;border-radius:6px;background:var(--ici);display:flex;align-items:center;justify-content:center;color:var(--ictx-i);font-size:9px;font-weight:700}'
 +'#dshSysMask .ftile .cap{padding:6px 8px 7px}'
 +'#dshSysMask .ftile .fn{font-size:10.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshSysMask .ftile .fm{font-size:9px;color:var(--tx3);margin-top:2px;font-variant-numeric:tabular-nums}'
 /* 文件列表(复用行) */
 +'#dshSysMask .fl{display:flex;align-items:center;gap:9px;min-height:44px;padding:0 2px;border-bottom:1px solid var(--line2);text-decoration:none;color:var(--tx);-webkit-tap-highlight-color:transparent}'
 +'#dshSysMask .fl:last-child{border-bottom:0}'
 +'#dshSysMask .fl .fico2{flex:0 0 auto;width:30px;height:30px;border-radius:8px;background:var(--line2);display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;color:var(--tx2);overflow:hidden}'
 +'#dshSysMask .fl .fico2 img{width:100%;height:100%;object-fit:cover;border-radius:8px}'
 +'#dshSysMask .fl .fn2{flex:1;min-width:0;font-size:12.5px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshSysMask .fl .fm2{flex:0 0 auto;font-size:10px;color:var(--tx3);font-variant-numeric:tabular-nums;white-space:nowrap}'
 +'#dshSysMask .fl .fc2{flex:0 0 auto;color:var(--tx3);font-size:14px}'
 /* 图片全屏预览 */
 +'#dshSysPv{position:fixed;inset:0;z-index:2147483200;background:#000;display:none;flex-direction:column}'
 +'#dshSysPv.open{display:flex}'
 +'#dshSysPv .pvtop{display:flex;align-items:center;gap:8px;padding:10px 14px;color:#fff;font-size:12px;flex:0 0 auto;background:rgba(0,0,0,.5)}'
 +'#dshSysPv .pvtop .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshSysPv .pvtop button{border:0;background:rgba(255,255,255,.15);color:#fff;border-radius:8px;height:30px;padding:0 12px;font-size:12px;cursor:pointer;font-family:inherit}'
 +'#dshSysPv .pvbody{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative}'
 +'#dshSysPv .pvbody img{max-width:100%;max-height:100%;object-fit:contain;transition:transform .18s;transform-origin:center}'
 /* 空态/加载态/错误态 */
 +'#dshSysMask .empty{padding:26px 10px;text-align:center;color:var(--tx3);font-size:12px}'
 +'#dshSysMask .empty b{display:block;font-size:13px;color:var(--tx2);font-weight:600;margin-bottom:4px}'
 +'#dshSysMask .spin{width:22px;height:22px;border:2.5px solid var(--inputbd);border-top-color:var(--acc);border-radius:50%;animation:dshSp .7s linear infinite;margin:0 auto 8px}'
 +'#dshSysMask .err{background:var(--errbg);border:1px solid var(--errbd);border-radius:10px;padding:10px 12px;font-size:12px;color:var(--errtx);margin-bottom:8px}'
 /* 文件预览(2026-12-02 对齐 DSH 原生 documentpreview) */
 +'#dshDocPv{--bg:#f8fafc;--card:#ffffff;--line:#eef2f7;--line2:#f1f5f9;--tx:#0f172a;--tx2:#64748b;--tx3:#94a3b8;--btn:#f1f5f9;--btnTx:#334155;--acc:#3b82f6;'
 +'position:fixed;inset:0;z-index:2147483300;background:var(--bg);display:none;flex-direction:column;font-family:inherit}'
 +'#dshDocPv.open{display:flex}'
 +'#dshDocPv.img{background:#0b0b0d}'
 +'#dshDocPv .dphead{display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--card);border-bottom:1px solid var(--line);flex:0 0 auto}'
 +'#dshDocPv.img .dphead{background:rgba(18,18,20,.92);border-bottom:1px solid rgba(255,255,255,.08)}'
 +'#dshDocPv .dpbk{width:32px;height:32px;border:0;border-radius:9px;background:var(--btn);color:var(--btnTx);font-size:18px;line-height:1;cursor:pointer;flex:0 0 auto;font-family:inherit}'
 +'#dshDocPv.img .dpbk,#dshDocPv.img .dpt{background:rgba(255,255,255,.14);color:#fff}'
 +'#dshDocPv .dptt{flex:1;min-width:0}'
 +'#dshDocPv .dptt .n{font-size:13px;font-weight:600;color:var(--tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshDocPv.img .dptt .n{color:#fff}'
 +'#dshDocPv .dptt .p{font-size:10px;color:var(--tx3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:1px;direction:rtl;text-align:left}'
 +'#dshDocPv.img .dptt .p{color:rgba(255,255,255,.45)}'
 +'#dshDocPv .dptag{flex:0 0 auto;font-size:9px;font-weight:700;color:var(--tx3);background:var(--btn);border-radius:5px;padding:2px 5px}'
 +'#dshDocPv.img .dptag{background:rgba(255,255,255,.14);color:rgba(255,255,255,.7)}'
 +'#dshDocPv .dpt{height:30px;padding:0 10px;border:0;border-radius:8px;background:var(--btn);color:var(--btnTx);font-size:12px;font-weight:600;cursor:pointer;flex:0 0 auto;font-family:inherit}'
 +'#dshDocPv .dpt.on{background:var(--acc);color:#fff}'
 +'#dshDocPv .dpbody{flex:1;min-height:0;position:relative;overflow:auto;-webkit-overflow-scrolling:touch}'
 +'#dshDocPv.img .dpbody{overflow:hidden}'
 +'#dshDocPv .dpempty{padding:60px 20px;text-align:center;color:var(--tx3);font-size:13px}'
 +'#dshDocPv.img .dpempty{color:rgba(255,255,255,.5)}'
 +'#dshDocPv .dpempty .pab{margin-top:14px}'
 +'#dshDocPv .dpico{width:64px;height:64px;margin:0 auto 12px;border-radius:16px;background:var(--btn);color:var(--tx2);display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;letter-spacing:.04em}'
 +'#dshDocPv.img .dpico{background:rgba(255,255,255,.1);color:rgba(255,255,255,.6)}'
 +'#dshDocPv .dzscroll{position:absolute;inset:0;overflow:auto;-webkit-overflow-scrolling:touch}'
 +'#dshDocPv .dzsurface{transform-origin:0 0;padding:12px;width:max-content;max-width:100%}'
 +'#dshDocPv .dzsurface img{display:block;max-width:100%;height:auto;border-radius:4px}'
 +'#dshDocPv .dppdf{position:absolute;inset:0;width:100%;height:100%;border:0;background:#1a1a1e}'
 +'#dshDocPv .dzpill{position:absolute;left:50%;bottom:calc(14px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);display:none;align-items:center;gap:2px;background:rgba(28,28,32,.92);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:3px;box-shadow:0 6px 22px rgba(0,0,0,.35);z-index:3}'
 +'#dshDocPv .dzpill button{border:0;background:none;color:#fff;font-size:14px;font-weight:600;height:30px;min-width:32px;border-radius:9px;cursor:pointer;font-family:inherit;display:flex;align-items:center;justify-content:center;gap:3px}'
 +'#dshDocPv .dzpill button:active{background:rgba(255,255,255,.14)}'
 +'#dshDocPv .dzpill .zv{font-size:12px;font-variant-numeric:tabular-nums}'
 +'#dshDocPv .dzpill i{font-style:normal;font-size:9px;opacity:.7}'
 +'#dshDocPv .dzmenu{position:absolute;left:50%;bottom:calc(56px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);background:rgba(28,28,32,.97);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:4px;display:none;z-index:4;box-shadow:0 8px 26px rgba(0,0,0,.4)}'
 +'#dshDocPv .dzmenu.open{display:block}'
 +'#dshDocPv .dzmenu button{display:block;width:130px;text-align:left;border:0;background:none;color:#fff;font-size:12.5px;padding:9px 12px;border-radius:8px;cursor:pointer;font-family:inherit}'
 +'#dshDocPv .dzmenu button:active{background:rgba(255,255,255,.12)}'
 +'#dshDocPv .dpgal{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);display:none;align-items:center;justify-content:space-between;padding:0 10px;pointer-events:none;z-index:2}'
 +'#dshDocPv .dpgal button{pointer-events:auto;width:42px;height:42px;border:0;border-radius:50%;background:rgba(28,28,32,.6);color:#fff;font-size:20px;cursor:pointer;font-family:inherit}'
 +'#dshDocPv .dpgal .gc{pointer-events:auto;background:rgba(28,28,32,.6);color:#fff;font-size:11px;border-radius:999px;padding:4px 10px;font-variant-numeric:tabular-nums}'
 +'#dshDocPv .dptext{padding:10px 0 24px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.55;color:var(--tx)}'
 +'#dshDocPv.img .dptext{color:#d6d6dc}'
 +'#dshDocPv .dptext ol{margin:0;padding:0;list-style:none;counter-reset:lin}'
 +'#dshDocPv .dptext li{padding:0 12px;white-space:pre;overflow:hidden}'
 +'#dshDocPv .dptext.wrap li{white-space:pre-wrap;word-break:break-all}'
 +'#dshDocPv .dptext li::before{content:counter(lin);counter-increment:lin;display:inline-block;width:46px;padding-right:10px;text-align:right;color:var(--tx3);opacity:.65;user-select:none;font-size:10.5px;vertical-align:top}'
 +'#dshDocPv .dpmore{display:block;width:calc(100% - 24px);margin:10px 12px;height:38px;border:0;border-radius:10px;background:var(--btn);color:var(--btnTx);font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit}'
 +'#dshDocPv .dpnote{padding:8px 14px 16px;font-size:10.5px;color:var(--tx3);text-align:center}'
 +'#dshDocPv .dpmd{padding:14px 16px 30px;font-size:14px;line-height:1.7;color:var(--tx);max-width:760px;margin:0 auto;overflow-wrap:break-word}'
 +'#dshDocPv .dpmd h1,#dshDocPv .dpmd h2{border-bottom:1px solid var(--line);padding-bottom:6px}'
 +'#dshDocPv .dpmd h1{font-size:21px}#dshDocPv .dpmd h2{font-size:18px}#dshDocPv .dpmd h3{font-size:16px}'
 +'#dshDocPv .dpmd code{background:var(--btn);border-radius:5px;padding:1px 5px;font-size:12.5px;font-family:ui-monospace,monospace}'
 +'#dshDocPv .dpmd pre.dpcode{background:#16181d;color:#dbe2ea;border-radius:10px;padding:12px;overflow-x:auto;font-size:12px;line-height:1.55;font-family:ui-monospace,monospace}'
 +'#dshDocPv .dpmd pre.dpcode code{background:none;color:inherit;padding:0}'
 +'#dshDocPv .dpmd blockquote{border-left:3px solid var(--acc);margin:8px 0;padding:2px 12px;color:var(--tx2);background:var(--btn);border-radius:0 8px 8px 0}'
 +'#dshDocPv .dpmd a{color:var(--acc)}'
 +'#dshDocPv .dpmd ul,#dshDocPv .dpmd ol{padding-left:22px;margin:6px 0}'
 +'#dshDocPv .dpsheets{display:flex;gap:6px;padding:10px 12px 2px;overflow-x:auto}'
 +'#dshDocPv .dpsheets button{flex:0 0 auto;height:30px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--tx2);font-size:12px;font-weight:600;cursor:pointer;font-family:inherit}'
 +'#dshDocPv .dpsheets button.on{background:var(--acc);border-color:var(--acc);color:#fff}'
 +'#dshDocPv .dptblwrap{overflow:visible;padding:10px 12px 24px}'
 +'#dshDocPv .dptbl{border-collapse:collapse;font-size:11.5px;max-width:100%}'
 +'#dshDocPv .dptbl th,#dshDocPv .dptbl td{border:1px solid var(--line);padding:5px 8px;text-align:left;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px}'
 +'#dshDocPv .dptbl th{background:var(--btn);position:sticky;top:0;font-weight:700;color:var(--tx2);z-index:1}'
 +'#dshDocPv .dptbl tbody tr:nth-child(even){background:var(--line2)}'
 +'#dshDocPv .dpdoc{padding:16px 18px 30px;font-size:14px;line-height:1.75;color:var(--tx);max-width:760px;margin:0 auto}'
 +'#dshDocPv .dpdoc p{margin:0 0 10px}'
 +'#dshDocPv .dpdoc p.gap{height:6px}'
 +'#dshDocPv .dpfmask{position:absolute;inset:0;background:rgba(0,0,0,.38);opacity:0;pointer-events:none;transition:opacity .2s;z-index:5}'
 +'#dshDocPv .dpfmask.open{opacity:1;pointer-events:auto}'
 +'#dshDocPv .dpfiles{position:absolute;top:0;right:0;bottom:0;width:min(320px,84%);background:var(--card);border-left:1px solid var(--line);transform:translateX(102%);transition:transform .22s cubic-bezier(.2,.7,.3,1);z-index:6;display:flex;flex-direction:column}'
 +'#dshDocPv .dpfiles.open{transform:translateX(0)}'
 +'#dshDocPv.img .dpfiles{background:#16161b;border-left-color:rgba(255,255,255,.08)}'
 +'#dshDocPv .dpfh{flex:0 0 auto;padding:10px 12px;font-size:11.5px;color:var(--tx2);border-bottom:1px solid var(--line);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'#dshDocPv.img .dpfh{color:rgba(255,255,255,.5)}'
 +'#dshDocPv .dpfl{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:4px 0 10px}'
 +'#dshDocPv .dpfl button{display:flex;align-items:center;gap:8px;width:100%;text-align:left;border:0;background:none;padding:9px 12px;font-size:12.5px;color:var(--tx);cursor:pointer;font-family:inherit}'
 +'#dshDocPv .dpfl button:active{background:var(--btn)}'
 +'#dshDocPv .dpfl button.on{background:var(--ici);color:var(--ictx-i);font-weight:600}'
 +'#dshDocPv .dpfl .e{flex:0 0 auto;font-size:9px;font-weight:700;color:var(--tx3);background:var(--btn);border-radius:5px;padding:2px 5px;min-width:36px;text-align:center;letter-spacing:.03em}'
 +'#dshDocPv .dpfl button.on .e{background:rgba(59,130,246,.18);color:var(--ictx-i)}'
 +'#dshDocPv .dpfl .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 +'@keyframes dshSp{to{transform:rotate(360deg)}}';
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
/* 统一请求基座 + JSON 安全解析 */
var GBASE = location.origin + location.pathname + (location.pathname.slice(-1)==='/'?'':'/');
/* 带超时的 JSON 请求:曾经「概览一直转圈」的根因之一是慢链路上 fetch 既不落定也不
   超时,加载标志位被永久占住——这里 15s 强制 abort,保证每次请求必有终态。 */
function fetchJson(url, opts){
  var init=Object.assign({cache:'no-store'}, opts||{});
  var timer=0, done=false;
  if (typeof AbortController==='function'){
    try{
      var ctrl=new AbortController();
      init.signal=ctrl.signal;
      timer=setTimeout(function(){ if(!done){ try{ctrl.abort();}catch(e){} } },15000);
    }catch(e){}
  }
  function fin(){ if(timer){ clearTimeout(timer); timer=0; } done=true; }
  return fetch(url, init).then(function(r){
    return r.text().then(function(t){
      var j=null;
      try{ j=JSON.parse(t); }catch(e){}
      if(j===null||typeof j!=='object')
        throw new Error('闸机版本较旧或请求未到达本机闸机(HTTP '+r.status+')：请点「重新加载页面」');
      return j;
    });
  }).then(function(j){ fin(); return j; }, function(e){ fin();
    if(e&&e.name==='AbortError') throw new Error('请求超时（15s），闸机或链路繁忙，请稍后重试');
    throw e; });
}
/* ============ 深色适配:优先读 DSH 页面主题,再退 prefers-color-scheme ============ */
function sysDark(){
  try{
    var de=document.documentElement, attrs='';
    attrs+=' '+(de.getAttribute('data-theme')||'')+' '+(de.getAttribute('data-bs-theme')||'')
      +' '+(de.className||'')+' '+(de.getAttribute('class')||'');
    var bd=document.body;
    if(bd) attrs+=' '+(bd.getAttribute('data-theme')||'')+' '+(bd.className||'');
    if(/(^|\s)dark(\s|$)/i.test(attrs)||/dark/i.test(de.getAttribute('data-theme')||'')) return true;
    if(/(^|\s)light(\s|$)/i.test(attrs)) return false;
    if(de.style&&de.style.colorScheme==='dark') return true;
  }catch(e){}
  try{ if(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches) return true; }catch(e){}
  return false;
}
var darkObsTimer=0, themeWatched=false;
function applySysTheme(){
  try{
    if(!mask) return;
    var dark=sysDark();
    if(mask.classList.contains('dk')!==dark) mask.classList.toggle('dk',dark);
  }catch(e){}
}
function watchSysTheme(){
  if(themeWatched) return;
  themeWatched=true;
  try{
    var de=document.documentElement;
    new MutationObserver(function(){
      clearTimeout(darkObsTimer); darkObsTimer=setTimeout(applySysTheme,120);
    }).observe(de,{attributes:true,attributeFilter:['class','data-theme','data-bs-theme','style']});
  }catch(e){}
  try{
    if(window.matchMedia){
      var mq=matchMedia('(prefers-color-scheme: dark)');
      var lst=function(){ applySysTheme(); };
      if(mq.addEventListener) mq.addEventListener('change',lst);
      else if(mq.addListener) mq.addListener(lst);
    }
  }catch(e){}
}
function fmtRate(n){ if(n==null||!isFinite(n)) return '—';
  if(n>=1048576) return (n/1048576).toFixed(1)+' MB/s';
  if(n>=1024) return (n/1024).toFixed(1)+' KB/s'; return Math.round(n)+' B/s'; }
function fmtBytes(n){ if(n==null||!isFinite(n)) return '—';
  if(n>=1073741824) return (n/1073741824).toFixed(2)+' GB';
  if(n>=1048576) return (n/1048576).toFixed(1)+' MB';
  if(n>=1024) return (n/1024).toFixed(1)+' KB'; return Math.round(n)+' B'; }
function fmtUptime(s){ if(s==null||!isFinite(s)) return '—'; s=Math.max(0,Math.round(s));
  var d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);
  if(d>0) return d+' 天 '+h+' 小时'; if(h>0) return h+' 小时 '+m+' 分钟'; return m+' 分钟'; }
function share(a,b){ if(a==null||b==null||b<=0) return null; var v=100*a/b; return (v<0?0:(v>100?100:v)); }
function barRow(label,val,cls){
  return '<div style="margin-bottom:6px"><div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--tx2);margin-bottom:3px"><span>'+esc(label)+'</span><span>'+esc(val)+'</span></div>'
   +'<div style="height:5px;border-radius:3px;background:var(--line2);overflow:hidden"><i style="display:block;height:100%;border-radius:3px;background:var(--acc);width:'+(cls==null?0:Math.round(cls))+'%"></i></div></div>'; }
function kv(k,v,cls){ return '<div class="kv"><em>'+esc(k)+'</em><b'+(cls?' class="'+cls+'"':'')+'>'+v+'</b></div>'; }
function section(t,inner){ return '<div class="ct">'+esc(t)+'</div>'+inner; }
function fmtTok(n){ if(n==null||!isFinite(n)) return '—';
  if(n>=1e9) return (n/1e9).toFixed(2)+'B';
  if(n>=1e6) return (n/1e6).toFixed(2)+'M';
  if(n>=1e3) return (n/1e3).toFixed(1)+'K';
  return String(Math.round(n)); }
function fmtCost(c){ if(!c||!c.total) return '—';
  var v=parseFloat(c.total); if(!isFinite(v)) return '—';
  return ((c.currency||'USD')==='USD'?'$':'')+v.toFixed(v>=1?2:4); }
function fmtCostN(v,cur){ if(!isFinite(v)) return '—'; return ((cur||'USD')==='USD'?'$':'')+v.toFixed(v>=1?2:4); }
function pad2(n){ return (n<10?'0':'')+n; }
function dayText(d){ return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate()); }
function fmtT(ts){ var d=new Date(ts); return pad2(d.getMonth()+1)+'-'+pad2(d.getDate())+' '+pad2(d.getHours())+':'+pad2(d.getMinutes())+':'+pad2(d.getSeconds()); }
function fmtMtime(ts){ if(!ts) return ''; var d=new Date(ts*1000);
  return pad2(d.getMonth()+1)+'-'+pad2(d.getDate())+' '+pad2(d.getHours())+':'+pad2(d.getMinutes()); }
/* ============ 状态 ============ */
var mask=null, bodyEl=null, latEl=null, menuEl=null, footEl=null;
var ubdEl=null, fbdEl=null;
var tab='sys';
var uTab='ov', uRange='day', uChart='line', uData=null, uLoading=false;
var logRange='day', logModel='', logItems=null, logCursor=null, logHasMore=false, logBusy=false, logQ=null;
var prData=null, prTok='', prBusy=false;
var fb={path:null,view:'grid',inited:false,files:[]};
var IMG_EXT={png:1,jpg:1,jpeg:1,webp:1,gif:1,bmp:1,avif:1};
function extOf(n){ var i=String(n||'').lastIndexOf('.'); return i<0?'':String(n).slice(i+1).toLowerCase(); }
function rangeDates(r){
  var now=new Date(), today=dayText(now);
  if(r==='day') return [today,today];
  if(r==='week') return [dayText(new Date(now.getTime()-6*86400000)),today];
  if(r==='m30') return [dayText(new Date(now.getTime()-29*86400000)),today];
  return [today.slice(0,8)+'01',today];
}
/* ============ 面板宽度(2026-12-19,⋯菜单可调) ============ */
/* 默认 600px(与 2026-11-16 定宽形态一致);「自适应」= width:100% 跟随视口。
   存储口径:有 dsh_sys_sheet_auto='1' → 自适应;否则有 dsh_sys_sheet_px(320–2000)
   → 固定 px;两者都没有(老用户/清过存储)→ 默认 600,行为与旧版一致。 */
var W_MIN=320, W_MAX=2000, W_STEP=20, W_DEFAULT=600;
var LS_SHEET_AUTO='dsh_sys_sheet_auto', LS_SHEET_PX='dsh_sys_sheet_px';
var sheetW={mode:'px',px:W_DEFAULT}, sheetRzT=0, sheetRzOn=false;
try{
  if (localStorage.getItem(LS_SHEET_AUTO)==='1') sheetW.mode='auto';
  var _swp=parseInt(localStorage.getItem(LS_SHEET_PX)||'',10);
  if (_swp>=W_MIN&&_swp<=W_MAX) sheetW.px=_swp;
}catch(e){}
function sheetEl(){ return mask?mask.querySelector('.sheet'):null; }
function effectiveSheetW(){ var sh=sheetEl(); return sh?Math.round(sh.getBoundingClientRect().width):W_DEFAULT; }
function syncSheetClass(){
  if (!mask) return;
  var w=effectiveSheetW();
  var c=(w>=1080)?'sw-x':(w>=720)?'sw-w':(w>=480)?'sw-m':'sw-n';
  if (mask._swc!==c){
    if (mask._swc) mask.classList.remove(mask._swc);
    mask.classList.add(c); mask._swc=c;
  }
}
function rerenderUsageIfOpen(){
  /* 宽度变了要重排趋势图几何(viewBox W 随 sheet 渲染宽折算,渲染高度才不会随宽度暴涨) */
  if (!opened||tab!=='u'||uTab!=='ov'||!uData||!ubdEl) return;
  var m=ubdEl.querySelector('#dshUMain'); if(m) renderUsageOv(m,uData.data);
}
function syncWidthUI(){
  if (!menuEl) return;
  var val=menuEl.querySelector('#dshSysWVal'); if(!val) return;
  if (val.querySelector('input')) return;   /* 就地输入中,不打断 */
  val.textContent=sheetW.mode==='auto'?'自适应':(sheetW.px+' px');
  menuEl.querySelectorAll('#dshSysWChips button').forEach(function(b){
    var w=b.getAttribute('data-w');
    b.className=((sheetW.mode==='auto'&&w==='auto')||(sheetW.mode==='px'&&w===String(sheetW.px)))?'on':'';
  });
  var dec=menuEl.querySelector('[data-wact="dec"]'), inc=menuEl.querySelector('[data-wact="inc"]');
  if (dec) dec.disabled=(sheetW.mode==='px'&&sheetW.px<=W_MIN);
  if (inc) inc.disabled=(sheetW.mode==='px'&&sheetW.px>=W_MAX);
}
function applySheetWidth(){
  var sh=sheetEl(); if(!sh) return;
  sh.style.width=(sheetW.mode==='auto')?'100%':(sheetW.px+'px');
  syncSheetClass(); syncWidthUI(); rerenderUsageIfOpen();
}
function persistSheetW(){
  /* 只在用户真的改宽度时落盘(2026-12-19):ensure() 打开面板绝不写存储,
     「没动过=无键=默认 600」的口径保持干净,老用户零痕迹。 */
  try{
    if (sheetW.mode==='auto'){ localStorage.removeItem(LS_SHEET_PX); localStorage.setItem(LS_SHEET_AUTO,'1'); }
    else { localStorage.removeItem(LS_SHEET_AUTO); localStorage.setItem(LS_SHEET_PX,String(sheetW.px)); }
  }catch(e){}
}
function setSheetWidth(px){
  if (px==null){ sheetW.mode='auto'; }
  else { sheetW.mode='px'; sheetW.px=Math.max(W_MIN,Math.min(W_MAX,Math.round(px))); }
  applySheetWidth(); persistSheetW();
  setHint(sheetW.mode==='auto'?'面板宽度：自适应（跟随视口）':('面板宽度已设为 '+sheetW.px+' px'));
}
function nudgeWidth(d){
  var base=(sheetW.mode==='auto')?effectiveSheetW():sheetW.px;
  setSheetWidth(base+d);
}
function installSheetResize(){
  if (sheetRzOn) return; sheetRzOn=true;
  try{ window.addEventListener('resize',function(){
    clearTimeout(sheetRzT);
    sheetRzT=setTimeout(function(){ syncSheetClass(); rerenderUsageIfOpen(); },150);
  }); }catch(e){}
}
/* ============ 外壳 ============ */
function ensure(){
  if (mask && mask.isConnected) return;
  if (!mask){
    mask=document.createElement('div'); mask.id='dshSysMask';
    mask.innerHTML='<div class="sheet">'
     +'<div class="phead"><div class="pdot"></div><div class="pname">主机状态</div>'
     +'<div class="plat">延迟 —</div><button class="pmore" type="button">⋯</button>'
     +'<button class="px" type="button">✕</button></div>'
     +'<div class="ptabs"><button class="on" data-t="sys" type="button">状态</button>'
     +'<button data-t="u" type="button">用量</button>'
     +'<button data-t="f" type="button">取文件</button></div>'
     +'<div class="pbody"><div id="dshSysBd"></div><div id="dshSysUbd" style="display:none"></div>'
     +'<div id="dshSysFbd" style="display:none"></div></div>'
     +'<div class="pfoot"><div class="hint" id="dshSysHint"></div>'
     +'<button class="pab ghost" id="dshSysRf" type="button">刷新</button></div>'
     +'</div>'
     +'<div class="menu" id="dshSysMenu">'
     +'<div class="mwt">面板宽度</div>'
     +'<div class="mchips" id="dshSysWChips">'
     +'<button data-w="auto" type="button">自适应</button>'
     +'<button data-w="480" type="button">480</button>'
     +'<button data-w="600" type="button">600</button>'
     +'<button data-w="800" type="button">800</button>'
     +'<button data-w="1000" type="button">1000</button>'
     +'</div>'
     +'<div class="mstep">'
     +'<button class="sd" data-wact="dec" type="button" aria-label="减小面板宽度">−</button>'
     +'<div class="sv" id="dshSysWVal" title="点按输入宽度，长按恢复自适应">600 px</div>'
     +'<button class="sd" data-wact="inc" type="button" aria-label="增大面板宽度">＋</button>'
     +'</div>'
     +'<div class="mhr"></div>'
     +'<button data-act="reload" type="button">重新加载页面</button>'
     +'</div>';
    var st=document.createElement('style'); st.textContent=css; mask.appendChild(st);
    document.documentElement.appendChild(mask);
    applySysTheme(); watchSysTheme();
    bodyEl=mask.querySelector('#dshSysBd'); ubdEl=mask.querySelector('#dshSysUbd');
    fbdEl=mask.querySelector('#dshSysFbd'); latEl=mask.querySelector('.plat');
    footEl=mask.querySelector('.pfoot'); menuEl=mask.querySelector('#dshSysMenu');
    applySheetWidth(); installSheetResize();
    mask.addEventListener('click',function(e){ if(e.target===mask) closeP(); });
    mask.querySelector('.px').addEventListener('click',closeP);
    mask.querySelector('.pmore').addEventListener('click',function(e){
      e.stopPropagation();
      if (menuEl.classList.contains('open')) { menuEl.classList.remove('open'); return; }
      /* 2026-11-30 用户反馈：菜单原来固定 right:10px/top:52px，会弹到屏幕最顶上，
         离面板头部那个 ⋯ 按钮十万八千里。改为每次打开时按按钮 rect 现场定位，
         锚定在 ⋯ 按钮正下方、右对齐（sheet 定宽居中时按钮位置随视口算）。 */
      try{
        var r=this.getBoundingClientRect();
        menuEl.style.top=Math.round(r.bottom+6)+'px';
        var vw=document.documentElement.clientWidth||window.innerWidth||0;
        menuEl.style.right=Math.max(8,Math.round(vw-r.right))+'px';
      }catch(e2){}
      menuEl.classList.add('open');
    });
    document.addEventListener('click',function(e){
      if(menuEl&&menuEl.classList.contains('open')&&!menuEl.contains(e.target)) menuEl.classList.remove('open'); });
    try{
      bodyEl.addEventListener('touchmove',function(){ if(menuEl) menuEl.classList.remove('open'); },{passive:true});
      bodyEl.addEventListener('wheel',function(){ if(menuEl) menuEl.classList.remove('open'); },{passive:true});
    }catch(e){}
    menuEl.addEventListener('click',function(e){
      var b=e.target.closest('button'); if(!b) return;
      var act=b.getAttribute('data-act');
      if (act==='reload'){ menuEl.classList.remove('open'); hardReload(); return; }
      var w=b.getAttribute('data-w');
      if (w){ setSheetWidth(w==='auto'?null:parseInt(w,10)); return; }  /* 宽度操作不收菜单,方便连续调 */
      var wa=b.getAttribute('data-wact');
      if (wa==='dec'){ nudgeWidth(-W_STEP); return; }
      if (wa==='inc'){ nudgeWidth(W_STEP); return; }
      menuEl.classList.remove('open');
    });
    /* 数值位:点按=就地输入(回车/失焦确认,Esc 取消);长按 600ms=恢复自适应。
       与移动端工具条同款交互;App WebView 的 prompt/confirm 被壳吞掉,必须就地输入。 */
    var wval=menuEl.querySelector('#dshSysWVal');
    if (wval){
      var wlpT=0, wlpFired=0;
      var wlpStart=function(){
        if (wval.querySelector('input')) return;
        clearTimeout(wlpT);
        wlpT=setTimeout(function(){ wlpFired=Date.now(); setSheetWidth(null); },600);
      };
      var wlpEnd=function(){ clearTimeout(wlpT); };
      wval.addEventListener('touchstart',wlpStart,{passive:true});
      ['touchend','touchcancel','touchmove'].forEach(function(t){ wval.addEventListener(t,wlpEnd,{passive:true}); });
      wval.addEventListener('mousedown',wlpStart);
      wval.addEventListener('mouseup',wlpEnd);
      wval.addEventListener('mouseleave',wlpEnd);
      wval.addEventListener('click',function(ev){
        ev.stopPropagation();
        if (Date.now()-wlpFired<800) return;   /* 长按刚触发过,别把输入框也弹出来 */
        if (wval.querySelector('input')) return;
        var cur=(sheetW.mode==='auto')?effectiveSheetW():sheetW.px;
        var inp=document.createElement('input');
        inp.type='number'; inp.min=String(W_MIN); inp.max=String(W_MAX);
        inp.setAttribute('inputmode','numeric'); inp.value=String(cur);
        wval.textContent=''; wval.appendChild(inp);
        inp.focus(); inp.select();
        inp.addEventListener('keydown',function(e){
          e.stopPropagation();
          if (e.key==='Enter') inp.blur();
          if (e.key==='Escape') inp.value='';
        });
        inp.addEventListener('click',function(e){ e.stopPropagation(); });
        inp.addEventListener('blur',function(){
          var n=parseInt(inp.value,10);
          inp.remove();
          if (isFinite(n)&&n>0) setSheetWidth(n); else syncWidthUI();
        });
      });
    }
    mask.querySelectorAll('.ptabs button').forEach(function(b){
      b.addEventListener('click',function(){ setTab(b.getAttribute('data-t')); }); });
    document.getElementById('dshSysRf').addEventListener('click',function(){
      if(tab==='u') loadUsageSub(true); else if(tab==='f') fbGo(fb.path,true); else loadSys(true);
    });
    new MutationObserver(function(){
      if(!mask.isConnected){ document.documentElement.appendChild(mask); }
    }).observe(document.documentElement,{childList:true});
  } else { document.documentElement.appendChild(mask); }
}
function setHint(t){ var h=document.getElementById('dshSysHint'); if(h) h.textContent=t||''; }
function setBtnState(txt,cls){ var b=document.getElementById('dshSysRf'); if(!b) return;
  b.textContent=txt; b.className='pab'+(cls?' '+cls:''); }
function closeP(){ opened=false; if(mask) mask.classList.remove('open');
  if(timer){ clearInterval(timer); timer=null; } }
function openP(){ ensure(); opened=true; mask.classList.add('open'); syncSheetClass();
  if(tab==='u'){ loadUsageSub(false); } else if(tab==='f'){ if(!fb.inited) fbGo(null,false); }
  else loadSys(true);
  if(timer) clearInterval(timer);
  timer=setInterval(function(){ if(opened&&tab==='sys') loadSys(false); },1000); }
function setTab(t){
  if(!mask) return;
  syncSheetClass();
  if(menuEl) menuEl.classList.remove('open');   /* 菜单浮在页签上方,切页签先收 */
  if(t!=='u'&&t!=='f') t='sys';
  tab=t;
  mask.querySelectorAll('.ptabs button').forEach(function(b){
    b.className=(b.getAttribute('data-t')===t?'on':''); });
  bodyEl.style.display=(t==='sys')?'':'none';
  ubdEl.style.display=(t==='u')?'':'none';
  fbdEl.style.display=(t==='f')?'':'none';
  if(t==='sys'){
    if(opened&&!timer) timer=setInterval(function(){ if(opened&&tab==='sys') loadSys(false); },1000);
  } else if(timer){ clearInterval(timer); timer=null; }
  if(t==='u'){ setHint('用量统计 · 数据聚合自本机 DSH 会话记录（闸机直取）'); if(!uData&&!uLoading) loadUsageSub(false); }
  else if(t==='f'){ setHint('浏览这台电脑的文件，点文件在线预览（图片/文本/MD/表格/PDF），也可下载'); if(!fb.inited) fbGo(null,false); }
  else setHint('实时采样 · 每 1 秒自动同步 · 网络只统计经闸机的远程消耗');
}
/* ============ 状态页(原遥测,浅色重排) ============ */
var rfBusy=false;
function loadSys(manual){
  if (rfBusy) return; rfBusy=true;
  if (manual) setBtnState('刷新中…','on');
  var t0=performance.now();
  fetchJson(GBASE+'browserctl-gate/sysinfo')
   .then(function(j){ var lat=Math.round(performance.now()-t0); return {j:j,lat:lat}; })
   .then(function(o){
     var j=o.j||{};
     if (!j.ok) throw new Error(j.error||'闸机返回失败');
     renderSys(j.sysinfo,o.lat);
     if (manual) { setBtnState('已更新','ok'); setTimeout(function(){ if(!rfBusy) setBtnState('刷新',''); },1200); }
   })
   .catch(function(e){
     if (bodyEl) bodyEl.innerHTML='<div class="err">读取失败：'+esc(e&&e.message||e)+'</div>';
     if (manual) setBtnState('刷新','');
   })
   .then(function(){ rfBusy=false; });
}
function renderSys(d,lat){
  var g=d||{}; var memP=(g.memTotal&&g.memFree!=null)?share(g.memTotal-g.memFree,g.memTotal):null;
  var pdA=null; (g.pdisks||[]).forEach(function(p){ if(p&&p.active!=null&&(pdA==null||p.active>pdA)) pdA=p.active; });
  var cells='<div class="stat"><div class="lb"><span class="ic i">'+SVG.cpu+'</span>CPU</div>'
   +'<div class="v">'+(g.cpu==null?'—':Math.round(g.cpu)+'<small>%</small>')+'</div>'
   +'<div class="d">处理器占用</div></div>'
   +'<div class="stat"><div class="lb"><span class="ic o">'+SVG.mem+'</span>内存</div>'
   +'<div class="v">'+(memP==null?'—':Math.round(memP)+'<small>%</small>')+'</div>'
   /* 2026-11-30:Win32_OperatingSystem 内存单位是 KB,此前 fmtBytes 漏乘 1024,
      15.7 GB 一直显示成「15.7 MB」(App 截图实锤);App 原生面板已同批修正。 */
   +'<div class="d">'+(g.memTotal&&g.memFree!=null
      ?esc(fmtBytes((g.memTotal-g.memFree)*1024))+' / '+esc(fmtBytes(g.memTotal*1024)):'—')+'</div></div>'
   +'<div class="stat"><div class="lb"><span class="ic k">'+SVG.gpu+'</span>显卡</div>'
   +'<div class="v">'+(g.gpu==null?'—':Math.round(g.gpu)+'<small>%</small>')+'</div>'
   +'<div class="d">'+esc(fmtBytes(g.gpuMem))+' 专用显存</div></div>'
   +'<div class="stat"><div class="lb"><span class="ic c">'+SVG.disk+'</span>磁盘</div>'
   +'<div class="v">'+(pdA==null?'—':Math.round(pdA)+'<small>%</small>')+'</div>'
   +'<div class="d">峰值活动时间</div></div>';
  /* 链路流量速率(本地差分) */
  var lk=g.link||{};
  var nowT=Date.now(), rateDown=null, rateUp=null;
  if (lk.txBytes!=null&&lk.rxBytes!=null){
    if (lastLink&&nowT-lastLink.t>=700){
      var dts=(nowT-lastLink.t)/1000;
      if (lk.txBytes>=lastLink.tx) rateDown=(lk.txBytes-lastLink.tx)/dts;
      if (lk.rxBytes>=lastLink.rx) rateUp=(lk.rxBytes-lastLink.rx)/dts;
    }
    lastLink={t:nowT,rx:lk.rxBytes,tx:lk.txBytes};
  }
  var tun=lk.tunnelOk?('<b class="good">正常'+(lk.remotePort?(' · 端口 '+esc(lk.remotePort)):'')+'</b>')
    :('<b class="bad">'+esc(lk.tunnelError?('未连接 · '+lk.tunnelError):'未连接')+'</b>');
  /* 版本过旧横幅+公告卡(2026-12-21 弹窗公告批次三):数据源=/sysinfo link 字段 */
  var gu=lk.gateUpdate||null;
  var pnN=lk.popupNotice||null;
  var banners='';
  if (gu&&gu.required){
    banners+='<div class="card" style="border-color:#e5484d">'
      +section('闸机需要更新',
        '<div style="font-size:13px;line-height:1.7;color:#e5484d">'+esc(gu.message||('当前电脑闸机 '+(gu.current||'')+' 低于服务端最低支持线,远控已被锁定。请更新电脑上的闸机后重开远程面板。'))+'</div>'
        +kv('当前版本',esc(gu.current||'—'))
        +(gu.latest?kv('最新版本',esc(gu.latest)):'')
        +(gu.url?'<a href="'+esc(gu.url)+'" target="_blank" rel="noopener" style="display:inline-block;margin-top:10px;padding:8px 14px;border-radius:9px;background:#fff;color:#111;text-decoration:none;font-weight:600;font-size:13px">下载最新版</a>':''))+'</div>';
  }
  if (pnN&&pnN.id){
    banners+='<div class="card">'+section('公告',
        '<div style="font-size:13px;line-height:1.7"><b>'+esc(pnN.title||'公告')+'</b>'
        +(pnN.body?'<div style="margin-top:4px;color:#b8b8c0;white-space:pre-wrap;word-break:break-word">'+esc(pnN.body)+'</div>':'')
        +(pnN.link?'<a href="'+esc(pnN.link)+'" target="_blank" rel="noopener" style="display:inline-block;margin-top:8px;color:#8ab4ff;font-size:13px">查看链接</a>':''))+'</div>';
  }
  var html=banners+'<div class="stats">'+cells+'</div>'
   +'<div class="card">'+section('远程链路',
      kv('下行（电脑→手机）',esc(fmtRate(rateDown)))
     +kv('上行（手机→电脑）',esc(fmtRate(rateUp)))
     +(lk.txBytes!=null?kv('累计下行',esc(fmtBytes(lk.txBytes))):'')
     +(lk.rxBytes!=null?kv('累计上行',esc(fmtBytes(lk.rxBytes))):'')
     +kv('隧道',tun)
     +kv('闸机运行',esc(fmtUptime(lk.gateUptime)))
     +kv('活跃会话（10s）',lk.activeSessions==null?'—':Math.round(lk.activeSessions)))+'</div>';
  var ds=(g.pdisks||[]);
  if (ds.length){
    var s1='';
    ds.forEach(function(p){ if(!p) return;
      s1+=barRow('磁盘 '+(p.name||'')+' 活动',(p.active==null?'待采样':Math.round(p.active)+'%'),p.active); });
    html+='<div class="card">'+section('磁盘活动（任务管理器同口径）',s1)+'</div>';
  }
  var dsk=(g.disks||[]);
  if (dsk.length){
    var s3='';
    dsk.forEach(function(k){ if(!k) return;
      var nm=k.drive||k.name||'盘';
      var tot=(k.total!=null)?k.total:k.size;
      var used=(k.used!=null)?k.used:(tot!=null&&k.free!=null?(tot-k.free):null);
      var pp=share(used,tot);
      s3+=barRow(nm+' '+esc(fmtBytes(used))+' / '+esc(fmtBytes(tot)),(pp==null?'—':pp.toFixed(0)+'%'),pp); });
    html+='<div class="card">'+section('磁盘容量',s3)+'</div>';
  }
  var s4=kv('开机时长',g.boot?esc(fmtUptime((Date.now()-Date.parse(g.boot))/1000)):'—');
  html+='<div class="card">'+section('系统',s4)+'</div>';
  if (bodyEl){
    var keep=bodyEl._lastHtml===html;
    if(!keep){ bodyEl.innerHTML=html; bodyEl._lastHtml=html; }
    if (lat!=null&&latEl) latEl.textContent='延迟 '+lat+' ms';
  }
}
/* ============ 图标(SVG,零 emoji) ============ */
function icSvg(cls){
  return cls==='i'?SVG.net:(cls==='o'?SVG.mem:(cls==='c'?SVG.disk:(cls==='t'?SVG.sum:SVG.gpu)));
}
var SVG={
 cpu:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg>',
 mem:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 7v10M11 7v10M15 7v10M19 7v10"/></svg>',
 gpu:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="9" cy="12" r="2.6"/><path d="M15 10v4M18 10v4"/></svg>',
 disk:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3a9 9 0 0 1 9 9"/></svg>',
 net:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 17l6-6 4 4 6-8"/><path d="M15 7h5v5"/></svg>',
 sum:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5H7l6 7-6 7h11"/></svg>'
};
/* ============ 用量(概览/日志/价格 三个子页签) ============ */
function renderUsageShell(){
  ubdEl.innerHTML='<div class="subtabs">'
   +'<button data-u="ov" type="button"'+(uTab==='ov'?' class="on"':'')+'>概览</button>'
   +'<button data-u="log" type="button"'+(uTab==='log'?' class="on"':'')+'>日志</button>'
   +'<button data-u="price" type="button"'+(uTab==='price'?' class="on"':'')+'>价格</button></div>'
   +'<div id="dshUMain"><div class="empty"><div class="spin"></div>加载中…</div></div>';
  ubdEl.querySelectorAll('.subtabs button').forEach(function(b){
    b.addEventListener('click',function(){
      var t=b.getAttribute('data-u');
      if(t===uTab) return;
      uTab=t;
      ubdEl.querySelectorAll('.subtabs button').forEach(function(x){
        x.className=(x.getAttribute('data-u')===t?'on':''); });
      loadUsageSub(false);
    });
  });
}
function loadUsageSub(manual){
  renderUsageShell();
  var m=ubdEl.querySelector('#dshUMain');
  if(uTab==='ov') loadUsage(manual,m);
  else if(uTab==='log') loadLogs(manual,m);
  else loadPrice(m);
}
function usageRangeChips(cur,cb){
  var defs=[['day','今日'],['week','近 7 天'],['m30','近 30 天'],['month','本月']];
  var h='<div class="chips">';
  defs.forEach(function(d){ h+='<button data-r="'+d[0]+'" type="button"'+(cur===d[0]?' class="on"':'')+'>'+d[1]+'</button>'; });
  return h+'</div>';
}
function wireChips(root,cur,cb){
  root.querySelectorAll('.chips button').forEach(function(b){
    b.addEventListener('click',function(){
      var r=b.getAttribute('data-r');
      if(r&&r!==cur) cb(r);
    });
  });
}
/* --- 概览 --- */
function loadUsage(manual,m){
  if(uLoading) return; uLoading=true;
  if(manual) setBtnState('刷新中…','on');
  var cached=(uData&&uData.range===uRange)?uData:null;
  if(cached&&!manual){ renderUsageOv(m,cached.data); uLoading=false; return; }
  var rd=rangeDates(uRange);
  fetchJson(GBASE+'browserctl-gate/usage/query?start='+rd[0]+'&end='+rd[1])
   .then(function(j){
     if(j.ok===false||!j.totals) throw new Error(j.message||j.error||'用量接口不可用');
     uData={range:uRange,data:j};
     renderUsageOv(m,j);
     if(manual){ setBtnState('已更新','ok'); setTimeout(function(){ setBtnState('刷新',''); },1200); }
   })
   .catch(function(e){ m.innerHTML='<div class="err">'+esc(e&&e.message||e)+'</div>';
     if(manual) setBtnState('刷新',''); })
   .then(function(){ uLoading=false; });
}
function sparkline(vals,color,variant){
  var n=(vals||[]).length;
  if(!n) return '';
  var mx=Math.max.apply(null,vals.concat([0]));
  var W=100,H=24;
  if(variant==='bars'){
    var bw=W/n, out='';
    for(var i=0;i<n;i++){
      var h=mx>0?Math.max(2,(vals[i]/mx)*H):2;
      out+='<rect x="'+(i*bw+bw*0.18).toFixed(1)+'" y="'+(H-h).toFixed(1)+'" width="'+(bw*0.64).toFixed(1)+'" height="'+h.toFixed(1)+'" rx="1.5" fill="'+color+'" opacity="'+(i===n-1?'1':'.45')+'"/>';
    }
    return '<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" style="width:100%;height:22px;display:block">'+out+'</svg>';
  }
  var pts=[];
  for(var j=0;j<n;j++){
    var y=mx>0?H-2-(vals[j]/mx)*(H-4):H-2;
    pts.push((j*(W/(n-1||1))).toFixed(1)+','+y.toFixed(1));
  }
  return '<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" style="width:100%;height:22px;display:block">'
   +'<polyline points="'+pts.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function trendSeries(j){
  if(uRange==='day'&&Array.isArray(j.hourly)&&j.hourly.length){
    return j.hourly.map(function(h0,i){
      var hour=(typeof h0.hour==='number')?h0.hour:i;
      return {label:String(hour).padStart(2,'0')+':00',input:h0.input||0,output:h0.output||0,cost:parseFloat((h0.cost&&h0.cost.total)||0)||0,calls:h0.calls||0};
    });
  }
  return (j.daily||[]).map(function(d){
    return {label:(d.date||'').slice(5),input:d.input||0,output:d.output||0,cost:parseFloat((d.cost&&d.cost.total)||0)||0,calls:d.calls||0};
  });
}
/* --- 趋势图(纯 SVG 手绘,recharts 观感):monotone 单调平滑 + 线下渐变面积 + 柔和网格 --- */
var _trendGeo=null;
function niceTicks(maxV,count){
  if(!(maxV>0)) maxV=1;
  var rough=maxV/(count||3), pow=Math.pow(10,Math.floor(Math.log(rough)/Math.LN10));
  var cands=[1,2,2.5,5,10], step=pow*10;
  for(var i=0;i<cands.length;i++){ if(rough<=pow*cands[i]+1e-9){ step=pow*cands[i]; break; } }
  var top=Math.ceil(maxV/step-1e-9)*step, out=[];
  for(var v=0;v<=top+step*1e-6;v+=step) out.push(v);
  if(out[out.length-1]<maxV-1e-9) out.push(out[out.length-1]+step);
  return out;
}
function monotonePath(pts){
  /* Fritsch–Carlson 单调三次插值(recharts「monotone」同族):过点、保形、无过冲 */
  var n=pts.length;
  if(!n) return '';
  if(n===1) return 'M'+pts[0][0].toFixed(2)+' '+pts[0][1].toFixed(2);
  var dx=[],m=[],s=[];
  for(var i=0;i<n-1;i++){ dx.push(pts[i+1][0]-pts[i][0]); s.push((pts[i+1][1]-pts[i][1])/(dx[i]||1e-9)); }
  m[0]=s[0]; m[n-1]=s[n-2];
  for(var i=1;i<n-1;i++){
    if(s[i-1]*s[i]<=0){ m[i]=0; continue; }
    var w1=2*dx[i]+dx[i-1], w2=dx[i]+2*dx[i-1];
    m[i]=(w1+w2)/(w1/s[i-1]+w2/s[i]);
  }
  var d='M'+pts[0][0].toFixed(2)+' '+pts[0][1].toFixed(2);
  for(var i=0;i<n-1;i++){
    var cx1=pts[i][0]+dx[i]/3, cy1=pts[i][1]+m[i]*dx[i]/3;
    var cx2=pts[i+1][0]-dx[i]/3, cy2=pts[i+1][1]-m[i+1]*dx[i]/3;
    d+='C'+cx1.toFixed(2)+' '+cy1.toFixed(2)+' '+cx2.toFixed(2)+' '+cy2.toFixed(2)
     +' '+pts[i+1][0].toFixed(2)+' '+pts[i+1][1].toFixed(2);
  }
  return d;
}
function renderTrendSvg(series,mode,W0){
  /* W0=期望几何宽(renderUsageOv 按 sheet 渲染宽折算传入)。渲染高=容器宽*150/W,
     所以 W 取「容器宽/2」起就把渲染高度压到 ≤300px;容器宽 ≤640 时维持 W=320——
     默认 600px 形态下与旧版渲染同参数,零观感回归。 */
  var W=(typeof W0==='number'&&isFinite(W0))?Math.max(320,Math.ceil(W0/2)):320;
  var H=150,padL=36,padR=8,padT=12,padB=22;
  var plotW=W-padL-padR, plotH=H-padT-padB, baseY=padT+plotH;
  var mx=1;
  series.forEach(function(s0){ if(s0.input>mx) mx=s0.input; if(s0.output>mx) mx=s0.output; });
  var ticks=niceTicks(mx,3);
  var yMax=ticks[ticks.length-1]||1;
  var stepX=series.length>1?plotW/(series.length-1):0;
  function px(i){ return padL+i*stepX; }
  function py(v){ return padT+(1-v/yMax)*plotH; }
  _trendGeo={series:series,mode:mode,W:W,padL:padL,padR:padR,padT:padT,baseY:baseY,stepX:stepX,yMax:yMax};
  var g='<defs>'
   +'<linearGradient id="dshGi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="gi-a"/><stop offset="1" class="gi-b"/></linearGradient>'
   +'<linearGradient id="dshGo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="go-a"/><stop offset="1" class="go-b"/></linearGradient></defs>';
  ticks.forEach(function(v){
    var y=py(v);
    g+='<line class="gline" x1="'+padL+'" y1="'+y.toFixed(1)+'" x2="'+(W-padR)+'" y2="'+y.toFixed(1)+'"/>'
     +'<text class="axt" x="'+(padL-5)+'" y="'+(y+2.8).toFixed(1)+'" text-anchor="end">'+esc(fmtTok(v))+'</text>';
  });
  var stepL=Math.max(1,Math.ceil(series.length/6));
  series.forEach(function(s0,i){
    if(i%stepL!==0&&i!==series.length-1) return;
    g+='<text class="axt" x="'+px(i).toFixed(1)+'" y="'+(H-8)+'" text-anchor="middle">'+esc(s0.label)+'</text>';
  });
  if(mode==='bar'){
    var bw=Math.max(2,(plotW/series.length)*0.30);
    series.forEach(function(s0,i){
      var x=px(i), yi=py(s0.input), yo=py(s0.output);
      g+='<rect x="'+(x-bw-1).toFixed(1)+'" y="'+yi.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(0,baseY-yi).toFixed(1)+'" rx="2" fill="#3b82f6" opacity=".85"/>'
       +'<rect x="'+(x+1).toFixed(1)+'" y="'+yo.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(0,baseY-yo).toFixed(1)+'" rx="2" fill="#10b981" opacity=".85"/>';
    });
  } else {
    [['input','#3b82f6','dshGi'],['output','#10b981','dshGo']].forEach(function(cfg){
      var pts=series.map(function(s0,i){ return [px(i),py(s0[cfg[0]])]; });
      var line=monotonePath(pts);
      var area=line+'L'+(W-padR)+','+baseY.toFixed(1)+' L'+padL+','+baseY.toFixed(1)+' Z';
      g+='<path d="'+area+'" fill="url(#'+cfg[2]+')"/>'
       +'<path d="'+line+'" fill="none" stroke="'+cfg[1]+'" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      var last=pts[pts.length-1];
      g+='<circle cx="'+last[0].toFixed(1)+'" cy="'+last[1].toFixed(1)+'" r="2.6" fill="'+cfg[1]+'"/>';
    });
    g+='<line id="dshTrendCrs" class="tipx" x1="0" x2="0" y1="'+padT+'" y2="'+baseY.toFixed(1)+'" style="display:none"/>'
     +'<circle id="dshTrendDi" r="3.4" fill="#3b82f6" style="display:none;stroke:var(--card);stroke-width:1.5"/>'
     +'<circle id="dshTrendDo" r="3.4" fill="#10b981" style="display:none;stroke:var(--card);stroke-width:1.5"/>';
  }
  g+='<rect id="dshTrendHit" x="'+padL+'" y="'+padT+'" width="'+plotW+'" height="'+plotH+'" fill="transparent"/>';
  return '<div class="trend" id="dshTrendWrap">'
   +'<svg id="dshTrendSvg" viewBox="0 0 '+W+' '+H+'" style="width:100%;height:auto;display:block">'+g+'</svg>'
   +'<div class="ttip" id="dshTrendTip"></div></div>';
}
function renderUsageOv(m,j){
  var t=j.totals||{}, c=t.cost||{};
  var series=trendSeries(j);
  var pick=function(k){ return series.map(function(s0){ return s0[k]; }); };
  var stat=function(lb,icCls,val,desc,sp,cls){
    return '<div class="stat'+(cls?' '+cls:'')+'"><div class="lb"><span class="ic '+icCls+'">'+icSvg(icCls)+'</span>'+lb+'</div>'
     +'<div class="v">'+val+'</div><div class="d">'+desc+'</div>'+(sp||'')+'</div>';
  };
  /* 2026-12-20 用户要求:用量概览只给一个「总 tokens」(输入+输出),不再分两卡 */
  var totTok=(t.input||0)+(t.output||0);
  var totSeries=series.map(function(s0){ return (s0.input||0)+(s0.output||0); });
  var cells='<div class="stats">'
   +stat('总 tokens','t',esc(fmtTok(totTok)),'输入 + 输出 · 本段累计',sparkline(totSeries,'#3b82f6','bars'),'wide')
   +stat('花费','c',esc(fmtCost(c)),'估算费用',(function(){
       var cv=series.map(function(s0){ return s0.cost; });
       return sparkline(cv,'#f59e0b','bars'); })())
   +stat('调用','k',String(Math.round(t.calls||0)),'次请求',(function(){
       return sparkline(pick('calls'),'#8b5cf6','bars'); })())
   +'</div>';
  /* 趋势图(recharts 观感:单调平滑曲线 + 线下渐变面积 + 柔和网格 + 悬浮十字)。
     trendW=去掉 pbody 32px + 卡片 24px 内边距后的内容宽;viewBox W 随之走,高度才恒定 */
  var trendW=(function(){ try{ var sh=sheetEl(); var w=sh?Math.round(sh.getBoundingClientRect().width)-60:0; return (w>=260)?w:320; }catch(e){ return 320; } })();
  var trend='';
  if(series.length>=2){
    trend='<div class="card"><div class="ct">用量趋势<span class="sp"></span><span class="seg">'
     +'<button data-c="line" type="button"'+(uChart==='line'?' class="on"':'')+'>折线</button>'
     +'<button data-c="bar" type="button"'+(uChart==='bar'?' class="on"':'')+'>柱状</button></span></div>'
     +renderTrendSvg(series,uChart,trendW)
     +'<div style="display:flex;gap:14px;margin-top:6px;font-size:10.5px;color:var(--tx2)">'
     +'<span><i style="display:inline-block;width:8px;height:3px;border-radius:2px;background:#3b82f6;vertical-align:middle;margin-right:4px"></i>输入</span>'
     +'<span><i style="display:inline-block;width:8px;height:3px;border-radius:2px;background:#10b981;vertical-align:middle;margin-right:4px"></i>输出</span></div></div>';
  }
  /* 模型榜 */
  var ms=(j.perModel||[]).slice().sort(function(a,b){
    return (parseFloat(b&&b.cost&&b.cost.total)||0)-(parseFloat(a&&a.cost&&a.cost.total)||0); }).slice(0,6);
  var wM='';
  if(ms.length){
    var totC=Math.max.apply(null,ms.map(function(x){ return parseFloat(x&&x.cost&&x.cost.total)||0; }).concat([0.000001]));
    var s2='';
    ms.forEach(function(md){
      var nm=(md&&(md.model||md.requestedModel))||(md&&md.identityKey)||'?';
      var cc=parseFloat(md&&md.cost&&md.cost.total)||0;
      s2+='<div class="mb"><span class="n">'+esc(nm)+'</span><span class="s">'+(md.calls!=null?Math.round(md.calls)+'次 · ':'')+esc(fmtCostN(cc,c&&c.currency))+'</span></div>'
       +'<div class="bar"><i style="width:'+(100*cc/totC).toFixed(1)+'%"></i></div>';
    });
    wM='<div class="card">'+section('模型用量',s2)+'</div>';
  }
  /* 指标 */
  var procT=(t.input||0)+(t.output||0)+(t.cacheRead||0)+(t.cacheWrite||0)+(t.reasoning||0);
  var hit=procT>0?(100*(t.cacheRead||0)/procT):null;
  var s1=kv('对话轮数',t.turns==null?'—':Math.round(t.turns))
   +kv('会话数',t.sessions==null?'—':Math.round(t.sessions))
   +kv('缓存命中率',hit==null?'—':hit.toFixed(1)+'%',hit!=null&&hit>30?'good':'')
   +kv('缓存读 tokens',esc(fmtTok(t.cacheRead)))
   +kv('缓存写 tokens',esc(fmtTok(t.cacheWrite)))
   +kv('推理 tokens',esc(fmtTok(t.reasoning)))
   +kv('计价调用',c.pricedCalls!=null?Math.round(c.pricedCalls)+' / '+Math.round(c.unpricedCalls||0)+' 未计价':'—')
   +kv('数据更新',j.updatedAt?esc(fmtT(j.updatedAt)):'—');
  var html=usageRangeChips(uRange)+cells+trend+wM
   +'<div class="card">'+section('合计',s1)+'</div>';
  m.innerHTML=html;
  wireChips(m,uRange,function(r){ uRange=r; loadUsageSub(false); });
  m.querySelectorAll('.seg button[data-c]').forEach(function(b){
    b.addEventListener('click',function(){
      uChart=b.getAttribute('data-c');
      m.querySelectorAll('.seg button[data-c]').forEach(function(x){ x.className=(x.getAttribute('data-c')===uChart?'on':''); });
      renderUsageOv(m,uData.data);
    });
  });
  /* 悬浮/触摸十字提示(几何换算按 rect 实测宽÷viewBox 宽归一,kb/10 #16 同口径) */
  var wrap=m.querySelector('#dshTrendWrap'), svg=m.querySelector('#dshTrendSvg'), tip=m.querySelector('#dshTrendTip');
  if(wrap) wrap._trend=_trendGeo;
  if(svg&&tip&&series.length>=2){
    var show=function(clientX){
      var geo=wrap&&wrap._trend; if(!geo) return;
      var rect=svg.getBoundingClientRect();
      if(!rect.width) return;
      var x=(clientX-rect.left)/rect.width*geo.W;
      var idx=Math.round((x-geo.padL)/geo.stepX);
      idx=Math.max(0,Math.min(geo.series.length-1,idx));
      var s0=geo.series[idx];
      var cx=geo.padL+idx*geo.stepX;
      var pyOf=function(v){ return geo.padT+(1-v/geo.yMax)*(geo.baseY-geo.padT); };
      var crs=svg.querySelector('#dshTrendCrs');
      var di=svg.querySelector('#dshTrendDi'), doo=svg.querySelector('#dshTrendDo');
      if(crs){ crs.setAttribute('x1',cx.toFixed(1)); crs.setAttribute('x2',cx.toFixed(1)); crs.style.display=''; }
      if(di){ di.setAttribute('cx',cx.toFixed(1)); di.setAttribute('cy',pyOf(s0.input).toFixed(1)); di.style.display=''; }
      if(doo){ doo.setAttribute('cx',cx.toFixed(1)); doo.setAttribute('cy',pyOf(s0.output).toFixed(1)); doo.style.display=''; }
      tip.innerHTML='<b>'+esc(s0.label)+'</b> · 入 '+esc(fmtTok(s0.input))+' 出 '+esc(fmtTok(s0.output))+' · '+esc(fmtCostN(s0.cost));
      tip.style.display='block';
      var tw=tip.offsetWidth||160;
      var left=cx/geo.W*rect.width-tw/2;
      if(left<4) left=4;
      if(left+tw>rect.width-4) left=rect.width-4-tw;
      tip.style.left=left+'px';
      tip.style.top='2px';
    };
    var hide=function(){
      tip.style.display='none';
      ['dshTrendCrs','dshTrendDi','dshTrendDo'].forEach(function(id){
        var el=svg.querySelector('#'+id); if(el) el.style.display='none';
      });
    };
    svg.addEventListener('touchstart',function(e){ show(e.touches[0].clientX); },{passive:true});
    svg.addEventListener('touchmove',function(e){ show(e.touches[0].clientX); },{passive:true});
    svg.addEventListener('touchend',hide,{passive:true});
    svg.addEventListener('mousemove',function(e){ show(e.clientX); });
    svg.addEventListener('mouseleave',hide);
    svg.addEventListener('click',function(e){ show(e.clientX); });
  }
}
/* --- 日志 --- */
var wsMap={};
function logStatusTag(st){
  var map={priced:['已计价','priced'],unpriced:['未计价','unpriced'],ambiguous:['待定','ambiguous'],unsupported:['不支持','unsupported']};
  var m0=map[st]||['未知','unsupported'];
  return '<span class="st '+m0[1]+'"><i></i>'+m0[0]+'</span>';
}
function loadLogs(manual,m,mode){
  if(logBusy) return;
  var sameQ=(logQ&&logQ.range===logRange&&logQ.model===logModel);
  if(!sameQ) mode='fresh';
  if(mode==='fresh'){ logItems=null; logCursor=null; logHasMore=false; }
  if(!mode&&logItems){ renderLogs(m,0); return; }
  logBusy=true;
  var prevCount=logItems?logItems.length:0;
  if(manual) setBtnState('刷新中…','on');
  if(!logItems) m.innerHTML='<div class="empty"><div class="spin"></div>加载中…</div>';
  var rd=rangeDates(logRange);
  var url=GBASE+'browserctl-gate/usage/records?start='+rd[0]+'&end='+rd[1]+'&limit=50'
   +(logModel?('&modelKey='+encodeURIComponent(logModel)):'')
   +((mode==='more'&&logCursor)?('&cursor='+encodeURIComponent(logCursor)):'');
  fetchJson(url)
   .then(function(j){
     if(j.ok===false||!j.items) throw new Error(j.message||'日志接口不可用');
     logItems=(mode==='more'&&logItems)?logItems.concat(j.items||[]):(j.items||[]);
     logCursor=j.nextCursor||null; logHasMore=!!j.hasMore;
     logQ={range:logRange,model:logModel};
     renderLogs(m,mode==='more'?prevCount:0);
     if(manual){ setBtnState('已更新','ok'); setTimeout(function(){ setBtnState('刷新',''); },1200); }
   })
   .catch(function(e){
     if(!logItems) m.innerHTML='<div class="err">'+esc(e&&e.message||e)+'</div>';
     if(manual) setBtnState('刷新',''); })
   .then(function(){ logBusy=false; });
}
function renderLogs(m,scrollIdx){
  /* 模型筛选(来自已加载记录的 distinct) */
  var models=[];
  (logItems||[]).forEach(function(it){ var nm=it.model||it.requestedModel||'?'; if(models.indexOf(nm)<0) models.push(nm); });
  var sel='<select id="dshLogM" class="usel">'
   +'<option value="">全部模型</option>';
  models.forEach(function(nm){ sel+='<option value="'+esc(nm)+'"'+(logModel===nm?' selected':'')+'>'+esc(nm)+'</option>'; });
  sel+='</select>';
  var h=usageRangeChips(logRange)+sel+'<div id="dshLogCards">';
  if(!logItems||!logItems.length){
    h+='<div class="empty"><b>暂无请求记录</b>这个时间范围内没有模型调用</div>';
  } else {
    logItems.forEach(function(it,i){
      var v=it.values||{}, c0=it.cost||{};
      var mdl=it.model||it.requestedModel||'?';
      var sub=(it.actualModel&&it.actualModel!==it.requestedModel)?(it.requestedModel+' → '+it.actualModel):(it.provider||'');
      h+='<div class="lgc" data-i="'+i+'">'
       +'<div class="r1"><div class="mdl">'+esc(mdl)+(sub?'<small>'+esc(sub)+'</small>':'')+'</div>'
       +'<div class="cost">'+esc(fmtCost(c0))+'</div></div>'
       +'<div class="r2">'+logStatusTag(c0.status)+'<span class="tm">'+esc(fmtT(it.time))+'</span></div>'
       +'<div class="tok">'
       +'<div class="tk"><b>'+esc(fmtTok(v.input))+'</b><span>输入</span></div>'
       +'<div class="tk"><b>'+esc(fmtTok(v.output))+'</b><span>输出</span></div>'
       +'<div class="tk"><b>'+esc(fmtTok(v.cacheRead))+'</b><span>缓存读</span></div>'
       +'<div class="tk"><b>'+esc(fmtTok(v.cacheWrite))+'</b><span>缓存写</span></div>'
       +'<div class="tk"><b>'+esc(fmtTok(v.reasoning))+'</b><span>推理</span></div></div>'
       +'<div class="lgdet" style="display:none;margin-top:8px;border-top:1px solid #f1f5f9;padding-top:8px"></div>'
       +'</div>';
    });
  }
  h+='</div>'+(logHasMore?'<button class="lmore" type="button">加载更多</button>':'');
  m.innerHTML=h;
  wireChips(m,logRange,function(r){ logRange=r; logModel=''; loadLogs(false,m,'fresh'); });
  var ms=m.querySelector('#dshLogM');
  if(ms) ms.addEventListener('change',function(e){
    logModel=e.target.value; loadLogs(false,m,'fresh');
  });
  var more=m.querySelector('.lmore');
  if(more) more.addEventListener('click',function(){
    more.textContent='加载中…'; more.disabled=true;
    loadLogs(false,m,'more');
  });
  /* 点卡片展开费用拆解 */
  m.querySelectorAll('.lgc').forEach(function(el){
    el.addEventListener('click',function(){
      var det=el.querySelector('.lgdet');
      if(!det) return;
      if(det.style.display!=='none'){ det.style.display='none'; return; }
      var it=logItems[parseInt(el.getAttribute('data-i'),10)]||{};
      var c0=it.cost||{}, r0=c0.rates||{}, b0=c0.breakdown||{};
      det.innerHTML=kv('单价 输入/1M',esc(r0.input||'—'))
       +kv('单价 输出/1M',esc(r0.output||'—'))
       +kv('单价 缓存读/1M',esc(r0.cacheRead||'—'))
       +kv('单价 缓存写/1M',esc(r0.cacheWrite||'—'))
       +kv('费用拆解',esc(fmtCostN(parseFloat(b0.input)||0)+' + '+fmtCostN(parseFloat(b0.output)||0)+' + 缓存 '+fmtCostN((parseFloat(b0.cacheRead)||0)+(parseFloat(b0.cacheWrite)||0))))
       +kv('倍率',esc(c0.multiplier||'1'))
       +kv('计价模式',esc(c0.pricingMode||'—'))
       +kv('工作区',esc(String(wsMap[it.workspaceId]||it.workspaceId||'—').slice(0,26)))
       +kv('轮次',it.turn!=null?('第 '+it.turn+' 轮 · step '+it.step):'—');
      det.style.display='';
    });
  });
  /* 加载更多后把视口滚到第一条新卡片 */
  if(scrollIdx>0){
    var cards=m.querySelector('#dshLogCards');
    var first=cards&&cards.children[scrollIdx];
    if(first&&first.scrollIntoView) first.scrollIntoView({block:'start'});
  }
}
/* --- 价格 --- */
function loadPrice(m){
  if(prBusy) return; prBusy=true;
  m.innerHTML='<div class="empty"><div class="spin"></div>读取价格配置…</div>';
  fetchJson(GBASE+'browserctl-gate/usage/snapshot')
   .then(function(snap){
     prTok=snap.requestToken||'';
     wsMap={}; (snap.workspaces||[]).forEach(function(w0){ if(w0&&w0.id) wsMap[w0.id]=w0.title||w0.id; });
     return fetchJson(GBASE+'browserctl-gate/usage/pricing').then(function(det){
       return {snap:snap,det:det};
     });
   })
   .then(function(o){
     var used=(o.snap.pricing&&o.snap.pricing.usedModels)||[];
     var ovList=((o.det.config||{}).overrides)||[];
     prData={used:used,ovList:ovList,src:(o.det.source||{})};
     renderPrice(m);
   })
   .catch(function(e){ m.innerHTML='<div class="err">'+esc(e&&e.message||e)+'</div>'; })
   .then(function(){ prBusy=false; });
}
function priceBasisOf(row){
  var priced=row.status==='priced'&&row.pricingModel;
  return {
    modelId: priced?row.pricingModel:(row.actualModel||row.requestedModel||row.pricingModel||row.model||''),
    providerId: priced?(row.providerId||''):''
  };
}
function renderPrice(m){
  var u=prData.used||[];
  var h='<div class="card" style="padding:10px 12px">'
   +'<div class="kv"><em>计价来源</em><b>'+esc((prData.src&&prData.src.name)||'models.dev')+'</b></div>'
   +'<div class="kv"><em>说明</em><b style="font-weight:500;font-size:11px;color:#94a3b8">单价 = 美元 / 1M tokens；保存后自动重算历史费用</b></div></div>';
  if(!u.length){ h+='<div class="empty"><b>暂无用过的模型</b>有调用记录后这里可以设置价格</div>'; m.innerHTML=h; return; }
  u.forEach(function(row,i){
    var b0=priceBasisOf(row);
    var rates=row.rates||{};
    var tagCls=row.source==='manual'?'manual':(row.status==='priced'?'cat':'none');
    var tagTxt=row.source==='manual'?'手动':(row.status==='priced'?'目录':'未计价');
    h+='<div class="pr" data-i="'+i+'">'
     +'<div class="hd"><span class="nm">'+esc(row.model||b0.modelId)+'</span><span class="tag '+tagCls+'">'+tagTxt+'</span></div>'
     +'<div class="rates">输入 '+(rates.input!=null?esc(rates.input):'—')+' · 输出 '+(rates.output!=null?esc(rates.output):'—')
     +' · 缓存读 '+(rates.cacheRead!=null?esc(rates.cacheRead):'—')+' · 缓存写 '+(rates.cacheWrite!=null?esc(rates.cacheWrite):'—')
     +' · 倍率 '+esc(row.multiplier||'1')+'</div>'
     +'<div class="ed" style="display:none">'
     +'<div><label>输入 / 1M</label><input data-k="input" inputmode="decimal" value="'+esc(rates.input!=null?rates.input:'')+'"></div>'
     +'<div><label>输出 / 1M</label><input data-k="output" inputmode="decimal" value="'+esc(rates.output!=null?rates.output:'')+'"></div>'
     +'<div><label>缓存读 / 1M</label><input data-k="cacheRead" inputmode="decimal" value="'+esc(rates.cacheRead!=null?rates.cacheRead:'')+'"></div>'
     +'<div><label>缓存写 / 1M</label><input data-k="cacheWrite" inputmode="decimal" value="'+esc(rates.cacheWrite!=null?rates.cacheWrite:'')+'"></div>'
     +'<div><label>倍率</label><input data-k="multiplier" inputmode="decimal" value="'+esc(row.multiplier||'1')+'"></div>'
     +'</div>'
     +'<div class="ops"><button class="pab ghost" data-op="edit" type="button">编辑</button></div>'
     +'<div class="pmsg" style="display:none;font-size:11px;margin-top:6px"></div>'
     +'</div>';
  });
  m.innerHTML=h;
  m.querySelectorAll('.pr').forEach(function(el){
    var i=parseInt(el.getAttribute('data-i'),10);
    var row=prData.used[i];
    var ed=el.querySelector('.ed'), ops=el.querySelector('.ops'), msg=el.querySelector('.pmsg');
    function setOps(mode){
      if(mode==='edit'){
        ed.style.display='';
        ops.innerHTML='<button class="pab" data-op="save" type="button">保存并重算</button>'
         +'<button class="pab ghost" data-op="cancel" type="button">取消</button>';
      } else {
        ed.style.display='none';
        ops.innerHTML='<button class="pab ghost" data-op="edit" type="button">编辑</button>';
      }
    }
    ops.addEventListener('click',function(e){
      var b=e.target.closest('button'); if(!b) return;
      var op=b.getAttribute('data-op');
      if(op==='edit'){ setOps('edit'); return; }
      if(op==='cancel'){ setOps('view'); msg.style.display='none'; return; }
      if(op==='save'){
        var vals={};
        ed.querySelectorAll('input').forEach(function(inp){ vals[inp.getAttribute('data-k')]=inp.value.trim(); });
        if(!(parseFloat(vals.input)>=0)||!(parseFloat(vals.output)>=0)){
          msg.style.display='block'; msg.style.color='#b91c1c'; msg.textContent='输入和输出单价必填（≥0 的数字）'; return;
        }
        b.disabled=true; b.textContent='保存中…';
        var basis=priceBasisOf(row);
        var ovs=(prData.ovList||[]).map(function(x){ return JSON.parse(JSON.stringify(x)); });
        ovs=ovs.filter(function(x){ return (x.modelId||'')!==basis.modelId; });
        ovs.push({providerId:basis.providerId,modelId:basis.modelId,
          displayName:row.model||basis.modelId,
          input:vals.input,output:vals.output,
          cacheRead:parseFloat(vals.cacheRead)>=0?vals.cacheRead:'0',
          cacheWrite:parseFloat(vals.cacheWrite)>=0?vals.cacheWrite:'0',
          source:'manual'});
        fetchJson(GBASE+'browserctl-gate/usage/pricing',{
          method:'POST',
          headers:{'Content-Type':'application/json','x-all-usage-request-token':prTok},
          body:JSON.stringify({pricing:{overrides:ovs},backfill:true})
        }).then(function(res){
          if(res.ok===false) throw new Error(res.message||'保存失败');
          prData.ovList=((res.pricing||{}).config||{}).overrides||ovs;
          var bf=res.backfill||{};
          msg.style.display='block'; msg.style.color='#059669';
          msg.textContent='已保存 · 重算 '+Math.round(bf.considered||0)+' 条，重计价 '+Math.round(bf.priced||0)+' 条';
          uData=null; /* 费用已变,概览下次进来重拉 */
          setOps('view');
        }).catch(function(e2){
          msg.style.display='block'; msg.style.color='#b91c1c';
          msg.textContent='保存失败：'+(e2&&e2.message||e2);
          b.disabled=false; b.textContent='保存并重算';
        });
      }
    });
  });
}
/* ============ 取文件(网格/列表/缩略图/预览) ============ */
function fbGo(p,manual){
  if(!fbdEl) return;
  fb.path=p; fb.inited=true;
  if(manual) setBtnState('刷新中…','on');
  fbdEl.innerHTML='<div class="empty"><div class="spin"></div>读取中…</div>';
  fetchJson(GBASE+'browserctl-gate/files/list'+(p?('?path='+encodeURIComponent(p)):''))
   .then(function(j){
     if(!j.ok) throw new Error(j.error||'读取失败');
     fb.data=j;
     renderFb(j,p);
     if(manual){ setBtnState('已更新','ok'); setTimeout(function(){ setBtnState('刷新',''); },1200); }
   })
   .catch(function(e){
     fbdEl.innerHTML='<div class="err">'+esc(e&&e.message||e)+'</div>';
     if(manual) setBtnState('刷新','');
   });
}
function fileIcon(it){
  var e0=extOf(it.name);
  if(it.dir) return '<span class="dirco">DIR</span>';
  if(IMG_EXT[e0]) return '<img loading="lazy" src="'+GBASE+'browserctl-gate/files/thumb?path='+encodeURIComponent(it.path)+'&w=240" alt="">';
  var tag=(e0||'?').toUpperCase().slice(0,4);
  return '<span class="fico">'+esc(tag)+'</span>';
}
function renderFb(j,p){
  var seg='<span class="seg"><button data-v="grid" type="button"'+(fb.view==='grid'?' class="on"':'')+'>网格</button>'
   +'<button data-v="list" type="button"'+(fb.view==='list'?' class="on"':'')+'>列表</button></span>';
  if(!p){
    var chips='',dv='';
    (j.roots||[]).forEach(function(r0){ chips+='<a class="ftile" href="#" data-p="'+esc(r0.path)+'"><div class="th"><span class="dirco">DIR</span></div><div class="cap"><div class="fn">'+esc(r0.name)+'</div><div class="fm">目录</div></div></a>'; });
    (j.drives||[]).forEach(function(d0){ dv+='<a class="ftile" href="#" data-p="'+esc(d0)+'"><div class="th"><span class="dirco">DISK</span></div><div class="cap"><div class="fn">'+esc(d0)+'</div><div class="fm">磁盘</div></div></a>'; });
    fbdEl.innerHTML='<div class="fbar2">'+seg+'<span class="crumb2">选择起始位置</span></div>'
     +'<div class="card"><div class="ct">常用位置</div><div class="fgrid2">'+chips+'</div></div>'
     +'<div class="card"><div class="ct">磁盘</div><div class="fgrid2">'+dv+'</div></div>';
  } else if(fb.view==='grid'){
    var dirs='',files='',all=[];
    (j.items||[]).forEach(function(it){
      if(!it||!it.name) return;
      if(it.dir){
        dirs+='<a class="ftile" href="#" data-p="'+esc(it.path)+'"><div class="th"><span class="dirco">DIR</span></div><div class="cap"><div class="fn">'+esc(it.name)+'</div><div class="fm">'+esc(fmtMtime(it.mtime))+'</div></div></a>';
      } else {
        var e0=extOf(it.name);
        var isImg=!!IMG_EXT[e0];
        all.push(it);
        files+='<a class="ftile" href="#" data-fb="'+(all.length-1)+'">'
         +'<div class="th">'+(isImg?'<img loading="lazy" src="'+GBASE+'browserctl-gate/files/thumb?path='+encodeURIComponent(it.path)+'&w=240" alt=""><span class="fico" style="display:none">'+esc(e0.toUpperCase())+'</span>':'<span class="fico">'+esc(e0.toUpperCase().slice(0,4))+'</span>')+'</div>'
         +'<div class="cap"><div class="fn">'+esc(it.name)+'</div><div class="fm">'+esc(fmtBytes(it.size))+' · '+esc(fmtMtime(it.mtime))+'</div></div></a>';
      }
    });
    var trunc=j.truncated?'<div class="empty" style="padding:6px">目录太大，只显示前 '+((j.items||[]).length)+' 项</div>':'';
    fbdEl.innerHTML='<div class="fbar2">'+seg+'<span class="crumb2">'+esc(p)+'</span></div>'
     +'<a class="fl" href="#" data-p="'+esc(j.parent||'')+'"><span class="fc2">‹</span><span class="fn2">上一级</span></a>'
     +(dirs?'<div class="card"><div class="ct">文件夹</div><div class="fgrid2">'+dirs+'</div></div>':'')
     +'<div class="card"><div class="ct">文件'+((j.items||[]).length?' ('+j.items.length+')':'')+'</div>'
     +(files?'<div class="fgrid2">'+files+'</div>':'<div class="empty">空目录</div>')+trunc+'</div>';
    fb.files=all;
  } else {
    var rows='',all2=[];
    (j.items||[]).forEach(function(it){
      if(!it||!it.name) return;
      var e0=extOf(it.name);
      var isImg=!!IMG_EXT[e0];
      if(!it.dir) all2.push(it);
      rows+='<a class="fl" href="#"'+(it.dir?(' data-p="'+esc(it.path)+'"'):(' data-fb="'+(all2.length-1)+'"'))+'>'
       +'<span class="fico2">'+(isImg?'<img loading="lazy" src="'+GBASE+'browserctl-gate/files/thumb?path='+encodeURIComponent(it.path)+'&w=120" alt="">':(it.dir?'<span style="color:#3b82f6">DIR</span>':'<span>'+esc(e0.toUpperCase().slice(0,3))+'</span>'))+'</span>'
       +'<span class="fn2">'+esc(it.name)+'</span>'
       +'<span class="fm2">'+(it.dir?'':esc(fmtBytes(it.size))+' · ')+esc(fmtMtime(it.mtime))+'</span>'
       +(it.dir?'<span class="fc2">›</span>':'')+'</a>';
    });
    var trunc2=j.truncated?'<div class="empty" style="padding:6px">目录太大，只显示前 '+((j.items||[]).length)+' 项</div>':'';
    fbdEl.innerHTML='<div class="fbar2">'+seg+'<span class="crumb2">'+esc(p)+'</span></div>'
     +'<div class="card">'+(rows||'<div class="empty">空目录</div>')+trunc2+'</div>';
    fb.files=all2;
  }
  /* 缩略图加载失败回退到扩展名徽标 */
  fbdEl.querySelectorAll('.ftile .th img,.fl .fico2 img').forEach(function(img){
    img.addEventListener('error',function(){
      var th=img.parentNode;
      img.style.display='none';
      var fbk=th.querySelector('.fico');
      if(fbk){ fbk.style.display=''; }
      else { fbk=document.createElement('span'); fbk.className='fico'; fbk.textContent='IMG'; th.appendChild(fbk); }
    });
  });
  /* 视图切换 */
  fbdEl.querySelectorAll('.fbar2 .seg button').forEach(function(b){
    b.addEventListener('click',function(){
      var v0=b.getAttribute('data-v');
      if(v0&&v0!==fb.view&&fb.path){ fb.view=v0; renderFb(fb.data,fb.path); }
    });
  });
  /* 目录导航 */
  fbdEl.querySelectorAll('a[data-p]').forEach(function(a){
    a.addEventListener('click',function(e){
      e.preventDefault();
      var p0=a.getAttribute('data-p');
      fbGo(p0===''?null:p0,false);
    });
  });
  /* 文件预览(2026-12-02 起全类型,对齐 DSH 原生 documentpreview) */
  fbdEl.querySelectorAll('a[data-fb]').forEach(function(a){
    a.addEventListener('click',function(e){
      e.preventDefault();
      var idx=parseInt(a.getAttribute('data-fb'),10);
      var it=(fb.files||[])[idx];
      if(it) openDoc(it,fb.files,idx);
    });
  });
}
/* ============ 文件预览(2026-12-02 对齐 DSH 原生 documentpreview) ============ */
/* 交互对齐原生右栏预览:头部=文件名+路径+工具(换行/源码/刷新/下载),
   底部悬浮缩放胶囊(− [29% ▾] +,菜单含 适应宽度/25/50/100/150/200%),
   图片默认适应宽度、双指锚点缩放、双击 1↔2.5x;文本分页加载;
   pdf 走闸机内嵌 pdf.js viewer;xlsx/docx/csv 服务端解析成表格。 */
var DZ={min:0.25,max:4,step:0.25,presets:[0.25,0.5,1,1.5,2]};
var TEXT_EXT={txt:1,log:1,json:1,xml:1,yml:1,yaml:1,ini:1,cfg:1,conf:1,toml:1,properties:1,
  py:1,js:1,mjs:1,cjs:1,ts:1,jsx:1,tsx:1,css:1,scss:1,less:1,vue:1,svelte:1,java:1,kt:1,
  c:1,h:1,cpp:1,hpp:1,cc:1,cs:1,go:1,rs:1,rb:1,php:1,pl:1,lua:1,sh:1,bash:1,zsh:1,bat:1,cmd:1,ps1:1,
  sql:1,r:1,m:1,swift:1,dart:1,gradle:1,cmake:1,mk:1,dockerfile:1,gitignore:1,editorconfig:1,
  srt:1,vtt:1,ass:1,tex:1,bib:1,graphql:1,proto:1,tf:1};
var BINARY_EXT={apk:1,aab:1,jar:1,zip:1,'7z':1,rar:1,gz:1,tgz:1,bz2:1,xz:1,tar:1,iso:1,img:1,
  exe:1,dll:1,msi:1,so:1,dylib:1,bin:1,dat:1,db:1,sqlite:1,sqlite3:1,pyc:1,class:1,o:1,obj:1,lib:1,a:1,
  mp4:1,mov:1,avi:1,mkv:1,webm:1,flv:1,wmv:1,mp3:1,wav:1,flac:1,ogg:1,m4a:1,aac:1,
  psd:1,ai:1,sketch:1,xd:1,ttf:1,otf:1,woff:1,woff2:1,eot:1,doc:1,xls:1,ppt:1,pptx:1,vsd:1,lnk:1,url:1};
function fileCat(name){
  var e=extOf(name);
  if(IMG_EXT[e]) return 'image';
  if(e==='svg'||e==='ico') return 'image';
  if(e==='pdf') return 'pdf';
  if(e==='md'||e==='markdown') return 'md';
  if(e==='xlsx') return 'xlsx';
  if(e==='doc'||e==='docx'||e==='ppt'||e==='pptx'||e==='xls') return 'office';
  if(e==='csv'||e==='tsv') return 'csv';
  if(e==='html'||e==='htm') return 'html';
  if(BINARY_EXT[e]) return null;
  return 'text'; /* 未知扩展名按文本试:服务端嗅探二进制会 415 → 落「不支持」 */
}
var dpEl=null,dp=null,dpBody=null,pinch=null;
function ensureDp(){
  if(dpEl&&dpEl.isConnected) return;
  if(!dpEl){
    dpEl=document.createElement('div'); dpEl.id='dshDocPv';
    dpEl.innerHTML='<div class="dphead"><button class="dpbk" data-a="close" type="button">‹</button>'
     +'<div class="dptt"><div class="n"></div><div class="p"></div></div>'
     +'<span class="dptag"></span>'
     +'<button class="dpt" data-a="wrap" type="button" style="display:none">换行</button>'
     +'<button class="dpt" data-a="mdsrc" type="button" style="display:none">源码</button>'
     +'<button class="dpt" data-a="refresh" type="button">刷新</button>'
     +'<button class="dpt" data-a="files" type="button" style="display:none">文件</button>'
     +'<button class="dpt" data-a="dl" type="button">下载</button></div>'
     +'<div class="dpbody"></div>'
     +'<div class="dpfmask"></div>'
     +'<div class="dpfiles"><div class="dpfh"></div><div class="dpfl"></div></div>'
     +'<div class="dpgal"><button data-a="prev" type="button">‹</button><span class="gc"></span><button data-a="next" type="button">›</button></div>'
     +'<div class="dzpill"><button data-z="out" type="button">&minus;</button>'
     +'<button data-z="menu" type="button"><span class="zv">100%</span><i>&#9662;</i></button>'
     +'<button data-z="in" type="button">+</button></div>'
     +'<div class="dzmenu"></div>';
    document.documentElement.appendChild(dpEl);
    dpBody=dpEl.querySelector('.dpbody');
    dpEl.addEventListener('click',dpClick,false);
    dpBody.addEventListener('touchstart',dpTouchStart,{passive:false});
    dpBody.addEventListener('touchmove',dpTouchMove,{passive:false});
    dpBody.addEventListener('touchend',dpTouchEnd,{passive:false});
    dpBody.addEventListener('dblclick',function(){
      if(!dp||dp.mode!=='image') return;
      dpSetZoom(dp.zoom>1.01?1:2.5,true);
    });
    dpEl.querySelector('.dpfmask').addEventListener('click',function(){ dpShowFiles(false); });
  } else { document.documentElement.appendChild(dpEl); }
}
function openDoc(it,files,idx){
  if(!it||it.dir) return;
  ensureDp();
  dp={it:it,files:files&&files.length?files:[it],idx:(idx==null?0:idx),
      mode:fileCat(it.name),zoom:1,fit:true,wrap:true,mdSrc:false,
      page:0,lines:[],eof:false,busy:false,sheet:0,mdText:null,mdEof:true};
  dpEl.classList.add('open');
  dpEl.classList.toggle('img',dp.mode==='image');
  dpEl.querySelector('.dptt .n').textContent=it.name;
  dpEl.querySelector('.dptt .p').textContent=it.path||'';
  dpEl.querySelector('.dptag').textContent=(extOf(it.name)||'?').toUpperCase();
  var wb=dpEl.querySelector('[data-a="wrap"]');
  wb.style.display=(dp.mode==='text')?'':'none';
  wb.className='dpt on';
  var mb=dpEl.querySelector('[data-a="mdsrc"]');
  mb.style.display=(dp.mode==='md')?'':'none';
  mb.className='dpt'; mb.textContent='源码';
  var gal=dpEl.querySelector('.dpgal');
  if(dp.mode==='image'&&dp.files.length>1){
    gal.style.display='flex';
    dpEl.querySelector('.dpgal .gc').textContent=(dp.idx+1)+'/'+dp.files.length;
  } else gal.style.display='none';
  /* 文件抽屉:同目录多文件(常见=多图连选)时给「文件」按钮,右侧滑出全部条目,
     点任意条目直接切换预览——不再被「只能左右翻」限制在图片队列里(2026-12-02)。 */
  var multi=dp.files.length>1;
  var fbtn=dpEl.querySelector('[data-a="files"]');
  fbtn.style.display=multi?'':'none';
  if(multi) dpRenderFileList();
  dpEl.querySelector('.dpfiles').classList.remove('open');
  dpEl.querySelector('.dpfmask').classList.remove('open');
  dpEl.querySelector('.dzpill').style.display=(dp.mode==='image')?'flex':'none';
  dpEl.querySelector('.dzmenu').classList.remove('open');
  dpBody.innerHTML='<div class="dpempty"><div class="spin"></div>加载中…</div>';
  pvRoute();
}
function closeDoc(){ if(dpEl) dpEl.classList.remove('open'); dp=null; }
function dpClick(e){
  var b=e.target.closest('button'); if(!b||!dp) return;
  var a=b.getAttribute('data-a'), z=b.getAttribute('data-z');
  if(z){
    if(z==='in') dpSetZoom(dpStep(dp.zoom,1),true);
    else if(z==='out') dpSetZoom(dpStep(dp.zoom,-1),true);
    else if(z==='menu'){
      var mn=dpEl.querySelector('.dzmenu');
      if(mn.classList.contains('open')) mn.classList.remove('open');
      else{
        var h='<button data-pz="fit" type="button">适应宽度</button>';
        DZ.presets.forEach(function(v){ h+='<button data-pz="'+v+'" type="button">'+Math.round(v*100)+'%</button>'; });
        mn.innerHTML=h; mn.classList.add('open');
      }
    }
    return;
  }
  var pz=b.getAttribute('data-pz');
  if(pz){
    dpEl.querySelector('.dzmenu').classList.remove('open');
    if(pz==='fit') dpFitZoom(); else dpSetZoom(parseFloat(pz),true);
    return;
  }
  if(a==='close') closeDoc();
  else if(a==='files') dpShowFiles(!dpEl.querySelector('.dpfiles').classList.contains('open'));
  else if(a==='refresh') pvRoute();
  else if(a==='dl'){
    var dl=document.createElement('a');
    dl.href=GBASE+'browserctl-gate/file?path='+encodeURIComponent(dp.it.path);
    dl.download=dp.it.name; document.body.appendChild(dl); dl.click(); dl.remove();
  }
  else if(a==='wrap'){
    dp.wrap=!dp.wrap;
    b.className='dpt'+(dp.wrap?' on':'');
    var t0=dpBody.querySelector('.dptext');
    if(t0) t0.classList.toggle('wrap',dp.wrap);
  }
  else if(a==='mdsrc'){
    dp.mdSrc=!dp.mdSrc;
    b.className='dpt'+(dp.mdSrc?' on':'');
    b.textContent=dp.mdSrc?'渲染':'源码';
    if(dp.mdText!=null){ if(dp.mdSrc) renderMdSource(); else renderMdHtml(); }
    else pvRoute();
  }
  else if(a==='prev') dpNav(-1);
  else if(a==='next') dpNav(1);
}
function dpShowFiles(open){
  dpEl.querySelector('.dpfiles').classList.toggle('open',open);
  dpEl.querySelector('.dpfmask').classList.toggle('open',open);
}
function dpRenderFileList(){
  if(!dp) return;
  var box=dpEl.querySelector('.dpfl'); if(!box) return;
  var h='';
  for(var i=0;i<dp.files.length;i++){
    var f=dp.files[i], e=(extOf(f.name)||'?').toUpperCase().slice(0,4);
    h+='<button type="button" data-fi="'+i+'"'+(i===dp.idx?' class="on"':'')+'>'
      +'<span class="e">'+esc(e)+'</span><span class="nm">'+esc(f.name)+'</span></button>';
  }
  box.innerHTML=h;
  dpEl.querySelector('.dpfh').textContent=dp.files.length+' 个文件';
  box.querySelectorAll('button[data-fi]').forEach(function(b){
    b.addEventListener('click',function(){
      dpShowFiles(false);
      var i=parseInt(b.getAttribute('data-fi'),10)||0;
      if(dp&&i!==dp.idx) dpSetFile(i);
    });
  });
}
/* 抽屉点选切换:类型可能跨图片↔其它(lnk/文档混排),按 openDoc 同口径重算整套 chrome。 */
function dpSetFile(i){
  if(!dp||!dp.files.length) return;
  var n=dp.files.length;
  dp.idx=((i%n)+n)%n; dp.it=dp.files[dp.idx];
  dp.mode=fileCat(dp.it.name);
  dp.page=0; dp.lines=[]; dp.eof=false; dp.sheet=0; dp.mdText=null; dp.mdEof=true; dp.zoom=1; dp.fit=true;
  dpEl.classList.toggle('img',dp.mode==='image');
  dpEl.querySelector('.dptt .n').textContent=dp.it.name;
  dpEl.querySelector('.dptt .p').textContent=dp.it.path||'';
  dpEl.querySelector('.dptag').textContent=(extOf(dp.it.name)||'?').toUpperCase();
  var wb=dpEl.querySelector('[data-a="wrap"]');
  wb.style.display=(dp.mode==='text')?'':'none';
  wb.className='dpt on';
  var mb=dpEl.querySelector('[data-a="mdsrc"]');
  mb.style.display=(dp.mode==='md')?'':'none';
  mb.className='dpt'; mb.textContent='源码';
  var gal=dpEl.querySelector('.dpgal');
  if(dp.mode==='image'&&dp.files.length>1){
    gal.style.display='flex';
    dpEl.querySelector('.dpgal .gc').textContent=(dp.idx+1)+'/'+dp.files.length;
  } else gal.style.display='none';
  dpEl.querySelector('.dzpill').style.display=(dp.mode==='image')?'flex':'none';
  dpRenderFileList();
  dpBody.innerHTML='<div class="dpempty"><div class="spin"></div>加载中…</div>';
  pvRoute();
}
function dpNav(d){
  if(!dp||dp.files.length<2) return;
  /* 翻页交给 dpSetFile:目录列表是混合类型(图片+lnk+文档),跨类型时要按新文件
     重算整套 chrome(模式/胶囊/页签),否则落进「按图片加载 lnk」的黑屏(2026-12-02 实测)。 */
  dpSetFile(dp.idx+d);
}
function dpTouchStart(e){
  if(!dp) return;
  if(e.touches.length===2&&dp.mode==='image'){
    var dx=e.touches[0].clientX-e.touches[1].clientX, dy=e.touches[0].clientY-e.touches[1].clientY;
    pinch={d0:Math.sqrt(dx*dx+dy*dy)||1,z0:dp.zoom};
    e.preventDefault();
  } else if(e.touches.length===1){
    pinch={x0:e.touches[0].clientX,y0:e.touches[0].clientY,t:Date.now()};
  }
}
function dpTouchMove(e){
  if(!dp||!pinch||e.touches.length!==2||dp.mode!=='image') return;
  var dx=e.touches[0].clientX-e.touches[1].clientX, dy=e.touches[0].clientY-e.touches[1].clientY;
  var d=Math.sqrt(dx*dx+dy*dy)||1;
  dpSetZoom(Math.min(DZ.max,Math.max(DZ.min,pinch.z0*d/pinch.d0)),false);
  e.preventDefault();
}
function dpTouchEnd(e){
  if(!dp) return;
  if(pinch&&pinch.t&&e.changedTouches&&e.changedTouches.length===1
     &&dp.mode==='image'&&dp.zoom<=1.01){
    var dx=e.changedTouches[0].clientX-pinch.x0, dy=e.changedTouches[0].clientY-pinch.y0;
    if(Date.now()-pinch.t<600&&Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)*1.5) dpNav(dx<0?1:-1);
  }
  if(e.touches.length===0) pinch=null;
}
function dpSetZoom(next){
  if(!dp) return;
  next=Math.min(DZ.max,Math.max(DZ.min,next));
  if(!(next>0)) return;
  var sc=dpEl.querySelector('.dzsurface'), scroll=dpEl.querySelector('.dzscroll');
  if(sc&&scroll){
    var prev=dp.zoom||1, ratio=next/prev;
    var sl=scroll.scrollLeft, st=scroll.scrollTop;
    var cx=scroll.clientWidth/2, cy=scroll.clientHeight/2;
    sc.style.transform='scale('+next+')';
    scroll.scrollLeft=(sl+cx)*ratio-cx;
    scroll.scrollTop=(st+cy)*ratio-cy;
  } else if(sc) sc.style.transform='scale('+next+')';
  dp.zoom=next; dp.fit=false;
  var zv=dpEl.querySelector('.zv');
  if(zv) zv.textContent=Math.round(next*100)+'%';
}
function dpStep(z,d){
  var step=d===-1?Math.ceil(z/DZ.step-1e-9)-1:Math.floor(z/DZ.step+1e-9)+1;
  return Math.min(DZ.max,Math.max(DZ.min,step*DZ.step));
}
function dpFitZoom(){
  if(!dp||dp.mode!=='image') return;
  var img=dpBody.querySelector('.dzsurface img'), scroll=dpEl.querySelector('.dzscroll');
  var sc=dpEl.querySelector('.dzsurface');
  if(!img||!scroll||!sc||!img.naturalWidth){ dpSetZoom(1); return; }
  var z=Math.min(1,Math.max(1,scroll.clientWidth-24)/img.naturalWidth);
  sc.style.transform='scale('+z+')';
  dp.zoom=z; dp.fit=true;
  var zv=dpEl.querySelector('.zv');
  if(zv) zv.textContent=Math.round(z*100)+'%';
  scroll.scrollLeft=0; scroll.scrollTop=0;
}
function pvRoute(){
  if(!dp) return;
  var cat=dp.mode;
  if(cat==='image') pvImage();
  else if(cat==='pdf') pvPdf();
  else if(cat==='office') pvOffice();
  else if(cat==='xlsx'||cat==='csv') pvTable();
  else if(cat==='docx') pvDocx();
  else if(cat==='html') pvHtml();
  else if(cat==='md') pvMd();
  else if(cat==='text'){ dp.page=0; dp.lines=[]; dp.eof=false; loadTextPage(1); }
  else pvUnsupported('');
}
function pvUnsupported(msg){
  if(!dp) return;
  dpBody.innerHTML='<div class="dpempty"><div class="dpico">'+esc((extOf(dp.it.name)||'?').toUpperCase().slice(0,4))+'</div>'
   +'<p>'+(esc(msg)||'此文件类型暂不支持在线预览')+'</p>'
   +'<button class="pab" data-a="dl" type="button">下载到手机</button></div>';
  dpEl.querySelector('.dzpill').style.display='none';
}
function pvImage(){
  var url=GBASE+'browserctl-gate/file?path='+encodeURIComponent(dp.it.path);
  dpBody.innerHTML='<div class="dzscroll"><div class="dzsurface"><img alt=""></div></div>';
  var img=dpBody.querySelector('img');
  img.onload=function(){ dpFitZoom(); };
  img.onerror=function(){ pvUnsupported('图片加载失败'); };
  img.src=url;
}
function pvPdf(){
  dpBody.innerHTML='<iframe class="dppdf" title="PDF" src="'+GBASE
   +'browserctl-gate/files/pdfview?path='+encodeURIComponent(dp.it.path)+'"></iframe>';
}
function pvOffice(){
  dpBody.innerHTML='<iframe class="dppdf" title="Office" src="'+GBASE
   +'browserctl-gate/files/pdfview?path='+encodeURIComponent(dp.it.path)+'"></iframe>';
}
function pvTable(){
  fetchJson(GBASE+'browserctl-gate/files/doc?path='+encodeURIComponent(dp.it.path))
  .then(function(j){
    if(!dp) return;
    if(!j.ok) throw new Error(j.error||'解析失败');
    if(dp.mode==='csv') renderTables([{name:'',rows:j.rows||[],truncated:j.truncated}],false);
    else { dp.sheets=j.sheets||[]; dp.sheet=0; renderTables(dp.sheets,true); }
  })
  .catch(function(e){ if(dp) pvUnsupported(e&&e.message||e); });
}
function colName(i){ var s=''; i++; while(i>0){ var m0=(i-1)%26; s=String.fromCharCode(65+m0)+s; i=(i-m0-1)/26; } return s; }
function renderTables(sheets,isX){
  if(!dp) return;
  var cur=sheets[dp.sheet]||sheets[0]||{rows:[]};
  var rows=cur.rows||[], cols=0;
  rows.forEach(function(r){ if(r.length>cols) cols=r.length; });
  var h='';
  if(isX&&sheets.length>1){
    h+='<div class="dpsheets">';
    sheets.forEach(function(s,i){
      h+='<button data-sh="'+i+'" type="button"'+(i===dp.sheet?' class="on"':'')+'>'+esc(s.name)+'</button>';
    });
    h+='</div>';
  }
  h+='<div class="dptblwrap"><table class="dptbl"><thead><tr>';
  for(var c=0;c<cols;c++) h+='<th>'+(isX?esc(colName(c)):String(c+1))+'</th>';
  h+='</tr></thead><tbody>';
  rows.forEach(function(r){
    h+='<tr>';
    for(var c2=0;c2<cols;c2++) h+='<td>'+(r[c2]!=null?esc(String(r[c2])):'')+'</td>';
    h+='</tr>';
  });
  h+='</tbody></table></div>';
  if(cur.truncated) h+='<div class="dpnote">表格过大，仅显示前 '+rows.length+' 行 × '+cols+' 列</div>';
  else if(!rows.length) h='<div class="dpempty">空表格</div>';
  dpBody.innerHTML=h;
  dpBody.querySelectorAll('.dpsheets button').forEach(function(b){
    b.addEventListener('click',function(){
      dp.sheet=parseInt(b.getAttribute('data-sh'),10)||0;
      renderTables(sheets,isX);
    });
  });
}
function pvDocx(){
  fetchJson(GBASE+'browserctl-gate/files/doc?path='+encodeURIComponent(dp.it.path))
  .then(function(j){
    if(!dp) return;
    if(!j.ok) throw new Error(j.error||'解析失败');
    var h='<div class="dpdoc">';
    (j.paragraphs||[]).forEach(function(p0){
      h+=p0?'<p>'+esc(p0)+'</p>':'<p class="gap"></p>';
    });
    h+='</div>'+(j.truncated?'<div class="dpnote">文档过长，仅显示前部分内容</div>':'');
    dpBody.innerHTML=h||'<div class="dpempty">空文档</div>';
  })
  .catch(function(e){ if(dp) pvUnsupported(e&&e.message||e); });
}
function loadTextPage(n){
  if(!dp||dp.busy) return;
  dp.busy=true;
  if(n===1) dpBody.innerHTML='<div class="dpempty"><div class="spin"></div>加载中…</div>';
  fetchJson(GBASE+'browserctl-gate/files/text?path='+encodeURIComponent(dp.it.path)+'&page='+n)
  .then(function(j){
    if(!dp) return;
    if(!j.ok) throw new Error(j.error||'读取失败');
    if(j.binary){ dp.mode=null; pvUnsupported('二进制文件不支持文本预览'); return; }
    dp.page=n; dp.eof=j.eof; dp.size=j.size; dp.mtime=j.mtime;
    dp.lines=(n===1)?(j.lines||[]):dp.lines.concat(j.lines||[]);
    renderText();
  })
  .catch(function(e){ if(dp) dpBody.innerHTML='<div class="dpempty">'+esc(e&&e.message||e)+'</div>'; })
  .then(function(){ if(dp) dp.busy=false; });
}
function renderText(){
  var ol='';
  for(var i=0;i<dp.lines.length;i++){
    ol+='<li>'+(dp.lines[i]?esc(dp.lines[i]):'&nbsp;')+'</li>';
  }
  var h='<div class="dptext'+(dp.wrap?' wrap':'')+'"><ol>'+ol+'</ol></div>';
  if(!dp.eof) h+='<button class="dpmore" data-a="more" type="button">加载更多（第 '+(dp.lines.length+1)+' 行起）</button>';
  else h+='<div class="dpnote">共 '+dp.lines.length+' 行 · '+esc(fmtBytes(dp.size))+(dp.mtime?(' · '+esc(fmtMtime(dp.mtime))):'')+'</div>';
  dpBody.innerHTML=h;
  var more=dpBody.querySelector('[data-a="more"]');
  if(more) more.addEventListener('click',function(){ loadTextPage(dp.page+1); });
  dpBody.scrollTop=0;
}
function pvHtml(){
  fetchJson(GBASE+'browserctl-gate/files/text?path='+encodeURIComponent(dp.it.path)+'&page=1')
  .then(function(j){
    if(!dp) return;
    if(!j.ok||j.binary) throw new Error(j.error||'读取失败');
    var fr=document.createElement('iframe');
    fr.className='dppdf';
    fr.setAttribute('sandbox','allow-scripts');
    fr.srcdoc=j.lines.join('\n');
    dpBody.innerHTML='';
    dpBody.appendChild(fr);
    if(!j.eof){
      var note=document.createElement('div');
      note.className='dpnote';
      note.textContent='文件较大，仅预览前 1000 行';
      dpBody.appendChild(note);
    }
  })
  .catch(function(e){ if(dp) pvUnsupported(e&&e.message||e); });
}
function pvMd(){
  if(dp.mdText!=null){ if(dp.mdSrc) renderMdSource(); else renderMdHtml(); return; }
  dpBody.innerHTML='<div class="dpempty"><div class="spin"></div>加载中…</div>';
  fetchJson(GBASE+'browserctl-gate/files/text?path='+encodeURIComponent(dp.it.path)+'&page=1')
  .then(function(j){
    if(!dp) return;
    if(!j.ok) throw new Error(j.error||'读取失败');
    if(j.binary) throw new Error('二进制文件不支持预览');
    dp.mdText=j.lines.join('\n'); dp.mdEof=j.eof;
    if(dp.mdSrc) renderMdSource(); else renderMdHtml();
  })
  .catch(function(e){ if(dp) pvUnsupported(e&&e.message||e); });
}
function renderMdSource(){
  var parts=dp.mdText.split('\n'), ol='';
  for(var i=0;i<parts.length;i++) ol+='<li>'+(parts[i]?esc(parts[i]):'&nbsp;')+'</li>';
  dpBody.innerHTML='<div class="dptext wrap"><ol>'+ol+'</ol></div>'
   +(dp.mdEof?'':'<div class="dpnote">文件较大，仅显示前 1000 行</div>');
  dpBody.scrollTop=0;
}
function renderMdHtml(){
  dpBody.innerHTML='<div class="dpmd">'+mdToHtml(dp.mdText)+'</div>'
   +(dp.mdEof?'':'<div class="dpnote">文件较大，仅渲染前 1000 行</div>');
  dpBody.scrollTop=0;
}
function mdToHtml(src){
  var lines=String(src).split('\n'), out=[], inCode=false, codeBuf=[], listMode='';
  function inline(s){
    s=esc(s);
    s=s.replace(/`([^`]+)`/g,'<code>$1</code>');
    s=s.replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>');
    s=s.replace(/(^|[^*])\*([^*\n]+)\*/g,'$1<i>$2</i>');
    s=s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>');
    return s;
  }
  function flushList(){ if(listMode){ out.push(listMode==='ul'?'</ul>':'</ol>'); listMode=''; } }
  for(var i=0;i<lines.length;i++){
    var L=lines[i];
    if(/^```/.test(L)){
      if(inCode){ out.push('<pre class="dpcode"><code>'+esc(codeBuf.join('\n'))+'</code></pre>'); codeBuf=[]; inCode=false; }
      else { flushList(); inCode=true; }
      continue;
    }
    if(inCode){ codeBuf.push(L); continue; }
    var h=L.match(/^(#{1,6})\s+(.*)$/);
    if(h){ flushList(); out.push('<h'+h[1].length+'>'+inline(h[2])+'</h'+h[1].length+'>'); continue; }
    if(/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(L)){ flushList(); out.push('<hr>'); continue; }
    var q=L.match(/^\s*>\s?(.*)$/);
    if(q){ flushList(); out.push('<blockquote>'+inline(q[1])+'</blockquote>'); continue; }
    var ul=L.match(/^\s*[-*+]\s+(.*)$/);
    var ol=L.match(/^\s*\d+[.)]\s+(.*)$/);
    if(ul){ if(listMode!=='ul'){ flushList(); out.push('<ul>'); listMode='ul'; } out.push('<li>'+inline(ul[1])+'</li>'); continue; }
    if(ol){ if(listMode!=='ol'){ flushList(); out.push('<ol>'); listMode='ol'; } out.push('<li>'+inline(ol[1])+'</li>'); continue; }
    if(!L.trim()){ flushList(); continue; }
    flushList(); out.push('<p>'+inline(L)+'</p>');
  }
  if(inCode&&codeBuf.length) out.push('<pre class="dpcode"><code>'+esc(codeBuf.join('\n'))+'</code></pre>');
  flushList();
  return out.join('');
}
/* ============ 重新加载页面 ============ */
function hardReload(){
  setBtnState('刷新中…','on');
  var go=function(){ setTimeout(function(){ try{ location.reload(); }catch(e){} },60); };
  var prep;
  try{
    prep=(window.caches&&caches.keys)
      ?caches.keys().then(function(ks){ return Promise.all(ks.map(function(k){ return caches.delete(k); })); }).catch(function(){})
      :Promise.resolve();
  }catch(e){ prep=Promise.resolve(); }
  prep.then(function(){
    try{ return fetch(location.href,{cache:'reload',credentials:'same-origin'}); }catch(e){}
  }).catch(function(){}).then(go,go);
}
window.__dshSysToggle=function(){ if(opened) closeP(); else openP(); };
/* 2026-11-30:App 原生状态面板(SysPanelSheet)的「用量/取文件」页签经此直开对应页签
   (只展开不 toggle;App 原生面板自己兜了「状态」页签,网页面板专职这两个重页签)。 */
window.__dshSysOpen=function(t){
  ensure();
  if(!opened){ opened=true; mask.classList.add('open'); }
  setTab((t==='u'||t==='f')?t:'sys');
};
}catch(e){}
})();"""
_SYS_PANEL_TAG = b'<script>' + _SYS_PANEL_JS.encode('utf-8') + b'</script>'

# 面板根 HTML 加载动效:在 DSH Web 完全渲染前显示一个深色全屏 spinner,
# 告诉用户"正在连接,首次加载稍慢",避免看到空白页以为卡住。
# JS 自动消除:window load(资源加载完成) + #root 出现内容(SPA 渲染完成) + 20s 兜底。
# App(UA 含 DshRemote/)不注入——App 有自己的原生 loadingPanel。
_LOADING_SPLASH_HTML = """<div id="dsh-loading-splash" style="position:fixed;inset:0;z-index:99999;background:#121316;display:flex;flex-direction:column;align-items:center;justify-content:center;transition:opacity .4s;color:#fff">
<div style="width:36px;height:36px;border:3px solid rgba(255,255,255,.12);border-top-color:#4a9eff;border-radius:50%;animation:dshLdSpin .7s linear infinite"></div>
<div style="margin-top:18px;font-size:15px;font-weight:500;letter-spacing:.01em">正在连接你的电脑\u2026</div>
<div style="margin-top:8px;font-size:12px;color:rgba(255,255,255,.4)">首次加载稍慢，请稍候</div>
<style>@keyframes dshLdSpin{to{transform:rotate(360deg)}}.dshLdFade{opacity:0!important;pointer-events:none}</style>
</div>
<script>
(function(){var s=document.getElementById('dsh-loading-splash');if(!s)return;
function h(){s.classList.add('dshLdFade');setTimeout(function(){try{s.remove()}catch(e){}},500)}
window.addEventListener('load',h);
var r=document.getElementById('root');if(r){var o=new MutationObserver(function(){if(r.children.length>0||(r.textContent||'').trim().length>0){h();o.disconnect()}});o.observe(r,{childList:true,subtree:true,characterData:true})}
setTimeout(h,20000)})()
</script>"""
_LOADING_SPLASH_TAG = _LOADING_SPLASH_HTML.encode('utf-8')

# ---- 文件卡片「下载」按钮：注入面板 HTML 的装饰脚本 ----
# 背景：DSH 网页端文件卡片(交付文件/聊天附件)在浏览器里没有任何下载通道 ——
# 卡片上的按钮是 POST /api/present.open「在电脑上打开」，聊天附件只有图片能拿字节。
# 远控场景(手机/平板)需要一个「下载」按钮把文件存到手机上，靠两个部件配合：
# ① 本脚本：在触屏设备上扫描卡片上带文件名的 aria-label/title(如「在侧边栏打开
#    xxx.apk」)，在动作按钮旁插一个指向 browserctl-gate/file?name= 的「下载」链接；
# ② 闸机新端点 _gate_file_download：按文件名在本机白名单目录里找最新同名文件，
#   带 bc-gate 会话鉴权后流式返回(Content-Disposition: attachment)。
# App(WebView)侧配 1.0.45 起的 setDownloadListener，点链接即走系统下载管理器。
# 只对触屏设备生效(any-pointer: coarse / maxTouchPoints)，电脑浏览器零改动；
# 注入进 App(UA 含 DshRemote/) 与浏览器两种会话 —— 与工具条不同，App 也需要它。
_FILE_DL_JS = r"""(function(){
try{
if (window.__dshFileDl) return;
window.__dshFileDl = 1;
if (!(matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0)) return;
/* BASE 必须按当前页面目录解析(2026-11-09 502 实锤):绝对根 /browserctl-gate/ 只在
   官方 /p/<port>/ 形态配套的 nginx 根 location(写死 17901)下有效;uid 形态
   (/dsh-remote/p/u<uid>/)点它会打到 17901 —— 该端口在多用户迁移后已无 frpc 注册,
   ss 实测无人监听 → nginx 502。改成页面相对路径后:
   官方 /p/17901/ → nginx $p_path 剥前缀 → 闸机 ✓;
   uid /dsh-remote/p/u<uid>/ → 服务器 resolveUidPort 剥 /p/u<uid>/ → 各自闸机 ✓。 */
var BASE = location.origin + location.pathname.replace(/[^/]*$/, '') + 'browserctl-gate/file?name=';
var STYLE = 'display:inline-flex;align-items:center;align-self:center;padding:3px 10px;margin:0 2px 0 6px;'
  + 'font-size:11px;line-height:1.5;border-radius:8px;border:1px solid rgba(140,140,150,.5);'
  + 'color:inherit;opacity:.9;text-decoration:none;flex:0 0 auto;white-space:nowrap;'
  + '-webkit-tap-highlight-color:transparent;position:static;z-index:auto;';
/* 只认交付文件卡片的宿主:DSH 侧 aria-label 是「在侧边栏预览 <路径>」/「在侧边栏打开 <路径>」。
   绝不能按"任意 aria-label 里有文件名"来匹配——diff 头「查看 xxx.md 的改动」、图片查看器
   「xxx.jpg，点击查看原图」都会误中,把下载按钮挂满聊天流(2026-11-08 真机教训)。
   位置也必须挂在动作行([data-slot=deliverables.file.actions])里,而不是插进
   卡片预览按钮和图标之间——卡片是 position:relative+overflow:hidden,插中间会把
   Pill 挤到卡片内容下面并被裁掉一半(用户原话:「层级在整个卡片的下面」)。 */
var HOST_RE = /^在侧边栏(预览|打开)\s*(.+)$/;
function baseName(p){
  var seg = String(p || '').split(/[\\/]/);
  return (seg[seg.length - 1] || '').trim();
}
/* path= 提示(2026-11-09 v21_present.mp4 实锤):交付文件可能放在工作区之外
   (桌面 video/promo/out 等),闸机按文件名在白名单根里找不到 → 手机 404。
   卡片 aria-label 里本来就是完整路径,原样带给闸机;闸机校验安全名单
   (AppData/家目录点目录/系统目录拒绝)后按路径直取,不再依赖「同名取最新」。
   老闸机不认 path 参数会忽略它,行为退回纯文件名解析。 */
function pill(name, full){
  var a = document.createElement('a');
  a.setAttribute('data-dsh-dl', '1');
  a.href = BASE + encodeURIComponent(name) + '&path=' + encodeURIComponent(full || name);
  a.textContent = '下载';
  a.title = '下载 ' + name;
  a.setAttribute('style', STYLE);
  return a;
}
function decorate(card){
  var done = card.getAttribute('data-dsh-dl-card');
  var existing = card.querySelector('[data-dsh-dl]');
  if (done && existing) return;
  if (existing && existing.parentNode) { try { existing.parentNode.removeChild(existing); } catch (e) {} }
  var name = '';
  var full = '';
  var els = card.querySelectorAll('[aria-label],[title]');
  for (var i = 0; i < els.length; i++){
    var s = els[i].getAttribute('aria-label') || els[i].getAttribute('title') || '';
    var m = HOST_RE.exec(s);
    if (m) { full = m[2]; name = baseName(m[2]); break; }
  }
  if (!name || name.length < 4) return;
  var slot = card.querySelector('[data-slot="deliverables.file.actions"]');
  (slot || card).appendChild(pill(name, full));
  card.setAttribute('data-dsh-dl-card', '1');
}
function scan(){
  var cards = document.querySelectorAll('[data-presented-file]');
  for (var i = 0; i < cards.length; i++){ try { decorate(cards[i]); } catch (e) {} }
  var hosts = document.querySelectorAll('[aria-label],[title]');
  for (var j = 0; j < hosts.length; j++){
    var el = hosts[j];
    if (el.closest('[data-presented-file]')) continue;
    if (el.getAttribute('data-dsh-dl-host')) continue;
    var s = el.getAttribute('aria-label') || el.getAttribute('title') || '';
    var m = HOST_RE.exec(s);
    if (!m) continue;
    el.setAttribute('data-dsh-dl-host', '1');
    var name = baseName(m[2]);
    if (!name || name.length < 4) continue;
    var box = el.parentElement;
    if (!box || box.querySelector('[data-dsh-dl]')) continue;
    try { box.appendChild(pill(name, m[2])); } catch (e) {}
  }
}
var pending = null;
function queue(){
  if (pending) return;
  pending = setTimeout(function(){ pending = null; try { scan(); } catch (e) {} }, 300);
}
function start(){
  try {
    new MutationObserver(queue).observe(document.documentElement, {childList:true, subtree:true});
  } catch (e) {}
  queue(); setTimeout(queue, 900); setTimeout(queue, 2500);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
}catch(e){}
})();"""
_FILE_DL_TAG = b'<script>' + _FILE_DL_JS.encode('utf-8') + b'</script>'

# ---- 远程 URL 通用适配（2026-12-17）----
# 唯一源是 shared/remote-url-adapter.js，由 docs/tools/embed_remote_url_adapter.py 同步。
# 在第三方 client 插件执行前，把根相对 URL 接到当前 /p/<id>/ 面板前缀；
# 显式点击的 127.0.0.1/localhost 导航统一落到闸机的隔离本机预览端点。
_REMOTE_URL_ADAPTER_JS = r"""
(function () {
  if (window.__bcRemoteUrlV1) return;
  window.__bcRemoteUrlV1 = 1;

  var ATTRS = { src: 1, href: 1, poster: 1, data: 1, action: 1, formaction: 1 };
  function text(value) {
    if (typeof value === "string") return value;
    if (value instanceof URL) return value.href;
    return value && value.url ? String(value.url) : String(value || "");
  }
  function panelBase() {
    var match = String(location.pathname).match(/^((?:\/[^/]+)?\/p\/[^/]+\/)/);
    return match ? match[1] : "/";
  }
  function localBase() {
    var match = String(location.pathname).match(/^((?:\/[^/]+)?\/p\/[^/]+\/browserctl-gate\/local\/[0-9]{1,5}\/)/);
    return match ? match[1] : "";
  }
  function loopback(hostname) {
    var h = String(hostname || "").toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
  }
  function rootRelative(raw) {
    return raw.charAt(0) === "/" && raw.charAt(1) !== "/";
  }
  function absoluteRemote(raw) {
    return /^(?:https?|wss?):\/\//i.test(raw);
  }
  function validPanelBase(value) {
    return /^\/(?:[^/]+\/)?p\/[^/]+\/$/.test(value) ? value : "";
  }
  function localUrl(url, port, base) {
    var target = new URL(location.origin);
    target.pathname = base + "browserctl-gate/local/" + port + url.pathname;
    target.search = url.search;
    target.hash = url.hash;
    target.searchParams.set("__bc_panel", base);
    return target.href;
  }
  function userGesture() {
    try { return !!(navigator.userActivation && navigator.userActivation.isActive); } catch (e) { return false; }
  }
  function rewrite(value, navigation) {
    var raw = text(value);
    if (!raw || /^(?:data|blob|javascript|mailto|tel):/i.test(raw)) return value;
    var url;
    try { url = new URL(raw, location.href); } catch (e) { return value; }
    var base = validPanelBase(panelBase());
    if (!base) return value;

    if (loopback(url.hostname)) {
      // 只把显式导航送到闸机检查授权；fetch/XHR/img/WS 不获得回环代理能力。
      if (!navigation || url.protocol !== "http:") return value;
      var port = url.port || "80";
      if (!/^[0-9]{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) return value;
      return localUrl(url, String(Number(port)), base);
    }
    var sameOrigin = url.origin === location.origin
      || ((url.protocol === "ws:" || url.protocol === "wss:") && url.host === location.host);
    if (!sameOrigin || (!rootRelative(raw) && !absoluteRemote(raw))) return value;
    if (url.pathname.indexOf("/dsh-remote/") === 0 && url.pathname.indexOf(base) !== 0) return value;

    var currentLocal = localBase();
    var targetBase = currentLocal || base;
    if (url.pathname.indexOf(targetBase) === 0) {
      if (currentLocal && !url.searchParams.has("__bc_panel")) {
        url.searchParams.set("__bc_panel", base);
        return rootRelative(raw) ? url.pathname + url.search + url.hash : url.href;
      }
      return value;
    }
    url.pathname = targetBase.slice(0, -1) + url.pathname;
    if (currentLocal) url.searchParams.set("__bc_panel", base);
    return rootRelative(raw) ? url.pathname + url.search + url.hash : url.href;
  }
  function rewriteRequest(input) {
    if (input instanceof Request) {
      var changed = rewrite(input.url, false);
      return changed === input.url ? input : new Request(changed, input);
    }
    return rewrite(input, false);
  }
  function wrapConstructor(name, webSocket) {
    var Native = window[name];
    if (typeof Native !== "function") return;
    var Wrapped = function (url) {
      var changed = rewrite(url, false);
      if (webSocket && changed !== url) {
        changed = String(changed).replace(/^http:/, "ws:").replace(/^https:/, "wss:");
      }
      var args = Array.prototype.slice.call(arguments);
      args[0] = changed;
      return new (Function.prototype.bind.apply(Native, [null].concat(args)))();
    };
    Wrapped.prototype = Native.prototype;
    Object.getOwnPropertyNames(Native).forEach(function (key) {
      if (key === "prototype" || key === "length" || key === "name") return;
      try { Object.defineProperty(Wrapped, key, Object.getOwnPropertyDescriptor(Native, key)); } catch (e) {}
    });
    window[name] = Wrapped;
  }

  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (input) {
      var args = Array.prototype.slice.call(arguments);
      args[0] = rewriteRequest(args[0]);
      return nativeFetch.apply(this, args);
    };
  }
  var xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    arguments[1] = rewrite(url, false);
    return xhrOpen.apply(this, arguments);
  };
  if (navigator.sendBeacon) {
    var beacon = navigator.sendBeacon;
    navigator.sendBeacon = function (url) {
      arguments[0] = rewrite(url, false);
      return beacon.apply(this, arguments);
    };
  }
  wrapConstructor("WebSocket", true);
  wrapConstructor("EventSource", false);
  wrapConstructor("Worker", false);
  wrapConstructor("SharedWorker", false);

  var setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    var key = String(name).toLowerCase();
    if (ATTRS[key]) {
      arguments[1] = rewrite(value, false);
    }
    return setAttribute.apply(this, arguments);
  };
  var setAttributeNS = Element.prototype.setAttributeNS;
  Element.prototype.setAttributeNS = function (space, name, value) {
    var key = String(name).toLowerCase();
    if (ATTRS[key]) {
      arguments[2] = rewrite(value, false);
    }
    return setAttributeNS.apply(this, arguments);
  };
  var properties = [
    [window.HTMLScriptElement, "src"], [window.HTMLImageElement, "src"],
    [window.HTMLAnchorElement, "href"], [window.HTMLLinkElement, "href"],
    [window.HTMLFormElement, "action"], [window.HTMLIFrameElement, "src"],
    [window.HTMLSourceElement, "src"], [window.HTMLVideoElement, "poster"],
    [window.HTMLInputElement, "src"], [window.HTMLObjectElement, "data"]
  ];
  properties.forEach(function (entry) {
    var Ctor = entry[0], key = entry[1];
    if (!Ctor) return;
    var desc = Object.getOwnPropertyDescriptor(Ctor.prototype, key);
    if (!desc || !desc.get || !desc.set || desc.configurable === false) return;
    Object.defineProperty(Ctor.prototype, key, {
      configurable: true,
      enumerable: desc.enumerable,
      get: function () { return desc.get.call(this); },
      set: function (value) {
        desc.set.call(this, rewrite(value, false));
      }
    });
  });

  function closestAnchor(node) {
    while (node && node !== document) {
      if (node instanceof HTMLAnchorElement) return node;
      node = node.parentNode;
    }
    return null;
  }
  document.addEventListener("click", function (event) {
    if (!event.isTrusted) return;
    var anchor = closestAnchor(event.target);
    if (!anchor) return;
    var before = anchor.getAttribute("href");
    var after = rewrite(before, true);
    if (after !== before && typeof window.__bcOpenLocalPreview === "function") {
      if (window.__bcOpenLocalPreview(after)) {
        // 右侧 Browser tab 承载预览，聊天主文档与远端会话状态完全不导航。
        event.preventDefault();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        else event.stopPropagation();
        return;
      }
    }
    if (after !== before) anchor.setAttribute("href", after);
  }, true);
  var open = window.open;
  if (open) {
    window.open = function (url) {
      var mapped = rewrite(url, userGesture());
      if (mapped !== url && userGesture() && typeof window.__bcOpenLocalPreview === "function"
          && window.__bcOpenLocalPreview(mapped)) return null;
      arguments[0] = mapped;
      return open.apply(this, arguments);
    };
  }
  ["pushState", "replaceState"].forEach(function (key) {
    var original = history[key];
    history[key] = function (state, title, url) {
      if (arguments.length >= 3) arguments[2] = rewrite(url, false);
      return original.apply(this, arguments);
    };
  });

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    var selector = "[src],[href],[poster],[data],[action]";
    var nodes = [];
    if (root.matches && root.matches(selector)) nodes.push(root);
    Array.prototype.push.apply(nodes, root.querySelectorAll(selector));
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      for (var j = 0; j < node.attributes.length; j++) {
        var attr = node.attributes[j];
        var key = attr.name.toLowerCase();
        if (!ATTRS[key]) continue;
        var changed = rewrite(attr.value, false);
        if (changed !== attr.value) node.setAttribute(key, changed);
      }
    }
  }
  try {
    new MutationObserver(function (records) {
      records.forEach(function (record) {
        Array.prototype.forEach.call(record.addedNodes || [], function (node) {
          if (node.nodeType === 1) scan(node);
        });
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  if (localBase()) {
    // 本机预览只在当前端口命名空间运行，不能注册 SW 接管整个面板作用域。
    try {
      if (navigator.serviceWorker) {
        navigator.serviceWorker.register = function () {
          return Promise.reject(new Error("Service Worker is disabled in local preview"));
        };
        navigator.serviceWorker.getRegistrations().then(function (items) {
          items.forEach(function (item) { item.unregister(); });
        }).catch(function () {});
      }
    } catch (e) {}
  }
  try {
    var upload = window.__DSH_FILE_UPLOAD__;
    if (upload && typeof upload.fetch === "function") {
      var nativeUpload = upload.fetch;
      upload.fetch = function (input) {
        arguments[0] = rewriteRequest(arguments[0]);
        return nativeUpload.apply(this, arguments);
      };
    }
  } catch (e) {}
  window.__bcRemoteUrl = { rewrite: rewrite, panelBase: panelBase, localBase: localBase };
})();
"""
_REMOTE_URL_ADAPTER_TAG = b'<script>' + _REMOTE_URL_ADAPTER_JS.encode('utf-8') + b'</script>'

# ---- WebSocket 票据保鲜（2026-12-03）----
# 现象：手机 App 后台超过 3 分钟回来，面板一直「重新连接中」，只有整页重载能好。
# 根因：bc-ws 票据只有 180s，而 Chromium 不处理 WebSocket 握手响应里的
# Set-Cookie（101/403 都一样，实测）；DSH 页面内的重连只开 WS 不发 HTTP，于是
# 每次握手都被闸机 403（65 字节「缺少有效设备票据」），永远拿不到新票。
# 修法：检测到 DSH 连接指示器（button[data-phase]）存在时，用普通 fetch 调
# /browserctl-gate/ws-ticket 换票；换到后 DSH 自己的下一次退避重试即可连上。
# 只在「断/重连中」每 15s 换一次，正常已连接时零请求。
_WS_TICKET_KEEPER_JS = r"""
(function(){
  try{
    var last = 0, busy = false;
    function rootPath(){
      var s = location.pathname.split('/');
      for (var i = 0; i < s.length - 1; i++){
        if (s[i] === 'p' && s[i + 1]) return s.slice(0, i + 2).join('/') + '/';
      }
      return '/';
    }
    function stuck(){
      try { return !!document.querySelector('button[data-phase]'); } catch (e) { return false; }
    }
    function refresh(){
      var now = Date.now();
      if (busy || now - last < 15000) return;
      busy = true; last = now;
      var done = false;
      function fin(){ if (done) return; done = true; busy = false; }
      try {
        fetch(rootPath() + 'browserctl-gate/ws-ticket',
              {cache: 'no-store', credentials: 'same-origin'})
          .then(fin, fin);
      } catch (e) { fin(); }
      setTimeout(fin, 4000);
    }
    window.__bcRefreshWsTicket = refresh;
    function tick(){ if (stuck()) refresh(); }
    setInterval(tick, 3000);
    document.addEventListener('visibilitychange', function(){ if (!document.hidden) tick(); });
    window.addEventListener('online', tick);
    window.addEventListener('pageshow', tick);
  }catch(e){}
})();
"""
_WS_TICKET_KEEPER_TAG = b'<script>' + _WS_TICKET_KEEPER_JS.encode('utf-8') + b'</script>'

# ---- 首开下载提示（2026-12-15,工单 T-20261215-0b7be1）----
# 现象：新设备冷启动要在隧道上拉 ~4MB 插件组合包（弱网 25-30KB/s 时单包 66s）。
# DSH 外壳先渲染出 connecting 态，之后的大包下载对用户完全不可见——工单用户在
# 组合包传完的同一秒重新扫码，白白双倍等待（66s 全白等 + 重头再来）。
# 本注入位于 <head> 最前（兼容层/版本 meta 之后、DSH 自己的脚本之前），起 1s
# 轮询：对文档里已出现的 /plugins/、/assets/ 的 script[src] 逐个判完成
# （performance resource entry 或 load/error 事件，两种加载方式都覆盖），存在
# 未完成项且已等待 >8s 就在底部挂提示条（含已等待秒数），全部完成即隐藏。
# 只认 script[src] 的 URL 前缀、不猜 DSH UI 结构（host 改版不敏感）；
# pointer-events:none 不挡操作；无未完成项时零请求纯静默。
_BOOT_DL_HINT_JS = r"""
(function(){
  try{
    if (window.__bcDlHint) return;
    window.__bcDlHint = 1;
    if (!(window.performance && performance.getEntriesByName)) return;
    var t0 = Date.now(), shown = false, el = null, gone = false;
    function ensure(){
      if (el || gone) return;
      try{
        var host = document.body || document.documentElement;
        if (!host) return;
        el = document.createElement('div');
        el.style.cssText = 'position:fixed;left:12px;right:12px;bottom:26px;'
          + 'z-index:2147483000;background:rgba(16,16,19,.93);color:#ECECEF;'
          + 'border:1px solid #3a3a44;border-radius:10px;padding:9px 12px;'
          + 'font:13px/1.5 system-ui,sans-serif;text-align:center;'
          + 'pointer-events:none;display:none';
        host.appendChild(el);
      }catch(e){ gone = true; }
    }
    function entryDone(src){
      try{
        var es = performance.getEntriesByName(src);
        for (var i = 0; i < es.length; i++){ if (es[i].responseEnd > 0) return true; }
      }catch(e){}
      return false;
    }
    setInterval(function(){
      if (gone) return;
      var pend = 0;
      try{
        var ss = document.querySelectorAll('script[src]');
        for (var i = 0; i < ss.length; i++){
          var s = ss[i], u = s.getAttribute('src') || '';
          if (u.indexOf('/plugins/') < 0 && u.indexOf('/assets/') < 0) continue;
          if (s.__bcDone) continue;
          var abs = u;
          try { abs = new URL(u, location.href).href; } catch(e2){}
          if (entryDone(abs)){ s.__bcDone = 1; continue; }
          if (!s.__bcHook){
            s.__bcHook = 1;
            var mark = function(){ try{ this.__bcDone = 1; }catch(e3){} };
            s.addEventListener('load', mark);
            s.addEventListener('error', mark);
          }
          pend++;
        }
      }catch(e){}
      if (!pend){
        if (shown && el){ el.style.display = 'none'; }
        if (el && el.parentNode && Date.now() - t0 > 60000){
          el.parentNode.removeChild(el); gone = true;
        }
        return;
      }
      if (Date.now() - t0 < 8000) return;
      ensure();
      if (el){
        el.textContent = '首次启动正在下载面板组件（还剩 ' + pend
          + ' 个），已等待 ' + Math.round((Date.now() - t0) / 1000)
          + ' 秒——请勿退出或重新扫码，重扫会从头下载';
        el.style.display = 'block';
        shown = true;
      }
    }, 1000);
  }catch(e){}
})();
"""
_BOOT_DL_HINT_TAG = b'<script>' + _BOOT_DL_HINT_JS.encode('utf-8') + b'</script>'

# 会话有效期(C2):默认 30 天;运行时以 _gate_max_age() 为准(插件面板可配 1-365 天)。
# 保留常量作为兜底默认值,勿在请求路径里直接引用。
GATE_MAX_AGE = COOKIE_LIFETIME_DAYS * 86400


def _session_days():
    """bc-gate 会话有效期(天):state.settings.session_days,C2 可配(1-365,默认 30)。"""
    try:
        v = int((read_state().get("settings") or {}).get("session_days")
                or COOKIE_LIFETIME_DAYS)
    except Exception:
        v = COOKIE_LIFETIME_DAYS
    return max(1, min(365, v))


def _gate_max_age():
    """bc-gate 会话 cookie 有效期(秒):跟随 session_days(C2)。"""
    return _session_days() * 86400
TOTP_STEP = 30
REPLAY_WINDOW = 90          # 同码 90 秒内只认一次(防重放)
FAIL_LIMIT = 5              # 连错 N 次
LOCK_SECONDS = 15 * 60      # 冻结 15 分钟

# 闸机压缩(闸机在最靠近 DSH 的位置压,frpc 隧道只跑压缩后的字节,家里上行带宽立省)
GZIP_MIN_BYTES = 1024        # <1KB 不压(压了也省不了多少,还搭一个头)
GZIP_LEVEL = 6
COMPRESSIBLE_TYPES = ("text/", "application/json", "application/javascript",
                      "application/xml", "image/svg+xml", "application/manifest+json")

# SSE 空闲保活:静默 25s 注入一帧 ': keepalive' 注释行(SSE 规范要求客户端忽略,
# 零侵入),防 frps/中间链路把空闲流当死连接掐断。三条护栏缺一不可:
# 仅 event-stream、无 content-length(流式即无)、上游未压缩(往 gzip 流插明文会损坏字节流)。
SSE_KEEPALIVE_SECONDS = 25

# 一次性配对 grant(仿 remote-bridge one-time landing grant):
# 256 位熵、60s TTL、消费语义"先删后验"(重放无结果)、存活上限 FIFO 淘汰。
# 创建端点只允许本机 loopback 且不带隧道转发头(X-Real-IP/X-Forwarded-For)——
# 经 Nginx 隧道进来的请求即使源是 127.0.0.1 也带着转发头,双门禁天然挡公网。
PAIR_GRANT_TTL = 60
PAIR_MAX_LIVE = 8
# 手机 App 长期配对 grant:7 天有效,同样"先删后验"一次性消费,签发 bc-gate cookie(30天)。
LONG_PAIR_GRANT_TTL = 7 * 86400
LONG_PAIR_MAX_LIVE = 32
# 临时配对(一次性二维码)被手机 App 扫到时签发的 DSH cookie 有效期(小时):
# App 可以打开控制台用一会儿,但 cookie 很快过期 → 关掉再开必须重新扫码,
# 防止"临时链接被 App 长期占用"(与 7 天长期配对严格区分)。
TEMP_APP_COOKIE_HOURS = 1

# 资源上限:防慢速连接/大响应把闸机内存和线程池拖垮
MAX_RESPONSE_BYTES = 64 * 1024 * 1024   # 非流式响应超过此值自动改流式透传
MAX_SSE_CONCURRENT = 32
MAX_WS_CONCURRENT = 16
# 按设备记账（2026-11-24）：全局计数只能防「总量打满」，防不住「一个坏客户端把
# 额度占光」——一个失控脚本开满 WS 就能让所有人 503。这里按设备 dev 再计一份，
# 超限只拒该设备。额度取全局的一半：一个用户常同时开多标签页/手机+电脑，
# 按「设备」而非「连接」算才有意义，否则多开会把自己挤掉。
MAX_WS_PER_DEV = max(2, MAX_WS_CONCURRENT // 2)
MAX_SSE_PER_DEV = max(4, MAX_SSE_CONCURRENT // 2)
_ws_per_dev = {}    # dev -> 当前 WS 数
_sse_per_dev = {}   # dev -> 当前 SSE 数

# 端口租约休眠使用独立的业务时间，绝不复用 _sessions.ts（push-poll 会刷新它）。
_business_last_at = 0.0
_business_busy_until = 0.0


def _business_touch():
    global _business_last_at, _business_busy_until
    now = time.time()
    _business_last_at = now
    # 有业务数据后再给 30 分钟保护窗，避免长任务短暂静默被误休眠。
    _business_busy_until = max(_business_busy_until, now + 1800)


def _business_snapshot():
    return int(_business_last_at * 1000), int(_business_busy_until * 1000)


def _business_http_path(path):
    p = (path or "").split("?", 1)[0].lower()
    if not p or p.startswith(("/assets/", "/plugins/", "/icons/", "/static/")):
        return False
    if p.endswith((".js", ".css", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".woff2")):
        return False
    if "remote.mux" in p or p.endswith("/events"):
        return False
    return True


# 设备签名强制（enforce_dev_sig）的启用门槛：活跃设备里有公钥的比例。
# 取值理由：留 5% 余量给「刚要升级但还没拿到密钥」的设备，同时不低于 90%
# ——低于 90% 时打开开关，被锁在门外的人会明显多到需要回滚。
# 活跃设备数门槛防止「只有 1 台设备、刚好有密钥」就判定全站就绪。
# ⚠️ 2026-11-25：活跃 0 台 / 活跃已全部绑公钥 = 没有会被拦的对象，直接视为就绪
# （死锁修正，见 _sig_readiness；门槛只约束「存在未绑密钥活跃设备」的情形）。
SIG_READY_RATIO = 0.90
SIG_READY_MIN_ACTIVE = 2
# 进程启动时刻：给 /livez 算 uptime（存活探针只需「还活着多久」，不读盘不联网）。
# 放在模块级而不是 gate_serve() 里，是为了让 import 本文件的诊断脚本也能读。
_GATE_STARTED_AT = time.time()
# A2(防呆排查 2026-12-18)移除死常量 MAX_HEADER_BYTES:全仓零消费方,真正的
# 请求头防护来自 Python 标准库(http.server 默认 _max_line=65536/_max_headers=100)。
# 留着它会误导维护者以为「改这里能调头上限」。
MAX_JSON_BODY_BYTES = 1024 * 1024          # JSON 端点请求体上限(verify/kick/blacklist 都是小对象,1MB 足够)
MAX_PROXY_BODY_BYTES = 256 * 1024 * 1024  # 反代透传上限(APK 上传走专用端点独立限 200MB,不占这里)

# 防爆破表本身有界:攻击者可伪造海量 IP,把 key 表撑到内存耗尽(仿 dsh-mobile
# BoundedRateLimiter)。表满且全是活跃冻结时,未知 IP 直接拒绝(fail-closed)。
FAIL_TABLE_MAX = 512
FAIL_TABLE_IDLE = 10 * 60   # 无新失败 10 分钟的条目可回收

# 闸机进程内存态
_gate_lock = threading.Lock()
_gate_cache = {"port": None, "ts": 0.0}
_used_codes = OrderedDict() # code -> 首次使用时间戳(有序,便于按插入序清理)
_fail_counts = OrderedDict() # ip -> [fail_count, lock_until_ts] (有界,见 FAIL_TABLE_MAX)
_grants = OrderedDict()     # grant -> {"exp": ts, "uses": N, "remaining": M}(可配置使用次数,默认一次性)
# 配对幂等回执（2026-11-24）：grant 消费成功后的「谁领过」短期记录。
# 单独存 + 单独锁 + 单独限容：_grants 是待消费队列，回执是历史事实，语义不同。
# TTL 取 10 分钟——覆盖「弱网重试」的典型窗口，又不至于让一次性 grant 长期可重放。
PAIR_RECEIPT_TTL = 600
PAIR_RECEIPT_MAX = 256
_pair_receipts = OrderedDict()   # (grant, devid) -> {"exp": ts, "kind": K, "devid": D, "at": ts}
_pair_receipt_lock = threading.Lock()
_sessions = {}              # dev_id -> {"ip":..., "ua":..., "ts":...}
_kick_seq_seen = 0
_ws_active = 0              # 当前 WS 中继数(并发上限,防线程池耗尽)
_sse_active = 0             # 当前 SSE 流数(并发上限)
_claim_hits = OrderedDict() # ip -> [count, window_start] (claim 端点限速,有界)
CLAIM_LIMIT = 30            # 每 IP 每 60s 最多 30 次 claim 尝试
CLAIM_WINDOW = 60


# gate_state mtime 缓存(2026-12-05,多端扫描批次⑨):面板/闸机热路径每请求对
# gate_state() 调用 4-8 次,每次都是全量磁盘读+JSON 解析——扫描确认的最大 IO 热点。
# 以 STATE 的 mtime_ns 为失效判据:任何写方(字段级原子写/看门狗/插件)落盘必换
# mtime,下一次调用即重读,「开关每请求读盘即时生效」的语义不变(kb/30)。
# 命中返回 deepcopy:调用方对返回 dict 的任何改动都不污染缓存(旧实现每次都是
# 从磁盘新解析的独立 dict,不能因缓存引入跨请求串改)。deepcopy 几 KB dict 仍比
# 磁盘读+json.loads 便宜一个量级。读失败(mtime=None)走原路不缓存。
_state_cache = {"mt": None, "st": None}
_state_cache_lock = threading.Lock()


def gate_state():
    import copy as _copymod
    try:
        mt = STATE.stat().st_mtime_ns
    except OSError:
        mt = None
    if mt is not None:
        with _state_cache_lock:
            if _state_cache["mt"] == mt and _state_cache["st"] is not None:
                return _copymod.deepcopy(_state_cache["st"])
    st = read_state()
    if not st.get("link_secret"):
        secret = _secrets.token_hex(16)
        # 字段级写:只落 link_secret(kb/06 第 24 条)。这里在请求热路径上,
        # 整份快照回写会覆盖并发写者的 frpc_pid/tunnel_ok 等字段。
        update_state(lambda s: {} if s.get("link_secret") else {**s, "link_secret": secret})
        st["link_secret"] = secret
    if mt is not None:
        with _state_cache_lock:
            _state_cache["mt"] = mt
            _state_cache["st"] = st
    return st


def _tunnel_ready_or_reason():
    """隧道此刻能否对外服务。返回 (ok, 不可用原因)。

    供「生成二维码 / 配对链接 / 引导链接」的端点统一把关:frpc 没真正连上 frps 时,
    端口在服务器上没有监听,手机扫码配对会"成功"(配对走的是服务器 API),但打开面板
    立刻 502(官方 uid 反代报 ECONNREFUSED)。宁可拒绝出码并说明原因,也不给用户一张
    扫了必然打不开的二维码。

    兼容旧 state:tunnel_ok 是本次更新新增字段,升级前写下的 state 没有它,
    此时按「frpc 进程是否存活」兜底(保持原有行为,不把老用户拦死)。
    """
    st = read_state()
    port = int(st.get("remote_port") or 0)
    if port <= 0:
        return False, ("尚未建立隧道(远端端口未分配),无法生成二维码/配对链接;\n"
                       "请先在插件里登录官方账号并点「开始控制」")
    if "tunnel_ok" in st:
        if not st.get("tunnel_ok"):
            detail = str(st.get("tunnel_error") or "frpc 尚未把端口注册到 frps").strip()
            return False, "隧道未连通:" + detail[:900]
        pid = st.get("frpc_pid")
        # kb/06 #58:只有「确认已死」才拦出码;None(沙箱 tasklist 被拒)不拦——
        # 误拦会让沙箱环境永远出不了码,而隧道实际是通的(下面还有端口实证兜底)。
        if pid and _pid_alive(pid) is False:
            return False, "隧道进程已退出(frpc pid=%s),请点一次「重建隧道」重建" % pid
        # 端口必须对得上:claim-port 换端口后,旧 frpc 注册的还是旧端口,state.tunnel_ok
        # 却可能还是 True —— 这种"假就绪"出码后必然 502(2026-11-06 实测)。
        running = _last_success_port(_frpc_log_tail(max(0, _frpc_log_size() - 65536)))
        if running and int(running) != int(port):
            return False, ("隧道端口不一致(本机 frpc 注册的是 %d,服务器分配的应是 %d),\n"
                           "请在面板点「重建隧道」重新拉起 frpc(自动修复失败时可用)"
                           % (running, port))
        # kb/06 #68:生效指纹复核——_mark_tunnel 就绪时回写的「实际生效端口」若与
        # state 声明值对不上,说明这份 tunnel_ok 是旧快照/被旧快照盖过,按未就绪拦。
        # effective_tunnel 缺失(旧版/未回写)不拦:走上面的日志实证兜底,向后兼容。
        eff = st.get("effective_tunnel")
        if isinstance(eff, dict):
            try:
                erp = int(eff.get("remote_port") or 0)
                elp = int(eff.get("local_port") or 0)
            except (TypeError, ValueError):
                erp = elp = 0
            if erp and erp != int(port):
                return False, ("隧道生效指纹与声明端口不一致(实际生效 %d,声明 %d)——\n"
                               "状态快照已过期,请点一次「重建隧道」"
                               % (erp, int(port)))
            if elp and elp != int(FWD_PORT):
                return False, ("隧道实际转发到 %d,而当前闸机在 %d——\n"
                               "闸机端口已变化,请点「重建隧道」让 frpc 指向新端口"
                               % (elp, int(FWD_PORT)))
        return True, ""
    pid = st.get("frpc_pid")
    if pid and _pid_alive(pid) is False:
        return False, "隧道进程已退出(frpc pid=%s),请点一次「重建隧道」重建" % pid
    return True, ""


def _tunnel_pending_now(st=None):
    """隧道未就绪时,判「有没有东西正在自动修复它」。

    pending=True  → 看门狗/frpc 还活着,属于自愈链在跑的瞬时态:插件前端应按 1.5s×30
                    自动重试,不要立刻报死(报死会让用户以为必须再点一次按钮)。
    pending=False → 看门狗和 frpc 都没了,没有任何组件会把它救活:插件立刻把错误原文
                    显示出来并露出可点的动作(「重建隧道」),绝不让人对着转圈干等。

    2026-12-02:此前配对端点失败只回 {"ok":false,"error":...},插件 useQr 判
    retryable=false 把红字钉死,而横幅又按 state 快照显示「就绪」→ 用户既没有开始
    按钮也没有自动重试,只能手动重启 DSH。现在把 pending 语义一起下发。
    """
    try:
        st = st or read_state()
    except Exception:
        return False
    for key in ("watchdog_pid", "frpc_pid"):
        try:
            pid = st.get(key)
            # kb/06 #58:pid 确认活着 → pending;无法验证(None)时再看回环租约——
            # 看门狗租约活着就是自愈链在跑,绝不把「判不了」误报成「没救了」。
            if pid and _pid_alive(pid) is True:
                return True
        except Exception:
            continue
    try:
        if _watchdog_lease_alive(st) is True:
            return True
    except Exception:
        pass
    return False


def _pair_fail_payload(why):
    """配对/长期配对端点失败时的统一载荷:错误原文 + tunnel 状态。

    插件 host 半会把整个对象透传给面板(不再只挑 error),前端 useQr 据此
    决定「自动重试」还是「把错误与重建按钮摆出来」。"""
    try:
        port = int((read_state() or {}).get("remote_port") or 0)
    except Exception:
        port = 0
    return {"ok": False, "error": why,
            "tunnel": {"ok": False, "error": why, "port": port,
                       "pending": _tunnel_pending_now()}}
# ---- 上游连接池(DSH keep-alive) ----
# 每请求新建连接实测 1-16ms(本机含 TCP 握手),复用 0-1ms;公网整链(含 TLS+frp 隧道流)
# 新建中位 ~400ms vs 复用 ~85ms —— 这是"二次打开面板 1.9s"的主要构成。
# 池按端口分桶;DSH 重启/换端口时 resolve_dsh 整池作废,不会有跨代连接。
_UPSTREAM_POOL = {}          # port -> list[http.client.HTTPConnection]
_UPSTREAM_POOL_LOCK = threading.Lock()
_UPSTREAM_POOL_MAX = 8       # 每端口常驻上限(超出即关)


def _conn_alive(conn):
    """池内连接活性判据:对端在空闲期主动关闭(TCP FIN)会让 socket 变为可读。
    select 0 超时可读 = FIN 或残留字节,一律视为不可信;不可读才敢复用。"""
    s = conn.sock
    if s is None:
        return False
    try:
        r, _, _ = select.select([s], [], [], 0)
        return not r
    except (OSError, ValueError):
        return False


def _upstream_acquire(port):
    with _UPSTREAM_POOL_LOCK:
        pool = _UPSTREAM_POOL.get(port)
        while pool:
            conn = pool.pop()
            if _conn_alive(conn):
                return conn
            # 半死连接:丢弃,继续找
            try:
                conn.close()
            except Exception:
                pass
    return http.client.HTTPConnection("127.0.0.1", port, timeout=600)


def _upstream_release(port, conn, reusable):
    """可复用(响应已完整消费)才回池,否则关闭。"""
    if reusable:
        try:
            if conn.sock is not None:
                with _UPSTREAM_POOL_LOCK:
                    pool = _UPSTREAM_POOL.setdefault(port, [])
                    if len(pool) < _UPSTREAM_POOL_MAX:
                        pool.append(conn)
                        return
        except Exception:
            pass
    try:
        conn.close()
    except Exception:
        pass


def _upstream_drop_all():
    with _UPSTREAM_POOL_LOCK:
        pools = list(_UPSTREAM_POOL.values())
        _UPSTREAM_POOL.clear()
    for pool in pools:
        for c in pool:
            try:
                c.close()
            except Exception:
                pass


def resolve_dsh():
    with _gate_lock:
        cached = _gate_cache["port"]
        checked = _gate_cache.get("checked", 0)
    # 短缓存内仍查 TCP。到期重新确认匿名登录特征，不能一直把端口开放当作 DSH。
    if (cached and (not BC_DSH_PIN or not BC_DSH_PORT or cached == BC_DSH_PORT)
            and checked and 0 <= time.monotonic() - checked < 10 and _port_open(cached, timeout=0.25)):
        return cached
    port = None
    try:
        port = detect_port()
    except SystemExit:
        pass
    with _gate_lock:
        changed = _gate_cache["port"] != port
        _gate_cache["port"], _gate_cache["ts"] = port, time.time()
        _gate_cache["checked"] = time.monotonic()
    if changed:
        # DSH 重启/换端口:旧 keep-alive 连接全部作废,防止跨代复用
        _upstream_drop_all()
    return port

# ---- 经本机管理员授权的回环 HTTP 只读预览 ----
# 独立命名空间：本块由 build_gate.py 拼入单文件，不作为模块 import。
# 授权只存端口，不接受任意主机/URL；未授权端口在任何上游连接之前拒绝。

import posixpath as _lp_posixpath
from html import escape as _lp_escape
from html.parser import HTMLParser as _LocalHTMLParser
from urllib.parse import urljoin as _lp_urljoin
from urllib.parse import urlsplit as _lp_urlsplit
from urllib.parse import urlunsplit as _lp_urlunsplit

LOCAL_PORT_MAX_GRANTS = 32
LOCAL_PORT_MAX_PATH_BYTES = 8192
LOCAL_PORT_MAX_TEXT_BYTES = 8 * 1024 * 1024
LOCAL_PORT_MAX_BODY_BYTES = 64 * 1024 * 1024
LOCAL_PORT_TIMEOUT = 15
LOCAL_PORT_MAX_CONCURRENT = 6

_local_port_lock = threading.Lock()
_local_port_active = 0

_LOCAL_PORT_URL_ATTRS = frozenset(("src", "href", "poster", "data", "action", "formaction"))
_LOCAL_PORT_SRCSET_ATTRS = frozenset(("srcset", "imagesrcset"))
_LOCAL_PORT_SKIP_SCHEMES = frozenset((
    "data", "blob", "javascript", "mailto", "tel", "about", "cid", "sms",
))
_LOCAL_PORT_REQUEST_HEADERS = frozenset((
    "accept", "accept-language", "cache-control", "pragma", "range", "if-range",
    "if-modified-since", "if-none-match", "if-unmodified-since", "user-agent",
))
_LOCAL_PORT_HOP_HEADERS = frozenset((
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te",
    "trailer", "transfer-encoding", "upgrade", "content-length", "content-encoding",
    "set-cookie", "date", "server", "x-powered-by", "x-aspnet-version",
    "x-aspnetmvc-version",
))

_LOCAL_PORT_NO_SW_TAG = b"""<script>(function(){
  if (!navigator.serviceWorker) return;
  navigator.serviceWorker.register = function () {
    return Promise.reject(new Error("Service Worker is disabled in local preview"));
  };
})();</script>"""


def _local_port_number(value):
    """只接受十进制 1..65535；拒绝负号、空白、进制前缀与夹杂字符。"""
    if isinstance(value, bool):
        return None
    raw = str(value or "")
    if not re.fullmatch(r"[0-9]{1,5}", raw):
        return None
    try:
        port = int(raw, 10)
    except (TypeError, ValueError):
        return None
    return port if 1 <= port <= 65535 else None


def _local_port_reserved(port, dsh_port=None):
    """当前闸机与 DSH 永不进入代理，防递归及绕过主面板鉴权。"""
    port = _local_port_number(port)
    if port is None or port == int(FWD_PORT):
        return True
    if dsh_port is None:
        try:
            dsh_port = resolve_dsh()
        except BaseException:
            # 无法证明目标不是 DSH 时 fail-closed。
            return True
    try:
        return dsh_port is not None and port == int(dsh_port)
    except (TypeError, ValueError):
        return True


def _local_port_grants(st=None):
    """读取并消毒 settings.local_port_grants；只认 mode=read 的显式授权。"""
    if st is None:
        st = gate_state()
    try:
        settings = st.get("settings") if isinstance(st, dict) else {}
        raw = settings.get("local_port_grants") if isinstance(settings, dict) else {}
        if not isinstance(raw, dict):
            return {}
        out = {}
        for key, value in raw.items():
            port = _local_port_number(key)
            if port is None or not isinstance(value, dict) or value.get("mode") != "read":
                continue
            created = value.get("created")
            if isinstance(created, bool) or not isinstance(created, (int, float)):
                continue
            if not (created > 0):
                continue
            out[str(port)] = {"mode": "read", "created": float(created)}
        return out
    except Exception:
        return {}


def _local_port_authorized(port, st=None):
    """先查授权，再做保留端口校验；调用方必须在此通过后才允许连上游。"""
    number = _local_port_number(port)
    if number is None or str(number) not in _local_port_grants(st):
        return False
    return not _local_port_reserved(number)


def _local_port_public_grants(st=None):
    rows = []
    for key, value in _local_port_grants(st).items():
        rows.append({"port": int(key), "mode": "read", "created": value["created"]})
    rows.sort(key=lambda row: row["port"])
    return rows


def _local_port_set_grant(port, enabled):
    """本机管理员增删授权。函数本身不鉴权，鉴权与 CSRF 在 handler/router。"""
    number = _local_port_number(port)
    if number is None:
        raise ValueError("端口必须是 1-65535 的十进制数字")
    enabled = bool(enabled)
    if enabled and _local_port_reserved(number):
        raise ValueError("闸机与 DSH 自身端口不允许代理")
    current = _local_port_grants()
    if enabled and str(number) not in current and len(current) >= LOCAL_PORT_MAX_GRANTS:
        raise ValueError("最多授权 %d 个本机端口" % LOCAL_PORT_MAX_GRANTS)

    def mutate(st):
        settings = dict(st.get("settings") or {})
        grants = _local_port_grants(st)
        if enabled:
            grants[str(number)] = {"mode": "read", "created": time.time()}
        else:
            grants.pop(str(number), None)
        settings["local_port_grants"] = grants
        st["settings"] = settings
        return st

    update_state(mutate)
    return _local_port_public_grants()


def _local_port_upstream_target(upstream_path):
    """校验回源 origin-form path+query，拒绝 absolute-form、反斜杠和控制字符。"""
    if not isinstance(upstream_path, str):
        raise ValueError("invalid upstream path")
    if not upstream_path:
        upstream_path = "/"
    if len(upstream_path.encode("utf-8", "surrogatepass")) > LOCAL_PORT_MAX_PATH_BYTES:
        raise ValueError("upstream path too long")
    if not upstream_path.startswith("/") or upstream_path.startswith("//"):
        raise ValueError("upstream path must be origin-form")
    if "\\" in upstream_path or "#" in upstream_path:
        raise ValueError("invalid upstream path")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in upstream_path):
        raise ValueError("control character in upstream path")
    parts = _lp_urlsplit(upstream_path)
    if parts.scheme or parts.netloc or parts.fragment:
        raise ValueError("invalid upstream target")
    return upstream_path


def _local_port_loopback_origin(parts, port):
    if (parts.hostname or "").lower() not in ("127.0.0.1", "localhost", "::1", "[::1]"):
        return False
    try:
        actual = parts.port or (443 if parts.scheme.lower() == "https" else 80)
    except ValueError:
        return False
    return actual == int(port)


def _local_port_rebase_url(value, document_path, port):
    """按上游文档目录解析 URL，再输出相对地址，天然留在当前代理前缀内。

    外域 URL 原样保留；指向当前回环端口的绝对 URL 也归一到代理内。其它端口不做
    隐式转发，后续顶层导航若需访问必须重新过该端口的授权。
    """
    raw = str(value or "").strip()
    if not raw:
        return raw
    try:
        parts = _lp_urlsplit(raw)
    except ValueError:
        return raw
    if parts.scheme and parts.scheme.lower() in _LOCAL_PORT_SKIP_SCHEMES:
        return raw
    dummy_base = "http://127.0.0.1:%d%s" % (
        int(port), document_path if str(document_path).startswith("/") else "/" + str(document_path))
    if parts.scheme or parts.netloc:
        probe = parts
        if not parts.scheme:
            probe = _lp_urlsplit("http:" + raw)
        if probe.scheme.lower() != "http" or not _local_port_loopback_origin(probe, port):
            return raw
        if probe.username is not None or probe.password is not None:
            return raw
        target = probe
    else:
        try:
            target = _lp_urlsplit(_lp_urljoin(dummy_base, raw))
        except ValueError:
            return raw
    target_path = target.path or "/"
    current_dir = _lp_posixpath.dirname(_lp_urlsplit(dummy_base).path) or "/"
    relative = _lp_posixpath.relpath(target_path, current_dir)
    return _lp_urlunsplit(("", "", relative, target.query, target.fragment))


def _local_port_rewrite_srcset(value, document_path, port):
    out = []
    for candidate in str(value or "").split(","):
        stripped = candidate.strip()
        if not stripped:
            continue
        fields = stripped.split(None, 1)
        url = _local_port_rebase_url(fields[0], document_path, port)
        out.append(url + ((" " + fields[1]) if len(fields) > 1 else ""))
    return ", ".join(out)


def _local_port_rewrite_meta_refresh(value, document_path, port):
    def repl(match):
        return (match.group(1) + match.group(2)
                + _local_port_rebase_url(match.group(3).strip(), document_path, port)
                + match.group(2))
    return re.sub(r"(?i)(url\s*=\s*)(['\"]?)([^;'\"]+)", repl, str(value or ""))


def _local_port_rewrite_css(css, document_path, port):
    """只处理 CSS url() 与 @import 字符串；data/blob/外域 URL 不变。"""
    def url_repl(match):
        quote = match.group(1) or ""
        return "url(" + quote + _local_port_rebase_url(
            match.group(2).strip(), document_path, port) + quote + ")"

    text = re.sub(r"(?i)url\(\s*(['\"]?)([^)'\"]+?)\1\s*\)", url_repl, str(css or ""))

    def import_repl(match):
        return (match.group(1) + match.group(2)
                + _local_port_rebase_url(match.group(3), document_path, port)
                + match.group(2))
    return re.sub(r"(?i)(@import\s+)(['\"])([^'\"]+)\2", import_repl, text)


class _LocalPortHTMLRewriter(_LocalHTMLParser):
    """按 HTML 标签/属性重写，不对 script、注释或整篇文本做盲目替换。"""

    def __init__(self, document_path, port, adapter_tag=b""):
        super().__init__(convert_charrefs=False)
        self.document_path = document_path
        self.port = int(port)
        self.adapter_tag = adapter_tag or b""
        self.parts = []
        self.injected = False
        self.style_depth = 0

    def _attrs(self, tag, attrs):
        out = []
        meta_refresh = tag.lower() == "meta" and any(
            (name or "").lower() == "http-equiv" and (value or "").strip().lower() == "refresh"
            for name, value in attrs)
        for name, value in attrs:
            key = (name or "").lower()
            if key == "srcdoc":
                # srcdoc 会建立另一份文档上下文；首版不执行嵌套 srcdoc。
                continue
            if value is None:
                out.append((name, None))
                continue
            if tag.lower() == "base" and key == "href":
                value = "./"
            elif key in _LOCAL_PORT_URL_ATTRS:
                value = _local_port_rebase_url(value, self.document_path, self.port)
            elif key in _LOCAL_PORT_SRCSET_ATTRS:
                value = _local_port_rewrite_srcset(value, self.document_path, self.port)
            elif key == "style":
                value = _local_port_rewrite_css(value, self.document_path, self.port)
            elif key == "content" and meta_refresh:
                value = _local_port_rewrite_meta_refresh(value, self.document_path, self.port)
            out.append((name, value))
        return out

    def _render_attrs(self, attrs):
        chunks = []
        for name, value in attrs:
            if value is None:
                chunks.append(" " + (name or ""))
            else:
                chunks.append(' %s="%s"' % (name or "", _lp_escape(str(value), quote=True)))
        return "".join(chunks)

    def _maybe_inject(self):
        if not self.injected:
            tag = self.adapter_tag + _LOCAL_PORT_NO_SW_TAG
            self.parts.append(tag.decode("utf-8") if isinstance(tag, bytes) else str(tag))
            self.injected = True

    def handle_starttag(self, tag, attrs):
        self.parts.append("<" + tag + self._render_attrs(self._attrs(tag, attrs)) + ">")
        if tag.lower() == "head":
            self._maybe_inject()
        elif tag.lower() == "style":
            self.style_depth += 1

    def handle_startendtag(self, tag, attrs):
        self.parts.append("<" + tag + self._render_attrs(self._attrs(tag, attrs)) + "/>")

    def handle_endtag(self, tag):
        self.parts.append("</" + tag + ">")
        if tag.lower() == "style":
            self.style_depth = max(0, self.style_depth - 1)

    def handle_data(self, data):
        if self.style_depth:
            self.parts.append(_local_port_rewrite_css(data, self.document_path, self.port))
        else:
            self.parts.append(data)

    def handle_entityref(self, name):
        self.parts.append("&" + name + ";")

    def handle_charref(self, name):
        self.parts.append("&#" + name + ";")

    def handle_comment(self, data):
        self.parts.append("<!--" + data + "-->")

    def handle_decl(self, decl):
        self.parts.append("<!" + decl + ">")

    def handle_pi(self, data):
        self.parts.append("<?" + data + ">")

    def unknown_decl(self, data):
        self.parts.append("<![" + data + "]>")

    def result(self):
        if not self.injected:
            tag = self.adapter_tag + _LOCAL_PORT_NO_SW_TAG
            self.parts.insert(0, tag.decode("utf-8") if isinstance(tag, bytes) else str(tag))
            self.injected = True
        return "".join(self.parts)


def _local_port_rewrite_html(body, document_path, port, adapter_tag=b""):
    parser = _LocalPortHTMLRewriter(document_path, port, adapter_tag)
    if isinstance(body, bytes):
        text = body.decode("utf-8", "replace")
    else:
        text = str(body or "")
    parser.feed(text)
    parser.close()
    return parser.result().encode("utf-8")


def _local_port_rewrite_location(location, document_path, port):
    """不自动跟随重定向；只把目标重写成代理内相对 Location。"""
    return _local_port_rebase_url(location, document_path, port)


def _local_port_response_headers(headers, document_path, port):
    """过滤敏感/逐跳头，保留上游状态语义；Location 独立重写。"""
    out = []
    for name, value in headers or []:
        key = (name or "").lower()
        if key in _LOCAL_PORT_HOP_HEADERS:
            continue
        if key.startswith("access-control-"):
            continue
        if key == "location":
            value = _local_port_rewrite_location(value, document_path, port)
        elif key in ("cookie", "authorization", "proxy-authorization") or key.startswith("x-bc-"):
            continue
        out.append((name, value))
    return out


def _local_port_request_headers(headers, port):
    """只转发静态读取需要的白名单头；所有会话/签名/转发头一律剥离。"""
    out = {}
    items = headers.items() if hasattr(headers, "items") else (headers or [])
    for name, value in items:
        key = (name or "").lower()
        if key in _LOCAL_PORT_REQUEST_HEADERS:
            out[name] = value
    out["Host"] = "127.0.0.1:%d" % int(port)
    out["Accept-Encoding"] = "identity"
    out["Connection"] = "close"
    return out


def _local_port_read_body(response, limit):
    """有界读取；HEAD 不读正文。超限时调用方必须关闭上游连接。"""
    if response is None:
        return b""
    remaining = int(limit) + 1
    chunks = []
    while remaining > 0:
        chunk = response.read(min(262144, remaining))
        if not chunk:
            break
        chunks.append(chunk)
        remaining -= len(chunk)
    body = b"".join(chunks)
    if len(body) > int(limit):
        raise ValueError("local response body exceeds limit")
    return body


def _local_port_text_type(content_type):
    value = (content_type or "").lower()
    if "text/html" in value:
        return "html"
    if "text/css" in value:
        return "css"
    return ""
# ---- TOTP (RFC 6238, SHA1/30s/6位, ±1 窗口) ----

def totp_code(secret_b32, offset=0):
    try:
        key = base64.b32decode(secret_b32 + "=" * (-len(secret_b32) % 8))
    except Exception:
        raise ValueError("TOTP 密钥格式非法")
    if len(key) < 10:
        raise ValueError("TOTP 密钥过短")
    counter = int(time.time()) // TOTP_STEP + offset
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    o = digest[19] & 0x0F
    value = struct.unpack(">I", digest[o:o + 4])[0] & 0x7FFFFFFF
    return "%06d" % (value % 1000000)


def totp_verify(secret_b32, code):
    """返回 True/False;兼容 ±1 时间窗。"""
    if not secret_b32 or not code or not code.isdigit() or len(code) != 6:
        return False
    with _gate_lock:
        now = time.time()
        stale = [c for c, t in _used_codes.items() if now - t > REPLAY_WINDOW]
        for c in stale:
            _used_codes.pop(c, None)
        if code in _used_codes:
            return False  # 防重放
    for off in (0, -1, 1):
        try:
            candidate = totp_code(secret_b32, off)
        except ValueError:
            return False  # 密钥损坏/非法:失败关闭,不抛异常泄漏信息
        if hmac.compare_digest(candidate, code):
            with _gate_lock:
                _used_codes[code] = time.time()
            return True
    return False


def totp_replay_hit(code):
    """该动态码刚刚验证成功过(REPLAY_WINDOW 内)?
    用于把「重复提交同一个码」和「输错码」分开:前者是正常手滑,不该按爆破计数
    (否则连点 5 次就冻结 15 分钟,2026-11-17 实测)。_used_codes 只存验证成功过的码,
    所以随机错误码不会命中这里。"""
    code = (code or "").strip()
    if not code:
        return False
    with _gate_lock:
        return code in _used_codes


# ---- 2FA 一次性恢复码（2026-12-24） ----
# 8 个 XXXXXXXX 只展示一次；state 只存每个码的 PBKDF2-HMAC-SHA256 摘要与使用时间，
# 使用=在 update_state 的读改写事务里置 usedAt（跨进程锁内原子消费，不可重放）。
TOTP_RECOVERY_COUNT = 8
TOTP_RECOVERY_ITERATIONS = 120000
TOTP_RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def totp_recovery_normalize(raw):
    """只保留大小写字母和数字，返回 8 位规范码；不是 8 位返回空串。"""
    s = str(raw or "").strip().upper()
    out = "".join(ch for ch in s if ("A" <= ch <= "Z") or ("0" <= ch <= "9"))
    return out if len(out) == 8 else ""


def totp_recovery_generate():
    """返回 (落盘记录, 只应展示一次的明文码列表)。明文绝不进 state。"""
    salt = _secrets.token_bytes(16)
    codes = []
    plain = []
    for _ in range(TOTP_RECOVERY_COUNT):
        norm = "".join(_secrets.choice(TOTP_RECOVERY_ALPHABET) for _ in range(8))
        digest = hashlib.pbkdf2_hmac("sha256", norm.encode("ascii"), salt,
                                     TOTP_RECOVERY_ITERATIONS, 32).hex()
        codes.append({"hash": digest, "usedAt": 0})
        plain.append(norm[:4] + "-" + norm[4:])
    rec = {
        "version": 1,
        "salt": salt.hex(),
        "iterations": TOTP_RECOVERY_ITERATIONS,
        "createdAt": int(time.time()),
        "codes": codes,
    }
    return rec, plain


def totp_recovery_remaining(rec):
    if not isinstance(rec, dict) or not isinstance(rec.get("codes"), list):
        return 0
    return sum(1 for c in rec["codes"]
               if isinstance(c, dict) and not c.get("usedAt"))


def totp_recovery_remaining_in_state(st):
    return totp_recovery_remaining((st or {}).get("totp_recovery") if isinstance(st, dict) else {})


def totp_recovery_consume(raw):
    """原子验证并消费一个恢复码；返回 {ok, remaining}，绝不回传摘要/盐。"""
    norm = totp_recovery_normalize(raw)
    outcome = {"ok": False, "remaining": 0}
    if not norm:
        try:
            outcome["remaining"] = totp_recovery_remaining_in_state(gate_state())
        except Exception:
            pass
        return outcome

    def _mut(s):
        rec = s.get("totp_recovery")
        if not isinstance(rec, dict) or not isinstance(rec.get("codes"), list):
            outcome["remaining"] = 0
            return s
        try:
            salt = bytes.fromhex(str(rec.get("salt") or ""))
            iterations = int(rec.get("iterations") or 0)
        except Exception:
            salt, iterations = b"", 0
        if len(salt) < 8 or iterations < 1000 or iterations > 1000000:
            outcome["remaining"] = totp_recovery_remaining(rec)
            return s
        for entry in rec["codes"]:
            if not isinstance(entry, dict) or entry.get("usedAt"):
                continue
            try:
                got = hashlib.pbkdf2_hmac("sha256", norm.encode("ascii"), salt,
                                          iterations, 32).hex()
                expected = str(entry.get("hash") or "")
                if expected and hmac.compare_digest(got, expected):
                    entry["usedAt"] = int(time.time())
                    outcome["ok"] = True
                    break
            except Exception:
                continue
        outcome["remaining"] = totp_recovery_remaining(rec)
        return s

    try:
        update_state(_mut)
    except Exception:
        outcome["ok"] = False
    return outcome


def totp_uri(secret_b32, account=""):
    """验证器扫码命名(2026-12-17)：主题=DSH remote panel（与官网账号 2FA 的 DSH remote 区分），
    副标题=绑定账号邮箱(调用方传 secrets.server_email，缺省 panel)。label 两段 URL 编码。"""
    from urllib.parse import quote as _q
    safe_issuer = _q("DSH remote panel", safe="")
    acc = _q(account or "panel", safe="")
    return ("otpauth://totp/%s:%s?secret=%s&issuer=%s&algorithm=SHA1&digits=6&period=30"
            % (safe_issuer, acc, secret_b32, safe_issuer))


# ---- 闸机会话 Cookie(HMAC 签名,形如 DSH 的 v1.body.sig) ----

def _b64u(b):
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def gate_mint_cookie(link_secret, dev_id, ip, ua, max_age=None, temp=False):
    now_ms = int(time.time() * 1000)
    try:
        lifetime = _gate_max_age() if max_age is None else max(1, int(max_age))
    except (TypeError, ValueError):
        lifetime = _gate_max_age()
    payload = {"v": 1, "dev": dev_id, "iat": now_ms, "exp": now_ms + lifetime * 1000}
    if temp:
        # 临时会话必须在签名 payload 内自证身份：仅看 Set-Cookie 的 Max-Age
        # 无法约束离线保存/手工回放的 cookie（R-61）。续期逻辑只认这个标记。
        payload["temp"] = True
    body = _b64u(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64u(hmac.new(link_secret.encode(), body.encode(), hashlib.sha256).digest())
    return "v1.%s.%s" % (body, sig)


def gate_cookie_is_temporary(raw, link_secret):
    """签名有效且未过期的 bc-gate 是否为临时会话。

    任何解析/签名错误都返回 False；调用方仍须先走正常会话鉴权，本函数只负责
    给续期与权限裁剪提供会话类型，不能单独当作鉴权原语。
    """
    if not raw:
        return False
    parts = raw.split(".")
    if len(parts) != 3 or parts[0] != "v1":
        return False
    body, sig = parts[1], parts[2]
    expect = _b64u(hmac.new(link_secret.encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expect):
        return False
    try:
        pad = "=" * (-len(body) % 4)
        payload = json.loads(base64.urlsafe_b64decode(body + pad))
    except Exception:
        return False
    now_ms = int(time.time() * 1000)
    if payload.get("v") != 1 or payload.get("exp", 0) <= now_ms:
        return False
    return payload.get("temp") is True


def gate_check_cookie(raw, link_secret):
    """校验 bc-gate Cookie;签名 + 有效期 + 会话仍在册(踢下线即失效)。"""
    if not raw:
        return None
    parts = raw.split(".")
    if len(parts) != 3 or parts[0] != "v1":
        return None
    body, sig = parts[1], parts[2]
    expect = _b64u(hmac.new(link_secret.encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expect):
        return None
    try:
        pad = "=" * (-len(body) % 4)
        payload = json.loads(base64.urlsafe_b64decode(body + pad))
    except Exception:
        return None
    now_ms = int(time.time() * 1000)
    if payload.get("v") != 1 or payload.get("exp", 0) <= now_ms:
        return None
    dev = payload.get("dev")
    with _gate_lock:
        info = _sessions.get(dev)
        if info is None:
            return None
        info["ts"] = time.time()
    return dev


def gate_cookie_remaining_sec(raw, link_secret):
    """返回 bc-gate cookie 剩余有效秒数;签名/格式无效返回 None,已过期返回负数。
    A1(2026-11-25)滑动续期用:只在 _gate_ok 校验通过后调用,这里仍完整验签——
    伪造 exp 骗续期过不了 compare_digest。"""
    if not raw:
        return None
    parts = raw.split(".")
    if len(parts) != 3 or parts[0] != "v1":
        return None
    body, sig = parts[1], parts[2]
    expect = _b64u(hmac.new(link_secret.encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expect):
        return None
    try:
        pad = "=" * (-len(body) % 4)
        payload = json.loads(base64.urlsafe_b64decode(body + pad))
    except Exception:
        return None
    if payload.get("v") != 1:
        return None
    exp = payload.get("exp")
    if not isinstance(exp, (int, float)):
        return None
    return (float(exp) - time.time() * 1000) / 1000.0


def gate_cookie_dev_only(raw, link_secret):
    """只校验签名与有效期,返回 dev;不要求会话仍在册。
    (用于 2FA 关闭时的设备身份识别:踢掉后仍能认出"这个设备被踢过"。)"""
    if not raw:
        return None
    parts = raw.split(".")
    if len(parts) != 3 or parts[0] != "v1":
        return None
    body, sig = parts[1], parts[2]
    expect = _b64u(hmac.new(link_secret.encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expect):
        return None
    try:
        pad = "=" * (-len(body) % 4)
        payload = json.loads(base64.urlsafe_b64decode(body + pad))
    except Exception:
        return None
    now_ms = int(time.time() * 1000)
    if payload.get("v") != 1 or payload.get("exp", 0) <= now_ms:
        return None
    return payload.get("dev")


def _cap_kicked(items, cap=200):
    """已踢设备列表去重保序并限制长度,防无限膨胀。"""
    seen = set()
    out = []
    for it in items:
        if not it or it in seen:
            continue
        seen.add(it)
        out.append(it)
    return out[-cap:]


def _gate_kicked_set():
    """读取"已被踢下线"的设备集合(2FA 关闭时也生效)。"""
    try:
        return set(gate_state().get("gate_kicked_devs") or [])
    except Exception:
        return set()


# ---- 防爆破(表本身有界,防内存耗尽) ----

def _prune_tables_locked(now):
    """在持锁状态下回收过期条目:_used_codes 超重放窗口、_fail_counts 空闲超时。"""
    for code in [c for c, t in _used_codes.items() if now - t > REPLAY_WINDOW]:
        _used_codes.pop(code, None)
    for ip in [i for i, r in _fail_counts.items()
               if r[1] <= now and now - (r[2] if len(r) > 2 else max(r[1], 0)) > FAIL_TABLE_IDLE]:
        _fail_counts.pop(ip, None)


def brute_check(ip):
    with _gate_lock:
        now = time.time()
        _prune_tables_locked(now)
        rec = _fail_counts.get(ip)
        if rec and rec[1] > now:
            return False  # 冻结中
        if rec is None and len(_fail_counts) >= FAIL_TABLE_MAX:
            return False  # 表满且不可回收:未知 IP fail-closed(内存耗尽防护)
    return True


def brute_fail(ip):
    with _gate_lock:
        now = time.time()
        rec = _fail_counts.get(ip)
        if rec is None:
            if len(_fail_counts) >= FAIL_TABLE_MAX:
                _prune_tables_locked(now)
                if len(_fail_counts) >= FAIL_TABLE_MAX:
                    return  # 表满:丢弃(冻结中的真实攻击者仍在表里)
            rec = [0, 0.0, now]
            _fail_counts[ip] = rec
        _fail_counts.move_to_end(ip)
        # 第三槽=最后一次失败时间。R-44：旧实现只回收 count==0 的条目，
        # 任何失败过的键都会永久占位，攻击者可先占一个永久通行证再灌满全表。
        if len(rec) < 3:
            rec.append(now)
        rec[2] = now
        rec[0] += 1
        if rec[0] >= FAIL_LIMIT:
            rec[1] = now + LOCK_SECONDS
            rec[0] = 0


def brute_clear(ip):
    with _gate_lock:
        _fail_counts.pop(ip, None)


def brute_snapshot(ip):
    """/verify 的用户可见状态(防呆排查 F4,2026-12-18):冻结剩余秒/剩余可试次数/
    表满标记。修复「冻结黑洞」(无剩余次数、无倒计时、无出路)与「表满 fail-closed
    文案撒谎」(新用户与攻击者共用一句「错误次数过多」)两个交互问题。"""
    with _gate_lock:
        now = time.time()
        _prune_tables_locked(now)
        rec = _fail_counts.get(ip)
        if rec and rec[1] > now:
            return {"locked_left": int(rec[1] - now) + 1, "fail_left": 0,
                    "table_full": False}
        if rec is None and len(_fail_counts) >= FAIL_TABLE_MAX:
            return {"locked_left": 0, "fail_left": 0, "table_full": True}
        return {"locked_left": 0,
                "fail_left": max(FAIL_LIMIT - int((rec or [0])[0]), 0),
                "table_full": False}


# ---- 全局防爆破熔断(2026-11-08 审计 P1-2③,配合防火墙把 16000-16999 收口) ----
# 单 IP 限速(FAIL_LIMIT 5 次/15min)挡不住"伪造海量源 IP"的分布式爆破:攻击者每次
# 换一个假 X-Real-IP 就是一张新桶。这里跨 IP 汇总:15 分钟滚动窗口内 /verify 的
# TOTP 失败总数超过阈值 → 熔断,所有 /verify 直接 429(与 IP 无关)。
# 内存计数即可,进程重启清零;结构自 bounding:窗口一过整体清零,不会无限增长。
VERIFY_GLOBAL_WINDOW = 15 * 60   # 统计窗口(秒),与单 IP 冻结时长一致
VERIFY_GLOBAL_FAIL_LIMIT = 200   # 窗口内全局失败上限,超过即熔断
_verify_global = {"count": 0, "ts": 0.0}   # count:窗口内失败数;ts:窗口起点


def _verify_global_window_check_locked(now):
    """持锁判定当前窗口:过期则重置(惰性),返回 (count, tripped)。"""
    if now - _verify_global["ts"] > VERIFY_GLOBAL_WINDOW:
        _verify_global["count"] = 0
        _verify_global["ts"] = now
    return _verify_global["count"], _verify_global["count"] > VERIFY_GLOBAL_FAIL_LIMIT


def verify_global_tripped():
    """/verify 入口先问一次:熔断中所有请求直接 429。"""
    with _gate_lock:
        _, tripped = _verify_global_window_check_locked(time.time())
        return tripped


def verify_global_fail_bump():
    """每次 TOTP/verify 失败调用:计入全局窗口。"""
    with _gate_lock:
        _verify_global_window_check_locked(time.time())
        _verify_global["count"] += 1


def claim_allowed(ip):
    """配对 claim 端点按 IP 限速(有界表):grant 本身 256 位不可爆破,
    限速只为挡住脚本刷屏与无意义的链接探测。"""
    now = time.time()
    with _gate_lock:
        for k in [k for k, r in _claim_hits.items() if now - r[1] > CLAIM_WINDOW]:
            _claim_hits.pop(k, None)
        rec = _claim_hits.get(ip)
        if rec is None:
            if len(_claim_hits) >= FAIL_TABLE_MAX:
                return False
            _claim_hits[ip] = [1, now]
            return True
        if now - rec[1] > CLAIM_WINDOW:
            rec[0], rec[1] = 1, now
            return True
        rec[0] += 1
        _claim_hits.move_to_end(ip)
        return rec[0] <= CLAIM_LIMIT


# ---- 一次性配对 grant(先删后验;创建仅限 loopback + 无隧道转发头) ----

def pair_create(ttl=PAIR_GRANT_TTL, max_live=PAIR_MAX_LIVE, prefix="", uses=1, kind="pair"):
    """生成配对 grant(默认 60s;uses 指定可被扫码/消费的次数,默认 1 次)。
    仅本机直连可调用(双门禁)。
    kind 区分 'pair'(临时配对) / 'long_pair'(App 长期配对)。
    判断种类必须用 kind 字段,不能靠前缀字符——普通随机码首位 1/64 概率恰好是 'L',
    靠前缀判断会把临时码误判成长期配对,绕过 2FA(安全债 C-01)。
    max_live 按 kind 分别计数:临时配对 8 个上限,长期配对 32 个上限,互不影响。"""
    grant = prefix + _secrets.token_urlsafe(32)
    now = time.time()
    try:
        uses = max(1, min(50, int(uses)))
    except (TypeError, ValueError):
        uses = 1
    with _gate_lock:
        for g in [g for g, rec in _grants.items() if rec.get("exp", 0) <= now]:
            _grants.pop(g, None)
        _grants[grant] = {"exp": now + ttl, "uses": uses, "remaining": uses, "kind": kind}
        # 只淘汰同种 kind 的最老 grant,不同种互不影响
        same_kind = [g for g, rec in _grants.items() if rec.get("kind") == kind]
        while len(same_kind) > max_live:
            oldest = same_kind.pop(0)
            _grants.pop(oldest, None)
    _dump_grants()
    return grant


def pair_create_long():
    """生成手机 App 长期配对 grant(7 天有效,一次性消费)。
    kind='long_pair' 标记:claim 时识别为长期配对,直接登记设备会话+签发 bc-gate cookie(免 2FA)。"""
    return pair_create(ttl=LONG_PAIR_GRANT_TTL, max_live=LONG_PAIR_MAX_LIVE, prefix="L", kind="long_pair")


def pair_claim(grant, devid=""):
    """消费 grant:有效则剩余次数 -1,用尽或过期即删除。返回 True 表示有效。

    注意 _dump_grants 内部会取 _gate_lock,必须在锁外调用(否则死锁)。

    幂等回执（2026-11-24）：这是「先删后验」——手机在弱网/隧道抖动下丢掉 302
    响应时，重试只会看到「配对链接已失效」，用户得跑到电脑前重新生成二维码
    （kb/06 记录过这类投诉）。给同一个 devid 在 PAIR_RECEIPT_TTL 内留一条回执，
    重试可直接拿回同一次授权结果。

    安全边界（想放宽之前先读）：
      - 回执**只对同一 devid 生效**：别人拿同一个 grant 串重放仍然被拒；
      - 回执只换回「已授权」这个事实，不延长会话有效期、不提升任何权限；
      - 回执 PAIR_RECEIPT_TTL 后自动过期，且不会再签发新 grant。
    devid 为空（老客户端/浏览器无 devid）时不写回执，行为与改前完全一致。
    """
    now = time.time()
    ok = False
    touched = False
    with _gate_lock:
        rec = _grants.get(grant)
        if rec is not None:
            touched = True
            if rec.get("exp", 0) <= now:
                _grants.pop(grant, None)          # 过期:删掉
            else:
                rec["remaining"] = int(rec.get("remaining", 1)) - 1
                ok = True
                if rec["remaining"] <= 0:
                    _grants.pop(grant, None)      # 次数用尽:删掉（回执另存）
    if touched:
        _dump_grants()
    # 成功消费才记回执；失败/过期不记（避免给"猜 grant"的人留下可观测差异）
    if ok and devid:
        _pair_receipt_put(grant, devid, (rec or {}).get("kind", "pair"))
    return ok


def _pair_receipt_lookup(grant, devid):
    """查「已消费 grant」的回执：同一 devid 命中则返回记录（幂等），否则 None。

    独立存储（不回写 _grants）：_grants 是待消费队列，回执只是历史事实，
    混在一起会让「剩余次数」语义变脏。
    """
    if not grant or not devid:
        return None
    now = time.time()
    key = (str(grant)[:96], str(devid)[:64])
    with _pair_receipt_lock:
        rec = _pair_receipts.get(key)
        if rec is None:
            return None
        if rec.get("exp", 0) <= now:
            _pair_receipts.pop(key, None)
            return None
        return dict(rec)


def _pair_receipt_put(grant, devid, kind):
    """登记一次成功领取的回执（同 key 覆盖，只留最新）。"""
    if not grant or not devid:
        return
    now = time.time()
    key = (str(grant)[:96], str(devid)[:64])
    with _pair_receipt_lock:
        # 顺手清过期，防无界增长
        for k in [k for k, v in _pair_receipts.items() if v.get("exp", 0) <= now]:
            _pair_receipts.pop(k, None)
        _pair_receipts[key] = {"exp": now + PAIR_RECEIPT_TTL, "kind": kind,
                               "devid": str(devid)[:64], "at": int(now)}
        while len(_pair_receipts) > PAIR_RECEIPT_MAX:
            _pair_receipts.popitem(last=False)


# ---- 配对状态显式口径(kb/06 #60,2026-12-07,借鉴 dsh-bridge-next 显式状态机)----
# grant 的「活着/用尽/过期」此前靠 remaining/exp 隐式推导,消费方各推各的;
# 现在给出唯一状态枚举,pair_status 下发 status 字段,消费方不要再自己推导。
# 「不隐式重放」纪律:过期/用尽的 grant 绝不在服务端自动重发或续期;
# 恢复路径只有一条——用户显式重新生成二维码(pair_create 只由面板/CLI 触发)。
PAIR_STATUS_WAITING = "waiting"      # 存在、未过期、还有剩余次数(可被扫码消费)
PAIR_STATUS_CONSUMED = "consumed"    # 剩余次数用尽(记录已删;回执窗口内可幂等重放)
PAIR_STATUS_EXPIRED = "expired"      # 已过期(记录删除)
PAIR_STATUS_MISSING = "missing"      # 不存在/已删除/非法输入

# claim 拒绝错误码唯一登记表(X-Gate-Claim-Err 头的合法取值;App 按码分档文案)。
# 新增拒绝路径必须先在此登记;未登记码由 _claim_deny 归一化为 link_invalid,
# 防止「错误码满天飞、App 分档文案全落空」的口径漂移(kb/06 #50 的延续)。
CLAIM_ERR_CODES = frozenset({
    "too_many_attempts",   # claim IP 限速
    "expired_or_used",     # grant 过期/次数用尽
    "wrong_instance",      # 配对码属于另一台电脑(inst 不匹配)
    "not_initialized",     # 链路密钥未生成(未跑过 start/nginx)
    "link_invalid",        # 链接非法/签名不符/兜底
    "rate_limited",        # 全局限速(预留)
    "not_bound",           # 账号未绑定(webpair 首连竞态提示)
    "app_unverified",      # E2(2026-12-10):App 签名指纹校验开启且未通过(app_verify_enabled)
    "bc_gate_mint_failed", # 2026-12-12:claim 受理但种 bc-gate 会话失败(缺 link_secret/内部异常)
    # ---- webpair(同账号网页一键配对,2026-12-19 补登记) ----
    # 闸机 _gate_webpair_claim 会发出这 6 个码,此前没登记 → App 按头分档全落空。
    "bad_ticket",          # 票据格式/解码失败/超长效期(伪造)
    "bad_sig",             # 票据签名无效
    "expired",             # 票据过期(60s+宽限)
    "wrong_port",          # 票据端口与本机 remote_port 不符
    "disabled",            # 电脑端总开关 webpair_enabled 未开
    "replay",              # 票据 nonce 已消费(一次性)
})


def grant_status(grant, now=None):
    """把 grant 映射成显式状态(只读,不消费、不落盘)。绝不抛。"""
    try:
        now = time.time() if now is None else float(now)
        rec = _grants.get(grant)
        if rec is None:
            return PAIR_STATUS_MISSING
        if float(rec.get("exp", 0) or 0) <= now:
            return PAIR_STATUS_EXPIRED
        if int(rec.get("remaining", 1) or 0) <= 0:
            return PAIR_STATUS_CONSUMED
        return PAIR_STATUS_WAITING
    except Exception:
        return PAIR_STATUS_MISSING


def pair_status(grant):
    """查询 grant 当前状态(供本地面板轮询:检测到有人扫码后自动换码)。

    kb/06 #60:额外下发显式 status(PAIR_STATUS_*),消费方按状态机取值分支,
    不要再用 exists/remaining 自行推导(两处推导迟早不同步)。"""
    now = time.time()
    dropped = False
    with _gate_lock:
        rec = _grants.get(grant)
        if rec is not None and rec.get("exp", 0) <= now:
            _grants.pop(grant, None)
            dropped = True
            rec = None
        row = {"ok": True, "exists": rec is not None,
               "uses": int(rec.get("uses", 1)) if rec else 0,
               "remaining": int(rec.get("remaining", 1)) if rec else 0,
               "exp": rec.get("exp", 0) if rec else 0,
               "kind": rec.get("kind", "pair") if rec else "",
               "status": PAIR_STATUS_WAITING if rec else PAIR_STATUS_MISSING}
    # 轮询很频繁,只有真的清掉了过期项才落盘(锁外调用,防死锁)
    if dropped:
        row["status"] = PAIR_STATUS_EXPIRED
        _dump_grants()
    return row


# ---- 引导链接:HMAC 签名 + 过期时间(gate 侧校验,替代 nginx 静态密钥比较) ----

def _bootstrap_secret():
    """R-19：bootstrap 独立的本地签名密钥，不再复用 link_secret。

    link_secret 在服务器 nginx conf 也有副本，沦陷即可伪造引导链接；本字段只在
    闸机 state 里生成和读取。切换后旧 link_secret 签名链接自然失效，不能用于
    「兼容过渡期」继续放行，否则沦陷路径会永久保留。
    """
    try:
        current = read_state().get("bootstrap_secret")
        if current:
            return current
    except Exception:
        pass
    cand = _secrets.token_hex(32)
    # setdefault 的返回值是「密钥本身」(不管本次是否新建);mutator 必须返回整个 state
    # dict,不能把候选字符串当成 update_state 的覆盖值。2027-01-01 实测首次生成时
    # `setdefault(...) or x` 返回的就是 cand 字符串 → 触发「mutator 返回 str」警告
    # (update_state 兜底没毁 state,但告警必须消掉)。
    def _ensure_bootstrap_secret(x):
        x.setdefault("bootstrap_secret", cand)
        return x

    st = update_state(_ensure_bootstrap_secret)
    return st.get("bootstrap_secret") or cand

def _b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _b64u_dec(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def make_bootstrap_token(link_secret, ttl_seconds=86400, uses=1):
    """生成带过期时间与使用次数的引导 token:payload.exp + payload.u + HMAC-SHA256(link_secret)。
    比静态 link_secret 强的地方:URL 泄漏后只在 TTL 内可用,过期即自动失效;
    uses 限定可兑换次数(0=不限,缺省 1 次即"一次性"),由闸机侧记账强制执行。"""
    payload = {"v": 1, "exp": int(time.time()) + int(ttl_seconds),
               "n": _secrets.token_urlsafe(8), "u": int(uses)}
    body = _b64u(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64u(hmac.new(_bootstrap_secret().encode(), body.encode(), hashlib.sha256).digest())
    return body + "." + sig


def verify_bootstrap_token(link_secret, token, now=None):
    """校验引导 token:先验签名(定长比较)再验过期。返回 payload 或 None。"""
    if not token or "." not in token:
        return None
    body, _, sig = token.partition(".")
    if not body or not sig:
        return None
    expect = _b64u(hmac.new(_bootstrap_secret().encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(expect, sig):
        return None
    try:
        payload = json.loads(_b64u_dec(body))
    except Exception:
        return None
    if not isinstance(payload, dict) or payload.get("v") != 1:
        return None
    if int(payload.get("exp", 0)) <= int(now if now is not None else time.time()):
        return None
    return payload


# ---- 引导链接使用次数记账(单次/限次)----
# 记账键 = token 里的随机 nonce(n),与链接一一对应;记录在有效期内保留,
# 用完也不立即删,这样重复扫码能提示"已用完"而不是笼统的"无效"。

BOOTSTRAP_FILE = HERE / "browserctl_bootstrap.json"
_bootstrap_lock = threading.Lock()
_bootstrap = {}          # nonce -> {"used": int, "exp": int, "u": int}

# 本地管理令牌:把「loopback 即管理员」降级为「loopback + 持有令牌」。
# 同用户的恶意程序仍然能读这个文件(Windows 单用户下无法根治),但能挡住:
# 其它用户的进程、沙箱里跑的其他智能体会话、被误开放到 0.0.0.0 的转发。
ADMIN_TOKEN_FILE = HERE / "browserctl_admin_token"


def admin_token(create=True):
    """读取(必要时创建)本地管理令牌,0600,不入库。"""
    try:
        tok = ADMIN_TOKEN_FILE.read_text(encoding="utf-8").strip()
        if len(tok) >= 32:
            return tok
    except Exception:
        pass
    if not create:
        return ""
    tok = os.urandom(24).hex()
    tmp = ADMIN_TOKEN_FILE.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(tok)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, ADMIN_TOKEN_FILE)
    harden_file_perms(ADMIN_TOKEN_FILE)
    return tok


def _load_bootstrap():
    """启动时恢复使用计数;已过期的记录直接丢弃(链接本身也已失效)。"""
    try:
        rows = json.loads(BOOTSTRAP_FILE.read_text(encoding="utf-8"))
    except Exception:
        return 0
    if not isinstance(rows, dict):
        return 0
    now = time.time()
    with _bootstrap_lock:
        for nonce, rec in rows.items():
            if not isinstance(rec, dict):
                continue
            if float(rec.get("exp") or 0) <= now:
                continue
            _bootstrap[str(nonce)] = {"used": int(rec.get("used") or 0),
                                      "exp": int(rec.get("exp") or 0),
                                      "u": int(rec.get("u") or 1)}
    return len(_bootstrap)


def _dump_bootstrap():
    """原子写(tmp + os.replace);只落未过期记录,避免文件无限增长。"""
    try:
        now = time.time()
        with _bootstrap_lock:
            rows = {k: dict(v) for k, v in _bootstrap.items()
                    if float(v.get("exp") or 0) > now}
        tmp = BOOTSTRAP_FILE.with_suffix(".json.tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False)
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        os.replace(tmp, BOOTSTRAP_FILE)
    except Exception:
        pass


def _prune_bootstrap():
    """丢弃已过期记录(housekeeping 周期调用)。"""
    now = time.time()
    with _bootstrap_lock:
        dead = [k for k, v in _bootstrap.items() if float(v.get("exp") or 0) <= now]
        for k in dead:
            _bootstrap.pop(k, None)
    return len(dead)


def bootstrap_consume(nonce, exp, uses):
    """原子地消耗一次配额,返回 (ok, used, limit)。

    uses<=0 表示不限次数(不记账)。限次链接用完后记录仍保留,
    以便重复扫码时给出"已用完(used/limit)"的准确提示。
    """
    if uses <= 0:
        return True, 0, 0
    with _bootstrap_lock:
        rec = _bootstrap.get(nonce)
        if rec is None:
            rec = {"used": 0, "exp": int(exp), "u": int(uses)}
            _bootstrap[nonce] = rec
        limit = int(rec.get("u") or uses)
        if int(rec.get("used") or 0) >= limit:
            return False, int(rec.get("used") or 0), limit
        rec["used"] = int(rec.get("used") or 0) + 1
        used = rec["used"]
    _dump_bootstrap()
    return True, used, limit
# ---- 在线设备会话:落盘给插件读取 + 定向/全部踢下线 ----

SESSIONS_FILE = HERE / "browserctl_sessions.json"
EVENTS_FILE = HERE / "browserctl_events.json"
BLACKLIST_FILE = HERE / "browserctl_blacklist.json"
DEVICES_FILE = HERE / "browserctl_devices.json"
GRANTS_FILE = HERE / "browserctl_grants.json"
# 2026-11-16 日志扩容:60→300。历史 60 条在「宽容期无签名」这类高频事件下几分钟就被
# 冲光(面板上一整屏都是同一条),300 条 ≈ 一天低频使用量,文件 ~50KB 仍在原子写舒适区。
# devsig 已另行 60s 降噪+分类(见 _dev_sig_verify),配 cat 字段后日志页签按类分屏。
_EVENTS_MAX = 300

# ---- App 发布管理（APK 上传/版本配置/更新公告）----
APP_DIR = HERE / "browserctl_app"
APP_CONFIG_FILE = APP_DIR / "release_config.json"

APP_DEFAULT_CONFIG = {
    "enabled": False,
    "latest_version_name": "",
    "latest_version_code": 0,
    "min_supported_version_code": 0,
    "download_url": "",
    "release_notes": "",
    "force_update_message": "",
    "created_at": 0,
    "updated_at": 0,
}


def _app_config_read():
    """读取 App 发布配置。"""
    try:
        return json.loads(APP_CONFIG_FILE.read_text(encoding="utf-8"))
    except Exception:
        return dict(APP_DEFAULT_CONFIG)


def _app_config_write(config):
    """原子写 App 发布配置。"""
    APP_DIR.mkdir(parents=True, exist_ok=True)
    config["updated_at"] = int(time.time() * 1000)
    tmp = APP_CONFIG_FILE.with_suffix(".json.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(config, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, APP_CONFIG_FILE)


def _app_apks_list():
    """列出已上传的 APK 文件列表。"""
    APP_DIR.mkdir(parents=True, exist_ok=True)
    apks = []
    for f in sorted(APP_DIR.glob("*.apk"), key=lambda x: x.stat().st_mtime, reverse=True):
        st = f.stat()
        apks.append({
            "filename": f.name,
            "size": st.st_size,
            "mtime_ms": int(st.st_mtime * 1000),
            "url": "/browserctl-gate/app/download/" + f.name,
        })
    return apks


def _app_apk_delete(filename):
    """删除已上传的 APK 文件。"""
    safe_name = Path(filename).name
    if ".." in safe_name or "/" in safe_name:
        return False
    target = APP_DIR / safe_name
    if target.exists() and target.suffix.lower() == ".apk":
        target.unlink()
        return True
    return False


def _app_parse_version_from_filename(filename):
    """从文件名中解析版本号，例如 taoyuan-5.1.1.apk -> ("5.1.1", 50101)。"""
    m = re.search(r"(\d+)\.(\d+)\.(\d+)", filename)
    if m:
        version_name = m.group(0)
        version_code = int(m.group(1)) * 10000 + int(m.group(2)) * 100 + int(m.group(3))
        return version_name, version_code
    return "", 0


# ---- 文件卡片「下载」端点的名字解析 ----
# 客户端(手机卡片上的下载按钮)只带文件名,不带路径 —— 由闸机在几个白名单根里
# 找「最新同名文件」,天然没有目录穿越。找不到就 404,绝不猜路径。
# 工作区里跳过构建产物/临时目录(未签名中间产物 app-release.apk 也藏在 build/ 下,
# 绝不能让"同名优先"把它发出去);DSH 附件库 v1/files/<前缀>/<摘要>/<名字> 是
# 聊天里附带文件的硬链接引用路径,名字就落在路径里,直接按名字命中。
_DL_PRUNE_DIRS = {
    ".git", ".gradle", ".claude", ".dsh-vision-router", ".playwright-cli",
    ".vscode", ".idea", "node_modules", "__pycache__", "gradle", "build",
    "venv", ".venv", "_dsh_tmp", "_shots", "_shots_new", "chrome-profile",
    "acl-recovery", "extracted", "npm-cache", "mobile_verify", "e2e-ui-data",
    "data", "codeslots", "browserctl_app",
}
_DL_MIME = {
    ".apk": "application/vnd.android.package-archive",
    ".aab": "application/vnd.android.package-archive",
    ".jar": "application/java-archive",
    ".zip": "application/zip", ".7z": "application/x-7z-compressed",
    ".rar": "application/x-rar-compressed", ".gz": "application/gzip",
    ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
    ".bmp": "image/bmp", ".avif": "image/avif", ".ico": "image/x-icon",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
    ".log": "text/plain; charset=utf-8", ".json": "application/json",
    ".csv": "text/csv", ".mp4": "video/mp4", ".mp3": "audio/mpeg",
}
# 凭据拒绝名单（2026-11-08 收紧）：白名单根是整个工作区，而根下躺着一族
# 等同访问凭据的运行态/密钥文件（state 里有 totp_secret/link_secret、admin_token、
# secrets 里有 SSH/frp 口令、grants 是有效配对令牌、frpc.toml 里有 frp token）。
# 已配对设备虽属半信任，但绝不能由这个端点按名字点名拉走 —— 一律 404。
_DL_DENY_BASENAMES = {
    "keystore.properties", ".secret", ".git-credentials", ".htpasswd", ".npmrc",
    # R-2：浏览器/系统凭据库的文件名并不都带密钥扩展名，不能只按
    # browserctl_*/.pem/.key 家族过滤。覆盖 Chrome/Edge/Firefox/Windows 常见落点。
    "cookies", "login data", "web data", "cookies.sqlite", "credentials",
    "history", "history.sqlite", "places.sqlite", "formhistory.sqlite",
    "logins.json", "key4.db", "cert9.db",
}
_DL_DENY_EXTS = {".jks", ".keystore", ".p12", ".pfx", ".pem", ".key", ".env",
                 ".sqlite", ".sqlite3"}
_DL_DENY_STEMS = {"id_rsa", "id_ed25519", "id_ecdsa"}
# 「取文件」目录列表上限(2026-11-27):单次最多返回的条目数,超出带 truncated 标记,
# 防超大目录(node_modules 等)把闸机线程和手机渲染一起拖死。
_FILES_LIST_MAX = 2000
# 「取文件」缩略图缓存(2026-11-28):进程内 LRU,键=(路径,mtime,宽),值=JPEG 字节;
# 键含 mtime,文件一变自动失效。上限 150 张 × ~40KB ≈ 6MB 内存封顶。
_THUMB_CACHE = {}
_THUMB_CACHE_ORDER = []
_THUMB_CACHE_MAX = 150
_THUMB_LOCK = threading.Lock()
_THUMB_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}
_PREVIEW_PAGE_EXTS = {
    ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif", ".ico", ".svg",
    ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".csv", ".tsv",
    ".html", ".htm", ".md", ".markdown", ".txt", ".log", ".json", ".xml",
    ".yml", ".yaml", ".ini", ".cfg", ".conf", ".toml", ".properties",
    ".py", ".js", ".mjs", ".cjs", ".ts", ".jsx", ".tsx", ".css", ".scss", ".less",
    ".vue", ".svelte", ".java", ".kt", ".c", ".h", ".cpp", ".hpp", ".cc", ".cs",
    ".go", ".rs", ".rb", ".php", ".pl", ".lua", ".sh", ".bash", ".zsh", ".bat",
    ".cmd", ".ps1", ".sql", ".r", ".m", ".swift", ".dart", ".gradle", ".cmake",
    ".mk", ".srt", ".vtt", ".ass", ".tex", ".bib", ".graphql", ".proto", ".tf",
}


# 限额口径对齐 native(documentpreview/src/config.ts:excel maxBytes=16MB、
# maxCells=250k),文本分页每页 1000 行由前端「加载更多」翻页。
_TEXT_PAGE_LINES = 1000          # 每页行数
_TEXT_MAX_LINES = 200_000        # 全文件行数上限,超出按 eof 截断
_TEXT_MAX_LINE_CHARS = 2000      # 单行截断(防 minified 超长行卡死渲染)
_TEXT_MAX_BYTES = 64 * 1024 * 1024
_DOC_MAX_BYTES = 16 * 1024 * 1024
_DOC_MAX_SHEETS = 8
_DOC_MAX_ROWS = 500
_DOC_MAX_COLS = 40
_DOC_MAX_CELLS = 250_000
_DOCX_MAX_PARAS = 5000
_PDFJS_DIR = PWA_DIR / "pdfjs"   # 内嵌 pdf.js(legacy build,插件离线自带)
_PDFJS_MIME = {
    "pdf.min.mjs": "text/javascript; charset=utf-8",
    "pdf.worker.min.mjs": "text/javascript; charset=utf-8",
    "polyfill.js": "text/javascript; charset=utf-8",
}
_PDFVIEW_HTML = r"""<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>预览</title>
<style>
html,body{margin:0;height:100%;background:#1a1a1e;color:#e8e8ec;font-family:system-ui,-apple-system,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif}
#vp{position:absolute;inset:0;overflow:auto;-webkit-overflow-scrolling:touch}
/* —— 缩放胶囊（对齐 primitives/ZoomControls）—— */
#pill{position:fixed;left:50%;bottom:calc(14px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);display:flex;align-items:center;gap:2px;padding:4px 6px;border:.5px solid rgba(255,255,255,.16);border-radius:16px;background:rgba(35,35,36,.97);color:#f1f2f4;font-size:12px;line-height:18px;box-shadow:0 8px 24px rgba(0,0,0,.37),0 2px 5px rgba(0,0,0,.21);z-index:6}
#pill button{border:0;background:none;color:inherit;font-size:14px;font-weight:600;height:28px;min-width:28px;border-radius:9px;cursor:pointer;font-family:inherit;display:flex;align-items:center;justify-content:center;gap:2px}
#pill button:disabled{opacity:.4}
#pill button:active{background:rgba(255,255,255,.12)}
#pill .percent{display:inline-flex;align-items:center;justify-content:center;gap:2px;min-width:58px;padding:0 6px;font-variant-numeric:tabular-nums}
#pill .percent i{font-style:normal;font-size:9px;opacity:.7}
#zmenu{position:fixed;left:50%;bottom:calc(52px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);background:rgba(35,35,36,.97);border:.5px solid rgba(255,255,255,.16);border-radius:16px;padding:4px;display:none;z-index:7;box-shadow:0 8px 24px rgba(0,0,0,.37);min-width:112px}
#zmenu.open{display:block}
#zmenu button{display:block;width:100%;text-align:left;border:0;background:none;color:#f1f2f4;font-size:12.5px;padding:8px 12px;border-radius:8px;cursor:pointer;font-family:inherit}
#zmenu button.sel{color:#7cabf8;font-weight:600}
#zmenu hr{border:0;border-top:.5px solid rgba(255,255,255,.12);margin:4px 0}
/* —— 文本页（行号 + 续读）—— */
.textbody{position:relative;min-height:100%;padding:10px 0 24px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,'PingFang SC','Microsoft YaHei',monospace;font-size:12px;line-height:1.6;color:#e8e8ec;white-space:pre;overflow-anchor:none}
.textbody.wrap{white-space:pre-wrap;word-break:break-word}
.textbody .ln{display:inline-block;width:52px;padding-right:12px;text-align:right;color:rgba(232,232,236,.38);user-select:none;vertical-align:top}
.more{display:block;margin:8px auto 18px;height:32px;padding:0 18px;border:.5px solid rgba(255,255,255,.2);border-radius:12px;background:rgba(53,54,56,.9);color:#e8e8ec;font-size:12.5px;cursor:pointer;font-family:inherit}
.status{display:flex;gap:8px;align-items:center;padding:12px;color:#9a9aa4;font-size:13px}
.status button{height:32px;padding:0 14px;border:.5px solid rgba(255,255,255,.2);border-radius:12px;background:none;color:#e8e8ec;font-size:12.5px;cursor:pointer;font-family:inherit}
/* —— 图片 —— */
.imgwrap{position:absolute;inset:0;overflow:auto;touch-action:none}
.imgwrap img{transform-origin:0 0;user-select:none;-webkit-user-drag:none}
/* —— 结构化文档(xlsx/csv/tsv/docx,2026-12-04)—— */
.docwrap{position:absolute;inset:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 8px}
.chip{border:.5px solid rgba(255,255,255,.2);background:rgba(53,54,56,.9);color:#e8e8ec;font-size:12px;line-height:18px;padding:5px 12px;border-radius:999px;cursor:pointer;font-family:inherit}
.chip.on{background:#2f6feb;border-color:#2f6feb;color:#fff;font-weight:600}
.tablescroll{overflow:auto;border:.5px solid rgba(255,255,255,.14);border-radius:10px;background:#202126;max-height:100%}
table.grid{border-collapse:collapse;font-size:12px;line-height:1.5;min-width:100%}
.grid th,.grid td{border:.5px solid rgba(255,255,255,.1);padding:5px 9px;text-align:left;vertical-align:top;white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis;color:#e8e8ec}
.grid th{position:sticky;top:0;background:#2a2b30;font-weight:600;z-index:1}
.docx .para{margin:0 0 10px;font-size:13.5px;line-height:1.75;color:#e8e8ec;word-break:break-word}
.docnote{margin:10px 2px;color:#9a9aa4;font-size:12px}
/* —— HTML / Markdown（与原生预览相同的只读展示）—— */
.htmlwrap{height:100%;display:flex;flex-direction:column}
.htmlframe{display:block;width:100%;height:100%;min-height:0;flex:1 1 auto;border:0;background:#fff}
.mdwrap{max-width:860px;margin:0 auto;padding:22px 20px 48px;color:#e8e8ec;font-size:14px;line-height:1.75;word-break:break-word}
.mdwrap h1,.mdwrap h2,.mdwrap h3,.mdwrap h4{line-height:1.35;margin:1.2em 0 .55em}
.mdwrap h1{font-size:25px}.mdwrap h2{font-size:21px}.mdwrap h3{font-size:18px}
.mdwrap p{margin:.65em 0}.mdwrap a{color:#7cabf8;text-decoration:underline}
.mdwrap code{padding:2px 5px;border-radius:5px;background:#2b2c32;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.92em}
.mdwrap pre{overflow:auto;padding:13px;border-radius:10px;background:#202126;border:.5px solid rgba(255,255,255,.14)}
.mdwrap pre code{padding:0;background:none}
.mdwrap blockquote{margin:.8em 0;padding:2px 0 2px 13px;border-left:3px solid #4a5568;color:#b8b8c2}
.mdwrap li{margin:.25em 0}.mdwrap hr{border:0;border-top:.5px solid rgba(255,255,255,.18);margin:20px 0}
/* —— 布局模式（对齐 ZoomViewport.module.css）—— */
.frame[data-zoom-mode="fit-width"] .surface{width:min(var(--zw),100%)}
.frame[data-zoom-mode="fixed"] .surface{width:calc(var(--zw) * var(--zoom))}
.surface{margin:0 auto}
@media (hover:none),(pointer:coarse){#pill{opacity:1}}
</style></head>
<body>
<div id="vp"></div>
<div id="pill"><button id="zo" aria-label="缩小">&minus;</button><button id="zm" aria-label="缩放"><span id="zv">100%</span> <i style="font-style:normal;font-size:9px;opacity:.7">&#9662;</i></button><button id="zi" aria-label="放大">+</button></div>
<div id="zmenu"></div>
<div id="load" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#9a9aa4;font-size:13px">正在加载…</div>
<div id="err" style="position:absolute;inset:0;display:none;align-items:center;justify-content:center;flex-direction:column;gap:12px;color:#9a9aa4;font-size:13px;text-align:center;padding:20px"></div>
<script type="module" src="pdfjs/polyfill.js?v=2"></script>
<script type="module">
const PATH = __PATH__;
const DZ = {min:0.25, max:4, step:0.25, presets:[0.25,0.5,1,1.5,2]};
const vp = document.getElementById('vp');
const load = document.getElementById('load');
const err = document.getElementById('err');
const zv = document.getElementById('zv');
const zmenu = document.getElementById('zmenu');
const EXT = (PATH.split('.').pop() || '').toLowerCase();
const IMG = ['png','jpg','jpeg','webp','gif','bmp','avif','svg','ico'];
/* Office 与 DSH 原生一致先转 PDF；CSV/TSV 保留轻量表格预览。 */
const OFFICE = ['doc','docx','ppt','pptx','xls'];
const DOC = ['xlsx','csv','tsv'];
const HTML = ['html','htm'];
const MD = ['md','markdown'];
const KIND = IMG.includes(EXT) ? 'image' : (EXT === 'pdf' ? 'pdf'
  : (OFFICE.includes(EXT) ? 'office' : (DOC.includes(EXT) ? 'doc'
  : (HTML.includes(EXT) ? 'html' : (MD.includes(EXT) ? 'md' : 'text')))));
const bridge = window.DshPreviewBridge || null;
let zoom = 1, fitZoom = 1, mode = 'fit-width';
let pdf = null, pdfPages = 0, rendered = new Set(), busy = new Set(), baseW = {};
let renderSeq = 0, textPages = {}, textEof = false, textBusy = false, textLines = 0;
function fail(m){ load.style.display='none'; err.style.display='flex'; err.textContent=m;
  const b=document.createElement('button'); b.textContent='重试'; b.style.cssText='height:32px;padding:0 14px;border:.5px solid rgba(255,255,255,.2);border-radius:12px;background:none;color:#e8e8ec;font-size:12.5px;cursor:pointer;font-family:inherit';
  b.addEventListener('click',()=>location.reload()); err.appendChild(b); }
/* 相对路径回退一级(页面位于 /browserctl-gate/files/pdfview,目录=…/files/,../
   落在 …/browserctl-gate/)。曾写成 ../../ 多回退一级 → 浏览器发出 /file、/files/*
   → 闸机路由不匹配(file 端点精确匹配 /browserctl-gate/file) → 反代 DSH 吃 401
   → pdf.js 抛 Invalid PDF structure,弹层中间只剩一行报错(2026-12-07 实锤修复)。 */
function bytesUrl(){ return new URL('../file', location).href + '?path=' + encodeURIComponent(PATH); }
function officeUrl(){ return new URL('../files/officepdf', location).href + '?path=' + encodeURIComponent(PATH); }
function textUrl(page){ return new URL('../files/text', location).href + '?path=' + encodeURIComponent(PATH) + '&page=' + page; }
/* —— 缩放胶囊 —— */
function stepped(z,d){ const step = d===-1 ? Math.ceil(z/DZ.step-1e-9)-1 : Math.floor(z/DZ.step+1e-9)+1;
  return Math.min(DZ.max, Math.max(DZ.min, step*DZ.step)); }
function setZoom(next){ next = Math.min(DZ.max, Math.max(DZ.min, next)); zoom = next;
  zv.textContent = Math.round(next*100)+'%';
  const f = document.querySelector('.frame'); if (f) f.style.setProperty('--zoom', String(next)); }
document.getElementById('zi').addEventListener('click',()=>setZoom(stepped(zoom,1)));
document.getElementById('zo').addEventListener('click',()=>setZoom(stepped(zoom,-1)));
document.getElementById('zm').addEventListener('click',()=>{ if(zmenu.classList.contains('open')){zmenu.classList.remove('open');return;}
  let h='<button data-z="fit"'+(mode==='fit-width'?' class="sel"':'')+'>适应宽度</button><hr>';
  DZ.presets.forEach(v=>{ h+='<button data-z="'+v+'"'+(mode==='fixed'&&Math.abs(zoom-v)<1e-9?' class="sel"':'')+'>'+Math.round(v*100)+'%</button>'; });
  zmenu.innerHTML=h; zmenu.classList.add('open'); });
zmenu.addEventListener('click',e=>{ const b=e.target.closest('button'); if(!b) return; zmenu.classList.remove('open');
  const v=b.getAttribute('data-z'); if(v==='fit'){ mode='fit-width'; applyFit(); } else { mode='fixed'; setZoom(parseFloat(v)); } });
/* —— 渲染器分派 —— */
try {
  if (KIND === 'image') renderImage();
  else if (KIND === 'pdf') await renderPdf();
  else if (KIND === 'office') {
    load.textContent='正在转换 Office 文档，首次可能需要一分钟…';
    await renderPdf(officeUrl());
  }
  else if (KIND === 'doc' || KIND === 'html' || KIND === 'md') {
    document.getElementById('pill').style.display='none';
    if (KIND === 'doc') await renderDoc();
    else if (KIND === 'html') await renderHtml();
    else await renderMarkdown();
  }
  else { document.getElementById('pill').style.display='none'; await renderText(); }
} catch (e) { fail('加载失败：' + (e && e.message || e)); }
async function renderImage(){
  load.style.display='none';
  vp.innerHTML='<div class="frame imgwrap" data-zoom-mode="fit-width"><div class="surface" style="width:min(var(--zw),100%)"><img alt=""></div></div>';
  const img = vp.querySelector('img');
  img.onload = ()=>{ fitZoom = Math.min(1, Math.max(1,(vp.clientWidth-24)) / (img.naturalWidth||1));
    zoom = fitZoom; zv.textContent = Math.round(zoom*100)+'%';
    vp.querySelector('.frame').style.setProperty('--zw', (img.naturalWidth||0)+'px');
    vp.querySelector('.frame').style.setProperty('--zoom', String(zoom));
    img.style.width = Math.round((img.naturalWidth||0)*zoom)+'px'; img.style.height='auto'; };
  img.onerror = ()=>fail('图片加载失败');
  img.src = bytesUrl();
}
async function renderText(){
  const body = document.createElement('div'); body.className='textbody wrap';
  vp.appendChild(body); vp.style.overflow='auto';
  async function pull(page){
    if (textBusy) return; textBusy = true;
    try {
      const r = await fetch(textUrl(page), {cache:'no-store'});
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || ('读取失败(HTTP ' + r.status + ')'));
      if (j.binary) { fail('二进制文件不支持预览，请用下载'); return; }
      for (const line of (j.lines||[])) { textLines++;
        const row = document.createElement('div');
        const n = document.createElement('span'); n.className='ln'; n.textContent = textLines;
        row.appendChild(n); row.appendChild(document.createTextNode(line || ''));
        body.appendChild(row); }
      textEof = j.eof;
      if (!textEof) { const m=document.createElement('button'); m.className='more'; m.textContent='加载更多';
        m.addEventListener('click',()=>{ m.remove(); pull(page+1); }); body.appendChild(m); }
    } catch (e) { fail('读取失败：' + (e && e.message || e)); }
    finally { textBusy = false; }
  }
  load.style.display='none'; await pull(1);
}
/* —— 结构化文档(2026-12-04):xlsx/csv/tsv 表格 + docx 段落 —— */
function docEl(tag, cls, text){
  const d = document.createElement(tag);
  if (cls) d.className = cls;
  if (text !== undefined) d.textContent = text;
  return d;
}
function docNote(wrap, msg){ wrap.appendChild(docEl('div','docnote',msg)); }
function renderDocx(j){
  const wrap = docEl('div','docwrap docx');
  const paras = j.paragraphs || [];
  paras.forEach(p => wrap.appendChild(docEl('p','para', p || '')));
  if (j.truncated) docNote(wrap, '文档过长，仅显示前 ' + paras.length + ' 段');
  vp.appendChild(wrap);
}
function renderSheet(j){
  const wrap = docEl('div','docwrap');
  /* csv/tsv 是 {rows};xlsx 是 {sheets:[{name,rows,truncated}]} */
  const sheets = j.sheets || (j.rows ? [{name:'', rows:j.rows, truncated:j.truncated}] : []);
  let cur = 0;
  function draw(i){
    cur = i;
    const s = sheets[i] || {rows:[]};
    const box = docEl('div','sheetbox');
    if (sheets.length > 1){
      const chips = docEl('div','chips');
      sheets.forEach((sh, idx) => {
        const c = docEl('button','chip' + (idx === cur ? ' on' : ''), sh.name || ('Sheet' + (idx+1)));
        c.type = 'button';
        c.addEventListener('click', () => draw(idx));
        chips.appendChild(c);
      });
      box.appendChild(chips);
    }
    const sc = docEl('div','tablescroll');
    const t = docEl('table','grid');
    (s.rows || []).forEach((row, ri) => {
      const tr = docEl('tr');
      (row || []).forEach(cell => {
        const td = docEl(ri === 0 ? 'th' : 'td',
                         null, cell === null || cell === undefined ? '' : String(cell));
        tr.appendChild(td);
      });
      t.appendChild(tr);
    });
    sc.appendChild(t);
    box.appendChild(sc);
    if (s.truncated) docNote(box, '内容过大，仅显示前 ' + (s.rows || []).length + ' 行');
    wrap.innerHTML = '';
    wrap.appendChild(box);
  }
  if (!sheets.length) { fail('表格内容为空'); return; }
  draw(0);
  vp.appendChild(wrap);
}
async function renderDoc(){
  const docUrl = new URL('../files/doc', location).href + '?path=' + encodeURIComponent(PATH);
  let j = null, status = 0;
  try {
    const r = await fetch(docUrl, {cache:'no-store'});
    status = r.status;
    j = await r.json();
  } catch (e) { fail('读取失败：' + (e && e.message || e)); return; }
  load.style.display='none';
  if (!j || !j.ok) {
    const msg = (j && j.error) || ('读取失败(HTTP ' + status + ')');
    fail(msg + (status === 415 ? '，请用「下载」保存后查看' : ''));
    return;
  }
  if (j.kind === 'docx') renderDocx(j); else renderSheet(j);
}
async function fetchTextDocument(){
  const r = await fetch(textUrl(1), {cache:'no-store'});
  const j = await r.json();
  if (!r.ok || !j.ok) throw new Error((j && j.error) || ('读取失败(HTTP ' + r.status + ')'));
  if (j.binary) throw new Error('二进制文件不支持文本预览');
  return j;
}
async function renderHtml(){
  const j = await fetchTextDocument();
  load.style.display='none';
  const wrap = docEl('div','htmlwrap');
  const frame = document.createElement('iframe');
  frame.className = 'htmlframe'; frame.title = 'HTML 预览';
  /* allow-scripts 但不给 allow-same-origin：脚本可运行，无法读取面板/父页面。 */
  frame.setAttribute('sandbox','allow-scripts');
  frame.srcdoc = (j.lines || []).join('\n');
  wrap.appendChild(frame);
  if (!j.eof) docNote(wrap, '文件较大，仅预览前 1000 行');
  vp.appendChild(wrap);
}
function mdEsc(s){
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function markdownHtml(src){
  const lines = String(src).split('\n'), out = [];
  let inCode = false, codeBuf = [], listMode = '';
  function inline(s){
    s = mdEsc(s);
    s = s.replace(/`([^`]+)`/g,'<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g,'$1<i>$2</i>');
    s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>');
    return s;
  }
  function flushList(){ if(listMode){ out.push(listMode === 'ul' ? '</ul>' : '</ol>'); listMode=''; } }
  for (const line of lines){
    if (/^```/.test(line)){
      if (inCode){ out.push('<pre><code>'+mdEsc(codeBuf.join('\n'))+'</code></pre>'); codeBuf=[]; inCode=false; }
      else { flushList(); inCode=true; }
      continue;
    }
    if (inCode){ codeBuf.push(line); continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h){ flushList(); out.push('<h'+h[1].length+'>'+inline(h[2])+'</h'+h[1].length+'>'); continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)){ flushList(); out.push('<hr>'); continue; }
    const q = line.match(/^\s*>\s?(.*)$/);
    if (q){ flushList(); out.push('<blockquote>'+inline(q[1])+'</blockquote>'); continue; }
    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul){ if(listMode!=='ul'){ flushList(); out.push('<ul>'); listMode='ul'; } out.push('<li>'+inline(ul[1])+'</li>'); continue; }
    if (ol){ if(listMode!=='ol'){ flushList(); out.push('<ol>'); listMode='ol'; } out.push('<li>'+inline(ol[1])+'</li>'); continue; }
    if (!line.trim()){ flushList(); continue; }
    flushList(); out.push('<p>'+inline(line)+'</p>');
  }
  if (inCode && codeBuf.length) out.push('<pre><code>'+mdEsc(codeBuf.join('\n'))+'</code></pre>');
  flushList();
  return out.join('');
}
async function renderMarkdown(){
  const j = await fetchTextDocument();
  load.style.display='none';
  const wrap = docEl('div','mdwrap');
  wrap.innerHTML = markdownHtml((j.lines || []).join('\n'));
  vp.appendChild(wrap);
  if (!j.eof) docNote(wrap, '文件较大，仅渲染前 1000 行');
}
async function renderPdf(sourceUrl){
  const base = new URL('.', location).href;
  const pdfjs = await import(base + 'pdfjs/pdf.min.mjs');
  /* 旧内核(Chromium<119,如华为 ArkWeb 114)的 Worker realm 没有页面 polyfill,
     而 pdf.worker 内部同样在用 Promise.withResolvers/sumPrecise/getOrInsert——
     直接 new Worker(url) 必炸。拉 worker 源码前置同款补丁(polyfill.js 暴露的
     __bcPatchSource 已由本文件整段 self 化,worker realm 可直接执行)再造
     Blob Worker;任何一步失败回退原地址(pdf.js 自带 fake worker 兜底,
     主线程此时已被 polyfill 覆盖)。 */
  try {
    const pfSrc = await (await fetch(base + 'pdfjs/polyfill.js?v=2', {cache:'no-store'})).text();
    const wkSrc = await (await fetch(base + 'pdfjs/pdf.worker.min.mjs', {cache:'default'})).text();
    pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
      new Blob([pfSrc, String.fromCharCode(10), wkSrc], {type:'text/javascript'}));
  } catch (e) {
    pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdfjs/pdf.worker.min.mjs';
  }
  const bufResp = await fetch(sourceUrl || bytesUrl(), {cache:'no-store'});
  if (!bufResp.ok) {
    let msg = '读取失败(HTTP ' + bufResp.status + ')';
    try { const j = await bufResp.json(); if (j && j.error) msg = j.error; } catch (e) { /* PDF 字节 */ }
    throw new Error(msg);
  }
  const buf = await bufResp.arrayBuffer();
  pdf = await pdfjs.getDocument({data: buf}).promise;
  pdfPages = pdf.numPages; load.style.display='none';
  const p0 = await pdf.getPage(1); const v0 = p0.getViewport({scale:1});
  fitZoom = Math.min(1, Math.max(1,(vp.clientWidth-24)) / v0.width);
  zoom = fitZoom;
  const frame = document.createElement('div'); frame.className='frame'; frame.setAttribute('data-zoom-mode','fit-width');
  frame.style.setProperty('--zw', v0.width+'px'); frame.style.setProperty('--zoom', String(zoom));
  const body = document.createElement('div'); body.style.cssText='display:flex;flex-direction:column;gap:12px;padding:12px;background:#202126';
  frame.appendChild(body); vp.appendChild(frame);
  for (let i=1;i<=Math.min(pdfPages,300);i++){
    const pg = document.createElement('div'); pg.style.cssText='width:100%;position:relative';
    const ph = document.createElement('div'); ph.style.cssText='width:100%;aspect-ratio:'+(v0.width/v0.height)+';background:rgba(255,255,255,.05)';
    pg.appendChild(ph); body.appendChild(pg);
    lazy(pg, i, ph);
  }
  function lazy(pg, i, ph){
    const io = new IntersectionObserver(es=>{
      es.forEach(en=>{ if(en.isIntersecting){ io.disconnect(); draw(pg,i,ph); } });
    },{root:vp, rootMargin:'100% 0px'});
    io.observe(pg);
  }
  async function draw(pg,i,ph){
    if (rendered.has(i) || busy.has(i)) return; busy.add(i);
    const mySeq = renderSeq;
    try {
      const page = await pdf.getPage(i);
      const out = page.getViewport({scale: zoom * (window.devicePixelRatio||1)});
      const buf = document.createElement('canvas');
      buf.width = Math.floor(out.width); buf.height = Math.floor(out.height);
      await page.render({canvasContext: buf.getContext('2d'), viewport: out}).promise;
      if (mySeq !== renderSeq) { busy.delete(i); return; }
      const c = document.createElement('canvas');
      c.width = buf.width; c.height = buf.height;
      c.style.cssText = 'display:block;width:100%;max-width:none;height:auto;margin:0 auto;box-shadow:0 3px 14px rgba(0,0,0,.5);border-radius:3px';
      c.getContext('2d').drawImage(buf,0,0);
      pg.innerHTML=''; pg.appendChild(c); rendered.add(i);
    } catch (e2) { /* 单页失败不拖垮整体 */ }
    busy.delete(i);
  }
  /* 缩放后重绘可见页 */
  const obs = new MutationObserver(()=>{});
  document.getElementById('zi').addEventListener('click',()=>{ renderSeq++; rendered.clear();
    vp.querySelectorAll('.frame canvas').forEach(c=>{ const pg=c.parentElement; const i=parseInt(pg.getAttribute('data-p')||'0',10);
      if(i>=1){ pg.innerHTML=''; /* 触发重绘 */ } });
    /* 简化：缩放后整体重绘可见范围 */
    redrawAll(); });
  document.getElementById('zo').addEventListener('click',()=>{ renderSeq++; rendered.clear(); redrawAll(); });
  function redrawAll(){
    const pgs = vp.querySelectorAll('body > .frame > div > div');
    pgs.forEach((pg,idx)=>{ const i=idx+1; if(i<=pdfPages){ pg.innerHTML=''; lazy(pg,i,pg.firstChild); } });
  }
}
/* —— 缩放应用（CSS 变量驱动，fit/fixed 两种模式）—— */
function applyFit(){ const f=vp.querySelector('.frame'); if(f){ f.setAttribute('data-zoom-mode','fit-width'); } }
</script></body></html>"""


def _download_denied(path):
    """该文件是否属于凭据/密钥族（命中则下载端点 404，连存在性都不暴露）。"""
    b = path.name.lower()
    if (b.startswith("browserctl_") or b in _DL_DENY_BASENAMES
            or path.suffix.lower() in _DL_DENY_EXTS
            or (b.rsplit(".", 1)[0] if "." in b else b) in _DL_DENY_STEMS):
        return True
    return False


def _walk_named_files(root, name, budget=None, skip=None):
    """在一个根目录树里按文件名找候选文件。带条数与时间预算,防止超大目录
    把闸机线程拖死(3 秒 / 3 万个条目,超了就用手上已有的结果)。
    budget 可传共享字典(多根共用同一预算)。
    skip:绝对路径前缀列表(小写),命中的子树整枝跳过——用户常用目录层用它
    剪掉已单独遍历过的 frp 工作区,免得预算被重复走树吃掉。"""
    hits = []
    if not root.is_dir():
        return hits
    if budget is None:
        budget = {"entries": 30000, "deadline": time.time() + 3.0}
    target = name.lower()
    skip = [str(s).rstrip("\\/").lower() for s in (skip or [])]
    try:
        for dirpath, dirnames, filenames in os.walk(root):
            keep = []
            for d in dirnames:
                if d in _DL_PRUNE_DIRS or d.startswith("."):
                    continue
                # R-2：Python 的 junction.is_symlink()/DirEntry.is_symlink() 均为 False，
                # os.walk(followlinks=False) 实际仍会跟入 junction。必须在目录层
                # 显式剔除 reparse point，不能只依赖 followlinks 参数。
                full_dir = os.path.join(dirpath, d)
                if _walk_reparse_dir(full_dir):
                    continue
                if skip:
                    full = os.path.join(dirpath, d).lower()
                    if any(full == s or full.startswith(s + os.sep) for s in skip):
                        continue
                keep.append(d)
            dirnames[:] = keep
            if target in (f.lower() for f in filenames):
                p = Path(dirpath) / name
                try:
                    if p.is_file() and not _download_denied(p) and not _path_in_denied_roots(p.resolve()):
                        hits.append(p)
                except OSError:
                    pass
            budget["entries"] -= len(filenames) + len(dirnames)
            if budget["entries"] <= 0 or time.time() > budget["deadline"]:
                break
    except OSError:
        pass
    return hits


def _walk_reparse_dir(path):
    """目录是否为 junction/symlink/reparse point（任何异常按 reparse 处理）。"""
    try:
        if os.path.isjunction(path) or os.path.islink(path):
            return True
        st = os.lstat(path)
        return bool(getattr(st, "st_file_attributes", 0) & 0x400)  # FILE_ATTRIBUTE_REPARSE_POINT
    except (OSError, ValueError, AttributeError):
        # 判不出来时 fail-closed：宁可少列一个目录，也不把链接带进敏感根。
        return True


def _dl_search_roots():
    """工作区搜索根:本副本目录 + 父目录下的兄弟项目目录。
    正式闸机跑在镜像目录(dsh-remote-plugin),而 DSH 会话工作区是同级的
    08_WebAI助手 等项目——只搜本副本目录时,聊天卡片里的交付文件一律 404
    (2026-11-08 实测:v1.0.43 卡片落到 589KB 的附件库占位文件)。
    全程只读遍历,共享 3 秒/3 万条目预算。"""
    roots = [HERE]
    try:
        parent = HERE.parent
        here_res = HERE.resolve()
        for d in sorted(parent.iterdir()):
            if d.is_dir():
                try:
                    if d.resolve() != here_res:
                        roots.append(d)
                except OSError:
                    pass
    except OSError:
        pass
    return roots


def _dl_user_roots():
    """用户常用目录层(2026-11-09 新增):交付文件实测会落在工作区之外
    (C:\\Users\\<用户>\\Desktop\\video\\promo\\out\\v21_present.mp4 —— 只搜
    工作区兄弟项目时名字解析找不到 → 手机 404)。桌面/下载/文档/视频/图片/
    音乐是「电脑上找文件」最常见的落点,按共享预算再搜一层;frp 工作区子树
    已由兄弟项目层覆盖,整枝剪掉避免重复。纯只读遍历,找不到不报错。"""
    home = Path.home()
    roots = [home / d for d in ("Desktop", "Downloads", "Documents",
                                "Videos", "Pictures", "Music")]
    try:
        skip = [str(HERE.parent.resolve())]
    except OSError:
        skip = []
    return roots, skip


def _newest(paths):
    """mtime 最新的一个文件;stat 失败的条目忽略。"""
    best = None
    best_key = -1.0
    for p in paths:
        try:
            k = p.stat().st_mtime
        except OSError:
            continue
        if k > best_key:
            best, best_key = p, k
    return best


def _dsh_attachments_root():
    r"""当前 app 的 DSH 附件库根：<DSH_HOME>/attachments（默认 ~/.dsh）。

    2026-12-23: DSH_HOME 可自定义（D:\DSH 等）；旧代码写死 Path.home()/'.dsh'。
    数据根取 CRED（插件宿主注入 BC_DSH_CRED 后的 <数据根>/.credentials.yaml），
    与凭据读取/密钥轮换走同一份「本 app」身份；没有 CRED 的旧环境仍是 ~/.dsh。"""
    try:
        return Path(CRED).parent / "attachments"
    except Exception:
        return Path.home() / ".dsh" / "attachments"


def _resolve_download_candidate(name):
    """按文件名找要发给手机的文件。优先级:App 发布目录(规范 APK 存放处) >
    本副本目录 + 父目录兄弟项目树(DSH 会话工作区在同级,最新 mtime 者胜) >
    用户常用目录(桌面/下载/文档/视频/图片/音乐,frp 子树剪除) >
    DSH 附件库(最后兜底:真实聊天附件;可能混有同名缩略图类占位,所以只作兜底)。
    找不到返回 None。"""
    app_dir = APP_DIR / name
    if app_dir.is_file() and not _download_denied(app_dir):
        return app_dir
    budget = {"entries": 30000, "deadline": time.time() + 3.0}
    hits = []
    for root in _dl_search_roots():
        hits.extend(_walk_named_files(root, name, budget))
        if time.time() > budget["deadline"] or budget["entries"] <= 0:
            break
    hit = _newest(hits)
    if hit:
        return hit
    user_roots, skip = _dl_user_roots()
    for root in user_roots:
        hits.extend(_walk_named_files(root, name, budget, skip=skip))
        if time.time() > budget["deadline"] or budget["entries"] <= 0:
            break
    hit = _newest(hits)
    if hit:
        return hit
    att_root = _dsh_attachments_root() / "v1" / "files"
    if att_root.is_dir():
        hits = []
        try:
            for p in att_root.iterdir():
                if not p.is_dir():
                    continue
                for d in p.iterdir():
                    if not d.is_dir():
                        continue
                    f = d / name
                    try:
                        if f.is_file() and not _download_denied(f):
                            hits.append(f)
                    except OSError:
                        pass
        except OSError:
            pass
        hit = _newest(hits)
    return hit


def _path_in_denied_roots(p):
    """路径提示的安全闸(2026-11-09):这些根下的文件绝不允许按路径点名拉走。
    覆盖:家目录点目录(.ssh/.gnupg/.aws/.kube/.docker/.config 等凭据落点;
    .dsh 只放行 attachments 附件库)、AppData(浏览器 Cookie/应用令牌)、
    Windows 与 Program Files(系统与已装软件)。命中返回 True = 拒绝。"""
    try:
        raw = str(p).lower()
        home = str(Path.home()).lower()
    except Exception:
        return True
    # R-1：UNC/设备路径不会命中任何 C:\ 前缀，却是 Windows 真实可读的
    # 绝对路径（\\127.0.0.1\c$\...、\\?\C:\...、\\?\UNC\...）。
    # 一律拒绝 UNC；盘符扩展前缀先剥掉再进入同一套敏感根判定。
    if raw.startswith("\\\\"):
        return True
    if raw.startswith("\\\\?\\"):
        raw = raw[4:]
    s = os.path.normpath(raw).lower()
    if not s.endswith(os.sep) and home.endswith(os.sep):
        home = home.rstrip(os.sep)
    if s == home or s.startswith(home + os.sep):
        rel = s[len(home) + 1:]
        first = rel.split(os.sep, 1)[0]
        if first.startswith("."):
            # 家目录点目录默认是凭据/应用私有数据;只放行「本 app 的 DSH 数据根/
            # attachments」、不限目录名(2026-12-23: 自定义 DSH_HOME 可能在
            # ~/.dsh-harness 这类点目录里;默认 CRED 时仍是 .dsh/attachments)。
            try:
                att = os.path.normpath(str(_dsh_attachments_root())).lower()
            except Exception:
                att = ""
            if not (att and s.startswith(att + os.sep)):
                return True
        if first == "appdata":
            return True
    sysroot = (os.environ.get("SystemRoot") or r"C:\Windows").lower()
    if s == sysroot or s.startswith(sysroot + os.sep):
        return True
    for env_key in ("ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"):
        v = (os.environ.get(env_key) or "").lower()
        if v and (s == v or s.startswith(v + os.sep)):
            return True
    return False


def _resolve_download_by_path(raw):
    """按客户端带来的完整路径取文件(2026-11-09 路径提示)。
    只认:绝对路径 + 真实存在 + 通过凭据名单(_download_denied) + 不在敏感根里
    (_path_in_denied_roots)。任何一条不过就返回 None,与「没找到」同口径 404,
    不暴露拒绝原因;工作区白名单根之外的交付文件(桌面 video/ 等)从此可直达。"""
    if not raw:
        return None
    try:
        p = Path(raw)
        if not p.is_absolute():
            return None
        rp = p.resolve()
        if not rp.is_file():
            return None
    except (OSError, ValueError):
        return None
    if _download_denied(rp) or _path_in_denied_roots(rp):
        return None
    return rp


def _content_disposition(name):
    """RFC 6266 双写法:ASCII 兜底 + RFC 5987 UTF-8,中文名手机也能正确落盘。"""
    ascii_name = name.encode("ascii", "replace").decode("ascii").replace('"', "'")
    return 'attachment; filename="%s"; filename*=UTF-8\'\'%s' % (
        ascii_name, urllib.parse.quote(name, safe=""))


def _download_validators(st):
    """下载响应的强验证器：ETag 与 Last-Modified（If-Range 用）。

    只读 stat，不读文件内容。ETag 由 size + mtime_ns + inode 组成（强验证器，
    文件被替换/改写后必变），客户端下次可带它走 If-Range 续传。
    """
    from email.utils import formatdate
    etag = '"%x-%x-%x"' % (int(st.st_size), int(st.st_mtime_ns),
                           int(getattr(st, "st_ino", 0) or 0))
    return etag, formatdate(st.st_mtime, usegmt=True)


def _http_range_parse(value, total):
    """解析单个 bytes Range，返回闭区间 (start, end)；非法/越界/多段返回 None。

    仅接受 bytes=start-end / start- / -suffix 单段（RFC 9110）。end 超出文件尾
    按规范钳到 total-1（不算越界）；start 超出文件尾或整体不合语法返回 None
    （调用方按 416 处理，绝不发送错误字节）。
    """
    if not value or total < 0:
        return None
    try:
        unit, sep, spec = value.strip().partition("=")
        if not sep or unit.strip().lower() != "bytes":
            return None
        spec = spec.strip()
        if not spec or "," in spec:
            return None
        first, dash, last = spec.partition("-")
        if not dash or "-" in last:
            return None
        first = first.strip()
        last = last.strip()
        if not first:                       # -suffix：最后 last 字节
            if not last or not last.isdigit():
                return None
            suffix = int(last)
            if suffix <= 0 or total <= 0:
                return None
            return max(0, total - suffix), total - 1
        if not first.isdigit():
            return None
        start = int(first)
        if not last:                        # start-：到文件尾
            end = total - 1
        elif last.isdigit():
            end = int(last)
        else:
            return None
        if total <= 0 or start >= total or end < start:
            return None
        if end >= total:
            end = total - 1
        return start, end
    except (ValueError, OverflowError):
        return None


def _if_range_matches(value, etag, last_modified):
    """If-Range 判断：强 ETag 精确相等；HTTP-date 按秒精确匹配。

    弱 ETag（W/...）按 RFC 9110 不能用于 If-Range 强比较，一律不匹配
    （调用方据此忽略 Range 并回退完整 200）。
    """
    if not value:
        return False
    v = value.strip()
    if v[:2].lower() == "w/":
        return False
    if v.startswith('"') and v.endswith('"'):
        return v == etag
    from email.utils import parsedate_to_datetime
    try:
        got = parsedate_to_datetime(v)
        want = parsedate_to_datetime(last_modified)
        if got is None or want is None:
            return False
        if got.tzinfo is None:
            from datetime import timezone
            got = got.replace(tzinfo=timezone.utc)
        if want.tzinfo is None:
            from datetime import timezone
            want = want.replace(tzinfo=timezone.utc)
        return int(got.timestamp()) == int(want.timestamp())
    except (TypeError, ValueError, IndexError, OverflowError, OSError):
        return False


# ---- 消息推送(手机 App 长轮询) ----
NOTIFS_FILE = HERE / "browserctl_notifications.json"
PUSH_NOTIFS_MAX = 200      # 内存环形上限
PUSH_PERSIST_MAX = 100     # 持久化条数(闸机重启后 App 可补拉)
PUSH_POLL_BACKLOG = 20     # last=0 时回放的条数
PUSH_POLL_MAX_ITEMS = 50   # 单次响应最多条数
# 系统安全事件 → 推送标题映射(_append_event 挂钩)
SYSTEM_EVENT_TITLES = {
    "verify": "设备验证通过",
    "kick": "设备被踢下线",
    "ban": "黑名单拦截",
    "totp": "2FA 设置变更",
    "pair": "手机配对成功",
    "risk": "检测到未授权访问",  # 2026-12-14:无凭证开别人的链接(风控页+风险邮件)
    "tunnel": "隧道状态",   # 批次②:隧道断/恢复(state 型,sk=tunnel,同键只留最新)
}
# 2026-11-16 事件分类(cat):日志页签按类分屏,通知按 cat 分组。
# 全部事件都应带 cat;旧事件/异常路径缺 cat 时落 other(「其他」页签)。
EVENT_CATS = {
    "verify": "login",     # 设备验证通过/会话登记(新设备、新 IP、重新配对)
    "pair": "pair",        # 配对成功(手机长期配对/浏览器临时配对/移出已踢名单)
    "kick": "kick",        # 踢下线(定向/全部/自愈清理)
    "ban": "ban",          # 黑名单(拦截/添加/移除)
    "ipbl_block": "ban",   # 用户侧 IP 黑名单拦截(F-01 风控中心,闸机兜底层)
    "risk": "ban",         # 未授权访问拦截(无凭证开别人链接,风控页+风险邮件,2026-12-14)
    "totp": "totp",        # 2FA 设置变更
    "devbind": "totp",     # 设备密钥绑定(与 2FA 同属「信任变更」)
    "settings": "settings",  # 设置变更(会话有效期/L1 强制开关)
    "devsig": "devsig",    # 无签名请求(宽容期提示,高频,60s 降噪)
    "tunnel": "sys",       # 隧道断/恢复(批次②,state 型事件)
    "file_dl": "sys",      # 文件下载(运维操作)
    "error": "sys",        # 上游/请求异常
}
# 通知分类:official=官方消息(公告/客服);security=本机安全动态(设备连入/配对/踢出/黑名单)。
# App/PC/win_push 按 cat 选通知渠道;缺省 system 归 security(安全事件是闸机本机产生的)。
NOTIF_CAT_OFFICIAL = "official"
NOTIF_CAT_SECURITY = "security"
# 通知内存态(环形 + 单调递增 id),_notifs_lock 独立于 _gate_lock
_notifs = []
_notifs_seq = 0
_notifs_lock = threading.Lock()
# 事件日志锁:_append_event 是"读文件→追加→写文件"的非原子序列,
# 请求线程与 housekeeping 线程并发调用会互相吞事件,用独立锁串行化
# (与 _notifs_lock/_gate_lock 均无嵌套关系)。
_events_lock = threading.Lock()


def _atomic_write_file(path, text):
    """通用文本原子写(tmp + os.replace),读方永远见不到半截文件。
    供 notifs/events/sessions 等运行态小文件复用;state 走 update_state。"""
    tmp = None
    try:
        tmp = Path(str(path) + ".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        os.replace(str(tmp), str(path))
        return True
    except Exception:
        try:
            if tmp is not None:
                tmp.unlink(missing_ok=True)
        except Exception:
            pass
        return False


def _atomic_json_write(path, obj):
    return _atomic_write_file(path, json.dumps(obj, ensure_ascii=False))

# 设备历史注册表(内存态,持久化到 DEVICES_FILE)
# 用独立锁保护,避免与 _gate_lock 产生可重入死锁
# (_device_ensure/_device_close 既在持 _gate_lock 的调用点被调,也在非持锁点被调)。
_devices = {}  # 稳定设备 key -> {key, name,kind,ip,ua,first_seen,last_seen,online,online_since,total_online,times}
_devices_lock = threading.Lock()

# "在线" = 最近 DEVICE_IDLE_SECONDS 内有请求/心跳。2FA 开启时会话会保留 30 天,
# 那只是"免验信任",不代表设备还连着;设备是否在线必须按活跃时间单独判定。
DEVICE_IDLE_SECONDS = 600

def _device_key(info):
    """统一设备档案键 = 会话/cookie 的 dev。

    历史坑(2026-11-18 审计 P0):这里曾优先返回 devid,而 bc-gate cookie 的 dev
    对 App 是 md5(devid)[:16]。结果长期配对把档案建在 devid 下,session 却在
    md5(devid) 下;dev-bind 按 cookie dev 查 _devices 必然 400「设备档案不存在」,
    enforce_dev_sig 一开 App 全变引导页。档案键必须与 cookie/session 同一口径。
    旧档案在 _load_devices 里按 session.devid→dev 自动迁移。
    """
    if isinstance(info, str):
        return info
    if not isinstance(info, dict):
        return ""
    return info.get("dev") or info.get("devid") or ""


def _device_known(key):
    """设备是否已在历史注册表里(区别于当前会话)。用于「新设备登录」判定:
    闸机重启后 _sessions 会被 sessions.json 恢复,但 _devices 是全量历史档案,
    以它为准才不会把老设备误报成新设备。"""
    with _devices_lock:
        return key in _devices


# 2026-12-21:设备档案的「近期出口 IP」历史。此前档案只有一个 ip 字段,只存
# 最近一次带凭证请求的 IP;移动网络(NAT 池)每次换 IP 都会让 #72 的「自己人
# 豁免」失效 —— 用户实测同一台手机三天 4 个 IP(.106→.163→.212→.253),
# 每次换号后都要被自己的 App 探测弹几次「未授权访问」。改为按设备存近 14 天
# 见过的 IP 列表(每项 {ip,last}),豁免按列表判定;上限 24 条防档案膨胀。
DEVICE_IP_HISTORY_DAYS = 14
DEVICE_IP_HISTORY_MAX = 24


def _device_ip_remember(d, ip, ts=None):
    """把一次出口 IP 记进设备档案的近期列表(调用方必须持 _devices_lock)。

    旧档案只有单值 ip:首次迁移时用 last_seen 当作它的最后出现时间。
    同 IP 只刷新 last,不重复堆条目;超期/超上限从旧端裁掉。
    """
    ip = str(ip or "").strip()
    if not ip or not isinstance(d, dict):
        return
    ts = float(ts or time.time())
    rows = d.get("ips")
    if not isinstance(rows, list):
        rows = []
        old = str(d.get("ip") or "").strip()
        if old:
            rows.append({"ip": old, "last": float(d.get("last_seen") or ts)})
    cutoff = ts - DEVICE_IP_HISTORY_DAYS * 86400
    out = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        rip = str(r.get("ip") or "").strip()
        rlast = float(r.get("last") or 0)
        if not rip or rip == ip or rlast < cutoff:
            continue
        out.append({"ip": rip, "last": rlast})
    out.append({"ip": ip, "last": ts})
    out.sort(key=lambda x: x["last"])
    d["ips"] = out[-DEVICE_IP_HISTORY_MAX:]
    d["ip"] = ip


def device_ip_known_recent(ip, days=14):
    """IP 是否出现在近 N 天的设备档案里(2026-12-14,#72 误报修复;
    2026-12-21 改为按近期 IP 列表判定,不再只看单值 ip)。

    用途:风控告警页的「自己人豁免」——设备档案按 dev 键累积,每次带 cookie
    的请求以及 push-poll 都会刷新该设备的近期 IP 列表;主人手机/电脑换出口
    IP 后仍按「近 14 天见过」豁免,而拿到泄露链接的陌生人首次访问时 IP 不在。
    裸无 cookie 请求若来自档案内 IP,几乎总是主人自己的新浏览器/预取/cookie
    过期重连,走风控页+推送+风险邮件只会吓到本人(2026-12-14 用户实测)。
    代价:主人局域网内的访客也会被豁免——可接受,那是另一种威胁模型。"""
    if not ip:
        return False
    now = time.time()
    try:
        with _devices_lock:
            for d in _devices.values():
                rows = d.get("ips")
                if isinstance(rows, list):
                    for r in rows:
                        if not isinstance(r, dict):
                            continue
                        if str(r.get("ip") or "") != ip:
                            continue
                        if now - float(r.get("last") or 0) <= days * 86400:
                            return True
                # 旧档案兜底(未走过 _device_ip_remember 的版本/手工数据)
                if str(d.get("ip") or "") == ip:
                    if now - float(d.get("last_seen") or 0) <= days * 86400:
                        return True
    except Exception:
        return False
    return False


def _device_touch_ip(dev, ip, ts=None):
    """记录某设备的一次出口 IP(供 push-poll 这类无面板会话的请求调用)。

    只动 IP 历史,不刷新 last_seen/在线状态:push-poll 每 15s 一次,若算活跃
    会让所有装了 App 的设备永远「在线」。档案不存在时不新建(等正式请求建档)。
    """
    try:
        key = _device_key({"dev": dev})
        if not key:
            return False
        with _devices_lock:
            d = _devices.get(key)
            if not isinstance(d, dict):
                return False
            _device_ip_remember(d, ip, ts)
        return True
    except Exception:
        return False

def _device_ensure(key, info, online=True, last_seen=None):
    """登记/更新设备档案。info: session dict(ip/ua/name/kind/devid/dev).

    online=False 用于「启动时恢复历史会话」:只补档案元数据,不把设备标成在线
    (闸机刚起来时没有任何设备真的连着),在线状态交给后续心跳/请求建立。
    """
    if not key:
        return
    now = time.time()
    seen = float(last_seen) if last_seen else now
    with _devices_lock:
        d = _devices.get(key)
        if d is None:
            d = _devices[key] = {
                "key": key, "name": info.get("name", ""),
                "kind": info.get("kind", ""),
                "ip": info.get("ip", ""), "ua": info.get("ua", ""),
                "ips": [],
                "first_seen": seen, "last_seen": seen,
                "online": bool(online), "online_since": now if online else 0,
                "total_online": 0, "times": 1,
                # 不在建档时预生成 dev_key:新设备统一走 ECDSA(dev-bind POST)。
                # 旧 HMAC 设备只在 enforce OFF 的 /dev-bind GET 时按需补发。
            }
            _device_ip_remember(d, info.get("ip"), now if online else seen)
        else:
            d["name"] = info.get("name") or d.get("name", "")
            d["ua"] = info.get("ua") or d.get("ua", "")
            if info.get("ip"):
                _device_ip_remember(d, info.get("ip"), now if online else seen)
            if online:
                if not d.get("online"):
                    d["online"] = True
                    d["online_since"] = now
                    d["times"] = (d.get("times") or 0) + 1
                d["last_seen"] = now
            elif seen > (d.get("last_seen") or 0):
                d["last_seen"] = seen

def _device_close(key, at=None):
    """设备下线:累计在线时长并标记离线。

    at 为真实最后活跃时间(默认 now);空闲下线时传 last_seen,
    避免把"最后活跃"改写成"现在"(否则历史设备会一直显示"刚刚前在线")。
    """
    if not key:
        return
    now = time.time()
    when = float(at) if at else now
    with _devices_lock:
        d = _devices.get(key)
        if d and d.get("online"):
            start = d.get("online_since") or when
            if when > start:
                d["total_online"] = (d.get("total_online") or 0) + (when - start)
            d["online"] = False
            d["online_since"] = 0
            d["last_seen"] = when
# ---- L1 设备密钥签名(批次3):服务器全沦陷也到不了闸机的最后防线 ----
# 每台设备配对/验证时发一把 256-bit dev_key(只存本机闸机 + 设备两端,
# 从不经过服务器);请求带 X-BC-Dev/Ts/Nonce/Sig 四头,闸机 HMAC-SHA256 验签。
# 签名串 = "METHOD\n<path>\n<ts>\n<nonce>"(path 为剥掉 /p/<port>/ 前缀后的
# 规范路径,SW 与闸机同口径);时间窗 ±90s + nonce 去重防重放。
# 宽容期(enforce_dev_sig=false):缺签名只记节流事件不拒绝,全端升级后再切强制。
_SIG_WINDOW = 90
_SIG_NONCE_TTL = 180
# 豁免端点:密钥/身份的分发与配对入口——它们本身的防护是「一次性本地凭据」:
# dev-bind 要求 30 天会话 cookie;/pair/claim 要求一次性 grant;/bootstrap 要求
# HMAC token(带过期+次数)。grant/token 只在本机闸机签发(二维码/引导链接下发),
# 服务器沦陷也伪造不出来 → 无签名可达它们不破坏 L1 目标;不豁免则 enforce ON
# 后新设备永远无法配对(没有密钥=永远过不了验签=死锁,e2e 实测抓到)。
# 签名 SW 本体在 PWA sw.js(经 /sw.js 服务,浏览器不经过 fetch handler 取它)。
# /livez 存活探针(kb/30 §30.5):无鉴权秒回 200,泄露面已控制(不回端口/设备数/
# 会话数/开关)——enforce ON 时若被验签 401 拦截,外部监控(1Panel/uptime)会把
# 「闸机活着」误报成宕机(kb/31 §31.3 #5),必须豁免。
_SIG_EXEMPT = ("/dev-bind", "/dev-boot", "/pair/claim", "/bootstrap", "/verify",
                "/app", "/app/version", "/livez",
                # WebSocket 短时票据的 HTTP 换发端点（2026-12-03）：浏览器
                # WebSocket 握手响应的 Set-Cookie 会被 Chromium 丢弃，bc-ws 过期
                # 后页面内重连永远 403；页面必须在普通 HTTP 响应上换票。
                # 该端点只给「已通过 bc-gate 会话」的请求续一张票，不新增信息面，
                # 与 /dev-bind 同理必须免签（否则旧签名缺口时又回到死路）。
                "/ws-ticket",
                # 同账号网页一键配对：浏览器从官网点「连接」直接导航过来，此刻还没有
                # 任何设备密钥（这正是它要拿 Cookie 的入口），必须免签名。
                # 不放行会落到引导页 401「正在验证设备」，网页永远配不上对。
                # 安全性不靠签名：票据本身是 link_secret 的 HMAC + 60s 一次性 + nonce + 实例绑定。
                "/webpair/claim",
                # 风控指纹上报(2026-12-14):无凭证访问者正是没有设备密钥的人群,
                # 风控页 JS 的 POST 必须免签可达,否则 enforce ON 时上报全灭。
                # 只收访问者自报环境信息并回 {ok},不吐任何数据;滥用由闸机 IP 限频
                # (10 分钟 2 次)+ 服务端按 uid 按天限额约束。
                "/risk-report")

# 内容寻址静态资源(URL 即内容指纹)判定:与 GateHandler._cache_policy 的
# 可缓存分类同判据(哈希文件名 / plugins?rev= 指纹),供 L1 验签豁免使用。
# 这类资源无敏感数据,App 端必须走 WebView 原生栈才能命中 HTTP 缓存
# (shouldInterceptRequest 的响应不进缓存,曾致 13MB 插件包每次启动重下)。
_STATIC_HASHED_NAME = re.compile(
    r"-[A-Za-z0-9_-]{6,}\.(?:js|mjs|css|map|json|woff2?|ttf|otf|svg|png|webp|jpe?g|gif|avif)$")

# L2 ECDSA raw 签名 = 64 字节 r||s 的 hex(恒 128 字符);旧 HMAC(SHA256 hexdigest)恒 64 字符。
# 据此判别「设备已升级 L2 但档案没有公钥」——这种签名对任何对称 key 都不可能验过,
# 必须直接落重绑路径,不能送进 HMAC 分支制造「设备签名校验失败」假象(2026-11-22)。
_ECDSA_SIG_SHAPE = re.compile(r"^[0-9a-f]{128}$", re.IGNORECASE)


def _wants_html(handler):
    """这个请求是不是「浏览器导航/整页加载」?是的话失败时要给 HTML 引导页而不是 JSON。"""
    try:
        acc = (handler.headers.get("Accept") or "").lower()
        dest = (handler.headers.get("Sec-Fetch-Dest") or "").lower()
    except Exception:
        return False
    if dest in ("document", "iframe", "frame"):
        return True
    return "text/html" in acc


def _static_cacheable_path(path):
    """GET 且 URL 即内容指纹的静态资源:① /assets/<n>-<hash>.<ext>;
    ② /plugins/ 下带 rev= 的组合包或单独 chunk、哈希文件。动态 API/HTML 一律不匹配。"""
    if not path:
        return False
    p = path.split("?", 1)[0]
    if p.startswith("/assets/") and _STATIC_HASHED_NAME.search(p):
        return True
    if p.startswith("/plugins/") and ("rev=" in path or _STATIC_HASHED_NAME.search(p)):
        return True
    return False
_sig_nonce_lock = threading.Lock()
_sig_nonces = {}  # dev -> {nonce: 过期时刻}
_sig_missing_last = [0.0]  # 宽容期缺签名事件节流(60s 一条,防刷屏)

# ---------------- L2:ECDSA P-256 纯标准库验签(设备持私钥,闸机只存公钥) ----------------
# 沦陷模型下的根治:私钥在设备端 WebCrypto 生成且(优先)不可导出,闸机档案只有公钥
# ——TLS 被截/服务器沦陷都拿不到可伪造签名的对称材料。存量 HMAC 双轨兼容见 _dev_sig_verify。
_P256_P = 0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF
_P256_N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
_P256_A = _P256_P - 3
_P256_B = 0x5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B
_P256_GX = 0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296
_P256_GY = 0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5
_P256_INF = (0, 0, 0)  # 雅可比无穷远点(Z=0)


def _p256_jdouble(pt):
    """雅可比倍点(P-256 专用 a=-3 快速公式)。"""
    X, Y, Z = pt
    if not Y or not Z:
        return _P256_INF
    A = X * X % _P256_P
    B = Y * Y % _P256_P
    C = B * B % _P256_P
    t = (X + B) * (X + B) % _P256_P
    D = (2 * (t - A - C)) % _P256_P
    # M = 3*X^2 + a*Z^4(a=-3);Z≠1 的中间步骤必须带 Z^4 项
    Z2 = Z * Z % _P256_P
    E = (3 * (A - Z2 * Z2)) % _P256_P
    F = E * E % _P256_P
    X3 = (F - 2 * D) % _P256_P
    Y3 = (E * (D - X3) - 8 * C) % _P256_P
    Z3 = (2 * Y * Z) % _P256_P
    return (X3, Y3, Z3)


def _p256_jadd(p1, p2):
    """雅可比点加(通用公式)。"""
    X1, Y1, Z1 = p1
    X2, Y2, Z2 = p2
    if not Z1:
        return p2
    if not Z2:
        return p1
    Z1Z1 = Z1 * Z1 % _P256_P
    Z2Z2 = Z2 * Z2 % _P256_P
    U1 = X1 * Z2Z2 % _P256_P
    U2 = X2 * Z1Z1 % _P256_P
    S1 = Y1 * Z2 % _P256_P * Z2Z2 % _P256_P
    S2 = Y2 * Z1 % _P256_P * Z1Z1 % _P256_P
    H = (U2 - U1) % _P256_P
    r = (S2 - S1) % _P256_P
    if not H:
        # H=0 且 r=0 → 同一个点(P+P=2P);H=0 但 r≠0 → 互为逆点(和为无穷远)
        return _p256_jdouble(p1) if not r else _P256_INF
    HH = H * H % _P256_P
    HHH = H * HH % _P256_P
    V = U1 * HH % _P256_P
    X3 = (r * r - HHH - 2 * V) % _P256_P
    Y3 = (r * (V - X3) - S1 * HHH) % _P256_P
    Z3 = Z1 * Z2 % _P256_P * H % _P256_P
    return (X3, Y3, Z3)


def _p256_jmul(pt, k):
    """雅可比标量乘(double-and-add,从最高位)。"""
    r = _P256_INF
    while k:
        if k & 1:
            r = _p256_jadd(r, pt)
        pt = _p256_jdouble(pt)
        k >>= 1
    return r


def _p256_pubkey_valid(pub):
    """65 字节非压缩公钥(0x04||X||Y)是否为 P-256 曲线上的有效点。"""
    if len(pub) != 65 or pub[0] != 4:
        return False
    x = int.from_bytes(pub[1:33], "big")
    y = int.from_bytes(pub[33:65], "big")
    if not (0 < x < _P256_P and 0 < y < _P256_P):
        return False
    return (y * y - (x * x * x + _P256_A * x + _P256_B)) % _P256_P == 0


def _p256_verify(pub, msg, sig):
    """ECDSA P-256 验签。pub=65B 非压缩点;sig=64B raw(r||s);返回 bool。
    签名侧在设备 WebCrypto(crypto.subtle.sign,raw 64 字节),此处纯标准库零依赖。"""
    if len(sig) != 64 or not _p256_pubkey_valid(pub):
        return False
    r = int.from_bytes(sig[:32], "big")
    s = int.from_bytes(sig[32:], "big")
    if not (0 < r < _P256_N and 0 < s < _P256_N):
        return False
    e = int.from_bytes(hashlib.sha256(msg).digest(), "big")
    w = pow(s, _P256_N - 2, _P256_N)
    u1 = e * w % _P256_N
    u2 = r * w % _P256_N
    qx = int.from_bytes(pub[1:33], "big")
    qy = int.from_bytes(pub[33:65], "big")
    R = _p256_jadd(_p256_jmul((_P256_GX, _P256_GY, 1), u1),
                   _p256_jmul((qx, qy, 1), u2))
    if not R[2]:
        return False
    zinv = pow(R[2], _P256_P - 2, _P256_P)
    rx = R[0] * zinv % _P256_P * zinv % _P256_P
    return rx % _P256_N == r


def _sig_enforced():
    return bool((read_state().get("settings") or {}).get("enforce_dev_sig"))


def _sig_readiness():
    """设备签名强制的「就绪度」报告——**开开关之前必须先看这个**。

    为什么需要它（2026-11-24 实测）：在册 83 台设备里只有 3 台登记过 dev_pubkey
    （约 4%）。enforce 一开，缺签名的请求一律 401 + 引导页，等于把其余 96% 的设备
    直接锁在门外；而且不少设备是家人的手机，现场重配成本很高。
    所以「强制」不是一个可以随手拨的开关，而是「客户端覆盖率达标后才允许拨」。

    这里的判定口径：
      - total / with_key：设备档案总数 / 有公钥的数量
      - recent_total / recent_with_key：最近 30 天出现过的设备（"活人"口径）
        —— 只按全量算会被几年不用的僵尸设备把比例压死，永远开不了开关
      - ready：**活跃设备里**有公钥的比例 >= READY_MIN（且活跃设备数 >= READY_MIN_COUNT）
    返回 dict，供面板/CLI/healthz 共同消费，避免各处各算一套。

    ⚠️ 2026-11-25 修正（用户实测「永远打不开」）：护栏的本意是「别把还没有密钥的
    设备锁在门外」，所以它只该在**存在这样的设备**时拦人。原判据写死
    `r_total >= 2 且 ratio >= 0.9`，导致两种死锁：
      ① 活跃设备 0 台（新机、档案被清、或只清过授权）→ 0/0 永远不达标，
         而报错文案却是「仍有 0 台没有设备密钥」，自相矛盾；
      ② 只有 1 台活跃设备且它**已经有**公钥（单机用户 = 唯一一台电脑）→
         1 < 2 恒不达标，等于强制开关对单设备用户永久关闭。
    现在先判「没有会被拦的对象」= 就绪：活跃设备为 0，或活跃设备全部已绑公钥。
    只有「存在未绑密钥的活跃设备」时才回到比例+台数门槛。
    """
    rows = []
    try:
        raw = json.loads(DEVICES_FILE.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            rows = [r for r in raw if isinstance(r, dict)]
    except Exception:  # noqa: BLE001
        rows = []

    now = time.time()
    recent_cut = now - 30 * 86400
    total = len(rows)
    with_key = sum(1 for r in rows if r.get("dev_pubkey"))

    def _ts(v):
        try:
            v = float(v or 0)
        except Exception:  # noqa: BLE001
            return 0.0
        # 兼容秒/毫秒两种历史写法（kb/06：时间单位混用踩过）
        return v / 1000.0 if v > 1e11 else v

    recent = [r for r in rows if _ts(r.get("last_seen")) >= recent_cut]
    r_total = len(recent)
    r_with = sum(1 for r in recent if r.get("dev_pubkey"))
    ratio = (r_with / r_total) if r_total else 0.0

    # 护栏只该拦「存在会被拦在门外的活跃设备」（2026-11-25 修正，见函数头）：
    # 活跃 0 台 / 活跃已全部绑公钥 → 没有人会被拦，直接视为就绪；
    # 否则才回到「比例 ≥ 90% 且活跃 ≥ 2」的原门槛。
    if r_total == 0 or r_with >= r_total:
        ready = True
    else:
        ready = bool(r_total >= SIG_READY_MIN_ACTIVE and ratio >= SIG_READY_RATIO)
    remaining = max(0, r_total - r_with)
    return {
        "enforced": _sig_enforced(),
        "total": total,
        "with_key": with_key,
        "recent_total": r_total,
        "recent_with_key": r_with,
        "recent_ratio": round(ratio, 4),
        "ready": ready,
        "remaining": remaining,
        "min_active": SIG_READY_MIN_ACTIVE,
        "min_ratio": SIG_READY_RATIO,
    }


# ---- WebSocket 握手票据(2026-11-18 审计 P0) ----
# 浏览器 WebSocket API 不能加自定义签名头,所以 WS 握手不能走 L1 验签。
# 但原实现直接豁免后只认 bc-gate cookie,而 link_secret 就在服务器 nginx 里:
# 服务器沦陷即可伪造 cookie 开 WS,绕过所有设备签名。这里加一张闸机本地的
# 短时票据:secret 只存在用户电脑,服务器拿不到;页面加载时由闸机种 Cookie,
# WS Upgrade 必须同时带有效 bc-gate + bc-ws,伪造 cookie 不再够用。
_WS_COOKIE = "bc-ws"
_WS_TICKET_TTL = 180


def _ws_secret():
    st = read_state()
    s = st.get("ws_ticket_secret")
    if s:
        return s
    cand = _secrets.token_hex(32)
    # ⚠️ mutator 必须返回 state dict:update_state 的语义是「返回值真值则整体覆盖」,
    # 这里若写 x.setdefault(...) 它返回的是 cand 字符串,会把整个 state 文件毁成
    # 一个 JSON 字符串(2026-11-18 实测:测试副本 state 被毁、全站 500)。
    st = update_state(lambda x: x.setdefault("ws_ticket_secret", cand) or x)
    return st.get("ws_ticket_secret") or cand


def _ws_ticket_mint(dev):
    if not dev:
        return ""
    exp = int(time.time()) + _WS_TICKET_TTL
    body = "%s.%d" % (dev, exp)
    sig = hmac.new(_ws_secret().encode(), body.encode(), hashlib.sha256).hexdigest()
    return "%s.%s" % (body, sig)


def _cookie_value(handler, name):
    for seg in (handler.headers.get("Cookie") or "").split(";"):
        seg = seg.strip()
        if seg.startswith(name + "="):
            return seg[len(name) + 1:]
    return ""


def _ws_ticket_ok(handler):
    """校验 bc-ws 票据:签名 + 180s 有效 + 与 bc-gate 的 dev 绑定。"""
    raw = _cookie_value(handler, _WS_COOKIE)
    if not raw:
        return False
    parts = raw.rsplit(".", 2)
    if len(parts) != 3:
        return False
    dev, exp_s, sig = parts
    try:
        exp = int(exp_s)
    except Exception:
        return False
    if exp <= int(time.time()) or exp > int(time.time()) + _WS_TICKET_TTL + 30:
        return False
    body = "%s.%d" % (dev, exp)
    want = hmac.new(_ws_secret().encode(), body.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, want):
        return False
    try:
        gate_dev = handler._gate_active_dev()
    except Exception:
        gate_dev = None
    return bool(gate_dev) and hmac.compare_digest(dev, gate_dev)


def _device_devkey(dev):
    """取设备 dev_key;老设备档案缺 key 时兜底生成并落盘。
    落盘必须在锁外:_dump_devices 自持 _devices_lock,锁内调 = 自死锁
    (threading.Lock 不可重入,kb/06 第 35 条;与 ip_location 锁序反转同款)。"""
    if not dev:
        return None
    created = False
    with _devices_lock:
        d = _devices.get(dev)
        if d is None:
            return None
        # 已登记 ECDSA 公钥的设备绝不再补发对称 key:否则每次请求都会凭空多一把
        # dev_key,既让「踢出=撤密钥」/设备列表失真,也给旧 HMAC 通道留下降级面。
        if d.get("dev_pubkey"):
            return None
        k = d.get("dev_key")
        if not k:
            k = d["dev_key"] = _secrets.token_hex(32)
            created = True
    if created:
        try:
            _dump_devices()
        except Exception:
            pass
    return k


def _device_pubkey(dev):
    """取设备 ECDSA 公钥(hex,65B 非压缩点);L2 设备持私钥,闸机只存公钥。"""
    if not dev:
        return None
    with _devices_lock:
        d = _devices.get(dev)
        return (d or {}).get("dev_pubkey")


def _device_revoke_key(dev):
    """踢出设备时撤销其 dev_key / dev_pubkey(契约:踢出=密钥作废,须重新配对)。
    落盘放锁外(同 _device_devkey,_dump_devices 自持锁不可重入)。"""
    if not dev:
        return
    removed = False
    with _devices_lock:
        d = _devices.get(dev)
        if d is not None:
            if d.pop("dev_key", None):
                removed = True
            if d.pop("dev_pubkey", None):
                removed = True
    if removed:
        try:
            _dump_devices()
        except Exception:
            pass




def _sig_nonce_take(dev, nonce, now):
    """nonce 去重:同设备同 nonce 只放行一次;过期项顺手清理。"""
    with _sig_nonce_lock:
        bucket = _sig_nonces.get(dev)
        if bucket is None:
            bucket = _sig_nonces[dev] = {}
        for n in [n for n, exp in bucket.items() if exp <= now]:
            bucket.pop(n, None)
        if nonce in bucket:
            return False
        bucket[nonce] = now + _SIG_NONCE_TTL
        if len(bucket) > 500:  # 防异常客户端把内存撑大:保最新 200 条
            _sig_nonces[dev] = dict(sorted(bucket.items(), key=lambda kv: kv[1])[-200:])
        return True


def _sig_boot_html():
    """无签名请求的引导页(L1.5):注册 SW → 拉取设备密钥 → 自动刷新进入。
    攻击者拿遍服务器秘密也只能看到这一页:没有 bc-gate 会话拿不到密钥。"""
    return _SIG_BOOT_HTML


def _dev_sig_verify(handler, path):
    """L1 验签中间件。返回 None=放行;返回 (code, body)=拒绝(body 为 str 时
    按引导页 HTML 发送,dict 时按 JSON)。宽容期只对「完全无签名」放行并节流记事;
    带了签名但错的一律拒绝(错签名说明在试探,宽容期也不放过)。"""
    p = (path or "").rstrip("/")
    # 本机管理员通道豁免(loopback + 0600 令牌):enforce ON 时若把 CLI/面板/
    # 应急手段也拦死,开关就只能靠已配签名设备关闭——本机管理能力必须常通。
    # admin 令牌是本机凭据(不在服务器上),沦陷假设下攻击者拿不到,豁免安全。
    if handler._is_admin_call():
        return None
    # 2026-12-05:改「闸机前缀 + 豁免名」精确匹配。旧 endswith 是任意深度后缀匹配,
    # 未来任何路由只要名字撞上豁免后缀(如 /foo/livez)就静默免签——kb/06 #51 的教训
    # 是新增入口必须查 _SIG_EXEMPT,后缀匹配让这个检查更容易漏。GATE_PREFIXES 两项
    # 均以 / 结尾,剥掉再拼豁免名(豁免名以 / 开头),恰得 /browserctl-gate/livez 形态。
    if any(p == _pre.rstrip("/") + _suf for _pre in GATE_PREFIXES for _suf in _SIG_EXEMPT):
        return None
    # App 安装包下载:公开资源(无鉴权分发),必须免签——否则 enforce ON 后
    # /app/download/<apk> 恒 401,App 内更新永远下载不到(2026-11-18 实测)。
    if "/app/download/" in p:
        return None
    # 取文件预览/下载豁免(2026-12-04):仅限闸机自有端点,且仅 GET 读。
    # 背景:手机 App 的「取文件·预览」弹层是独立 WebView——里面既没有 PWA SW
    # (主面板的签名靠它),也没有原生请求的 DevSigner 钩子(HttpURLConnection
    # 才有),pdf.js 资源/文本分页/PDF·图片字节全是裸 fetch;「下载」走
    # DownloadManager 同样加不了自定义签名头。enforce ON 时整条预览链被
    # 引导页/401 拦死(2026-12-04 用户截图实锤:预览窗先「正在验证此设备」、
    # 再落裸 JSON,同一条链的两层失败)。
    # ⚠️ 前缀硬限定 GATE_PREFIXES 的原因:DSH 反代路径也走本函数(_dispatch
    # 调用点),而 DSH 自己有 /api/file(工作区文件读取)——裸 "/file" 后缀匹配
    # 会把 DSH 的文件 API 一起误豁免,等于给 L1 开天窗。限定闸机前缀后,
    # 这里的 "/file" 只会命中 /browserctl-gate/file。
    # 安全性:豁免的端点仍要过 _gate_ok 会话锁(2FA/30 天 cookie)+ 下载安全闸
    # (_download_denied/_path_in_denied_roots),POST 不在豁免内;L1「服务器
    # 沦陷也造不出有效会话」的目标不变,放弃的只是「持有效 cookie 还必须
    # 持设备私钥」这一层(与 /app/download 同级的取舍,读取面已收窄到白名单)。
    if (p.startswith(GATE_PREFIXES)
            and (handler.command or "GET").upper() == "GET"
            and (p.endswith("/file") or p.endswith("/files/text")
                 or p.endswith("/files/doc") or p.endswith("/files/thumb")
                 or p.endswith("/files/pdfview") or p.endswith("/files/officepdf")
                 or "/files/pdfjs/" in p)):
        return None
    # WebSocket 握手无法加自定义头(fetch 不覆盖 ws://),签名层豁免;
    # _dispatch 在 _relay_ws 前会强制校验 bc-ws 短时票据(闸机本地 secret 签,
    # 不是 link_secret),伪造 bc-gate cookie 单独开不了 WS。
    if (handler.headers.get("Upgrade") or "").lower() == "websocket":
        return None
    # 内容寻址静态资源豁免(2026-11-16):GET + 哈希文件名/rev 指纹,URL 即内容,
    # 无敏感数据;App 端 WebView 只有走原生网络栈才能命中 HTTP 缓存,豁免后
    # 这类请求不再产生「宽容期无签名」事件,强制开关才具备开启条件。
    if (handler.command or "GET").upper() == "GET" and _static_cacheable_path(handler.path):
        return None

    def _h(name):
        v = (handler.headers.get(name) or "").strip()
        if v:
            return v
        try:
            from urllib.parse import urlsplit, parse_qs
            q = parse_qs(urlsplit(handler.path).query)
        except Exception:
            q = {}
        cand = {"X-BC-Dev": "dev", "X-BC-Ts": "ts",
                "X-BC-Nonce": "nonce", "X-BC-Dev-Sig": "sig"}.get(name, name)
        return (q.get(cand) or [""])[0].strip()

    dev = _h("X-BC-Dev")
    ts = _h("X-BC-Ts")
    nonce = _h("X-BC-Nonce")
    sig = _h("X-BC-Dev-Sig")
    if not (dev and ts and nonce and sig):
        if not _sig_enforced():
            now = time.time()
            if now - _sig_missing_last[0] >= 60:
                _sig_missing_last[0] = now
                _append_event("devsig", "宽容期:无签名请求 path=…%s ip=%s(强制开关未开)"
                              % (p[-50:], handler._client_ip()))
            return None
        return (401, _sig_boot_html())
    # 先查公钥:ECDSA 设备绝不能再走 _device_devkey——旧顺序会先补一把对称
    # key,导致每台 ECDSA 设备档案都多出 dev_key(审计 P1:凭证列表失真/降级面)。
    # ⚠️ 2026-11-22:验签路径**绝不为验签现铸对称 key**(旧逻辑 _device_devkey 会现铸):
    # 现铸出来的 key 设备端永远拿不到,只会把「被踢/被清的设备」伪装成「签名校验失败」
    # ——设备握着的是 ECDSA 私钥,拿 HMAC key 验必败,又因「带了签名」永远落不到下面的
    # 引导页分支,用户只见一条 50B 裸 JSON 死路(实测:测试副本 11-18「一键清除所有授权」
    # 清掉 53 把密钥后,PC 浏览器「打开面板」恒 401「设备签名校验失败」无法自愈)。
    # 这里只认档案里**已存在**的 dev_key;铸 key 的唯一入口是 dev-bind GET(兼容模式)。
    pk_hex = _device_pubkey(dev)
    key = None
    if not pk_hex:
        with _devices_lock:
            key = (_devices.get(dev) or {}).get("dev_key")
    if not key and not pk_hex:
        if not _sig_enforced():
            return None
        # 设备档案没有任何密钥 = 被踢下线撤销过(或档案被清)。此时**浏览器导航**必须落引导页,
        # 让 SW/引导页走 dev-bind 自动重绑;只回一段裸 JSON 会让用户以为「配对已失效」且
        # 完全无法自愈(2026-11-17 用户实测:正式版短期/长期链接全卡在这段 JSON)。
        if _wants_html(handler):
            return (401, _sig_boot_html())
        return (401, {"ok": False, "error": "未知设备,请重新配对",
                      "boot": "dev-boot", "rebind": True})
    if not pk_hex and _ECDSA_SIG_SHAPE.match(sig or ""):
        # L2 设备(128-hex ECDSA 签名)但档案没有公钥(只有旧对称 key/被清过):
        # 对任何对称 key 都不可能验过,直接落重绑路径,别进 HMAC 分支制造假象。
        # 引导页 → dev-bind POST 幂等登记同一把公钥后自愈;宽容期下 bootstrap 会话
        # 也允许首次登记(_fresh_pair=not enforce),闭环成立(2026-11-22)。
        if _wants_html(handler):
            return (401, _sig_boot_html())
        return (401, {"ok": False, "error": "设备密钥未登记,请重新配对",
                      "boot": "dev-boot", "rebind": True})
    try:
        ts_i = int(float(ts))
    except Exception:
        ts_i = 0
    now = time.time()
    if abs(now - ts_i) > _SIG_WINDOW:
        return (401, {"ok": False, "error": "签名时间窗失效,请刷新页面重试"})
    msg = ("%s\n%s\n%d\n%s" % ((handler.command or "GET").upper(), p, ts_i, nonce)).encode()
    if pk_hex:
        # L2 ECDSA:设备用私钥签名(raw 64B r||s hex),闸机用档案公钥验证。
        try:
            ok_sig = _p256_verify(bytes.fromhex(pk_hex), msg, bytes.fromhex(sig))
        except Exception:
            ok_sig = False
        if not ok_sig:
            return (401, {"ok": False, "error": "设备签名校验失败"})
    else:
        # 存量双轨:SW 1.1.0 的对称 HMAC(dev_key 只在两端,兼容至 SW 1.2.0 铺开)
        try:
            good = hmac.new(bytes.fromhex(key or ""), msg, hashlib.sha256).hexdigest()
        except Exception:
            good = ""
        if not good or not hmac.compare_digest(good, sig.lower()):
            return (401, {"ok": False, "error": "设备签名校验失败"})
    # 验签成功后才消费 nonce:不能再让未认证请求预烧 nonce(审计 P1)。
    if not _sig_nonce_take(dev, nonce, now):
        return (401, {"ok": False, "error": "签名重放被拒绝"})
    return None
def _load_devices():
    """启动时恢复设备档案:一律先置为离线,并结算上次运行残留的在线时长。

    是否在线以本次运行的实际请求/心跳为准(housekeeping 空闲 DEVICE_IDLE_SECONDS 后下线)。
    """
    try:
        rows = json.loads(DEVICES_FILE.read_text(encoding="utf-8"))
    except Exception:
        return 0
    if not isinstance(rows, list):
        return 0
    # 与磁盘会话对账:会话的 ts 才是真实最后活跃时间(心跳/验证都会更新它),
    # 用它把历史上被"启动即刷新 last_seen"污染的值修回来(取较小值,只会更准不会更假)。
    ts_by_key = {}
    alias = {}          # 旧档案键(devid) → 新统一键(dev)
    try:
        sess_rows = json.loads(SESSIONS_FILE.read_text(encoding="utf-8"))
    except Exception:
        sess_rows = []
    for s in (sess_rows if isinstance(sess_rows, list) else []):
        if not isinstance(s, dict):
            continue
        dev = s.get("dev") or ""
        did = s.get("devid") or ""
        k = did or dev
        if k:
            ts_by_key[k] = max(ts_by_key.get(k, 0.0),
                               float(s.get("ts") or s.get("since") or 0))
        if dev and did and dev != did:
            alias[did] = dev
            ts_by_key[dev] = max(ts_by_key.get(dev, 0.0),
                                 float(s.get("ts") or s.get("since") or 0))
    migrated = False
    with _devices_lock:
        for r in rows:
            if not isinstance(r, dict) or not r.get("key"):
                continue
            key = r["key"]
            if key in alias:
                key = alias[key]
                r["key"] = key
                migrated = True
            real = ts_by_key.get(key)
            if real and (not r.get("last_seen") or real < r["last_seen"]):
                r["last_seen"] = real
            if r.get("online"):
                start = r.get("online_since") or 0
                end = r.get("last_seen") or start
                if end > start:
                    r["total_online"] = (r.get("total_online") or 0) + (end - start)
            r["online"] = False
            r["online_since"] = 0
            if key in _devices:
                # 迁移后与已有 dev 档案合并:只补缺失的密钥/身份字段,不覆盖较新的元数据
                cur = _devices[key]
                for f in ("dev_pubkey", "dev_key", "devid"):
                    if not cur.get(f) and r.get(f):
                        cur[f] = r[f]
                cur["last_seen"] = max(cur.get("last_seen") or 0, r.get("last_seen") or 0)
                continue
            _devices[key] = r
        # kb/06 第 40 条(2026-11-19)防降级不变量自愈清扫:ECDSA 档案与对称
        # dev_key 不共存。合并路径只补缺失字段,会把旧 HMAC 钥补进已有
        # dev_pubkey 的档案;历史脏数据同理。凡有 dev_pubkey 的档案,残留
        # dev_key 一律清除并落盘(幂等;验签 pk 优先,清掉不改变任何行为)。
        swept = 0
        for cur in _devices.values():
            if cur.get("dev_pubkey") and cur.pop("dev_key", None):
                swept += 1
        if swept:
            migrated = True
            print("[gate] 防降级清扫:清除 %d 台 ECDSA 设备残留的对称 dev_key" % swept, flush=True)
    if migrated:
        try:
            _dump_devices()
        except Exception as e:
            print("[gate] 设备档案键迁移落盘失败: %r" % (e,), flush=True)
    return len(_devices)

_last_sessions_payload = None
_last_devices_payload = None


def _dump_devices():
    global _last_devices_payload
    try:
        with _devices_lock:
            rows = [dict(d) for d in _devices.values()]
        # 锁外补 IP 归属地:**只读内存缓存,绝不联网**。
        # 2026-12-03:原来对每个没有 loc 的设备同步调 ip_location(3s 超时网络请求),
        # 冷启动/新装机时几百台设备就是几分钟起步(与 _dump_sessions 同源痛点);
        # 而且 housekeeping 每 2s 一轮,查不到的会一轮一轮重试,把心跳线程拖住。
        # 归属地是纯展示字段:有缓存就填,没有就留空,等设备下次活动时后台补。
        for r in rows:
            if not r.get("loc"):
                hit, loc = _ip_loc_cached(r.get("ip", ""))
                if hit and loc:
                    r["loc"] = loc
        # 条件写盘:housekeeping 每 2s 调一次,内容没变就跳过(空闲时从每 2s 一写变零写)
        payload = json.dumps(rows, ensure_ascii=False, indent=1)
        if payload != _last_devices_payload:
            _last_devices_payload = payload
            # 原子替换:并发/崩溃时不能让插件读到半截 JSON(设备档案截断=全部
            # App dev-bind 400,且重启后档案丢失)。与 _dump_sessions 同口径。
            _atomic_write_file(DEVICES_FILE, payload)
    except Exception:
        pass


def _notifs_load():
    """启动时从 NOTIFS_FILE 恢复内存环形缓冲与递增 id。"""
    global _notifs, _notifs_seq
    try:
        rows = json.loads(NOTIFS_FILE.read_text(encoding="utf-8")) or []
        if not isinstance(rows, list):
            rows = []
        _notifs = [r for r in rows if isinstance(r, dict) and r.get("id")]
        _notifs_seq = max([int(r.get("id", 0)) for r in _notifs] or [0])
    except Exception:
        _notifs = []
        _notifs_seq = 0


# C7(2026-11-20):notify 深链载荷白名单——只放 ASCII 可见字符里"URL 安全"的一段
# (字母数字 + -._~:/?#[]@!$&'()*+,;=% 空白一律拒),长度 ≤200;App/面板端各自再做
# 第二层校验(设备 id 白名单 / hash 参数解析),闸机只负责不让怪字符进通知流。
_LINK_SAFE_RE = re.compile(r"[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]{1,200}")


def _notifs_persist():
    """把最近 N 条通知落盘(重启后可补拉)。失败静默。"""
    try:
        with _notifs_lock:
            rows = _notifs[-PUSH_PERSIST_MAX:]
        _atomic_json_write(NOTIFS_FILE, rows)
    except Exception:
        pass


def _push_notify(kind, title, body, cat=NOTIF_CAT_SECURITY, link="",
                 state_key=None):
    """入队一条推送通知,返回新 id;推送总开关(push_enabled)关闭时丢弃并返回 None。
    kind: system / task_done / need_input / test / error 等。
    cat: official=官方消息(公告/客服) / security=本机安全动态(设备连入/配对/踢出/黑名单)。
    App/PC 通知中心按 cat 分渠道展示;缺省 security(闸机通知绝大多数是本机安全事件)。
    link: 可选深链载荷(2026-11-20 C7),只透传不解释——App 点通知时带到面板页做
    会话级直达。仅接受短小的可见 ASCII 安全字符集(见 _LINK_SAFE_RE),存进通知行
    的 "link" 字段;push-poll 原样下发,不匹配的值静默丢弃(闸机不为它负责语义)。
    state_key(批次②,kb/06 #63):状态型事件键(借鉴 dsh-bridge-next EventHub 的
    coalescing)。非空时同键旧通知在队列里被本条覆盖——轮询者从此只见最新状态,
    「断开→恢复」之类演进不再逐条堆积;与 #47/#59 的「同内容去重」不同轴,共存。"""
    global _notifs_seq
    try:
        st = gate_state()
        if not st.get("push_enabled"):
            return None
        title = (title or "").strip()[:120]
        body = (body or "").strip()[:500]
        if not title and not body:
            return None
        link = (link or "").strip()[:200]
        if link and not _LINK_SAFE_RE.fullmatch(link):
            link = ""
        sk = str(state_key)[:24] if state_key else None
        with _notifs_lock:
            if sk:
                # 状态型:同键旧行直接出队(Any 轮询者此后只能拉到最新状态)
                _notifs[:] = [r for r in _notifs if r.get("sk") != sk]
            _notifs_seq += 1
            row = {"id": _notifs_seq, "t": int(time.time()),
                   "kind": str(kind or "system")[:20],
                   "cat": cat if cat in (NOTIF_CAT_OFFICIAL, NOTIF_CAT_SECURITY) else NOTIF_CAT_SECURITY,
                   "title": title, "body": body}
            if sk:
                row["sk"] = sk
            if link:
                row["link"] = link
            _notifs.append(row)
            del _notifs[:-PUSH_NOTIFS_MAX]
        _notifs_persist()
        return _notifs_seq
    except Exception as e:
        _aux_warn("push", "推送通知入队失败: " + repr(e))
        return None


def _coalesce_batch(items):
    """批次内 last-write-wins 合并(批次②,kb/06 #64;借鉴 dsh-bridge-next
    ingest.coalesce_timeline_item_upserts):同一出站批次里键相同的条目只留
    最新一条、保序删除被覆盖者。
    键 = (kind, title):title 已编码事件主体(设备名/动作),同键多条 = 同一
    逻辑事件的重复演进,只交付最新状态;不同事件(不同 title)互不影响。
    与 #47/#59 的内容去重不同轴:那两个在入队/落盘时拦「同内容」重复,本函数
    在出队时归并「同键演进」,共存。缺 kind/title 的行无法可靠定键,原样保留。
    只合并返回值,不改 _notifs 队列本体(水位照常推进,消息中心历史完整)。"""
    if not isinstance(items, list) or len(items) < 2:
        return items
    latest = {}
    dropped = set()
    for i, r in enumerate(items):
        if not isinstance(r, dict):
            continue
        k = (str(r.get("kind") or ""), str(r.get("title") or ""))
        if k == ("", ""):
            continue
        prev = latest.get(k)
        if prev is not None:
            dropped.add(prev)
        latest[k] = i
    if not dropped:
        return items
    return [r for i, r in enumerate(items) if i not in dropped]


# ---- 辅助链路节流告警(2026-12-05,多端扫描批次⑨) ----
# 推送/事件落盘/webpair 轮询/心跳/IP 黑名单拉取这些「辅助链路」的 except 静默吞错
# 是「绝不拖垮主流程」的取舍(kb/06 #39),但连一条日志都没有时服务器侧故障
# (心跳连败→扣时长停摆)无从排查——本地 fwd.log 一片空白(kb/06 #15 形态)。
# 每 tag 60s 至多一条;告警自身任何异常都吞,绝不影响主流程。
_aux_warn_last = {}


def _aux_warn(tag, msg):
    try:
        now = time.time()
        if now - _aux_warn_last.get(tag, 0) < 60:
            return
        _aux_warn_last[tag] = now
        # kb/06 #59(2026-12-07):辅助链路告警统一走 _redact_exc——repr(e) 可能带
        # 请求 URL(含 ?at= 管理令牌)/凭据字段,这条日志会进 fwd.log,必须有必经脱敏出口。
        print("[gate/%s] %s" % (tag, _redact_exc(msg) if isinstance(msg, BaseException) else _redact_text(msg)),
              flush=True)
    except Exception:
        pass


# ---- 事件日志分类 + 降噪 ----
# 高频事件分钟级限速(devsig:宽容期无签名请求,浏览器/爬虫/反代探活都可能刷):
# 同 typ 在窗口内只记首条 + 一条汇总结,日志不再被单一种类冲屏。key=(typ, ip)。
_EVENT_THROTTLE = {}
_EVENT_THROTTLE_LOCK = threading.Lock()
EVENT_THROTTLE = {"devsig": 60.0, "ipbl_block": 60.0}  # ipbl_block 限频:防被封 IP 重试刷爆事件环(F-01)
EVENT_THROTTLE_SUMMARY = 10  # 窗口内汇总条数阈值(达到才补一条「另有 N 条」)


# ---- 事件环升级(kb/06 #59,2026-12-07,借鉴 dsh-bridge-next RuntimeLogStore)----
# 旧环只有条数上限(_EVENTS_MAX),四个缺口:
#   ① 无单调 seq——消费者无法判「哪条更新/丢了多少」;
#   ② 环内无内容去重——同事件(同 typ+同文案)在窗口内反复落盘,kb/16 记录过
#      「闸机侧同事件多行无去重」是推送去重(#47)没覆盖到的遗留;
#   ③ 只有条数保留——无字节/年龄上限,长文案事件可以把文件顶到很大;
#   ④ 文件损坏时整环静默清零——历史事件全丢且无痕迹。
_EVENT_AGE_MAX = 14 * 86400.0     # 年龄保留上限(秒)
_EVENT_BYTES_MAX = 512 * 1024     # 字节保留上限(序列化后)
_EVENT_DEDUP_SEC = 600.0          # 环内内容去重窗口(与推送去重 #47 同口径 10 分钟)
# 防呆排查 2026-12-18:error 类事件改用 90s 短去重窗。10 分钟同文案去重曾把 12-17
# 生产崩溃窗的 NameError×58 行(fwd.log 全量可查)压成 4 条事件,告警可见性失真;
# 完全豁免又会让请求级错误风暴刷爆事件环——90s 折中:持续故障每 90s 至少可见一条。
_EVENT_DEDUP_SEC_ERROR = 90.0
_EVENT_DEDUP_MAX = 2048           # 去重表上限(防膨胀;超限整体重置,只多记一条的代价)
_event_dedup = {}                 # fp -> 最近落盘 ts(进程内;重启后首条会再落一次,可接受)
# 状态型事件(sk)按「状态变迁」去重:同键同文案=重复(静默),同键换文案=演进(必记必推)。
# 修排查 I2:断→恢→断 的同文案再入曾被内容去重吞掉,手机/面板停在「已恢复」而实际已断。
_sk_last_state = {}               # sk -> 最近一次落盘文案(进程内)
_event_seq = [0]                  # 单调 seq,首次使用时从盘上续
_event_seq_loaded = [False]


def _event_fingerprint(typ, msg):
    """环内去重键 = typ + 脱敏后文案(和推送去重同一指纹口径)。"""
    try:
        return hashlib.sha1(("%s\x00%s" % (typ, msg)).encode("utf-8")).hexdigest()
    except Exception:
        return ""


def _events_load_ring():
    """读环 + 损坏自愈:JSON 解析失败时把坏文件改名留档(.bad,只留一代)再从空环开始,
    绝不让事件路径抛错;顺带把 seq 续上。非 list/元素非 dict 的脏行直接丢弃。"""
    rows = []
    try:
        raw = EVENTS_FILE.read_text(encoding="utf-8")
        rows = json.loads(raw) or []
        if not isinstance(rows, list):
            raise ValueError("events file is not a list")
        rows = [r for r in rows if isinstance(r, dict)]
    except Exception:
        try:
            if EVENTS_FILE.exists() and EVENTS_FILE.stat().st_size > 0:
                bad = EVENTS_FILE.with_suffix(".json.bad")
                try:
                    bad.unlink(missing_ok=True)
                except Exception:
                    pass
                EVENTS_FILE.replace(bad)
                _aux_warn("events", "事件环损坏,已留档 %s 并重建空环" % bad.name)
        except Exception:
            pass
        rows = []
    try:
        _event_seq[0] = max([int(r.get("seq", 0)) for r in rows] or [0])
    except Exception:
        _event_seq[0] = 0
    _event_seq_loaded[0] = True
    return rows


def _events_prune(rows):
    """三重保留:条数(_EVENTS_MAX)+字节(_EVENT_BYTES_MAX)+年龄(_EVENT_AGE_MAX),
    从最旧的一端裁剪。rows 按 seq 升序(追加序=时间序)。"""
    cutoff = time.time() - _EVENT_AGE_MAX
    while rows:
        drop = (len(rows) > _EVENTS_MAX
                or len(json.dumps(rows, ensure_ascii=False)) > _EVENT_BYTES_MAX
                or float(rows[0].get("t", 0) or 0) < cutoff)
        if not drop or len(rows) <= 1:
            break
        rows.pop(0)
    return rows


# ---- 风控上报待合并表(2026-12-14) ----
# 无凭证浏览器访问被拒时(_deny_unauthorized)按 IP 登记一次访问;浏览器端 JS 随后
# POST /browserctl-gate/risk-report 交来自报指纹,取回合并后转发服务器发风险邮件。
# 只存必要字段(IP/UA/路径/时间),10 分钟过期,上限 64 条,绝不存任何面板/会话数据。
_RISK_PENDING = {}
_RISK_PENDING_LOCK = threading.Lock()
_RISK_PENDING_TTL = 600.0
_RISK_PENDING_MAX = 64
# 闸机侧转发限频:同 IP 10 分钟最多 2 次转发(扫描器反复触发时保护服务器与邮件通道)。
_RISK_FWD_RATE = {}
_RISK_FWD_RATE_LOCK = threading.Lock()
# R-51：滑动窗内的独立 IP 熵上限。除了「同 IP 最多 2 次」，还必须限制
# 「独立 IP 数」，否则伪造/代理池每换一键就得到全新配额。32 个独立 IP 即
# 最多 64 次转发/10 分钟；正常家庭/小规模使用远低于这个量级。
_RISK_FWD_MAX_IPS = 32
_RISK_FWD_WINDOW_SEC = 600.0


def _risk_prune_locked(now):
    """锁内调用:过期清理 + 超限裁剪(最旧先出)。"""
    for k in [k for k, v in _RISK_PENDING.items()
              if now - float(v.get("ts", 0)) > _RISK_PENDING_TTL]:
        _RISK_PENDING.pop(k, None)
    while len(_RISK_PENDING) > _RISK_PENDING_MAX:
        try:
            oldest = min(_RISK_PENDING.items(), key=lambda kv: float(kv[1].get("ts", 0)))[0]
        except ValueError:
            break
        _RISK_PENDING.pop(oldest, None)


def _risk_stage_access(ip, ua, path):
    """无凭证拒绝时登记一次访问(供 risk-report POST 合并指纹)。失败静默。"""
    try:
        now = time.time()
        with _RISK_PENDING_LOCK:
            _risk_prune_locked(now)
            _RISK_PENDING[ip] = {"ua": (ua or "")[:200], "path": (path or "")[:200], "ts": now}
    except Exception:
        pass


def _risk_take_pending(ip):
    """取回并清除该 IP 的待合并记录(合并后不复用);无记录返回空 dict。"""
    try:
        with _RISK_PENDING_LOCK:
            ent = _RISK_PENDING.pop(ip, None)
        return ent if isinstance(ent, dict) else {}
    except Exception:
        return {}


def _risk_forward_ok(ip):
    """同 IP 10 分钟最多 2 次 + 窗口内最多 32 个独立 IP。

    表满时逐条清过期，不再 >512 全清（旧实现会同时重置所有在窗预算）。
    新独立 IP 超过熵上限即拒绝转发；既有 IP 仍按自己的 2 次预算判定。
    """
    try:
        now = time.time()
        with _RISK_FWD_RATE_LOCK:
            # 先逐条清理过期键，保留仍在窗口内的独立 IP 与各自计数。
            for k in [k for k, v in _RISK_FWD_RATE.items()
                      if now - float(v[0]) >= _RISK_FWD_WINDOW_SEC]:
                _RISK_FWD_RATE.pop(k, None)
            win = _RISK_FWD_RATE.get(ip)
            if win and now - float(win[0]) < _RISK_FWD_WINDOW_SEC:
                if int(win[1]) >= 2:
                    return False
                win[1] = int(win[1]) + 1
                return True
            if len(_RISK_FWD_RATE) >= _RISK_FWD_MAX_IPS:
                return False
            _RISK_FWD_RATE[ip] = [now, 1]
            return True
    except Exception:
        return True


def _append_event(typ, msg, cat=None, state_key=None):
    """事件日志(环形):验证/踢出/开关等,插件读走展示。
    2026-11-16:行内新增 cat 分类(EVENT_CATS 映射,缺省 other),日志页签按类分屏;
    devsig 类高频事件按 EVENT_THROTTLE[typ] 秒限速,窗口内多余条数记入汇总行。
    2026-12-07(kb/06 #59):单调 seq + 环内 (typ,文案) 10 分钟去重(与推送去重同口径,
    根治 kb/16「闸机侧同事件多行无去重」遗留)+ 字节/年龄三重保留 + 损坏留档自愈。
    开启 push_system 时,同步把可读系统事件推送到已配对的手机 App + 本机 win_push
    (两者都轮询 push-poll,一条通知双端弹出);安全事件 cat=security。
    state_key(批次②,kb/06 #63):状态型事件键(隧道断/恢复、2FA、签名开关等)。
    非 None 时事件行带 "sk" 标记,推送走「同键只留最新」覆盖合并(与 #59 的
    「同内容去重」不同轴:内容去重拦重复,状态键覆盖演进,两者共存)。
    读文件→追加→写文件用 _events_lock 串行化:并发调用(请求线程+housekeeping)
    会互相吞事件;写盘用原子替换,读方(_read_events/插件)见不到半截文件。"""
    now = time.time()
    # 限速判定在锁外(独立锁,不与文件锁嵌套);只影响落日志,不影响推送标题映射
    thr = EVENT_THROTTLE.get(typ)
    if thr:
        key = (typ,)  # 预留:当前只有 devsig 用 typ 级限速;若需按 IP 细分再扩 key
        with _EVENT_THROTTLE_LOCK:
            last = _EVENT_THROTTLE.get(key)
            if last is not None and now - last[0] < thr:
                last[1] += 1
                n = last[1]
                if n == EVENT_THROTTLE_SUMMARY:
                    _EVENT_THROTTLE[key] = [last[0], 0]
                    summary = "%s(另有 %d 条同类,已合并)" % (msg[:150], n)
                    _append_event(typ + "_sum", summary,
                                  cat=cat or EVENT_CATS.get(typ, "other"))
                return
            _EVENT_THROTTLE[key] = [now, 0]
    # 脱敏出口：事件会进浏览器日志页签、工单诊断包与手机推送，
    # 各调用点传进来的 msg 常拼了 IP/UA/路径（含 ?at= 管理令牌）。
    # kb/06 #59:先脱敏再算去重指纹——指纹同口径,推送与落盘不会各说各话。
    safe_msg = _redact_text(msg)[:200]
    fp = _event_fingerprint(typ, safe_msg)
    now_i = int(now)
    if state_key:
        # 状态型事件:按「同键状态是否变化」判定,绕过内容去重(修 I2,见 _sk_last_state 注)。
        sk = str(state_key)[:24]
        with _events_lock:
            changed = _sk_last_state.get(sk) != safe_msg
            _sk_last_state[sk] = safe_msg
        if not changed:
            return   # 同键同状态重复:与内容去重同口径,环与推送一起静默
    elif fp:
        with _events_lock:
            # error 类用短窗(见 _EVENT_DEDUP_SEC_ERROR 注);其余 10 分钟。
            win = _EVENT_DEDUP_SEC_ERROR if typ == "error" else _EVENT_DEDUP_SEC
            last_ts = _event_dedup.get(fp)
            if last_ts is not None and now - last_ts < win:
                dup = True
            else:
                _event_dedup[fp] = now
                if len(_event_dedup) > _EVENT_DEDUP_MAX:
                    _event_dedup.clear()
                    _event_dedup[fp] = now
                dup = False
        if dup:
            return   # 同事件窗口内已落盘:环与推送一起静默(推送钩子在下方,同键也会被 _notify_once 拦)
    try:
        with _events_lock:
            # 每次全量读环(与旧行为一致,300 条小文件):损坏自愈/seq 续号都在
            # _events_load_ring 单点完成,跨进程并发写也能把 seq 续上。
            rows = _events_load_ring()
            if cat is None:
                cat = EVENT_CATS.get(typ, "other")
            _event_seq[0] = int(_event_seq[0]) + 1
            row = {"seq": _event_seq[0], "t": now_i, "typ": typ,
                   "cat": str(cat)[:20], "msg": safe_msg}
            if state_key:
                row["sk"] = str(state_key)[:24]
            rows.append(row)
            rows = _events_prune(rows)
            _atomic_json_write(EVENTS_FILE, rows)
    except Exception as e:
        _aux_warn("events", "事件落盘失败: %r" % (e,))
    # 系统安全事件 → 手机推送 + 本机通知(push_enabled + push_system 双重控制;_push_notify 再查一次总开关)。
    # 2026-11-27 去噪(用户实测「一个消息一直出现」):
    # ① typ=verify 的裸「设备验证通过」不再推送——每个请求都会触发,踢下线后全设备
    #    自动重验证时几十秒内连发数条;有意义的新设备/新IP提醒已由 _notify_session
    #    带 10 分钟去重地发过,这里只剩纯噪音;
    # ② 其余类型走 _notify_once 按「类型+内容」10 分钟去重,同一消息(如同一次矩阵
    #    测试连发的多个「全部踢下线」)不再逐条刷屏。
    # kb/06 #59:推送正文改用脱敏后的 safe_msg——通知会落到 notifications.json 与
    # 手机消息中心,不能绕过事件环的脱敏出口。
    try:
        st = gate_state()
        if st.get("push_system"):
            title = SYSTEM_EVENT_TITLES.get(typ)
            if title and typ != "verify":
                # 状态变迁事件绕过 seen_key 窗口(「状态变化」本身就是去重判据;推送侧
                # sk 同键覆盖合并兜住风暴);普通事件维持 10 分钟内容去重。
                _notify_once("system", title, safe_msg, cat=NOTIF_CAT_SECURITY,
                             seen_key=None if state_key else "%s|%s" % (typ, safe_msg),
                             state_key=str(state_key) if state_key else None)
    except Exception:
        pass


def _read_events(cat=None):
    """读事件日志。cat=None 返回全部;否则只返回该分类(unknown/other 归并到 other)。"""
    try:
        rows = json.loads(EVENTS_FILE.read_text(encoding="utf-8")) or []
        rows = rows if isinstance(rows, list) else []
    except Exception:
        return []
    if not cat:
        return rows
    want = str(cat)[:20]
    if want == "other":
        return [r for r in rows if EVENT_CATS.get(str(r.get("typ", "")), "other") == "other"]
    return [r for r in rows if str(r.get("cat") or EVENT_CATS.get(str(r.get("typ", "")), "other")) == want]


# ---- 新设备 / 新 IP / 配对成功 通知(2026-11-16) ----
# 需求:「有其他设备或新 IP 登录网页端时,App 和电脑都发通知提醒;配对成功同理;
# 不是本人的话可以从日志/通知里直接踢掉」。实现 = 会话登记处(_gate_ensure_device /
# _gate_verify / _gate_long_pair_claim)调 _notify_session()。
# - _notify_session:一条通知同时进 App 与 Windows 通知中心(两端口径:App 15s 轮询
#   push-poll、win_push 驻留进程同端点轮询,kind=system 走同一队列)。
# - 记录键 _notify_seen:进程内存 set,防重启风暴;去重窗口 _NOTIFY_DEDUP_SEC
#   (同类事件 10 分钟不重复打扰);上限 4096 防膨胀。
# - 解除配对/被踢设备重新配对属管理员当面操作,豁免通知(kb/06 第 35 条语义)。
_NOTIFY_SEEN_ITEMS = {}  # fp -> [ts];_notifs_lock 保护,10 分钟窗口去重
_NOTIFY_DEDUP_SEC = 600.0


def _notify_fingerprint(text):
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def _notify_once(kind, title, body, cat=NOTIF_CAT_SECURITY, seen_key=None,
                 state_key=None):
    """去重通知:同一 seen_key 在 _NOTIFY_DEDUP_SEC 内只发一次(进程内)。
    state_key(批次②):透传给 _push_notify 做同键覆盖合并(kb/06 #63)。"""
    if seen_key:
        fp = _notify_fingerprint(seen_key)
        now = time.time()
        stale = []
        with _notifs_lock:
            for k, ts in list(_NOTIFY_SEEN_ITEMS.items()):
                if now - ts[0] > _NOTIFY_DEDUP_SEC:
                    stale.append(k)
            for k in stale:
                _NOTIFY_SEEN_ITEMS.pop(k, None)
            if fp in _NOTIFY_SEEN_ITEMS and now - _NOTIFY_SEEN_ITEMS[fp][0] < _NOTIFY_DEDUP_SEC:
                return False
            _NOTIFY_SEEN_ITEMS[fp] = [now]
            if len(_NOTIFY_SEEN_ITEMS) > 4096:
                _NOTIFY_SEEN_ITEMS.clear()
                _NOTIFY_SEEN_ITEMS[fp] = [now]
    _push_notify(kind, title, body, cat=cat, state_key=state_key)
    return True


def _notify_session(dev, name, kind, ip, ua, trigger, via):
    """设备会话登记 → 安全通知(新设备/新 IP/重新上线)。
    trigger: new_device(首次出现) / new_ip(IP 变化) / again(已知设备重新上线,静默)。
    via: '2fa'(网页验证) / 'pair'(配对链接/长期配对) / 'auto'(2FA 关闭自动登记)。
    通知正文含设备名/IP/归属地/来源,App 与 Windows 通知中心双端弹出;
    同 (dev,trigger,ip) 10 分钟内不重复打扰。"""
    try:
        label = {"new_device": "新设备登录", "new_ip": "已知设备更换 IP"}.get(trigger)
        if not label:
            return
        loc = _ip_loc_display(ip)
        kind_label = {"web": "网页", "app": "App"}.get(kind, kind or "?")
        via_label = {"2fa": "2FA 验证", "pair": "配对授权", "auto": "自动登记"}.get(via, via or "?")
        body = "%s · %s · IP %s%s · %s" % (
            name or "未知设备", kind_label, ip,
            ("(" + loc + ")" if loc and loc != "内网" else ""),
            via_label)
        _notify_once("system", "%s: %s" % (label, name or kind_label), body,
                     cat=NOTIF_CAT_SECURITY, seen_key="%s|%s|%s|%s" % (dev, trigger, ip, kind))
        _append_event("verify", "%s: %s IP=%s UA=%s via=%s" % (label, name or "?", ip, (ua or "")[:40], via))
    except Exception:
        pass


def _ip_loc_display(ip):
    """IP 归属地(给通知/日志用)。只读缓存;缺了排后台补,绝不阻塞当前请求。

    2026-12-03:原来直接 `ip_location(ip)` = 同步 3s 网络调用,而它被
    `_notify_session()`(设备登录通知)调用 → 新设备首开最多被拖 3 秒。
    归属地只是文案,查不到就先不带,后台查完下次通知/列表自然带上。
    """
    try:
        hit, loc = _ip_loc_cached(ip)
        if hit:
            return loc
        # 缺结论:排后台(按 ip 去重;dev 传空串时 _spawn_loc_backfill 只回填缓存)
        try:
            _spawn_loc_backfill("", ip)
        except Exception:
            pass
        return ""
    except Exception:
        return ""


# ---- IP 归属地(设备列表显示) ----
_IP_LOC_CACHE = {}  # ip -> {"loc": str, "ts": float}
IP_LOC_TTL = 12 * 3600.0
IP_LOC_FAIL_TTL = 600.0
# 缓存落盘(2026-12-03 用户要求「缓存放服务端」):归属地是纯展示字段,但每次
# 进程重启都要重新联网查一遍太浪费——持久化后重启即命中,列表/通知立刻就有归属地,
# 后台线程只负责真正没见过的 IP。文件是本机运行态,已 gitignore,随闸机目录走。
IP_LOC_FILE = HERE / "browserctl_iploc.json"
IP_LOC_MAX = 800          # 上限:超出按 ts 丢最旧的(防文件无限长)
_ip_loc_dirty = False


def _ip_loc_load():
    """启动时恢复归属地缓存(纯本地读盘,不联网)。损坏/缺失都静默当空。"""
    global _ip_loc_dirty
    try:
        rows = json.loads(IP_LOC_FILE.read_text(encoding="utf-8"))
    except Exception:
        return 0
    if not isinstance(rows, dict):
        return 0
    now = time.time()
    kept = 0
    with _gate_lock:
        for ip, v in rows.items():
            if not isinstance(v, dict):
                continue
            ts = float(v.get("ts") or 0)
            loc = str(v.get("loc") or "")
            ttl = IP_LOC_TTL if loc else IP_LOC_FAIL_TTL
            if now - ts >= ttl:      # 过期的不载入,让后台重新查
                continue
            _IP_LOC_CACHE[str(ip)] = {"loc": loc, "ts": ts}
            kept += 1
    _ip_loc_dirty = False
    return kept


def _ip_loc_save():
    """把缓存原子落盘(有变化才写)。失败静默:归属地丢了不影响任何功能。"""
    global _ip_loc_dirty
    if not _ip_loc_dirty:
        return False
    try:
        with _gate_lock:
            items = [(ip, dict(v)) for ip, v in _IP_LOC_CACHE.items()]
            _ip_loc_dirty = False
        if len(items) > IP_LOC_MAX:
            items.sort(key=lambda kv: kv[1].get("ts", 0), reverse=True)
            items = items[:IP_LOC_MAX]
            with _gate_lock:
                _IP_LOC_CACHE.clear()
                _IP_LOC_CACHE.update({ip: v for ip, v in items})
        payload = json.dumps(dict(items), ensure_ascii=False, indent=0)
        _atomic_write_file(IP_LOC_FILE, payload)
        return True
    except Exception:
        _ip_loc_dirty = True
        return False


def _is_private_ip(ip):
    if not ip:
        return True
    if ip.startswith("10.") or ip.startswith("192.168.") or ip.startswith("127."):
        return True
    if ip.startswith("172."):
        try:
            b = int(ip.split(".")[1])
            if 16 <= b <= 31:
                return True
        except (ValueError, IndexError):
            return True
    if ip == "::1" or ip.lower().startswith("fe80"):
        return True
    return False


def _ip_loc_cached(ip):
    """只读内存缓存,绝不联网。返回 (是否已有结论, 归属地)。

    冷启动/心跳/落盘等热路径一律用它;没有结论时返回 (False, ""),
    由调用方交给后台线程 `_spawn_loc_backfill` 去查(3s 超时的网络调用)。
    """
    if not ip or _is_private_ip(ip):
        return True, "内网"
    with _gate_lock:
        hit = _IP_LOC_CACHE.get(ip)
        now = time.time()
    if hit:
        ttl = IP_LOC_TTL if hit.get("loc") else IP_LOC_FAIL_TTL
        if now - hit.get("ts", 0.0) < ttl:
            return True, hit.get("loc") or ""
    return False, ""


def ip_location(ip):
    """查询 IP 归属地(省+市),带内存缓存(12h)。只对外网 IP 做查询。"""
    if not ip or _is_private_ip(ip):
        return "内网"
    with _gate_lock:
        hit = _IP_LOC_CACHE.get(ip)
        now = time.time()
        if hit and now - hit["ts"] < IP_LOC_TTL:
            return hit["loc"]
    loc = ""
    try:
        url = "https://whois.pconline.com.cn/ipJson.jsp?ip=%s&json=true" % urllib.parse.quote(ip)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://whois.pconline.com.cn/"})
        with urllib.request.urlopen(req, timeout=3.0) as r:
            raw = r.read()
        try:
            j = json.loads(raw.decode("utf-8"))
        except Exception:
            j = json.loads(raw.decode("gb18030"))
        pro = (j.get("pro") or "").strip()
        city = (j.get("city") or "").strip()
        if pro and city:
            loc = pro + city
        elif pro:
            loc = pro
        elif city:
            loc = city
    except Exception:
        loc = ""
    ttl = IP_LOC_TTL if loc else IP_LOC_FAIL_TTL
    global _ip_loc_dirty
    with _gate_lock:
        _IP_LOC_CACHE[ip] = {"loc": loc, "ts": time.time()}
        _ip_loc_dirty = True
    # 落盘(原子写、失败静默):下次进程重启直接命中,不再联网重查
    _ip_loc_save()
    return loc or ""


_loc_inflight = set()
_loc_inflight_lock = threading.Lock()


def _spawn_loc_backfill(dev, ip):
    """A3(2026-11-25):新设备/新 IP 的归属地查询放后台线程,不拖慢首个响应。
    ip_location 内部是 3s 超时的网络调用,同步执行会阻塞新会话的第一次放行
    (闸机重启后首开/新设备首开感知可达秒级)。查完回填会话与设备档案;
    同 (dev, ip) 去重防并发重复查询;失败静默(loc 留待下次 _dump_sessions 补)。
    锁内绝不调用的原则不变(2026-11-16 修复,py-spy 实测 45 线程堵 _gate_lock)。"""
    key = ip
    with _loc_inflight_lock:
        if key in _loc_inflight:
            return
        _loc_inflight.add(key)

    def _work():
        snap = {}
        try:
            try:
                loc = ip_location(ip) or ""
            except Exception:
                loc = ""
            with _gate_lock:
                info = _sessions.get(dev)
                if info is not None and loc and not info.get("loc"):
                    info["loc"] = loc
                snap = dict(_sessions.get(dev) or {})
        except BaseException:
            snap = {}
        finally:
            with _loc_inflight_lock:
                _loc_inflight.discard(key)
        if snap:
            try:
                _device_ensure(_device_key({"dev": dev, **snap}),
                               {"dev": dev, **snap})
                # allow_backfill=False:本线程自己刚补完,别再排程(否则 loc 查不到时
                # 会在 discard 之后又被 _dump_sessions 重新排上,成环刷网络)。
                _dump_sessions(allow_backfill=False)
            except Exception:
                pass

    threading.Thread(target=_work, daemon=True, name="bc-loc-backfill").start()


def _dump_sessions(allow_backfill=True):
    """把内存会话落盘(housekeeping 每 2s 一次、启动恢复时一次)。

    ⚠️ 2026-12-03 性能根因(用户报「测试版转圈 2 分钟,正式版 20 秒」):
    这里原来对**每一行**同步调 `ip_location()`——即对 whois.pconline.com.cn 的
    HTTPS 请求,3s 超时。冷启动 `_load_sessions()` 恢复 15 个会话 → 15×3s ≈ 45s,
    fwd 才迟迟绑不上端口(实测 bench:冷启动 48.39s,其中 `_load_sessions` 43.95s,
    其它全部 <2s)。正式版只有 1 个会话所以 ~3s,看起来"正常"。
    归属地纯展示用,绝不能拖住启动/心跳:现在只读内存缓存(不联网),缺失的行
    先落空串,交给已有后台线程 `_spawn_loc_backfill`(同 (dev,ip) 去重,查完回填)。
    `allow_backfill=False` 供后台线程自己回写时用,避免自我再排程成环。
    """
    global _last_sessions_payload
    with _gate_lock:
        now = time.time()
        rows = [
            {"dev": dev, "ip": info.get("ip", ""), "ua": info.get("ua", ""),
             "name": info.get("name", ""), "kind": info.get("kind", ""),
             "devid": info.get("devid", ""),
             "since": info.get("since", info.get("ts", now)),
             "ts": info.get("ts", now)}
            for dev, info in _sessions.items()
        ]
    # 锁外定归属地:只查内存缓存,绝不联网(理由见函数头)
    pending = []
    for row in rows:
        hit, loc = _ip_loc_cached(row.get("ip", ""))
        row["loc"] = loc
        if not hit and row.get("dev"):
            pending.append((row.get("dev"), row.get("ip", "")))
    # 条件写盘:housekeeping 每 2s 调一次,内容没变就跳过。锁内只剩序列化,
    # 空闲时(设备无新请求)不再每 2s 两次写盘,锁竞争窗口也随之消失。
    payload = json.dumps(rows, ensure_ascii=False, indent=1)
    if payload != _last_sessions_payload:
        _last_sessions_payload = payload
        # 原子替换写:插件/fwd 随时在读这个文件,不能让它读到半截 JSON
        _atomic_write_file(SESSIONS_FILE, payload)
    # 同步写入设备历史注册表
    _dump_devices()
    # 缺归属地的排后台查(去重),完全不阻塞调用方
    if allow_backfill:
        for dev, ip in pending:
            try:
                _spawn_loc_backfill(dev, ip)
            except Exception:
                pass


def _load_sessions():
    """闸机启动时从磁盘恢复已认证设备:设备认过 2FA 后,
    30 天内(或直到被踢下线)不再要求输入动态码。"""
    try:
        rows = json.loads(SESSIONS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return 0
    now = time.time()
    restored = 0
    with _gate_lock:
        for r in rows if isinstance(rows, list) else []:
            dev = r.get("dev") if isinstance(r, dict) else None
            if not dev:
                continue
            since = float(r.get("since") or r.get("ts") or now)
            # 按「当前设置的会话时长」清理(C2:调短后老会话也随之过期;
            # 调长只影响新签发,这里用当前值兜底,偏差可接受)
            if now - since > _gate_max_age():
                continue
            _sessions[dev] = {
                "ip": r.get("ip", ""),
                "ua": r.get("ua", ""),
                "name": r.get("name", ""),
                "kind": r.get("kind", ""),
                "devid": r.get("devid", ""),
                "since": since,
                "ts": float(r.get("ts") or since),
            }
            # 只恢复"受信任会话",不把设备标成在线:闸机刚起来时没有任何设备真的连着,
            # 在线状态由后续心跳/请求重新建立(否则 2FA 30 天保留会让设备永远"在线")。
            _device_ensure(_device_key({"dev": dev, **r}), _sessions[dev],
                           online=False, last_seen=_sessions[dev]["ts"])
            restored += 1
    # 为已恢复的会话补 IP 归属地 + 设备注册,写入文件(锁已释放)
    if restored:
        _dump_sessions()
    return restored


# ---- 配对 grant 落盘:长期配对的有效期是 7 天,不能只活在进程内存里 ----
# 症状:在面板上点「App 配对」生成二维码,过一会儿(闸机被看门狗拉起 / stop+start /
# 插件 ensure / 用户重启电脑)再扫,闸机回 403「配对链接已失效」,手机 App 显示
# 「配对已失效或未授权」。临时配对 60s 内就被消费掉了,所以从来看不出问题 ——
# 这正是"一次性链接能进、长期链接进不去"。落盘后重启不再丢已经发出去的码。

def _dump_grants():
    """把未过期的 grant 写入 GRANTS_FILE(原子写;失败不抛,不影响配对主流程)。"""
    now = time.time()
    with _gate_lock:
        items = [(g, dict(rec)) for g, rec in _grants.items()
                 if float(rec.get("exp", 0)) > now]
    if not items:
        try:
            GRANTS_FILE.unlink()
        except OSError:
            pass
        return
    payload = json.dumps({"ts": now,
                          "grants": {g: rec for g, rec in items}},
                         ensure_ascii=False, indent=1)
    tmp = GRANTS_FILE.with_suffix(".json.tmp")
    try:
        tmp.write_text(payload, encoding="utf-8")
        os.replace(tmp, GRANTS_FILE)
    except Exception:
        try:
            tmp.unlink()
        except OSError:
            pass


def _load_grants():
    """闸机启动时恢复未过期的 grant,让已经发出去的二维码仍然可用。"""
    try:
        raw = json.loads(GRANTS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return 0
    rows = raw.get("grants") if isinstance(raw, dict) else None
    if not isinstance(rows, dict):
        return 0
    now = time.time()
    restored = 0
    with _gate_lock:
        for g, rec in rows.items():
            if not isinstance(rec, dict):
                continue
            try:
                exp = float(rec.get("exp", 0))
                uses = max(1, min(50, int(rec.get("uses", 1))))
                remaining = max(0, min(uses, int(rec.get("remaining", 1))))
            except (TypeError, ValueError):
                continue
            if exp <= now or remaining <= 0:
                continue
            _grants[g] = {"exp": exp, "uses": uses, "remaining": remaining,
                          "kind": rec.get("kind", "pair")}
            restored += 1
    # 清掉文件里已过期的残留,避免文件只涨不缩
    if restored:
        _dump_grants()
    return restored


def _browser_tag(ua):
    """从 UA 提取浏览器名+大版本(Edge > Firefox > Chrome/Chromium/CriOS > Safari)。
    无匹配返回空串。手机浏览器开"电脑版"模式时 UA 是 X11; Linux,只能靠浏览器名辨认。"""
    import re
    u = ua or ""
    m = re.search(r'Edg(?:e|A|iOS)?/(\d+)', u)
    if m:
        return "Edge " + m.group(1)
    m = re.search(r'Firefox/(\d+)', u)
    if m:
        return "Firefox " + m.group(1)
    m = re.search(r'(?:Chrome|Chromium|CriOS)/(\d+)', u)
    if m:
        return "Chrome " + m.group(1)
    m = re.search(r'Version/(\d+)', u)
    if m and "Safari" in u:
        return "Safari " + m.group(1)
    return ""


def _friendly_device_name(ua):
    """从 User-Agent 解析友好设备名,非 App/脚本的普通浏览器追加「· 浏览器 大版本」。
    例:Linux · Chrome 141(手机浏览器电脑版模式)、Windows 10/11 · Edge 141。"""
    os_name = _device_os_name(ua)
    b = _browser_tag(ua)
    if b and not os_name.startswith("DSH Remote") \
            and "脚本" not in os_name and "命令行" not in os_name \
            and os_name not in ("未知设备",):
        return os_name + " · " + b
    return os_name


def _device_os_name(ua):
    """从 User-Agent 解析设备/OS 名称(不含浏览器后缀)。"""
    u = (ua or "").strip()
    if not u:
        return "未知设备"
    # DSH Remote 手机 App（WebView 里带了专属标识）
    if "DshRemote/" in u:
        import re
        # App 1.1.21+ 的 UA 尾部自带 DshModel/DshOs 令牌（机型+系统版本），优先取——
        # 桌面 UA 是自造的，此前没有任何设备信息，所有 App 会话挤成「DSH Remote · Android」
        # 一个桶（管理后台 Top 设备看不到机型）。旧版 App/手机版默认 UA 回退 Android/Build 解析。
        mo = re.search(r'DshModel/([^\s/]+)', u)
        vo = re.search(r'DshOs/([\d.]+)', u)
        m = re.search(r'Android\s+([\d.]+)', u)
        mm = re.search(r';\s*([^/\s;]+)\s*Build/', u)
        model = (" " + mo.group(1)) if mo else ((" " + mm.group(1)) if mm else "")
        ver = vo.group(1) if vo else (m.group(1) if m else "")
        # 与 web 分支同口径:「Android13 RMX3700」不加空格
        return "DSH Remote · Android%s%s" % (ver, model)
    # 脚本/爬虫
    if "Python-urllib" in u:
        return "脚本/API"
    if "curl/" in u or "wget/" in u:
        return "命令行工具"
    # 移动端设备名
    import re
    # iPhone 型号
    m = re.search(r'iPhone\s*OS\s*(\d+[\d_]*)', u)
    if m:
        ver = m.group(1).replace("_", ".")
        return "iPhone iOS %s" % ver
    # Android 设备型号(通常是 "Linux; Android X; Model" 格式)
    m = re.search(r'Android\s+([\d.]+)', u)
    model = ""
    mm = re.search(r';[\s]*([^/\s;]+)\s*Build/', u)
    if mm:
        model = " " + mm.group(1)
    if m:
        return "Android%s%s" % (m.group(1), model)
    # macOS
    m = re.search(r'Mac\s*OS\s*X\s*([\d_]+)', u)
    if m:
        return "macOS %s" % m.group(1).replace("_", ".")
    # Windows
    m = re.search(r'Windows\s*NT\s*([\d.]+)', u)
    wn = {"10.0": "10/11", "6.3": "8.1", "6.2": "8", "6.1": "7", "6.0": "Vista", "5.2": "XP x64", "5.1": "XP"}
    if m:
        ver = wn.get(m.group(1), m.group(1))
        return "Windows " + ver
    # Linux
    if "Linux" in u:
        return "Linux"
    if "CrOS" in u:
        return "ChromeOS"
    # 兜底:取第一个有意义的字段
    if u.startswith("Mozilla/"):
        parts = u.split("(")
        if len(parts) > 1:
            inside = parts[1].split(")")[0]
            return inside.split(";")[0].strip()[:30]
    return u[:30]


# ---- 黑名单 ----

def _read_blacklist():
    try:
        rows = json.loads(BLACKLIST_FILE.read_text(encoding="utf-8"))
        return rows if isinstance(rows, list) else []
    except Exception:
        return []


def _write_blacklist(rows):
    if not isinstance(rows, list):
        rows = []
    # 去重:一个 IP 只能有一条
    seen_ip = set()
    deduped = []
    for r in rows:
        ip = r.get("ip", "").strip()
        if not ip or ip in seen_ip:
            continue
        seen_ip.add(ip)
        deduped.append(r)
    try:
        BLACKLIST_FILE.write_text(json.dumps(deduped, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass
    return deduped


def _blacklist_check(ip, dev):
    """返回被阻止的摘要,如果不在黑名单则返回 None。"""
    rows = _read_blacklist()
    for r in rows:
        if r.get("ip") == ip:
            return r.get("reason") or "被管理员拉黑"
        if r.get("dev") == dev:
            return r.get("reason") or "被管理员拉黑"
    return None


# ---- 用户侧 IP 黑名单(F-01「风控中心」闸机兜底层,2026-11-25)----
# 契约单一来源: docs/notes/issue-report-20261125/f01-design.md(§2.4 拉取端点、§3.3 失败策略、
# §6 闸机兜底实施要点)。职责:
#   1. 守护拉取:fwd housekeeping 每 IPBL_PULL_INTERVAL(~5min)POST /api/gate/ipbl 拉
#      本机 uid 对应 owner 的黑名单(port+linkSecret 鉴权,与 heartbeat 同款凭据体系,
#      凭据走 body 不进 URI,规避 kb/09 F-09);
#   2. 本地缓存:browserctl_ipbl_cache.json(运行态 json,别删别提交,模式同 blacklist,
#      原子写 tmp+rename);
#   3. 请求入口执行:GateHandler._dispatch 最前端(_client_ip 之后、2FA/Cookie 校验之前),
#      命中即 403,覆盖该 uid 链接的任何路径/方法(面板页/静态资源/api/WS/gate 端点)。
# 失败策略(设计 §3.3):拉取失败沿用上次列表(fail-closed 于数据、fail-open 于连通性),
# 只有成功拉到空列表才清空;缓存文件损坏当作空黑名单(容器/边缘层仍在兜)。
# 与全局黑名单(_blacklist_check,管理员用)互不干扰、判断独立;IP 口径沿用 _client_ip()
# 只信最后一跳,本模块不做任何新的 IP 解析。
# 生效需用户重启闸机(红线 #4,沙箱不 start/stop)。

IPBL_PULL_INTERVAL = 300.0                       # 拉取节奏(设计定的 ~5min;拉取线程绝不阻塞主请求路径)
IPBL_CACHE_FILE = HERE / "browserctl_ipbl_cache.json"
IPBL_PULL_TIMEOUT = 8.0

_ipbl_lock = threading.Lock()
_ipbl_nets = []      # [(ip_network 对象, 原始条目 cidr 文案)],解析失败的条目跳过(不误伤)
_ipbl_uid = ""       # 最近一次成功拉取到的 owner uid(缓存透传)
_ipbl_pull_next = 0.0  # 下次拉取墙钟(housekeeping 节流用)

_IPBL_DENY_HTML = (
    "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<title>403</title>"
    "<style>html,body{background:#000;height:100%;margin:0;display:flex;"
    "align-items:center;justify-content:center}"
    "p{color:#94a3b8;font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif;"
    "font-size:14px}</style></head>"
    "<body><p>访问被拒绝:你的 IP 已被设备主人封禁。</p></body></html>"
)


def _ipbl_norm_addr(value):
    """IP 字符串 → 地址对象。v4-mapped v6(::ffff:a.b.c.d)折算成 IPv4,
    与后端 src/ipbl.js parseIp 口径一致(封 1.2.3.4 要能挡住 v4-mapped 形态)。
    解析失败返回 None。"""
    try:
        addr = ipaddress.ip_address(str(value or "").strip())
    except Exception:
        return None
    mapped = getattr(addr, "ipv4_mapped", None)
    if mapped is not None:
        return mapped
    return addr


def _ipbl_parse_net(cidr):
    """黑名单条目 cidr → ip_network(strict=False,主机位不清零也接受)。
    v4-mapped 网段折算成 IPv4 网段(与 ipbl.js parseCidr 同语义)。
    协议族语义一致:v4 条目只匹配 v4、v6 条目只匹配 v6(折算后,不同族不相交)。
    解析失败返回 None(脏数据跳过,不误伤)。"""
    s = str(cidr or "").strip()
    if not s or len(s) > 64:
        return None
    try:
        net = ipaddress.ip_network(s, strict=False)
    except Exception:
        return None
    if net.version == 6:
        mapped = getattr(net.network_address, "ipv4_mapped", None)
        if mapped is not None:
            prefix = net.prefixlen - 96
            if prefix < 0:
                return None
            try:
                net = ipaddress.ip_network((mapped, prefix), strict=False)
            except Exception:
                return None
    return net


def _ipbl_rebuild(items):
    """items([{id,cidr,note,ts}]) → 解析后的网络列表(锁内整体替换,请求路径无等待)。"""
    nets = []
    for e in items or []:
        if not isinstance(e, dict):
            continue
        net = _ipbl_parse_net(e.get("cidr"))
        if net is not None:
            nets.append((net, str(e.get("cidr"))))
    global _ipbl_nets
    with _ipbl_lock:
        _ipbl_nets = nets


def _ipbl_hit(ip):
    """IP 是否命中用户黑名单:命中返回条目 cidr 文案,否则 None(无名单/解析失败)。
    请求主路径上的执行点,任何异常一律兜住不得外抛(kb/06:请求路径兜 BaseException,
    黑名单执行失败绝不能让闸机 500)。"""
    try:
        with _ipbl_lock:
            nets = _ipbl_nets
        if not nets:
            return None
        addr = _ipbl_norm_addr(ip)
        if addr is None:
            return None
        for net, cidr in nets:
            if addr.version == net.version and addr in net:
                return cidr
    except BaseException:
        return None
    return None


def _ipbl_load_cache():
    """闸机启动时恢复上次拉取的黑名单缓存;文件损坏/缺失当作空黑名单(fail-open,
    设计 §6.5:边缘/容器层仍在兜,闸机侧绝不因本地坏档锁死)。"""
    global _ipbl_uid
    try:
        data = json.loads(IPBL_CACHE_FILE.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return
        _ipbl_uid = str(data.get("uid") or "")
        _ipbl_rebuild(data.get("items"))
        with _ipbl_lock:
            n = len(_ipbl_nets)
        if n:
            print("已恢复用户 IP 黑名单 %d 条(updatedAt=%s)" % (n, data.get("updatedAt") or "?"), flush=True)
    except Exception:
        pass


def _ipbl_save_cache(uid, updated_at, items):
    """缓存原子写(tmp+rename,kb/04);失败静默——内存态仍生效,下次拉取再试。"""
    try:
        payload = json.dumps({
            "uid": str(uid or ""),
            "updatedAt": int(updated_at or 0),
            "fetchedAt": int(time.time() * 1000),
            "items": list(items or []),
        }, ensure_ascii=False)
        _write_json_file_atomic(IPBL_CACHE_FILE, payload)
    except Exception:
        pass


def _ipbl_pull_tick():
    """fwd housekeeping 每 2s 调一次,内部按 IPBL_PULL_INTERVAL 节流(~5min 一拉)。
    成功才换列表:updatedAt+items 与缓存一致就不动;失败/离线沿用上次列表
    (连续失败不自动清空,绝不「拉取失败 = 无黑名单」,设计 §3.3)。
    未配对/自建模式没有服务器签发的端口+密钥 → 跳过(与 heartbeat 同口径)。
    凭据不打印、不进 URI。"""
    global _ipbl_pull_next, _ipbl_uid
    try:
        st = read_state()
        port = int(st.get("remote_port") or 0)
        secret = st.get("link_secret")
        if port <= 0 or not secret:
            return
        now = time.time()
        if now < _ipbl_pull_next:
            return
        _ipbl_pull_next = now + IPBL_PULL_INTERVAL
        req = urllib.request.Request(
            "https://%s/dsh-remote/api/gate/ipbl" % public_host(),
            data=json.dumps({"port": port, "secret": secret}).encode("utf-8"),
            headers={"Content-Type": "application/json", "User-Agent": "browserctl-heartbeat/1"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=IPBL_PULL_TIMEOUT) as r:
            data = json.loads(r.read().decode("utf-8") or "{}")
        if not isinstance(data, dict) or not data.get("ok"):
            return
        items = data.get("items")
        if not isinstance(items, list):
            items = []
        uid = str(data.get("uid") or "")
        updated_at = data.get("updatedAt") or 0
        try:
            cached = json.loads(IPBL_CACHE_FILE.read_text(encoding="utf-8"))
        except Exception:
            cached = {}
        if (isinstance(cached, dict) and cached.get("uid") == uid
                and cached.get("updatedAt") == updated_at and cached.get("items") == items):
            return  # 名单没变:不重建、不重写文件(拉取周期内的常态)
        _ipbl_rebuild(items)
        _ipbl_uid = uid
        _ipbl_save_cache(uid, updated_at, items)
    except Exception as e:
        # 离线/官网抖动:沿用上次列表,绝不清空(fail-closed 于数据);节流留痕便于排查
        _aux_warn("ipbl", "IP 黑名单拉取失败(沿用旧列表): " + repr(e))


def _process_kicks():
    """消费 state.gate_kick_devs(定向踢)与 gate_kick_seq(全部踢)。
    定向踢一律记入"已踢"名单(与 _gate_kick 对齐,2FA 开启/关闭都生效),
    防设备带旧 Cookie 重新登记;全部踢(seq 路径)仅 2FA 关闭时记——该路径
    不识别管理员,2FA 开启时若也记会把管理员自己锁在验证页之外。"""
    global _kick_seq_seen
    try:
        st = read_state()
    except Exception:
        return
    devs = st.get("gate_kick_devs") or []
    seq = st.get("gate_kick_seq", 0)
    changed = False
    kicked_any = False
    twofa_off = not st.get("totp_enabled")
    kicked_extra = []
    ssh_pending = []   # SSH 反注册收集在锁内、执行在锁外(单次 SSH 最多 ~15s)
    if devs:
        with _gate_lock:
            for d in devs:
                info = _sessions.pop(d, None)
                if info is not None:
                    _device_close(_device_key({"dev": d, **info}))
                    changed = True
                    kicked_any = True
                    _append_event("kick", "踢出设备 %s" % d)
                    ssh_pending.append(d)
                kicked_extra.append(d)
        st["gate_kick_devs"] = []
        changed = True
    if seq != _kick_seq_seen:
        with _gate_lock:
            # 2026-12-02：锁内重读 seq。锁外读到的可能是 kick-all 落盘前的旧值，
            # 拿旧值和内存里的新值比会误判成「又踢了一次」，把管理员刚恢复的会话清掉。
            seq_now = int(read_state().get("gate_kick_seq", 0) or 0)
            if seq_now > 0 and seq_now != _kick_seq_seen:
                _kick_seq_seen = seq_now
                if twofa_off:
                    kicked_extra.extend(list(_sessions.keys()))
                # 通知服务器清除全部设备 + 关闭设备历史条目(SSH 挪锁外)
                for d in list(_sessions.keys()):
                    info = _sessions[d]
                    _device_close(_device_key({"dev": d, **info}))
                    ssh_pending.append(d)
                _sessions.clear()
                changed = True
                kicked_any = True
                _append_event("kick", "全部踢下线")
    if kicked_extra:
        st["gate_kicked_devs"] = _cap_kicked([*(st.get("gate_kicked_devs") or []), *kicked_extra])
        changed = True
    # 定向踢同样必须撤密钥(契约:踢出=密钥作废)。在锁外做:_device_revoke_key
    # 会 _dump_devices → ip_location 再取 _gate_lock,锁内调用会自锁。
    for d in dict.fromkeys(kicked_extra):
        try:
            _device_revoke_key(d)
        except Exception:
            pass
    # SSH 反注册全部放到 _gate_lock 外执行:失败只继续,不影响本地踢出
    for d in ssh_pending:
        try:
            _server_unregister_device(d)
        except BaseException:
            pass
    if changed:
        # 字段级写:只动 kick 相关键(kb/06 第 24 条)。st 的 gate_kick_devs/gate_kicked_devs
        # 是本函数真正要写的;frpc_pid/tunnel_ok 等一律保留磁盘当前值。
        try:
            update_state(lambda s: {**s,
                                    "gate_kick_devs": st.get("gate_kick_devs") if devs else s.get("gate_kick_devs"),
                                    "gate_kicked_devs": st.get("gate_kicked_devs", s.get("gate_kicked_devs"))})
        except Exception:
            pass
    if kicked_any:
        # 关键:踢完必须同步设备列表文件。否则面板仍显示"在线",而且闸机重启
        # 会把文件里的被踢设备原样恢复回来(踢下线形同虚设)。
        _dump_sessions()

# ---- 闸机原生用量聚合（数据源 = DSH 本体 RPC，不依赖任何用量插件） ----
# 背景：手机端「主机状态」面板的用量页原先经闸机反代调第三方用量插件的 HTTP 路由，
# 链路不稳（概览页偶发转圈不止）且用户明确要求去掉插件依赖。本模块把该插件的
# 聚合口径照搬进闸机：数据一律直调 DSH 本体内部 RPC（kb/26 通道：
# 127.0.0.1:<dsh_port>/api/<method> + state 存量 cookie + Host/Origin 裸 127.0.0.1）：
#   session/list  —— 全量会话（含子代理），取 cwd→工作区映射、updatedAt、running
#   session/events —— 会话事件流（assistant/message 携带 usage、turn/end 计轮次、
#                     request/context|header 携带模型路由）
# 聚合口径（与原插件一致）：
#   - 用量样本按 (会话,turn,step,attempt) 去重；同 attempt 最终值覆盖流式值，retry 另计
#   - fork 的 session/end-seed 继承前缀不重复计费，synthetic forked turn/end 不计轮次
#   - 轮次按 会话:turn 去重；calls = 用量样本条数
#   - 成本 = tokens/1M × 单价 × 倍率（Decimal），单价来源 models.dev 目录 + 本机手动覆盖
# 数据落盘 browserctl_usage.json（运行态，已 gitignore；增量扫描按会话 lastSeq 续传）。

import datetime as _dt
import urllib.request as _urlreq  # noqa: F401  (模块自持:不依赖宿主块已 import urllib.request)
from decimal import Decimal as _Dec, ROUND_HALF_UP as _RD

USAGE_DATA_FILE = HERE / "browserctl_usage.json"
USAGE_RETENTION_DAYS = 185          # 明细行保留天数（超出在落盘时修剪）
USAGE_MAX_ROWS = 90000              # 明细行总量上限（按日期从旧到新丢）
USAGE_CATALOG_TTL = 6 * 3600        # models.dev 目录刷新间隔
USAGE_CATALOG_MAX_BYTES = 24 * 1024 * 1024
USAGE_SESSION_MIN_INTERVAL = 15     # 同一会话两次扫描最小间隔（秒，仅 running 会话受限）
USAGE_IDLE_RECONCILE_INTERVAL = 1800  # 无投影水位的 idle 会话也要周期对账（秒）
USAGE_PAGE_MAX = 300                # session/events 每页 message 数
USAGE_PAGE_LIMIT = 800              # 单会话单次扫描最大页数（防跑飞）
USAGE_RPC_TIMEOUT = 90
USAGE_COST_SCHEMA_VERSION = 1
USAGE_DATA_SCHEMA_VERSION = 3  # v3：fork 去重 + covered 扫描态 + idle 水位补扫
USAGE_UNKNOWN_MODEL = "未知模型（历史记录缺少路由）"
USAGE_MODELS_DEV_URL = "https://models.dev/api.json"
# 官方 vendor 前缀→目录 provider 映射(照搬原插件 OFFICIAL_PROVIDER_RULES):
# 供应商镜像(nano-gpt/nearai/...)对同一模型挂着不同价目,按官方 vendor 过滤后才唯一。
USAGE_OFFICIAL_PROVIDER_RULES = [
    (("gpt-", "o1", "o3", "o4", "o5"), ("openai",)),
    (("claude-",), ("anthropic",)),
    (("gemini-", "gemma-"), ("google",)),
    (("grok-",), ("xai",)),
    (("deepseek-",), ("deepseek", "deepseek-official")),
    (("kimi-", "moonshot-"), ("moonshotai", "moonshot")),
    (("qwen",), ("qwen", "alibaba")),
    (("glm-", "chatglm-"), ("zai", "zhipuai", "zhipu")),
    (("minimax-",), ("minimax",)),
    (("mistral-", "mixtral-"), ("mistral",)),
    (("llama-", "meta-llama"), ("meta",)),
    (("command-",), ("cohere",)),
    (("jamba-",), ("ai21",)),
    (("ernie-",), ("baidu",)),
]

_usage_lock = threading.RLock()
_usage_scan_wake = threading.Event()
_usage_scan_thread = None
_usage_worker_seen = 0
_usage_ready = threading.Condition(_usage_lock)
_usage_request_token = None
_usage_catalog_fetching = False
_USAGE_FOLD_EVENTS = frozenset(("turn/end", "assistant/message", "assistant/attempt",
                                "assistant/chunk", "request/context", "request/header",
                                "llm/retry-started", "session/end-seed"))

_USAGE_EMPTY_METRIC = {"turns": 0, "calls": 0, "sessions": 0, "input": 0, "output": 0,
                       "cacheRead": 0, "cacheWrite": 0, "reasoning": 0}

_usage = {
    "loaded": False,
    "sessions": {},      # sid -> {"q": lastSeq, "u": updatedAtMs, "r": running, "p": parent, "n": lastScanTs, "m": identity}
    "rows": {},          # sid -> {key: row}
    "turns": {},         # sid -> {turnKey: {"t": ms, "n": turn, "m": identity}}
    "workspaces": {},    # wsId -> {"t": title, "p": path}
    "overrides": [],     # 手动价格覆盖（与原插件 overrides 同构）
    "catalog": {"fetchedAt": 0, "entries": []},
    "scan": {"started": False, "done": False, "scanned": 0, "total": 0, "failed": 0,
             "lastError": "", "lastErrorAt": 0, "pass": 0, "completedPass": 0,
             "startedAt": 0, "completedAt": 0, "lastSuccessAt": 0},
    "rowsRev": 1,
    "priceRev": 1,
    "metaRev": 1,
}
_usage_query_cache = {}   # (start,end,rowsRev,priceRev) -> 聚合结果（容量受控）
_usage_persist_rev = None  # 上次成功落盘时的 (rowsRev, priceRev)；相同即跳过重写
_usage_records_cache = {} # (start,end,modelKey,rowsRev,priceRev) -> (排序后的行引用表, 生成时刻)
_usage_price_cache = {}   # identityKey -> 解析结果（overrides/目录变化时整体失效）


class _UsageError(Exception):
    def __init__(self, message, global_failure=True):
        super().__init__(message)
        self.global_failure = global_failure


# ---------------------------------------------------------------- 工作区/身份 --

def _usage_ws_key(path):
    try:
        norm = str(path or "").strip().replace("\\", "/").lower()
    except Exception:
        norm = ""
    norm = norm.rstrip("/") if len(norm) > 3 else norm
    return norm


def _usage_ws_id(path):
    k = _usage_ws_key(path)
    if not k:
        return "default"
    return hashlib.md5(k.encode("utf-8", "replace")).hexdigest()[:12]


def _usage_ws_title(path):
    try:
        norm = str(path or "").strip().replace("\\", "/")
        seg = [s for s in norm.split("/") if s]
        return seg[-1][:60] if seg else "默认工作区"
    except Exception:
        return "默认工作区"


def _usage_is_subagent(meta):
    """DSH 明确用 origin 分类；side/rewind 虽有 parent，也按普通主会话处理。"""
    if not isinstance(meta, dict):
        return False
    origin = meta.get("origin", meta.get("o")) or ""
    if origin:
        return origin == "subagent"
    # 老 DSH 没 origin 时保留旧行为；新版 side/rewind 不会落到这里。
    return bool(meta.get("parentSessionId") or meta.get("p"))


def _usage_identity(provider, requested, actual, legacy=None):
    p = provider.strip() if isinstance(provider, str) and provider.strip() else None
    rm = requested.strip() if isinstance(requested, str) and requested.strip() else None
    am = actual.strip() if isinstance(actual, str) and actual.strip() else None
    lg = legacy.strip() if isinstance(legacy, str) and legacy.strip() else None
    label = am or rm
    if label is None:
        label = lg if lg else USAGE_UNKNOWN_MODEL
    elif p:
        label = p + " / " + label
    return {"p": p, "rm": rm, "am": am, "l": label,
            "k": json.dumps([p, rm, am, lg], ensure_ascii=False)}


def _usage_identity_from_route(data, fallback):
    route = None
    if isinstance(data, dict) and (data.get("provider") is not None or data.get("model") is not None):
        route = data
    elif isinstance(data, dict):
        cfg = (data.get("header") or {}).get("config") if isinstance(data.get("header"), dict) else None
        if isinstance(cfg, dict):
            route = cfg
    base = fallback if isinstance(fallback, dict) else _usage_identity(None, None, None)
    if route is None:
        return base
    return _usage_identity(route.get("provider", base.get("p")),
                           route.get("model", base.get("rm")),
                           None, base.get("l") if not base.get("rm") and not base.get("am") else None)


def _usage_identity_from_message(data, fallback):
    base = fallback if isinstance(fallback, dict) else _usage_identity(None, None, None)
    src = None
    if isinstance(data, dict) and isinstance(data.get("message"), dict):
        src = data["message"].get("source")
    if not isinstance(src, dict):
        return base
    return _usage_identity(src.get("provider", base.get("p")),
                           base.get("rm") or src.get("model"),
                           src.get("model"), base.get("l") if not base.get("rm") and not base.get("am") else None)


def _usage_token_value(usage, *names):
    for n in names:
        v = usage.get(n)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            f = float(v)
            if f >= 0 and f == f and f not in (float("inf"), float("-inf")):
                return int(f)
    return 0


def _usage_normalize_usage(usage):
    if not isinstance(usage, dict):
        return None
    vals = {
        "i": _usage_token_value(usage, "inputTokens", "input"),
        "o": _usage_token_value(usage, "outputTokens", "output"),
        "cr": _usage_token_value(usage, "cacheReadTokens", "cacheRead", "cache_read"),
        "cw": _usage_token_value(usage, "cacheWriteTokens", "cacheWrite", "cache_write"),
        "r": _usage_token_value(usage, "reasoningTokens", "reasoning"),
    }
    if not any(vals.values()):
        return None
    return vals


def _usage_stream_usage(stream):
    """与 DSH lastAssistantStreamChunk(stream, 'usage') 同口径：只取最后一个 usage chunk。"""
    if not isinstance(stream, list):
        return None
    for rec in reversed(stream):
        if not isinstance(rec, dict):
            continue
        chunk = rec.get("chunk")
        if isinstance(chunk, dict) and chunk.get("type") == "usage":
            return chunk.get("usage")
    return None


def _usage_valid_ms(t):
    return isinstance(t, (int, float)) and not isinstance(t, bool) and abs(t) <= 8640000000000000


def _usage_day_of(ms):
    try:
        return _dt.datetime.fromtimestamp(ms / 1000.0).strftime("%Y-%m-%d")
    except Exception:
        return ""


def _usage_hour_of(ms):
    try:
        return _dt.datetime.fromtimestamp(ms / 1000.0).hour
    except Exception:
        return 0


# ---------------------------------------------------------------- DSH RPC --

def _usage_rpc(method, payload, argname, timeout=USAGE_RPC_TIMEOUT):
    """直调 DSH 本体 RPC（kb/26 通道）。返回 result.value；失败抛 _UsageError。"""
    if _DSH_REMOTE:
        raise _UsageError("官方浏览器配对模式不允许后台复用设备登录。", global_failure=True)
    port = None
    try:
        port = resolve_dsh()
    except BaseException:
        port = None
    if not port:
        raise _UsageError("DSH 未启动", global_failure=True)
    st = read_state()
    cn, cv = st.get("cookie_name"), st.get("cookie_value")
    body = json.dumps({
        "type": "client-request",
        "rpcId": "%s-%s" % (int(time.time() * 1000), _secrets.token_hex(6)),
        "method": method,
        "payload": {"args": {argname: payload}},
    }).encode("utf-8")
    headers = {"Content-Type": "application/json",
               "Host": "127.0.0.1",  # cookie authority 绑裸 127.0.0.1（kb/26 头号坑）
               "Origin": "http://127.0.0.1"}
    if cn and cv:
        headers["Cookie"] = "%s=%s" % (cn, cv)
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request("POST", "/api/%s" % method, body=body, headers=headers)
        resp = conn.getresponse()
        raw = resp.read(64 * 1024 * 1024)
        if resp.status != 200:
            raise _UsageError("DSH RPC %s -> HTTP %s" % (method, resp.status), global_failure=True)
        data = json.loads(raw.decode("utf-8", "replace"))
    except _UsageError:
        raise
    except Exception as e:
        raise _UsageError("DSH RPC %s 失败: %s" % (method, e), global_failure=True)
    finally:
        try:
            conn.close()
        except Exception:
            pass
    res = data.get("result") or {}
    if not res.get("ok"):
        err = res.get("error") or {}
        msg = err.get("message") if isinstance(err, dict) else str(err)
        # RPC 已到 DSH 业务层；session/events 的 not-found / parent mismatch 等只影响当前会话。
        raise _UsageError("DSH RPC %s 拒绝: %s" % (method, msg or "unknown"),
                          global_failure=(method == "session/list"))
    return res.get("value")


# ---------------------------------------------------------------- 落盘/装载 --

def _usage_load():
    with _usage_lock:
        if _usage["loaded"]:
            return
        _usage["loaded"] = True
        try:
            raw = USAGE_DATA_FILE.read_text(encoding="utf-8")
            data = json.loads(raw)
        except FileNotFoundError:
            return
        except Exception as e:
            try:
                USAGE_DATA_FILE.rename(USAGE_DATA_FILE.with_suffix(".json.bad"))
            except OSError:
                pass
            print("[usage] 数据文件损坏已隔离重开: %r" % (e,), flush=True)
            return
        try:
            legacy = int(data.get("rowsSchema") or data.get("v") or 1) < USAGE_DATA_SCHEMA_VERSION
            sessions = data.get("sessions") or {}
            if isinstance(sessions, dict):
                if legacy:
                    # v1 已把同 step 的多个 billed attempts 覆盖，保留会继续少算。
                    # 只保留会话索引，游标/路由/slot 全部重置并强制全量重扫。
                    for meta in sessions.values():
                        if not isinstance(meta, dict):
                            continue
                        meta["q"] = -1
                        meta["u"] = 0
                        meta["m"] = None
                        meta["covered"] = False
                        meta["seed"] = -1
                        meta.pop("a", None)
                _usage["sessions"] = sessions
            ws = data.get("workspaces") or {}
            if isinstance(ws, dict):
                _usage["workspaces"] = ws
            rows = data.get("rows") or {}
            if isinstance(rows, dict) and not legacy:
                for sid, lst in rows.items():
                    if isinstance(lst, list):
                        _usage["rows"][sid] = {r.get("k"): r for r in lst if isinstance(r, dict) and r.get("k")}
            turns = data.get("turns") or {}
            if isinstance(turns, dict) and not legacy:
                for sid, lst in turns.items():
                    if isinstance(lst, list):
                        _usage["turns"][sid] = {t.get("k"): t for t in lst if isinstance(t, dict) and t.get("k")}
            pr = data.get("pricing") or {}
            if isinstance(pr.get("overrides"), list):
                _usage["overrides"] = pr["overrides"]
            cat = data.get("catalog") or {}
            if isinstance(cat, dict):
                _usage["catalog"] = {"fetchedAt": int(cat.get("fetchedAt") or 0),
                                     "entries": cat.get("entries") if isinstance(cat.get("entries"), list) else []}
            if legacy:
                _usage["rows"] = {}
                _usage["turns"] = {}
                _usage["scan"]["done"] = False
                _usage_query_cache.clear()
                _usage_records_cache.clear()
                print("[usage] 已升级 v3 fork/覆盖态口径，历史明细正在全量重建", flush=True)
            _usage["rowsRev"] += 1
        except Exception as e:
            print("[usage] 数据装载异常(已按空库继续): %r" % (e,), flush=True)


def _usage_prune_locked():
    cutoff = int((time.time() - USAGE_RETENTION_DAYS * 86400) * 1000)
    total = 0
    day_rows = {}
    for sid in list(_usage["rows"].keys()):
        keep = {}
        for k, row in _usage["rows"][sid].items():
            t = row.get("t") or 0
            if t >= cutoff:
                keep[k] = row
            d = _usage_day_of(t) if t < cutoff else None
            if d:
                day_rows.setdefault(d, 0)
                day_rows[d] += 1
        _usage["rows"][sid] = keep
        total += len(keep)
        if not keep and not _usage["turns"].get(sid):
            _usage["rows"].pop(sid, None)
    if total > USAGE_MAX_ROWS and day_rows:
        drop = total - USAGE_MAX_ROWS
        for d in sorted(day_rows.keys()):
            if drop <= 0:
                break
            drop -= day_rows[d]
            for sid in list(_usage["rows"].keys()):
                rowmap = _usage["rows"][sid]
                for k in [k for k, r in rowmap.items() if _usage_day_of(r.get("t") or 0) == d]:
                    rowmap.pop(k, None)
                if not rowmap:
                    _usage["rows"].pop(sid, None)
            if sid in _usage["turns"]:
                tmap = _usage["turns"][sid]
                for k in [k for k, v in tmap.items() if _usage_day_of(v.get("t") or 0) == d]:
                    tmap.pop(k, None)
                if not tmap:
                    _usage["turns"].pop(sid, None)
        total = sum(len(m) for m in _usage["rows"].values())
    return total


def _usage_persist():
    global _usage_persist_rev
    with _usage_lock:
        _usage_prune_locked()
        # 2026-12-02：内容没变就不重写。usage.json 现在 8.5 MB，原来每 90 秒无条件全量
        # 序列化 + 落盘（dumps 还在锁内），用量越大越慢；用 rowsRev/priceRev 跳过空转。
        rev = (int(_usage.get("rowsRev") or 0), int(_usage.get("priceRev") or 0),
               int(_usage.get("metaRev") or 0))
        if rev == _usage_persist_rev:
            return
        payload = {
            "v": USAGE_DATA_SCHEMA_VERSION,
            "rowsSchema": USAGE_DATA_SCHEMA_VERSION,
            "savedAt": int(time.time()),
            "sessions": _usage["sessions"],
            "workspaces": _usage["workspaces"],
            "rows": {sid: list(m.values()) for sid, m in _usage["rows"].items()},
            "turns": {sid: list(m.values()) for sid, m in _usage["turns"].items()},
            "pricing": {"overrides": _usage["overrides"]},
            "catalog": _usage["catalog"],
        }
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    try:
        _write_json_file_atomic(USAGE_DATA_FILE, text)
        _usage_persist_rev = rev
    except Exception as e:
        print("[usage] 落盘失败(继续用内存态): %r" % (e,), flush=True)


# ---------------------------------------------------------------- 扫描 --

def _usage_fold_event(sid, wsId, ev, sess_meta):
    etype = ev.get("type")
    t = ev.get("time")
    if etype not in _USAGE_FOLD_EVENTS:
        return
    if not _usage_valid_ms(t):
        if etype in ("turn/end", "assistant/message", "assistant/attempt", "assistant/chunk"):
            return
        t = None
    data = ev.get("data") if isinstance(ev.get("data"), dict) else {}
    seq = ev.get("seq") if isinstance(ev.get("seq"), int) and ev.get("seq") >= 0 else -1
    cur = sess_meta.get("m") if isinstance(sess_meta.get("m"), dict) else None
    if etype == "session/end-seed":
        if data.get("inherited") is True and seq >= 0:
            sess_meta["seed"] = max(int(sess_meta.get("seed", -1)), seq)
        return
    inherited = 0 <= seq < int(sess_meta.get("seed", -1))
    if etype == "llm/retry-started":
        turn, step = data.get("turn"), data.get("step")
        if not (isinstance(turn, int) and turn >= 0 and isinstance(step, int) and step >= 0):
            return
        slot = sess_meta.get("a") if isinstance(sess_meta.get("a"), dict) else None
        generation = 0
        if slot and slot.get("turn") == turn and slot.get("step") == step:
            generation = int(slot.get("generation") or 0) + 1
        sess_meta["a"] = {"turn": turn, "step": step, "generation": generation}
        return
    if etype in ("request/context", "request/header"):
        ident = _usage_identity_from_route(data, cur)
        if ident != cur:
            sess_meta["m"] = ident
        return
    if etype == "turn/end":
        reason = data.get("reason") if isinstance(data.get("reason"), dict) else {}
        # fork 的继承前缀由源会话计费；synthetic closer 不是用户新开的轮次。
        if inherited or reason.get("kind") == "forked" or data.get("kind") == "forked":
            return
        turn = data.get("turn")
        if isinstance(turn, int) and turn >= 0:
            key = "%s:turn:%d" % (sid, turn)
        elif seq >= 0:
            key = "%s:event:%d" % (sid, seq)
        else:
            key = "%s:time:%s" % (sid, t)
        tmap = _usage["turns"].setdefault(sid, {})
        if key in tmap:
            return
        tmap[key] = {"k": key, "t": int(t), "n": turn if isinstance(turn, int) else None,
                     "w": wsId, "m": sess_meta.get("m") or _usage_identity(None, None, None)}
        _usage["rowsRev"] += 1
        return
    # message/attempt 都可从 stream 取最后一个 usage；旧 assistant/chunk 保留兼容。
    if etype == "assistant/message":
        usage = data.get("usage")
        if usage is None:
            usage = _usage_stream_usage(data.get("stream"))
        ident = _usage_identity_from_message(data, cur)
    elif etype == "assistant/attempt":
        usage = _usage_stream_usage(data.get("stream"))
        ident = cur or _usage_identity(None, None, None)
    else:
        chunk = data.get("chunk") if isinstance(data.get("chunk"), dict) else None
        if not chunk or chunk.get("type") != "usage":
            return
        usage = chunk.get("usage")
        ident = cur or _usage_identity(None, None, None)
    vals = _usage_normalize_usage(usage)
    if vals is None:
        return
    turn = data.get("turn")
    step = data.get("step")
    if not (isinstance(turn, int) and turn >= 0 and isinstance(step, int) and step >= 0):
        return
    if ident != cur:
        sess_meta["m"] = ident
    slot = sess_meta.get("a") if isinstance(sess_meta.get("a"), dict) else None
    if not slot or slot.get("turn") != turn or slot.get("step") != step:
        slot = {"turn": turn, "step": step, "generation": 0}
        sess_meta["a"] = slot
    generation = int(slot.get("generation") or 0)
    if inherited:
        # 保留 attempt / 模型路由上下文，但不把源会话已经计费的样本再写一遍。
        return
    key = "%s:attempt:%d:%d:%d" % (sid, turn, step, generation)
    rowmap = _usage["rows"].setdefault(sid, {})
    prev = rowmap.get(key)
    if prev is not None and prev.get("q", -1) > seq:
        return
    rowmap[key] = {"k": key, "t": int(t), "q": seq, "w": wsId, "u": vals,
                   "m": ident, "n": turn, "s": step, "a": generation}
    _usage["rowsRev"] += 1


def _usage_scan_session(sid, item, wsId):
    parent = item.get("parentSessionId") or ""
    is_subagent = _usage_is_subagent(item)
    if is_subagent and parent:
        addr = {"kind": "subagent", "parentSessionId": parent,
                "childSessionId": sid, "mode": "unknown"}
    else:
        addr = {"kind": "session", "sessionId": sid}
    meta = _usage["sessions"].setdefault(sid, {"q": -1, "u": 0, "r": False, "p": parent,
                                               "n": 0, "m": None, "covered": False, "seed": -1})
    stored_seq = int(meta.get("q") if isinstance(meta.get("q"), int) else -1)
    max_seq = stored_seq
    covered = False
    before = None
    pending_events = []
    for _page in range(USAGE_PAGE_LIMIT):
        payload = {"address": addr, "maxMessages": USAGE_PAGE_MAX}
        if before is not None:
            payload["beforeSeq"] = before
        try:
            value = _usage_rpc("session/events", payload, "request", timeout=60)
        except _UsageError as e:
            # 旧 DSH 子代理没有 origin，parent 关系可能已脱离；普通 session 地址仍可读取。
            # 这只是 RPC 寻址兜底，聚合时仍按原 parent/origin 归类为子代理。
            if is_subagent and parent and "subagent does not belong to the supplied parent" in str(e):
                addr = {"kind": "session", "sessionId": sid}
                payload["address"] = addr
                value = _usage_rpc("session/events", payload, "request", timeout=60)
            else:
                raise
        recs = value.get("records") or []
        if not recs:
            covered = True
            break
        pmin = None
        pmax = None
        for rec in recs:
            ev = (rec or {}).get("event") or {}
            sq = ev.get("seq")
            if isinstance(sq, int) and sq >= 0:
                if pmin is None or sq < pmin:
                    pmin = sq
                if pmax is None or sq > pmax:
                    pmax = sq
            if stored_seq >= 0 and isinstance(sq, int) and sq <= stored_seq:
                continue
            if ev.get("type") in _USAGE_FOLD_EVENTS:
                pending_events.append(ev)
        if pmax is not None and pmax > max_seq:
            max_seq = pmax
        if pmin is not None and pmin <= stored_seq + 1:
            covered = True
            break
        if not value.get("hasMore"):
            covered = True
            break
        if pmin is None:
            covered = True
            break
        before = pmin
    # RPC 先回新页再向旧页翻页；retry slot 和模型路由都必须按 seq 正序回放。
    pending_events.sort(key=lambda ev: ev.get("seq") if isinstance(ev.get("seq"), int) else -1)
    with _usage_lock:
        if stored_seq < 0:
            # 全量回放必须替换旧明细，避免 schema 升级或 fork cut 后留下重复行。
            if _usage["rows"].get(sid) or _usage["turns"].get(sid):
                _usage["rowsRev"] += 1
            _usage["rows"][sid] = {}
            _usage["turns"][sid] = {}
            meta["m"] = None
            meta.pop("a", None)
            meta["seed"] = max((ev.get("seq", -1) for ev in pending_events
                                if ev.get("type") == "session/end-seed"
                                and isinstance(ev.get("data"), dict)
                                and ev["data"].get("inherited") is True), default=-1)
        for ev in pending_events:
            _usage_fold_event(sid, wsId, ev, meta)
    meta["q"] = max_seq if covered else -1
    meta["covered"] = covered
    meta["u"] = int(item.get("updatedAt") or 0)
    meta["r"] = bool(item.get("running"))
    meta["p"] = parent
    meta["o"] = item.get("origin") or ""
    meta["n"] = time.time()
    with _usage_lock:
        _usage["metaRev"] += 1
    return covered


def _usage_scan_pass():
    with _usage_lock:
        scan = _usage["scan"]
        scan["started"] = True
        scan["done"] = False
        scan["failed"] = 0
        scan["lastError"] = ""
        scan["lastErrorAt"] = 0
        scan["pass"] = int(scan.get("pass") or 0) + 1
        current_pass = scan["pass"]
        scan["startedAt"] = time.time()
        scan["completedAt"] = 0
    try:
        value = _usage_rpc("session/list", {}, "_request", timeout=60)
    except BaseException as e:
        with _usage_lock:
            scan["lastError"] = str(e)[:300]
            scan["lastErrorAt"] = time.time()
            scan["completedAt"] = time.time()
            scan["completedPass"] = current_pass
            _usage_ready.notify_all()
        return
    items = (value or {}).get("items") or []
    valid_items = [it for it in items if it.get("sessionId")]
    # 工作区映射：DSH 的 workspaceRegistry 不经 RPC 暴露，用会话 cwd 确定性推导
    ws_seen = {}
    for it in items:
        cwd = it.get("cwd") or ""
        wid = _usage_ws_id(cwd)
        ws_seen[wid] = {"t": _usage_ws_title(cwd), "p": cwd}
        it["_ws"] = wid
    with _usage_lock:
        for wid, meta in ws_seen.items():
            _usage["workspaces"][wid] = meta
    now = time.time()
    pending = []
    with _usage_lock:
        for it in items:
            sid = it.get("sessionId") or ""
            if not sid:
                continue
            meta = _usage["sessions"].get(sid)
            upd = int(it.get("updatedAt") or 0)
            running = bool(it.get("running"))
            if meta is None:
                pending.append((1, upd, it))
                continue
            if not meta.get("covered"):
                pending.append((1, upd, it))
                continue
            q = int(meta.get("q", -1))
            projections = it.get("projections") if isinstance(it.get("projections"), dict) else {}
            as_of_seq = projections.get("asOfSeq")
            watermark_dirty = q >= 0 and isinstance(as_of_seq, int) and as_of_seq > q
            idle_due = (not running and now - float(meta.get("n") or 0)
                        > USAGE_IDLE_RECONCILE_INTERVAL)
            if (int(meta.get("u") or 0) != upd or watermark_dirty or idle_due
                    or (running and now - float(meta.get("n") or 0) > USAGE_SESSION_MIN_INTERVAL)):
                pending.append((0, upd, it))
    pending.sort(key=lambda x: (x[0], x[1]), reverse=True)
    with _usage_lock:
        _usage["scan"]["total"] = len(valid_items)
        _usage["scan"]["scanned"] = len(valid_items) - len(pending)
    for _idx, (_prio, _upd, it) in enumerate(pending):
        sid = it.get("sessionId") or ""
        try:
            covered = _usage_scan_session(sid, it, it.get("_ws") or "default")
            if covered is not True:
                with _usage_lock:
                    _usage["scan"]["failed"] += 1
                    _usage["scan"]["lastError"] = "会话事件分页未完整覆盖: " + sid[:20]
                    _usage["scan"]["lastErrorAt"] = time.time()
                continue
        except _UsageError as e:
            with _usage_lock:
                _usage["scan"]["failed"] += 1
                _usage["scan"]["lastError"] = str(e)[:300]
                _usage["scan"]["lastErrorAt"] = time.time()
            if e.global_failure:
                break   # 连接/鉴权等全局故障才中断；单会话拒绝继续扫其它会话。
            continue
        except BaseException as e:
            with _usage_lock:
                _usage["scan"]["failed"] += 1
                _usage["scan"]["lastError"] = "scan %s: %r" % (sid[:20], e)
                _usage["scan"]["lastErrorAt"] = time.time()
        else:
            with _usage_lock:
                _usage["scan"]["scanned"] += 1
                _usage_ready.notify_all()
        if _idx % 12 == 11:
            _usage_persist()
    with _usage_lock:
        # q=-1 既可能是空会话也可能是未覆盖；完成只认独立 covered 状态。
        all_covered = all((_usage["sessions"].get(it.get("sessionId")) or {}).get("covered") is True
                          for it in valid_items)
        scan["done"] = (scan["scanned"] >= scan["total"] and not scan["lastError"] and all_covered)
        scan["completedAt"] = time.time()
        scan["completedPass"] = current_pass
        if scan["done"]:
            scan["lastSuccessAt"] = scan["completedAt"]
        _usage_ready.notify_all()
    _usage_persist()


def _usage_scan_worker():
    while True:
        _usage_scan_wake.wait(timeout=90)
        _usage_scan_wake.clear()
        try:
            _usage_scan_pass()
        except BaseException as e:
            try:
                print("[usage] 扫描线程异常(已吞掉,下轮继续): %r" % (e,), flush=True)
            except Exception:
                pass
            with _usage_lock:
                scan = _usage["scan"]
                scan["done"] = False
                scan["completedAt"] = time.time()
                scan["completedPass"] = int(scan.get("pass") or 0)
                _usage_ready.notify_all()
            time.sleep(2)


def _usage_kick(wait_sec=0.0, min_scanned=0, wait_pass=0):
    """确保扫描线程在跑；可等首批会话，或等指定扫描轮次真正结束。"""
    with _usage_lock:
        _usage_load()
        need_start = _usage_scan_thread is None or not _usage_scan_thread.is_alive()
    if need_start:
        def _spawn():
            global _usage_scan_thread
            t = threading.Thread(target=_usage_scan_worker, name="bc-usage-scan", daemon=True)
            with _usage_lock:
                _usage_scan_thread = t
            t.start()
        _spawn()
    _usage_scan_wake.set()
    if wait_sec > 0:
        deadline = time.time() + wait_sec
        with _usage_lock:
            while time.time() < deadline:
                scanned = _usage["scan"]["scanned"]
                if wait_pass:
                    if int(_usage["scan"].get("completedPass") or 0) >= wait_pass:
                        break
                elif _usage["scan"]["done"] or (min_scanned and scanned >= min_scanned):
                    break
                _usage_ready.wait(timeout=min(0.5, max(0.05, deadline - time.time())))


# ---------------------------------------------------------------- 价格 --

def _usage_dec(v):
    try:
        d = _Dec(str(v))
        if d < 0 or not d.is_finite():
            return None
        return d
    except Exception:
        return None


def _usage_rate_set(rates):
    if not isinstance(rates, dict):
        return None
    i = _usage_dec(rates.get("input"))
    o = _usage_dec(rates.get("output"))
    cr = _usage_dec(rates.get("cacheRead", rates.get("cache_read")))
    cw = _usage_dec(rates.get("cacheWrite", rates.get("cache_write")))
    if i is None or o is None or cr is None or cw is None:
        return None
    return {"input": i, "output": o, "cacheRead": cr, "cacheWrite": cw}


def _usage_catalog_ensure_async():
    global _usage_catalog_fetching
    with _usage_lock:
        if _usage_catalog_fetching:
            return
        if time.time() - float(_usage["catalog"].get("fetchedAt") or 0) < USAGE_CATALOG_TTL \
                and _usage["catalog"].get("entries"):
            return
        _usage_catalog_fetching = True

    def _fetch():
        global _usage_catalog_fetching
        try:
            req = urllib.request.Request(USAGE_MODELS_DEV_URL,
                                         headers={"User-Agent": "browserctl-usage/1"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read(USAGE_CATALOG_MAX_BYTES + 1)
            if len(raw) > USAGE_CATALOG_MAX_BYTES:
                raise _UsageError("catalog too large")
            data = json.loads(raw.decode("utf-8", "replace"))
            entries = []
            if isinstance(data, dict):
                for prov, pinfo in data.items():
                    models = (pinfo or {}).get("models") if isinstance(pinfo, dict) else None
                    if not isinstance(models, dict):
                        continue
                    for mid, m in models.items():
                        cost = (m or {}).get("cost") if isinstance(m, dict) else None
                        if not isinstance(cost, dict):
                            continue
                        rates = _usage_rate_set({
                            "input": cost.get("input"), "output": cost.get("output"),
                            "cacheRead": cost.get("cache_read", cost.get("cacheRead")),
                            "cacheWrite": cost.get("cache_write", cost.get("cacheWrite"))})
                        if rates is None:
                            continue
                        entries.append({"id": str(mid), "p": str(prov),
                                        "i": str(rates["input"]), "o": str(rates["output"]),
                                        "cr": str(rates["cacheRead"]), "cw": str(rates["cacheWrite"])})
            if len(entries) > 20000:
                entries = entries[:20000]
            with _usage_lock:
                _usage["catalog"] = {"fetchedAt": int(time.time()), "entries": entries}
                _usage["priceRev"] += 1
                _usage_price_cache.clear()
                _usage_ready.notify_all()
            _usage_persist()
        except BaseException as e:
            with _usage_lock:
                _usage["catalog"]["fetchedAt"] = int(time.time() - USAGE_CATALOG_TTL + 600)
                _usage["scan"]["lastError"] = "价格目录获取失败: %r" % (e,)
                _usage["scan"]["lastErrorAt"] = time.time()
                _usage_ready.notify_all()
        finally:
            _usage_catalog_fetching = False

    threading.Thread(target=_fetch, name="bc-usage-catalog", daemon=True).start()


def _usage_official_providers(candidates):
    """模型 id → 官方 vendor provider 集合(规则见 USAGE_OFFICIAL_PROVIDER_RULES)。"""
    provs = set()
    for cand in candidates:
        c = (cand or "").strip().lower()
        if not c:
            continue
        for prefixes, providers in USAGE_OFFICIAL_PROVIDER_RULES:
            for prefix in prefixes:
                if c.startswith(prefix):
                    provs.update(providers)
                    break
    return provs


def _usage_resolve_price(identity):
    """照搬原插件 resolvePricing 的主干口径：手动覆盖 > 目录精确 > 目录前缀；
    多个不同价目并判 ambiguous（宁可不定也不猜）。"""
    key = None
    if isinstance(identity, dict):
        key = identity.get("k")
        if not key:
            key = json.dumps(identity, ensure_ascii=False, sort_keys=True)
    else:
        key = json.dumps(identity, ensure_ascii=False, sort_keys=True)
    with _usage_lock:
        hit = _usage_price_cache.get(key)
    if hit is not None:
        return hit
    candidates = []
    for v in (identity.get("am"), identity.get("rm")) if isinstance(identity, dict) else ():
        if isinstance(v, str) and v.strip():
            nv = v.strip().lower()
            if nv not in candidates:
                candidates.append(nv)
    if not candidates and isinstance(identity, dict):
        label = identity.get("l") or ""
        if " / " in label:
            tail = label.split(" / ", 1)[1].strip().lower()
            if tail:
                candidates.append(tail)
    if not candidates:
        candidates = [identity.get("l") or USAGE_UNKNOWN_MODEL] if isinstance(identity, dict) else [USAGE_UNKNOWN_MODEL]
    # 目录侧 id 常带点分版本号差异(.5 与 -5 同族),补一族点号替换候选
    dotted = [c.replace(".", "-") for c in candidates if "." in c]
    for c in dotted:
        if c not in candidates:
            candidates.append(c)

    def rate_text(r):
        return json.dumps([str(r["input"]), str(r["output"]), str(r["cacheRead"]), str(r["cacheWrite"])])

    resolved = None
    # ① 手动覆盖（modelId 精确；支持去 provider 前缀的尾段精确）
    with _usage_lock:
        overrides = list(_usage["overrides"])
    for cand in candidates:
        for ov in overrides:
            if not isinstance(ov, dict):
                continue
            mid = str(ov.get("modelId") or "").strip()
            mid_l = mid.lower()
            if mid_l != cand and mid_l.rsplit("/", 1)[-1] != cand.rsplit("/", 1)[-1]:
                continue
            rates = _usage_rate_set(ov)
            if rates is None:
                continue
            mult = _usage_dec(ov.get("multiplier") or 1) or _Dec(1)
            resolved = {"status": "priced", "rates": rates, "multiplier": mult,
                        "pricingModel": mid, "providerId": ov.get("providerId") or None,
                        "source": "manual", "reason": "manual-override"}
            break
        if resolved:
            break
    # ② 目录：精确 id，再前缀(id+ '-')；先按官方 vendor 过滤(供应商镜像同 id 不同价
    #    目的歧义由官方 vendor 唯一化),官方规则没覆盖的模型才退回全量 provider 池。
    if resolved is None:
        with _usage_lock:
            entries = _usage["catalog"].get("entries") or []
        official = _usage_official_providers(candidates)
        exact_by_id = {}
        for e in entries:
            exact_by_id.setdefault(e.get("id"), []).append(e)

        def pick_pool(cand):
            pool = list(exact_by_id.get(cand) or [])
            if not pool:
                prefix_ids = set()
                for e in entries:
                    eid = e.get("id") or ""
                    if eid.startswith(cand + "-"):
                        prefix_ids.add(eid)
                if prefix_ids:
                    pool = [e for e in entries if (e.get("id") or "") in prefix_ids]
            # 0 元「coding-plan」套餐挂牌不是计量单价,只会在歧义判定里投噪音票;
            # 全 0 价目剔除,除非剔除后一格不剩。
            nonzero = [e for e in pool if not (_Dec(e["i"]) == 0 and _Dec(e["o"]) == 0
                                               and _Dec(e["cr"]) == 0 and _Dec(e["cw"]) == 0)]
            if nonzero:
                pool = nonzero
            if official:
                filtered = [e for e in pool if str(e.get("p") or "").lower() in official]
                if filtered:
                    return filtered
            return pool

        for cand in candidates:
            pool = pick_pool(cand)
            if not pool:
                continue
            same = {}
            for e in pool:
                same.setdefault(rate_text({"input": _Dec(e["i"]), "output": _Dec(e["o"]),
                                           "cacheRead": _Dec(e["cr"]), "cacheWrite": _Dec(e["cw"])}),
                                []).append(e)
            if len(same) > 1:
                best = sorted(pool, key=lambda x: len(x.get("id") or ""))[0]
                resolved = {"status": "ambiguous", "rates": None, "multiplier": _Dec(1),
                            "pricingModel": best.get("id"), "providerId": None,
                            "source": "catalog", "reason": "multiple-official-prices"}
            else:
                e = pool[0]
                rates = {"input": _Dec(e["i"]), "output": _Dec(e["o"]),
                         "cacheRead": _Dec(e["cr"]), "cacheWrite": _Dec(e["cw"])}
                resolved = {"status": "priced", "rates": rates, "multiplier": _Dec(1),
                            "pricingModel": e.get("id"), "providerId": e.get("p"),
                            "source": "catalog", "reason": "catalog"}
            break
    if resolved is None:
        resolved = {"status": "unpriced", "rates": None, "multiplier": _Dec(1),
                    "pricingModel": candidates[0] if candidates else None, "providerId": None,
                    "source": "none", "reason": "model-not-found"}
    with _usage_lock:
        _usage_price_cache[key] = resolved
    return resolved


def _usage_cost_for(values, resolved, ts_ms):
    """单条样本计价（口径=原插件 calculateCost，fresh 语义；Decimals 输出字符串）。"""
    rates = resolved.get("rates")
    mult = resolved.get("multiplier") or _Dec(1)
    status = resolved.get("status")
    base = {
        "schemaVersion": USAGE_COST_SCHEMA_VERSION,
        "pricingMode": "official-model",
        "status": status,
        "currency": "USD",
        "source": resolved.get("source"),
        "pricingModel": resolved.get("pricingModel"),
        "providerId": resolved.get("providerId"),
        "inputTokenSemantics": "fresh",
        "multiplier": str(mult),
        "billableInputTokens": int(values.get("i") or 0),
        "billableOutputTokens": int(values.get("o") or 0),
        "pricingAt": int(ts_ms) if ts_ms else None,
        "pricingTimeSource": "usage-event",
        "rates": {k: str(rates[k]) for k in ("input", "output", "cacheRead", "cacheWrite")} if rates
                 else {"input": "0", "output": "0", "cacheRead": "0", "cacheWrite": "0"},
        "breakdown": {"input": "0", "output": "0", "cacheRead": "0", "cacheWrite": "0"},
        "baseTotal": "0",
        "total": "0",
        "reason": resolved.get("reason"),
        "tiered": False,
        "reasoningRateAvailable": False,
    }
    if status != "priced" or rates is None:
        return base
    q = _Dec("0.000000000001")
    b_in = (_Dec(int(values.get("i") or 0)) * rates["input"] / _Dec(1000000)).quantize(q, rounding=_RD)
    b_out = (_Dec(int(values.get("o") or 0)) * rates["output"] / _Dec(1000000)).quantize(q, rounding=_RD)
    b_cr = (_Dec(int(values.get("cr") or 0)) * rates["cacheRead"] / _Dec(1000000)).quantize(q, rounding=_RD)
    b_cw = (_Dec(int(values.get("cw") or 0)) * rates["cacheWrite"] / _Dec(1000000)).quantize(q, rounding=_RD)
    base["breakdown"] = {"input": str(b_in), "output": str(b_out),
                         "cacheRead": str(b_cr), "cacheWrite": str(b_cw)}
    total = ((b_in + b_out) + (b_cr + b_cw))
    base["baseTotal"] = str(total)
    base["total"] = str((total * mult).quantize(q, rounding=_RD))
    return base


def _usage_cost_agg(currency="USD"):
    return {"currency": currency, "input": "0", "output": "0", "cacheRead": "0",
            "cacheWrite": "0", "baseTotal": "0", "total": "0",
            "pricedCalls": 0, "unpricedCalls": 0, "ambiguousCalls": 0, "unsupportedCalls": 0}


def _usage_cost_agg_add(agg, cost):
    q = _Dec("0.000000000001")
    if cost.get("status") == "priced":
        bd = cost.get("breakdown") or {}
        for k, jk in (("input", "input"), ("output", "output"),
                      ("cacheRead", "cacheRead"), ("cacheWrite", "cacheWrite")):
            agg[k] = str((_Dec(agg[k]) + _Dec(bd.get(jk) or "0")).quantize(q, rounding=_RD))
        agg["baseTotal"] = str((_Dec(agg["baseTotal"]) + _Dec(cost.get("baseTotal") or "0")).quantize(q, rounding=_RD))
        agg["total"] = str((_Dec(agg["total"]) + _Dec(cost.get("total") or "0")).quantize(q, rounding=_RD))
    st = cost.get("status")
    if st == "priced":
        agg["pricedCalls"] += 1
    elif st == "ambiguous":
        agg["ambiguousCalls"] += 1
    elif st == "unsupported":
        agg["unsupportedCalls"] += 1
    else:
        agg["unpricedCalls"] += 1


def _usage_metric():
    m = dict(_USAGE_EMPTY_METRIC)
    m["cost"] = _usage_cost_agg()
    m["_sids"] = set()
    m["_turnKeys"] = set()
    return m


def _usage_finalize_metric(m):
    out = {k: m[k] for k in ("turns", "calls", "sessions", "input", "output",
                             "cacheRead", "cacheWrite", "reasoning")}
    # 小时桶压缩掉空时段后仍要保留真实横轴；其它指标没有 hour，不受影响。
    if "hour" in m:
        out["hour"] = m["hour"]
    out["cost"] = {k: v for k, v in m["cost"].items() if not k.startswith("_")}
    out["tokens"] = {k: m[k] for k in ("input", "output", "cacheRead", "cacheWrite", "reasoning")}
    return out


def _usage_metric_add_usage(m, values, sid):
    m["calls"] += 1
    m["input"] += values.get("i") or 0
    m["output"] += values.get("o") or 0
    m["cacheRead"] += values.get("cr") or 0
    m["cacheWrite"] += values.get("cw") or 0
    m["reasoning"] += values.get("r") or 0
    if sid:
        m["_sids"].add(sid)


def _usage_metric_add_turn(m, turn, sid):
    tk = turn.get("k")
    if tk:
        if tk in m["_turnKeys"]:
            return
        m["_turnKeys"].add(tk)
    m["turns"] += 1
    if sid:
        m["_sids"].add(sid)


def _usage_today():
    return time.strftime("%Y-%m-%d")


def _usage_valid_date(s):
    return bool(re.match(r"^\d{4}-\d{2}-\d{2}$", s or ""))


def _usage_build_query(start, end):
    """聚合区间 [start,end]（本地日期）。热路径全量扫行，成本解析按 identity 缓存。"""
    _usage_catalog_ensure_async()
    # 目录还没到位时稍等片刻(冷启动首屏就有价,而不是全 0),最多 4s,超时照常返回
    with _usage_lock:
        have_catalog = bool(_usage["catalog"].get("entries"))
    if not have_catalog:
        for _ in range(8):
            time.sleep(0.5)
            with _usage_lock:
                if _usage["catalog"].get("entries"):
                    break
    same_day = (start == end)
    today = _usage_today()
    hour_now = _usage_hour_of(int(time.time() * 1000)) if same_day and start == today else 23
    totals = _usage_metric()
    # 主会话指标与子代理分开：turns/calls 继续保留全量兼容旧面板，
    # userTurns/rootSessions 只统计无 parentSessionId 的主会话。
    user_turns = 0
    subagent_turns = 0
    root_sids = set()
    subagent_sids = set()
    daily = {}
    models = {}
    workspaces = {}
    hourly = [None] * 24 if same_day else []
    heatmap = {}
    latest_data_t = 0
    scope_data_t = 0
    heat_start = time.strftime("%Y-%m-%d", time.localtime(time.time() - 366 * 86400))
    price_cache = {}
    with _usage_lock:
        rows_rev = _usage["rowsRev"]
        for sid, rowmap in _usage["rows"].items():
            for row in rowmap.values():
                t = row.get("t") or 0
                latest_data_t = max(latest_data_t, t)
                d = _usage_day_of(t)
                if not d:
                    continue
                if heat_start <= d <= today:
                    hd = heatmap.setdefault(d, {"date": d, "turns": 0,
                                                "tokens": {"input": 0, "output": 0, "cacheRead": 0,
                                                           "cacheWrite": 0, "reasoning": 0}})
                    for a, b in (("i", "input"), ("o", "output"), ("cr", "cacheRead"),
                                 ("cw", "cacheWrite"), ("r", "reasoning")):
                        hd["tokens"][b] += row["u"].get(a) or 0
                if d < start or d > end:
                    continue
                scope_data_t = max(scope_data_t, t)
                if _usage_is_subagent(_usage["sessions"].get(sid)):
                    subagent_sids.add(sid)
                else:
                    root_sids.add(sid)
                ident = row.get("m") or {}
                ikey = ident.get("k") or ""
                pr = price_cache.get(ikey)
                if pr is None:
                    pr = _usage_resolve_price(ident)
                    price_cache[ikey] = pr
                cost = _usage_cost_for(row["u"], pr, t)
                ws = row.get("w") or "default"
                hour = _usage_hour_of(t)
                m_entry = models.setdefault(ikey, {"m": ident, "metric": _usage_metric()})
                targets = [totals, daily.setdefault(d, _usage_metric()),
                           m_entry["metric"], workspaces.setdefault(ws, _usage_metric())]
                if same_day and hour <= hour_now:
                    if hourly[hour] is None:
                        hourly[hour] = _usage_metric()
                    targets.append(hourly[hour])
                for tgt in targets:
                    _usage_metric_add_usage(tgt, row["u"], sid)
                    _usage_cost_agg_add(tgt["cost"], cost)
        for sid, tmap in _usage["turns"].items():
            for turn in tmap.values():
                t = turn.get("t") or 0
                latest_data_t = max(latest_data_t, t)
                d = _usage_day_of(t)
                if not d:
                    continue
                if heat_start <= d <= today:
                    heatmap.setdefault(d, {"date": d, "turns": 0,
                                           "tokens": {"input": 0, "output": 0, "cacheRead": 0,
                                                      "cacheWrite": 0, "reasoning": 0}})
                    heatmap[d]["turns"] += 1
                if d < start or d > end:
                    continue
                scope_data_t = max(scope_data_t, t)
                if _usage_is_subagent(_usage["sessions"].get(sid)):
                    subagent_turns += 1
                    subagent_sids.add(sid)
                else:
                    user_turns += 1
                    root_sids.add(sid)
                ident = turn.get("m") or {}
                ikey = ident.get("k") or ""
                hour = _usage_hour_of(t)
                m_entry = models.setdefault(ikey, {"m": ident, "metric": _usage_metric()})
                targets = [totals, daily.setdefault(d, _usage_metric()),
                           m_entry["metric"], workspaces.setdefault(turn.get("w") or "default", _usage_metric())]
                if same_day and hour <= hour_now:
                    if hourly[hour] is None:
                        hourly[hour] = _usage_metric()
                    targets.append(hourly[hour])
                for tgt in targets:
                    _usage_metric_add_turn(tgt, turn, sid)
        scan = dict(_usage["scan"])
    for m in [totals] + list(daily.values()) + list(workspaces.values()):
        m["sessions"] = len(m["_sids"])
        m.pop("_sids", None)
        m.pop("_turnKeys", None)
    for entry in models.values():
        entry["metric"]["sessions"] = len(entry["metric"]["_sids"])
        entry["metric"].pop("_sids", None)
        entry["metric"].pop("_turnKeys", None)
    for h, m in enumerate(hourly):
        if m is None:
            continue
        m["hour"] = h
        m["sessions"] = len(m["_sids"])
        m.pop("_sids", None)
        m.pop("_turnKeys", None)
    hourly = [m for m in hourly if m is not None]
    daily_list = [{"date": d, **_usage_finalize_metric(m)} for d, m in sorted(daily.items())]
    per_model = [{"identityKey": ikey, "provider": e["m"].get("p"), "requestedModel": e["m"].get("rm"),
                  "actualModel": e["m"].get("am"), "model": e["m"].get("l"), "legacy": False,
                  **_usage_finalize_metric(e["metric"])}
                 for ikey, e in models.items()
                 if e["metric"]["calls"] > 0 or e["metric"]["turns"] > 0]
    per_model.sort(key=lambda x: (float(_Dec(x["cost"]["total"] or "0")), x["calls"]), reverse=True)
    per_ws = [{"workspaceId": wid, **_usage_finalize_metric(m)} for wid, m in workspaces.items()]
    heat_list = [heatmap[d] for d in sorted(heatmap.keys())]
    totals_out = _usage_finalize_metric(totals)
    totals_out["userTurns"] = user_turns
    totals_out["subagentTurns"] = subagent_turns
    totals_out["rootSessions"] = len(root_sids)
    totals_out["subagentSessions"] = len(subagent_sids)
    with _usage_lock:
        ws_meta = {wid: dict(v) for wid, v in _usage["workspaces"].items()}
    for row in per_ws:
        row["workspaceTitle"] = (ws_meta.get(row["workspaceId"]) or {}).get("t") or row["workspaceId"]
    generated_at = int(time.time() * 1000)
    scan_completed_at = int(float(scan.get("completedAt") or 0) * 1000)
    return {
        "ok": True,
        "schemaVersion": 1,
        "usageSchemaVersion": 5,
        "costSchemaVersion": USAGE_COST_SCHEMA_VERSION,
        # updatedAt 曾错误地使用查询时间，旧扫描结果也会伪装成“刚刚更新”。
        # 保留字段名兼容旧面板，但语义改为真实数据时间；查询时间单列 generatedAt。
        "updatedAt": latest_data_t or scan_completed_at or generated_at,
        "generatedAt": generated_at,
        "dataAsOf": latest_data_t,
        "scopeDataAsOf": scope_data_t,
        "scanCompletedAt": scan_completed_at,
        "partial": not scan.get("done"),
        "scope": {"start": start, "end": end, "utc": False},
        "scan": {k: scan.get(k) for k in ("started", "done", "scanned", "total", "failed",
                                           "pass", "completedPass", "lastError")},
        "totals": totals_out,
        "daily": daily_list,
        "perModel": per_model,
        "perWorkspace": per_ws,
        "hourly": [_usage_finalize_metric(m) for m in hourly],
        "heatmap": heat_list,
    }


def _usage_query_cached(start, end):
    with _usage_lock:
        scan = _usage["scan"]
        key = (start, end, _usage["rowsRev"], _usage["priceRev"], _usage["metaRev"],
               scan.get("pass"), scan.get("completedPass"), scan.get("done"))
        hit = _usage_query_cache.get(key)
    if hit is not None and time.time() - hit[1] < 3.0:
        return hit[0]
    out = _usage_build_query(start, end)
    with _usage_lock:
        if len(_usage_query_cache) > 8:
            _usage_query_cache.clear()
        _usage_query_cache[key] = (out, time.time())
    return out


def _usage_row_matches_model(row, needle):
    ident = row.get("m") or {}
    hay = []
    for v in (ident.get("l"), ident.get("am"), ident.get("rm")):
        if isinstance(v, str) and v:
            hay.append(v.lower())
            hay.append(v.rsplit("/", 1)[-1].lower())
    return needle in hay


def _usage_build_records(start, end, model_key, offset, limit):
    needle = (model_key or "").strip().lower()
    with _usage_lock:
        rows_rev = _usage["rowsRev"]
        price_rev = _usage["priceRev"]
    cache_key = (start, end, needle, rows_rev, price_rev)
    with _usage_lock:
        hit = _usage_records_cache.get(cache_key)
        if hit is not None and time.time() - hit[1] < 3.0:
            ordered = hit[0]
        else:
            ordered = None
    if ordered is None:
        collected = []
        price_cache = {}
        with _usage_lock:
            for sid, rowmap in _usage["rows"].items():
                for row in rowmap.values():
                    t = row.get("t") or 0
                    d = _usage_day_of(t)
                    if d < start or d > end:
                        continue
                    if needle and not _usage_row_matches_model(row, needle):
                        continue
                    collected.append((d, row))
        collected.sort(key=lambda x: (-(x[1].get("t") or 0), -(x[1].get("q") or 0),
                                      x[1].get("k") or "", x[1].get("sid") or ""))
        ordered = collected
        with _usage_lock:
            if len(_usage_records_cache) > 6:
                _usage_records_cache.clear()
            _usage_records_cache[cache_key] = (ordered, time.time())
    total = len(ordered)
    page = ordered[offset:offset + limit]
    items = []
    with _usage_lock:
        ws_meta = dict(_usage["workspaces"])
    for d, row in page:
        ident = row.get("m") or {}
        ikey = ident.get("k") or ""
        pr = _usage_resolve_price(ident)
        cost = _usage_cost_for(row.get("u") or {}, pr, row.get("t") or 0)
        u = row.get("u") or {}
        wid = row.get("w") or "default"
        items.append({
            "id": hashlib.md5(str(row.get("k") or "").encode("utf-8")).hexdigest()[:24],
            "date": d,
            "time": row.get("t") or 0,
            "workspaceId": wid,
            "workspaceTitle": (ws_meta.get(wid) or {}).get("t") or wid,
            "provider": ident.get("p"),
            "requestedModel": ident.get("rm"),
            "actualModel": ident.get("am"),
            "model": ident.get("l") or USAGE_UNKNOWN_MODEL,
            "identityKey": ikey,
            "turn": row.get("n"),
            "step": row.get("s"),
            "seq": row.get("q"),
            "values": {"input": u.get("i") or 0, "output": u.get("o") or 0,
                       "cacheRead": u.get("cr") or 0, "cacheWrite": u.get("cw") or 0,
                       "reasoning": u.get("r") or 0},
            "cost": cost,
            "materialization": "scan",
        })
    next_off = offset + len(items)
    has_more = next_off < total
    cursor = None
    if has_more:
        cursor = base64.urlsafe_b64encode(json.dumps({"o": next_off}).encode("utf-8")).decode().rstrip("=")
    return {"ok": True, "items": items, "hasMore": has_more, "nextCursor": cursor,
            "total": total, "partial": not _usage["scan"].get("done")}


def _usage_pricing_read():
    with _usage_lock:
        overrides = json.loads(json.dumps(_usage["overrides"], ensure_ascii=False))
        cat = {"fetchedAt": _usage["catalog"].get("fetchedAt") or 0,
               "entries": len(_usage["catalog"].get("entries") or [])}
    return {"ok": True, "config": {"overrides": overrides},
            "source": {"name": "models.dev", "fetchedAt": cat["fetchedAt"], "entries": cat["entries"]}}


def _usage_pricing_write(overrides_in, backfill):
    if not isinstance(overrides_in, list):
        return None, "overrides 必须是数组"
    if len(overrides_in) > 500:
        return None, "overrides 过多（上限 500）"
    clean = []
    for ov in overrides_in:
        if not isinstance(ov, dict):
            continue
        mid = str(ov.get("modelId") or "").strip()
        if not mid or len(mid) > 1024:
            continue
        i = _usage_dec(ov.get("input"))
        o = _usage_dec(ov.get("output"))
        if i is None or o is None:
            continue
        cr = _usage_dec(ov.get("cacheRead") if ov.get("cacheRead") is not None else 0) or _Dec(0)
        cw = _usage_dec(ov.get("cacheWrite") if ov.get("cacheWrite") is not None else 0) or _Dec(0)
        mult = _usage_dec(ov.get("multiplier") or 1) or _Dec(1)
        clean.append({
            "modelId": mid,
            "providerId": str(ov.get("providerId") or "")[:120],
            "displayName": str(ov.get("displayName") or mid)[:160],
            "input": str(i), "output": str(o), "cacheRead": str(cr), "cacheWrite": str(cw),
            "multiplier": str(mult),
            "source": "manual",
        })
    considered = priced = 0
    with _usage_lock:
        _usage["overrides"] = clean
        _usage["priceRev"] += 1
        _usage_price_cache.clear()
    if backfill:
        with _usage_lock:
            snapshot_rows = [(sid, dict(m)) for sid, m in _usage["rows"].items()]
        for sid, rowmap in snapshot_rows:
            for row in rowmap.values():
                considered += 1
                pr = _usage_resolve_price(row.get("m") or {})
                if pr.get("status") == "priced":
                    priced += 1
    _usage_persist()
    return {"ok": True, "backfill": {"considered": considered, "priced": priced},
            "pricing": {"config": {"overrides": clean}}}, None


def _usage_snapshot():
    """面板「价格」页与日志工作区映射所需的快照（含请求写令牌）。"""
    global _usage_request_token
    with _usage_lock:
        if not _usage_request_token:
            _usage_request_token = _secrets.token_urlsafe(32)
        token = _usage_request_token
        workspaces = [{"id": wid, "title": v.get("t") or wid, "path": v.get("p") or ""}
                      for wid, v in sorted(_usage["workspaces"].items())]
        scan = dict(_usage["scan"])
    _usage_catalog_ensure_async()
    # 汇总历史用过的模型（价格页编辑列表）
    used = {}
    with _usage_lock:
        rows_snapshot = list(_usage["rows"].values())
    for rowmap in rows_snapshot:
        for row in rowmap.values():
            ident = row.get("m") or {}
            ikey = ident.get("k") or ident.get("l") or "?"
            e = used.get(ikey)
            if e is None:
                pr = _usage_resolve_price(ident)
                rates = pr.get("rates")
                e = used.setdefault(ikey, {
                    "model": ident.get("l") or USAGE_UNKNOWN_MODEL,
                    "identityKey": ikey,
                    "providerId": pr.get("providerId"),
                    "pricingModel": pr.get("pricingModel"),
                    "actualModel": ident.get("am"),
                    "requestedModel": ident.get("rm"),
                    "status": pr.get("status"),
                    "source": pr.get("source"),
                    "multiplier": str(pr.get("multiplier") or "1"),
                    "rates": {k: str(rates[k]) for k in ("input", "output", "cacheRead", "cacheWrite")}
                             if rates else {},
                    "calls": 0,
                })
            e["calls"] += 1
    used_list = sorted(used.values(), key=lambda x: -x["calls"])
    totals = {"turns": 0, "sessions": len(_usage["sessions"]), "input": 0, "output": 0,
              "cacheRead": 0, "cacheWrite": 0, "reasoning": 0, "cost": _usage_cost_agg()}
    with _usage_lock:
        all_rows = list(_usage["rows"].values())
    for rowmap in all_rows:
        for row in rowmap.values():
            u = row.get("u") or {}
            totals["input"] += u.get("i") or 0
            totals["output"] += u.get("o") or 0
            totals["cacheRead"] += u.get("cr") or 0
            totals["cacheWrite"] += u.get("cw") or 0
            totals["reasoning"] += u.get("r") or 0
    return {
        "ok": True,
        "generatedAt": int(time.time() * 1000),
        "requestToken": token,
        "workspaces": workspaces,
        "aliases": {},
        "usageSchemaVersion": 3,
        "costSchemaVersion": USAGE_COST_SCHEMA_VERSION,
        "scan": {k: scan.get(k) for k in ("started", "done", "scanned", "total", "failed")},
        "totals": totals,
        "pricing": {"usedModels": used_list},
    }
# ---- 登录页 ----

# 裸面板 URL 未通过验证时展示的页面:什么都不显示(纯黑空页)。
# 2FA 页只在带 token 的配对/引导链接之后才出现,避免裸 URL 成为可进入的入口。
DENIED_HTML = (
    "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'><title>403</title>"
    "<style>html,body{background:#000;height:100%;margin:0}</style></head>"
    "<body></body></html>"
)

# ---- 风控告警页(2026-12-14) ----
# 「完全无任何凭证」的浏览器访问面板 = 拿到别人 uid 链接的陌生人(本人新浏览器裸开
# 无法区分,统一按未授权访问处理)。替代原纯黑页:明确警告 + QQ 群误判出口,同时
# 浏览器端采集自报指纹 POST 回 /browserctl-gate/risk-report,由闸机合并真实 IP/UA
# 后转发服务器,以「风险邮件」送达设备主人(服务端按天限额防骚扰)。
# 见 handler/auth.py _deny_unauthorized / _gate_risk_report,serve.py _risk_forward_server。
RISK_WARN_HTML = (
    "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<meta name='robots' content='noindex,nofollow'>"
    "<title>安全提醒</title><style>"
    "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#000;"
    "color:#e8eaed;font-family:system-ui,-apple-system,'Segoe UI','Microsoft YaHei',sans-serif}"
    ".card{max-width:460px;width:calc(100% - 32px);box-sizing:border-box;background:#101013;border:1px solid #2a2c33;"
    "border-radius:14px;padding:28px 24px;text-align:center}"
    "h1{font-size:18px;margin:0 0 14px;letter-spacing:.04em}"
    "p{font-size:13px;color:#9aa3af;line-height:1.8;margin:8px 0;text-align:left}"
    ".warn{color:#f0b429;font-weight:600;text-align:center}"
    ".btn{display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:100%;min-height:44px;"
    "margin-top:16px;padding:10px 16px;border-radius:10px;font-size:14px;text-decoration:none;"
    "background:#3d7eff;color:#fff;border:1px solid transparent}"
    ".fine{font-size:11px;color:#5c636e;margin-top:14px;text-align:center}"
    "</style></head><body><div class='card'>"
    "<h1 class='warn'>安全提醒</h1>"
    "<p>风控中心已检测到您的操作，本次所有行为将全程留档记录。</p>"
    "<p>请立即停止尝试访问他人账号的违规行为；继续操作将触发安全告警，并保留移交相关部门处理的权利。</p>"
    "<p>如属误判（例如这是你本人的设备链接）：本人请从官网个人中心的「连接」入口或手机 App 配对进入；"
    "其他情况请前往官方 QQ 群联系管理员处理。</p>"
    "<a class='btn' href='https://qm.qq.com/q/K6RXqOKLAu' target='_blank' rel='noopener noreferrer'>前往官方 QQ 群</a>"
    "<p class='fine'>本页访问已被记录，相关信息将同步给设备所有者。</p>"
    "</div><script>(function(){"
    "try{"
    "var n=window.navigator,s=screen,f={ua:String(n.userAgent||'').slice(0,200),platform:String(n.platform||''),"
    "lang:String(n.language||''),langs:(n.languages||[]).slice(0,6).join(','),cores:n.hardwareConcurrency||0,"
    "mem:n.deviceMemory||0,touch:n.maxTouchPoints||0,scr:[s.width,s.height,s.availWidth,s.availHeight,s.colorDepth].join('x'),"
    "dpr:window.devicePixelRatio||1,tz:'',tzo:new Date().getTimezoneOffset(),ck:n.cookieEnabled?1:0,"
    "dnt:String(n.doNotTrack||''),net:'',ref:String(document.referrer||'').slice(0,200),"
    "href:String(location.href||'').slice(0,200),now:new Date().toISOString()};"
    "try{f.tz=String((Intl.DateTimeFormat().resolvedOptions()||{}).timeZone||'')}catch(e){}"
    "try{var c=n.connection||n.mozConnection||n.webkitConnection;if(c)f.net=[c.effectiveType,c.rtt,c.downlink].join('/')}catch(e){}"
    "try{var cv=document.createElement('canvas');cv.width=200;cv.height=40;var cx=cv.getContext('2d');"
    "cx.textBaseline='top';cx.font='14px Arial';cx.fillStyle='#f60';cx.fillRect(0,0,100,20);"
    "cx.fillStyle='#069';cx.fillText('DshRemote-risk,fp',2,12);"
    "cx.fillStyle='rgba(102,204,0,0.7)';cx.fillText('DshRemote-risk,fp',4,18);"
    "var dd=cv.toDataURL().replace('data:image/png;base64,',''),h=0,i;"
    "for(i=0;i<dd.length;i++){h=(h*31+dd.charCodeAt(i))&0x7fffffff}f.canvas=h}catch(e){}"
    "try{var gl=document.createElement('canvas').getContext('webgl');"
    "if(gl){var ext=gl.getExtension('WEBGL_debug_renderer_info');"
    "f.gpu=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)).slice(0,120):''}}catch(e){}"
    "fetch('browserctl-gate/risk-report',{method:'POST',credentials:'omit',keepalive:true,"
    "headers:{'content-type':'application/json'},body:JSON.stringify({fingerprint:f})}).catch(function(){})"
    "}catch(e){}"
    "})();</script></body></html>"
)

# F6(防呆排查 2026-12-18):主人自己的「重新配对」引导页。旧版主人(cookie 过期/
# 换浏览器/换网络裸开)也吃「全程留档/移交相关部门」威慑文案,而页内出路(官网
# 「连接」入口)在 webpair 默认关时走不通,真正恢复动作(回电脑重扫长期码/输一次
# 动态码)只字未提。现在:档案内已知 IP(近 14 天见过的设备网络)看本页,陌生人
# 仍看 RISK_WARN_HTML 威慑页;告警链路(#72)不变——主人静默,陌生人才登记转发。
RISK_REPAIR_HTML = (
    "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<meta name='robots' content='noindex,nofollow'>"
    "<title>需要重新配对</title><style>"
    "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#000;"
    "color:#e8eaed;font-family:system-ui,-apple-system,'Segoe UI','Microsoft YaHei',sans-serif}"
    ".card{max-width:460px;width:calc(100% - 32px);box-sizing:border-box;background:#101013;border:1px solid #2a2c33;"
    "border-radius:14px;padding:28px 24px;text-align:center}"
    "h1{font-size:18px;margin:0 0 14px}"
    "p{font-size:13px;color:#9aa3af;line-height:1.8;margin:8px 0;text-align:left}"
    ".ok{color:#7bd88f;font-weight:600;text-align:center}"
    ".fine{font-size:11px;color:#5c636e;margin-top:14px;text-align:center}"
    "</style></head><body><div class='card'>"
    "<h1 class='ok'>连接已失效，请重新配对</h1>"
    "<p>这台设备到本电脑的授权已过期或被撤销（30 天未使用、清了浏览器数据、换了浏览器，"
    "或刚在电脑端点过「全部踢下线」都会这样）。这不是故障，也不是安全事件——只是这条链接的门票到期了。</p>"
    "<p>恢复方式（任选其一）：</p>"
    "<p>1. 回到电脑端助手面板，重新生成配对二维码，用手机扫一下即可；</p>"
    "<p>2. 如果打开面板时出现「输一次动态码即可恢复」的输入框，直接输入手机验证器上的 "
    "6 位动态码，无需重新扫码。</p>"
    "<p class='fine'>DSH 远程助手 · 设备所有者的自有链接</p>"
    "</div></body></html>"
)

# ---- App 下载页 HTML 模板(JS 动态加载版本信息) ----
_APP_DOWNLOAD_PAGE_TEMPLATE = r"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<title>DSH Remote - 下载 App</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#0d1117;color:#e8e4d9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Oxygen,Ubuntu,Cantarell,sans-serif;min-height:100vh;display:flex;flex-direction:column;align-items:center}
.app-backdrop{position:fixed;inset:0;z-index:-1;background:radial-gradient(ellipse at 20% 50%,rgba(200,164,92,0.06) 0%,transparent 60%),radial-gradient(ellipse at 80% 20%,rgba(200,164,92,0.04) 0%,transparent 50%)}
.app-wrap{width:100%;max-width:560px;padding:32px 20px 48px}
.app-header{text-align:center;margin-bottom:28px}
.app-logo{width:72px;height:72px;border-radius:16px;margin:0 auto 12px;background:#1a1d2e;display:flex;align-items:center;justify-content:center;font-size:32px;box-shadow:0 4px 24px rgba(0,0,0,0.3)}
.app-title{font-size:1.5rem;font-weight:700;color:#c8a45c;letter-spacing:0.04em}
.app-subtitle{font-size:.8125rem;color:rgba(200,164,92,0.5);margin-top:4px}
.app-card{background:rgba(20,24,34,0.85);border:1px solid rgba(200,164,92,0.2);border-radius:12px;padding:24px;margin-bottom:16px;transition:border-color .15s}
.app-card:hover{border-color:rgba(200,164,92,0.4)}
.app-card-header{display:flex;align-items:center;gap:8px;font-size:.875rem;font-weight:600;color:#c8a45c;padding-bottom:14px;border-bottom:1px solid rgba(200,164,92,0.12);margin-bottom:16px}
.app-card-header svg{width:18px;height:18px;flex-shrink:0}
.app-loading{text-align:center;padding:60px 0;font-size:.8125rem;color:rgba(200,164,92,0.5)}
.app-error{text-align:center;padding:40px 20px;color:#ff9da0}
.app-error button{margin-top:12px;padding:8px 20px;background:rgba(200,164,92,0.15);color:#c8a45c;border:1px solid rgba(200,164,92,0.3);border-radius:6px;cursor:pointer;font-size:.8125rem}
.app-error button:hover{background:rgba(200,164,92,0.25)}
.app-version-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px}
.app-version-box{background:rgba(14,18,28,0.6);border:1px solid rgba(200,164,92,0.12);border-radius:8px;padding:14px}
.app-version-label{font-size:.6875rem;color:rgba(200,164,92,0.5);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px}
.app-version-value{font-size:1.25rem;font-weight:700;color:#c8a45c}
.app-version-code{font-size:.6875rem;color:rgba(200,164,92,0.4);font-family:monospace;margin-top:2px}
.app-dl-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:14px 20px;font-size:.9375rem;font-weight:600;border-radius:8px;cursor:pointer;text-decoration:none;transition:all .15s;background:rgba(200,164,92,0.92);color:#0d1117;border:none;margin-bottom:16px}
.app-dl-btn:hover{background:rgba(200,164,92,1);box-shadow:0 0 20px rgba(200,164,92,0.3)}
.app-dl-btn:disabled{opacity:.4;cursor:not-allowed;box-shadow:none}
.app-dl-btn svg{width:18px;height:18px}
.app-release-notes{background:rgba(14,18,28,0.5);border:1px solid rgba(200,164,92,0.1);border-radius:8px;padding:14px}
.app-release-label{display:flex;align-items:center;gap:6px;font-size:.75rem;font-weight:600;color:#c8a45c;margin-bottom:8px}
.app-release-label svg{width:14px;height:14px}
.app-release-body{font-size:.75rem;line-height:1.7;color:rgba(200,164,92,0.75);white-space:pre-wrap;word-break:break-word}
.app-empty{text-align:center;padding:40px 0;font-size:.8125rem;color:rgba(200,164,92,0.5)}
.app-footer{margin-top:24px;text-align:center;padding-top:16px;border-top:1px solid rgba(200,164,92,0.08)}
.app-footer p{font-size:.6875rem;color:rgba(200,164,92,0.35);margin:4px 0}
.app-footer a{color:rgba(200,164,92,0.5);text-decoration:none}
.app-footer a:hover{color:#c8a45c}
.app-downloaded{display:none;text-align:center;padding:12px;background:rgba(76,175,80,0.15);border:1px solid rgba(76,175,80,0.3);border-radius:8px;margin-bottom:16px;font-size:.8125rem;color:#81c784}
.app-downloaded.show{display:block}
</style>
</head>
<body>
<div class="app-backdrop"></div>
<div class="app-wrap">
  <div class="app-header">
    <div class="app-logo">🛡</div>
    <h1 class="app-title">DSH Remote</h1>
    <p class="app-subtitle">远程助手 · 安卓客户端</p>
  </div>
  <div id="app-loading" class="app-loading">加载中...</div>
  <div id="app-content" style="display:none">
    <div class="app-card" id="app-download-card">
      <div class="app-card-header">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        <span>安卓 APK 下载</span>
      </div>
      <div id="app-enabled-section">
        <div class="app-version-grid">
          <div class="app-version-box">
            <div class="app-version-label">最新版本</div>
            <div class="app-version-value" id="app-version-name">--</div>
            <div class="app-version-code" id="app-version-code">版本号 --</div>
          </div>
          <div class="app-version-box">
            <div class="app-version-label">最低支持</div>
            <div class="app-version-value" id="app-min-version" style="font-size:1rem;color:rgba(200,164,92,0.6)">--</div>
          </div>
        </div>
        <a class="app-dl-btn" id="app-dl-btn" href="#" download rel="noreferrer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span id="app-dl-text">下载 APK</span>
        </a>
        <div id="app-downloaded-toast" class="app-downloaded">下载已开始</div>
        <div id="app-release-section" style="display:none">
          <div class="app-release-notes">
            <div class="app-release-label">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
              <span>更新说明</span>
            </div>
            <div class="app-release-body" id="app-release-body"></div>
          </div>
        </div>
      </div>
      <div id="app-disabled-section" class="app-empty" style="display:none">
        <p>暂无可用下载</p>
        <p style="font-size:.6875rem;margin-top:6px;color:rgba(200,164,92,0.35)">管理员发布后即可在此下载</p>
      </div>
    </div>
  </div>
  <div class="app-footer">
    <p>已安装 App 的用户可在应用内自动检查更新</p>
    <p>如遇问题请访问 <a href="https://remote.ymzcc.com">remote.ymzcc.com</a></p>
  </div>
</div>
<script>
(function(){var L=document.getElementById("app-loading"),C=document.getElementById("app-content"),E=document.getElementById("app-enabled-section"),D=document.getElementById("app-disabled-section"),VN=document.getElementById("app-version-name"),VC=document.getElementById("app-version-code"),MV=document.getElementById("app-min-version"),DL=document.getElementById("app-dl-btn"),DT=document.getElementById("app-dl-text"),RB=document.getElementById("app-release-body"),RS=document.getElementById("app-release-section"),TO=document.getElementById("app-downloaded-toast");function load(){fetch("browserctl-gate/app/version").then(function(r){return r.json()}).then(function(d){L.style.display="none";C.style.display="block";if(!d.ok||!d.enabled){E.style.display="none";D.style.display="block";return}VN.textContent=d.latest_version_name||"未知";VC.textContent="版本号 "+(d.latest_version_code||"?")+" · 最低 "+(d.min_supported_version_code||"无");MV.textContent=d.min_supported_version_code?String(d.min_supported_version_code):"无限制";var url=d.download_url;if(url){DL.href=url;DL.addEventListener("click",function(){TO.classList.add("show");setTimeout(function(){TO.classList.remove("show")},3000)});DT.textContent="下载 APK"+(d.latest_version_name?" ("+d.latest_version_name+")":"")}else{DL.style.display="none"}if(d.release_notes){RB.textContent=d.release_notes;RS.style.display="block"}}).catch(function(e){L.style.display="none";C.innerHTML='<div class="app-error"><p>加载失败</p><button onclick="load()">重试</button></div>'})}load()})()
</script>
</body>
</html>"""

# L1.5 引导页:无签名请求(enforce 开启时)的落点——装凭证、自动刷新。
# v1.3.0(2026-11-17):
#   ① 修「凭证已安装过但永远跳回本页」死循环:原来是 sessionStorage 标记已存在就直接
#      return,连 SW 都不再注册/更新 → 旧 SW(1.2.3 及以前的空 X-BC-Dev 缺陷)永远换不掉。
#      现在每次进来都 register + reg.update()(updateViaCache:'none')并 ping SW 拿版本/凭证态。
#   ② 加账号主反馈通道:复制诊断信息 / 清除凭证并重试 / 去官网反馈,失败时自动显示,
#      用户不用截图也能把 SW 版本、凭证态、错误原文发给开发者。
# v1.3.3(2026-12-14):
#   ③ installKeys:genkeys 的回包本来就带 pub——旧 SW(1.2.7 及以前没有 getpub
#      处理器)时,原逻辑把到手的 pub 扔掉、再问一遍 getpub 只会超时,于是误报
#      「无法生成设备密钥(浏览器存储被禁用?)」。生产镜像曾以 browserctl.py(引导页
#      1.3.2,需 getpub) + sw.js 1.2.7(无 getpub) 的组合跑了一整天,首次装凭证/
#      被踢后重装的网页用户全部卡死(2026-12-14 全部踢下线后实测复现)。
#      现在优先用 getpub 回包,拿不到就用 genkeys 刚回传的 pub 兜底;sw.js 已同步 1.2.8。
_SIG_BOOT_HTML = r"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>正在验证设备…</title><style>
html,body{background:#101216;color:#e8eaf0;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;height:100%;margin:0}
.c{max-width:360px;margin:12vh auto 0;padding:0 20px 40px;text-align:center}
.t{font-size:17px;font-weight:700;margin-bottom:10px}
.s{font-size:13px;color:#9aa0ab;line-height:1.7}
.e{font-size:13px;color:#e5655c;line-height:1.7;margin-top:12px;display:none;text-align:left;word-break:break-all}
.btns{display:none;margin-top:18px;gap:10px;justify-content:center;flex-wrap:wrap}
.btns.on{display:flex}
button,a.b{appearance:none;border:1px solid #2a2f3a;background:#1b202a;color:#e8eaf0;font-size:13px;
padding:9px 14px;border-radius:9px;cursor:pointer;text-decoration:none;line-height:1.2;font-family:inherit}
button:active,a.b:active{background:#232a36}
button[disabled]{opacity:.6}
.diag{display:none;margin-top:14px;width:100%;height:150px;background:#0b0d11;color:#9aa0ab;border:1px solid #222834;
border-radius:9px;padding:10px;font-size:11px;font-family:ui-monospace,Consolas,monospace;line-height:1.5;resize:vertical;box-sizing:border-box}
.diag.on{display:block}
.hint{font-size:12px;color:#6d7480;margin-top:14px;line-height:1.6;text-align:left}
</style></head><body><div class="c">
<div class="t">正在验证此设备…</div>
<div class="s" id="st">首次使用需要安装设备凭证，几秒后自动继续。</div>
<div class="e" id="err"></div>
<div class="btns" id="btns">
<button id="b-copy" type="button">复制诊断信息</button>
<button id="b-retry" type="button">清除凭证并重试</button>
<a class="b" id="b-site" href="https://remote.ymzcc.com/" target="_blank" rel="noopener">去官网反馈</a>
</div>
<textarea class="diag" id="diag" readonly></textarea>
<div class="hint" id="hint">若长时间停在此页，可点「复制诊断信息」把内容发给开发者；本页不会显示任何密钥。</div>
</div><script>
(function(){
'use strict';
var st=document.getElementById('st'),err=document.getElementById('err'),btns=document.getElementById('btns'),
    diagEl=document.getElementById('diag'),hint=document.getElementById('hint');
var segs=location.pathname.split('/'),root='/',gate='';
for(var i=0;i<segs.length-1;i++){if(segs[i]==='p'&&segs[i+1]){root=segs.slice(0,i+2).join('/')+'/';break;}}
gate=root+'browserctl-gate/';
var gi=-1;for(var k=0;k<segs.length-1;k++){if(segs[k]==='browserctl-gate'){gi=k;break;}}
if(gi>0){gate=segs.slice(0,gi+1).join('/')+'/';root=segs.slice(0,gi).join('/')+'/';}
var D={boot:'1.3.3',url:location.href,root:root,gate:gate,sw:'(未注册)',cred:'?',tries:0,
       dev:'(无)',err:'',ua:navigator.userAgent,at:new Date().toISOString()};
var KNOWNDEV='';
function rd(k,d){try{return sessionStorage.getItem(k)||d}catch(e){return d}}
function wr(k,v){try{sessionStorage.setItem(k,v)}catch(e){}}
function render(){diagEl.value=JSON.stringify(D,null,2)}
function fail(m){D.err=m;err.style.display='block';err.textContent=m;st.style.display='none';btns.classList.add('on');render()}
function idb(){return new Promise(function(res,rej){
  var r=indexedDB.open('bc-devkey',1);
  r.onupgradeneeded=function(){r.result.createObjectStore('kv')};
  r.onsuccess=function(){res(r.result)};r.onerror=function(){rej(r.error)};
});}
function idbPut(k,v){return idb().then(function(db){return new Promise(function(res,rej){
  var tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(v,k);
  tx.oncomplete=function(){res()};tx.onerror=function(){rej(tx.error)};});});}
function waitCtl(){return new Promise(function(res,rej){var n=0;(function chk(){
  if(navigator.serviceWorker.controller)return res();
  // 150 次 × 100ms = 15s：慢网/首次安装时 SW 激活可能要几秒，等太短会误报
  if(n++>150)return rej(new Error('Service Worker 未接管本页（可能被浏览器禁用或处于无痕模式的限制）'));
  setTimeout(chk,100);})();});}
function ctlRetry(){var n=parseInt(rd('bc-boot-ctl','0'),10)||0;
  if(n>=1)return false;wr('bc-boot-ctl',String(n+1));return true;}
function ping(){return new Promise(function(res){var to=setTimeout(function(){res(null)},2500);
  var ch=new MessageChannel();
  ch.port1.onmessage=function(m){clearTimeout(to);res(m.data||null)};
  try{navigator.serviceWorker.controller.postMessage({type:'ping'},[ch.port2])}
  catch(e){clearTimeout(to);res(null)}});}
function bind(code,dev){var _q=code?('?code='+encodeURIComponent(code)):'';
  if(dev)_q+=(_q?'&':'?')+'dev='+encodeURIComponent(dev);
  return fetch(gate+'dev-bind'+_q,{cache:'no-store'}).then(function(r){
  return r.text().then(function(t){var j;try{j=JSON.parse(t)}catch(e){
    /* F7(防呆排查 2026-12-18):横幅给人话+出路,原始返回体挂 e.detail 进诊断
       面板(「复制诊断信息」仍带全量技术细节,开发者排查不受影响)。 */
    var _e=new Error('设备凭证安装失败：服务返回了异常内容（HTTP '+r.status+'）。'
      +'请点「清除凭证并重试」再试一次；若反复出现，请点「复制诊断信息」发给开发者。');
    _e.detail='dev-bind HTTP '+r.status+' @'+gate+' 内容:'+((t||'(空)').slice(0,120));
    throw _e;}
    if(!j||!j.ok){var e2=new Error((j&&j.error)||('设备凭证获取失败 (HTTP '+r.status+')'));e2.needCode=!!(j&&j.need_code);throw e2;}return j;});});}
function genkeys(){return new Promise(function(res,rej){var ch=new MessageChannel();
  var to=setTimeout(function(){rej(new Error('genkeys 超时（Service Worker 没有回应）'))},8000);
  ch.port1.onmessage=function(m){clearTimeout(to);var d=m.data||{};
    if(d.ok)res(d.pub);else rej(new Error(d.error||'genkeys 失败'))};
  try{navigator.serviceWorker.controller.postMessage({type:'genkeys'},[ch.port2])}
  catch(e){clearTimeout(to);rej(new Error('SW 通信失败: '+e))}});}
function bindSign(pub){return new Promise(function(res,rej){var ch=new MessageChannel();
  var to=setTimeout(function(){rej(new Error('设备密钥自证超时（请刷新页面重试）'))},8000);
  ch.port1.onmessage=function(m){clearTimeout(to);var d=m.data||{};
    if(d.ok)res(d);else rej(new Error(d.error||'设备密钥自证失败'))};
  try{navigator.serviceWorker.controller.postMessage({type:'signbind',pub:pub},[ch.port2])}
  catch(e){clearTimeout(to);rej(new Error('SW 通信失败: '+e))}});}
function postBind(pub){return bindSign(pub).then(function(s){
  return fetch(gate+'dev-bind?pubkey='+pub,{method:'POST',cache:'no-store',
    headers:{'X-BC-Bind-Self-Ts':s.ts,'X-BC-Bind-Self':s.sig}});
});}
/* v1.3.2 重绑自愈:先问 SW 要「已装公钥」,有就重用它幂等登记——
 * 绝不先 genkeys 把旧私钥冲掉(冲掉后闸机要求旧私钥签名,必然 409 死局,
 * 用户只能重扫码;2026-11-27 用户实测「该设备已绑定其他密钥」根因)。 */
function getpub(){return new Promise(function(res){var ch=new MessageChannel();
  var to=setTimeout(function(){res(null)},4000);
  ch.port1.onmessage=function(m){clearTimeout(to);res(m.data||null)};
  try{navigator.serviceWorker.controller.postMessage({type:'getpub'},[ch.port2])}
  catch(e){clearTimeout(to);res(null)}});}
function installKeys(j){
  return getpub().then(function(p){
    if(p&&p.dev)KNOWNDEV=String(p.dev);
    var pub=(p&&p.pub&&p.pub.length===130&&p.pub.slice(0,2)==='04')?p.pub:'';
    function attempt(pk){return postBind(pk).then(function(r){return r.json()}).then(function(j2){
      if(!j2||!j2.ok){var er=new Error((j2&&j2.error)||'公钥登记失败');
        er.is409=/其他密钥/.test(String((j2&&j2.error)||''));throw er;}
      return idbPut('dev',j.dev);});}
    /* v1.3.3:优先 getpub 回包;旧 SW 不回 getpub 时用 genkeys 刚回传的 pub 兜底。 */
    function pubAfterGen(gp){return getpub().then(function(p2){
      return (p2&&p2.pub)||gp||'';});}
    var run=function(pk){return attempt(pk).catch(function(e){
      // 只有「本机凭证损坏/自证失败」才值得换新密钥重试;409(服务端另有登记)
      // 必须保留本机密钥原样报错,否则把还能自证旧身份的私钥也冲掉,彻底死局。
      if(e&&e.is409)throw e;
      return genkeys().then(pubAfterGen).then(function(np){
        if(!np)throw e;return attempt(np);});});};
    if(pub)return run(pub);
    return genkeys().then(pubAfterGen).then(function(np){
      if(!np)throw new Error('无法生成设备密钥。常见原因：浏览器处于无痕/隐私模式，或禁用了站点数据——请换普通窗口重试。');
      return attempt(np);});
  });
}

function showRecover(firstErr){
  if(document.getElementById('bc-rec'))return;
  var box=document.createElement('div');box.id='bc-rec';
  box.style.cssText='margin:14px 0;padding:16px;border:1px solid #e5e5e5;border-radius:14px;background:#fff;text-align:left';
  var t=document.createElement('div');
  t.style.cssText='font-size:14px;line-height:1.6;color:#333;margin-bottom:10px';
  t.textContent='本机设备凭证已被撤销（例如刚点过「全部踢下线」）。输入一次动态码即可恢复，不需要重新扫码配对；也可以在输入框里填一个未使用的 8 位恢复码（XXXX-XXXX）。';
  var inp=document.createElement('input');inp.id='bc-code';inp.inputMode='text';inp.maxLength=20;
  inp.placeholder='6 位动态码 / XXXX-XXXX 恢复码';inp.autocomplete='one-time-code';
  inp.style.cssText='width:100%;height:50px;font-size:24px;letter-spacing:8px;text-align:center;border:1px solid #d9d9d9;border-radius:12px;margin-bottom:10px;box-sizing:border-box';
  var btn=document.createElement('button');btn.id='bc-rec-btn';btn.textContent='验证并恢复';
  btn.style.cssText='width:100%;height:50px;font-size:16px;border:0;border-radius:12px;background:#1677ff;color:#fff';
  var msg=document.createElement('div');msg.style.cssText='margin-top:8px;font-size:13px;color:#999;min-height:18px';
  if(firstErr)msg.textContent=String(firstErr&&firstErr.message||firstErr);
  box.appendChild(t);box.appendChild(inp);box.appendChild(btn);box.appendChild(msg);
  box.style.display='block';
  document.body.appendChild(box);
  function go(){
    var raw=(inp.value||'').trim().toUpperCase();
    var digits=raw.replace(/\D/g,'');
    var recovery=raw.replace(/[^A-Z0-9]/g,'');
    var c='';
    if(digits.length===6)c=digits;
    else if(recovery.length===8)c=raw;
    else {msg.textContent='请输入 6 位动态码，或 8 位一次性恢复码（XXXX-XXXX）';return}
    btn.disabled=true;btn.textContent='验证中…';
    bind(c,KNOWNDEV).then(function(j){
      D.dev=(j.dev?String(j.dev).slice(0,10)+'…':'(无)');render();
      try{navigator.serviceWorker.controller&&navigator.serviceWorker.controller.postMessage({type:'setdev',dev:j.dev})}catch(e){}
      return installKeys(j).catch(function(e2){
        if(!j.key)throw e2;
        return idbPut('dev',j.dev).then(function(){return idbPut('key',j.key)});
      });
    }).then(function(){
      st.textContent='已恢复，正在进入…';render();
      wr('bc-devkey-ok','1');wr('bc-boot-try','0');wr('bc-boot-cred','0');
      setTimeout(function(){location.replace(root)},250);
    }).catch(function(e){
      btn.disabled=false;btn.textContent='验证并恢复';
      msg.textContent=String(e&&e.message||e);
    });
  }
  btn.addEventListener('click',go);
  inp.addEventListener('keydown',function(e){if(e.key==='Enter')go()});
  inp.focus();
}

var tries=parseInt(rd('bc-boot-try','0'),10)||0,credTries=parseInt(rd('bc-boot-cred','0'),10)||0;
D.tries=tries;D.credTries=credTries;render();
if(!navigator.serviceWorker){fail('此浏览器不支持 Service Worker。请用 Chrome / Edge / Safari 打开本页；在 App 内请更新到最新版本。');return;}
if(!(window.isSecureContext!==false)){fail('当前不是 HTTPS 安全上下文，浏览器会禁用设备凭证。请用 https 打开。');return;}

navigator.serviceWorker.register(root+'sw.js',{scope:root,updateViaCache:'none'}).then(function(reg){
  return reg.update().catch(function(){}).then(function(){return reg});
}).then(function(){return waitCtl();})
 .then(function(){return ping();})
 .then(function(info){return getpub().then(function(p){if(p&&p.dev)KNOWNDEV=String(p.dev);return info})})
 .then(function(info){
   D.sw=(info&&info.version)||'(无响应)';
   D.cred=(info&&info.cred)?'yes':'no';
   render();
   // 凭证就绪且不是「刚被踢」的场景：直接进面板（最多 2 次，防止 401↔引导页来回跳）
   if(info&&info.cred&&credTries<2){
     wr('bc-boot-cred',String(credTries+1));
     st.textContent='凭证已就绪，正在进入…';
     setTimeout(function(){location.replace(root)},150);
     return null;
   }
   if(tries>=3){fail('设备凭证反复安装失败（已重试 '+tries+' 次）。请点「复制诊断信息」把内容发给开发者。');return null;}
   wr('bc-boot-try',String(tries+1));D.tries=tries+1;
   st.textContent='正在安装设备凭证…';render();
   return bind('',KNOWNDEV).then(function(j){
     D.dev=(j.dev?String(j.dev).slice(0,10)+'…':'(无)');render();
     try{navigator.serviceWorker.controller&&navigator.serviceWorker.controller.postMessage({type:'setdev',dev:j.dev})}catch(e){}
     return installKeys(j).catch(function(e2){
       if(!j.key)throw e2;
       return idbPut('dev',j.dev).then(function(){return idbPut('key',j.key)});
     });
   });
 })
 .then(function(r){
   if(r===null)return;
   st.textContent='凭证已安装，正在进入…';render();
   wr('bc-devkey-ok','1');wr('bc-boot-try','0');wr('bc-boot-cred','0');
   setTimeout(function(){location.replace(root)},250);
 })
 .catch(function(e){
   if(e&&e.needCode){showRecover(e);return;}
   if(/Service Worker 未接管/.test(String(e&&e.message||e)) && ctlRetry()){
     st.textContent='正在重新初始化浏览器组件…';
     setTimeout(function(){location.replace(location.href)},300);
     return;
   }
   var _em=(e&&e.message)||String(e||'');
   fail(_em);
   if(e&&e.detail){D.err=(e.detail+'\n'+_em);render()}
   hint.textContent='可先点「清除凭证并重试」清掉本机旧凭证再装一次；仍不行请点「复制诊断信息」发给开发者。';
 });

document.getElementById('b-copy').addEventListener('click',function(){
  render();diagEl.classList.add('on');
  var b=this,txt=diagEl.value;
  function done(){b.textContent='已复制';setTimeout(function(){b.textContent='复制诊断信息'},1800)}
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txt).then(done,function(){try{diagEl.select();document.execCommand('copy');done()}catch(e){}})}
  else{try{diagEl.select();document.execCommand('copy');done()}catch(e){}}
});
document.getElementById('b-retry').addEventListener('click',function(){
  var b=this;b.disabled=true;b.textContent='正在清除…';
  wr('bc-devkey-ok','');wr('bc-boot-try','0');wr('bc-boot-cred','0');
  var done=false;function go(){if(done)return;done=true;location.reload()}
  try{var r=indexedDB.deleteDatabase('bc-devkey');r.onsuccess=go;r.onerror=go;r.onblocked=go;setTimeout(go,1200)}catch(e){go()}
});
})();
</script></body></html>"""

# L1.5 Service Worker:给同源 /browserctl-gate/|/browserctl-test-gate/ 的
# fetch 加 X-BC-Dev/Ts/Nonce/Sig 头(WebSocket 不经过 fetch,由闸机侧豁免)。
GATE_HTML = r"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#121212">
<title>DSH 远程助手 · 两步验证</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;height:100%}
/* 色板与官网 theme.css 深色主题一致:纯灰阶、无渐变、无彩色 */
:root{--bg:#0a0a0a;--soft:#101010;--bg-3:#161616;--ink:#f2f2f2;--ink-3:#666;--line:#232323;--line-2:#303030;
--font:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;
--mono:"SFMono-Regular",Consolas,"JetBrains Mono","Courier New",monospace}
body{font-family:var(--font);background:var(--soft);color:var(--ink);
display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;
-webkit-font-smoothing:antialiased}

/* ===== 2FA 卡片(同官网登录卡:细边 + 圆角,无光晕;文字整体居中,与码格/按钮对齐)===== */
.card{width:min(400px,100%);padding:34px 30px;text-align:center;border:1px solid var(--line-2);border-radius:18px;
background:var(--bg);box-shadow:0 24px 80px rgba(0,0,0,.35)}
h1{font-size:20px;font-weight:700;letter-spacing:-.02em;margin:0 0 4px}
.sub{color:var(--ink-3);font-size:13px;line-height:1.6;margin:0 0 22px}

/* ===== 验证码输入(对齐官网 CodeSlots:灰格 + 填满后内描边,无光晕)===== */
.code-row{position:relative;display:flex;gap:8px;justify-content:center;margin:0 0 14px;
cursor:text;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.code-box{position:relative;width:44px;height:52px;border-radius:12px;background:var(--bg-3);color:var(--ink);
display:flex;align-items:center;justify-content:center;font-size:22px;font-family:var(--mono);font-weight:600;
font-variant-numeric:tabular-nums;transition:background-color .15s ease;user-select:none;-webkit-user-select:none}
.code-box.filled{background:var(--bg);box-shadow:inset 0 0 0 1.5px var(--ink)}
.code-box.active{box-shadow:inset 0 0 0 1.5px var(--ink)}
.code-box.error{background:rgba(229,72,77,.18);box-shadow:inset 0 0 0 1.5px #e5484d}
.code-box.active::after{content:'';position:absolute;width:1.5px;height:50%;top:25%;left:calc(50% - .75px);
background:var(--ink);animation:cs-blink 1s linear infinite}
@keyframes cs-blink{0%,49.9%{opacity:1}50%,100%{opacity:0}}
/* 隐藏输入框透明覆盖在格子上:点击/自动聚焦都落在真实输入框上,移动端不必先点一下才能打字 */
.code-input-hidden{position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;z-index:1;
border:none;background:transparent;outline:none;margin:0;padding:0;cursor:text;font-size:16px;caret-color:transparent}
button#go{width:100%;height:46px;border:none;border-radius:10px;background:var(--ink);color:var(--bg);
font-family:inherit;font-size:14px;font-weight:600;cursor:pointer;margin-top:6px;transition:opacity .12s}
button#go:hover{opacity:.88} button#go:disabled{opacity:.5;cursor:default}
.msg{font-size:12px;min-height:18px;color:#e5484d}
.hint{margin-top:16px;padding-top:14px;border-top:1px solid var(--line);color:var(--ink-3);font-size:12px;line-height:1.65}

/* ===== 开场动画 ===== */
#introStageViewport{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;z-index:99999;background:#121212;overflow:hidden;user-select:none;-webkit-user-select:none;display:none}
#introStageViewport.on{display:block}
.pixel-swap{position:relative;width:100%;height:100%;overflow:hidden;isolation:isolate}
.pixel-layer{position:absolute;inset:0;width:100%;height:100%}
.pixel-layer[data-visible="false"]{visibility:hidden}
.pixel-grid{position:absolute;inset:0;z-index:30;pointer-events:none}
.pixel{position:absolute;overflow:hidden;contain:paint}
.pixel-content{position:absolute;will-change:transform}

.stage-start{display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:20px;position:relative;overflow:hidden;background:#121212;color:#f4f4f4}
.focus{position:relative;display:inline-flex;align-items:center;justify-content:center;flex-wrap:nowrap;outline:none;user-select:none;padding:30px 36px;max-width:96vw;z-index:15overflow:visible;position:relative;}
.word{position:relative;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:clamp(20px,4.2vw,38px);font-weight:700;letter-spacing:-.3px;color:#f4f4f4;display:inline-block;white-space:nowrap;margin:0}
.cursor{display:inline-block;font-weight:300;margin-left:2px;color:#f4f4f4;opacity:1;transform:translateY(-2px)}
.word.shiny{background-image:linear-gradient(120deg,#f4f4f4 0%,#f4f4f4 30%,#ffffff 50%,#f4f4f4 70%,#f4f4f4 100%);background-size:200% auto;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:shine 1s ease forwards}
@keyframes shine{from{background-position:150% center}to{background-position:0% center}}
.pop{display:inline-flex;align-items:center;width:0;opacity:0;pointer-events:none;will-change:width,opacity}
.pop.on{width:auto;opacity:1;transition:width .4s cubic-bezier(.22,1,.36,1),opacity .3s ease}
.pop .pword{margin-left:.45em;display:inline-block;will-change:transform,opacity}
.corner{position:absolute;width:18px;height:18px;border:4.5px solid #f5b14c;filter:drop-shadow(0 0 8px rgba(245,177,76,.45));border-radius:3px;pointer-events:none;z-index:18;opacity:0}
.corner.on{opacity:1}
.corner.tl{top:-10px;left:-10px;border-right:none;border-bottom:none}
.corner.tr{top:-10px;right:-10px;border-left:none;border-bottom:none}
.corner.bl{bottom:-10px;left:-10px;border-right:none;border-top:none}
.corner.br{bottom:-10px;right:-10px;border-left:none;border-top:none}

.stage-mid{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;height:100%;padding:32px 24px;position:relative;overflow:hidden;text-align:center;gap:14px;background:#f4f4f5;color:#1a1a1a}
.white-copy{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:clamp(24px,5vw,44px);font-weight:700;letter-spacing:-.4px;line-height:1.25;max-width:90vw;color:#1a1a1a}
.intro-ready{margin-top:2px;font-family:ui-monospace,Consolas,monospace;font-size:13px;color:#8a8a8a;opacity:0;transition:opacity .4s ease}
.intro-ready.show{opacity:1}

.skip-btn{position:absolute;top:max(16px,env(safe-area-inset-top));right:max(16px,env(safe-area-inset-right));z-index:100;
display:inline-flex;align-items:center;justify-content:center;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:500;
font-family:ui-monospace,Consolas,monospace;letter-spacing:.8px;cursor:pointer;background:transparent;border:1px solid rgba(244,244,244,.35);color:#f4f4f4;opacity:.45;transition:opacity .2s,transform .15s}
.skip-btn:hover{opacity:.9;transform:scale(1.02)} .skip-btn:active{transform:scale(.96)}
</style></head><body>
<div class="card" id="card">
  <div id="form">
    <h1>两步验证</h1>
    <p class="sub">输入验证器 App 上显示的 6 位动态验证码</p>
    <div class="code-row" id="otpGroup">
      <input class="code-input-hidden" id="otpCode" type="text" maxlength="6" inputmode="numeric" autocomplete="one-time-code" aria-label="6 位动态验证码">
    </div>
    <div class="msg" id="msg"></div>
    <button id="go">验证并进入</button>
    <div class="hint">验证通过后,本设备 30 天内免重复验证;可在面板里随时踢下线。</div>
    <button id="recToggle" type="button" style="margin-top:10px;border:0;background:transparent;color:#8ab4ff;font:inherit;font-size:12px;text-decoration:underline;cursor:pointer">使用恢复码</button>
    <div id="recBox" style="display:none">
      <input id="recoveryCode" type="text" maxlength="9" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" aria-label="8 位一次性恢复码" style="width:100%;height:52px;border:1px solid var(--line-2);border-radius:12px;background:var(--bg-3);color:var(--ink);font-family:var(--mono);font-size:20px;letter-spacing:2px;text-align:center;outline:none">
      <button id="recGo" type="button" style="width:100%;height:46px;margin-top:10px;border:none;border-radius:10px;background:var(--ink);color:var(--bg);font-family:inherit;font-size:14px;font-weight:600;cursor:pointer">使用恢复码并进入</button>
      <div class="hint">每个恢复码只能使用一次；用后作废并显示剩余数量。关闭或重置 2FA 后旧码全部失效。</div>
      <button id="useTotp" type="button" style="margin-top:10px;border:0;background:transparent;color:#8ab4ff;font:inherit;font-size:12px;text-decoration:underline;cursor:pointer">改用 6 位动态码</button>
    </div>
    <div class="hint" id="iosHint" style="display:none;color:#e2b96a"></div>
  </div>
</div>

<div id="introStageViewport">
  <div class="stage-mid">
    <div class="white-copy">Welcome DeepSeek</div>
    <div class="intro-ready" id="readyLine">正在启动…</div>
  </div>
</div>

<script>
/* ---------- 远程访问路径前缀 ---------- */
/* 本页可能被服务在 /p/<端口>/、/dsh-remote/p/<uid>/(uid 稳定配对)或本机根路径下。
   之前这里写死 /p/17901/,多用户端口每次重启随机分配后,验证成功会被送进死端口 502。
   纯 [0-9] 字符类不用 \d:模板虽然:r-string,但保持与 kb 约定一致。 */
var __BC_P=(function(){
  var p=location.pathname||'/',m;
  m=p.match(/^\/p\/(1[6-9][0-9][0-9][0-9])(?=\/|$)/);if(m)return '/p/'+m[1];
  m=p.match(/^\/dsh-remote\/p\/([a-z0-9]{8,32})(?=\/|$)/);if(m)return '/dsh-remote/p/'+m[1];
  return '';
})();
</script>
<script>
/* ---------- 2FA 验证码输入(单输入框 + 六格展示,与官网登录页同款) ---------- */
(function(){
  const group=document.getElementById('otpGroup'),input=document.getElementById('otpCode'),
        msg=document.getElementById('msg'),go=document.getElementById('go');
  const boxes=[];
  for(let i=0;i<6;i++){
    const b=document.createElement('div');b.className='code-box';b.setAttribute('data-index',i);
    group.appendChild(b);boxes.push(b);
  }
  // 输入框放到格子上层:点击、粘贴、自动聚焦都落在真实输入框上
  group.appendChild(input);
  group.addEventListener('click',()=>input.focus());
  let busy=false;
  function render(){
    const code=input.value.replace(/\D/g,'').slice(0,6);
    input.value=code;
    const focused=document.activeElement===input;
    boxes.forEach((b,i)=>{
      const ch=code[i]||'';
      b.textContent=ch;
      b.classList.toggle('filled',!!ch);
      b.classList.toggle('active',focused&&i===code.length);
      if(code.length)b.classList.remove('error');
    });
    return code;
  }
  function fail(text){
    busy=false;
    msg.textContent=text;
    input.value='';
    boxes.forEach(b=>{b.textContent='';b.classList.remove('filled','error')});
    go.disabled=false;go.textContent='验证并进入';
    render();
  }
  var lockTimer=null;
  function startLock(sec){
    /* 冻结倒计时(F4,防呆排查 2026-12-18):禁用输入与按钮,到点自动解锁。
       修「冻结黑洞」:此前无剩余次数提示、无倒计时、输入框还能白点。 */
    try{input.disabled=true}catch(e){}
    var left=Math.max(1,sec|0);
    if(lockTimer)clearInterval(lockTimer);
    function tick(){
      msg.textContent='已冻结，请等待 '+left+' 秒后重试；若手机时间不准请先校时';
      if(left<=0){clearInterval(lockTimer);lockTimer=null;
        try{input.disabled=false}catch(e){}
        msg.textContent='';render();return}
      left--;
    }
    tick();lockTimer=setInterval(tick,1000);
  }
  function submit(raw){
    if(busy)return;
    const v=(raw||'').replace(/\D/g,'').slice(0,6);
    if(v.length!==6){msg.textContent='请输入完整的 6 位验证码';input.focus();return}
    busy=true;msg.textContent='';go.disabled=true;go.textContent='正在校验…';
    verify(v);
  }
  input.addEventListener('input',()=>{
    const code=render();
    if(code.length===6&&!busy)submit(code);
  });
  input.addEventListener('focus',render);
  input.addEventListener('blur',render);
  input.addEventListener('keydown',e=>{if(e.key==='Enter')submit(input.value)});
  go.addEventListener('click',()=>submit(input.value));
  const recToggle=document.getElementById('recToggle'),recBox=document.getElementById('recBox'),
        recInput=document.getElementById('recoveryCode'),recGo=document.getElementById('recGo'),
        useTotp=document.getElementById('useTotp'),subEl=document.querySelector('.sub');
  let subOriginal=subEl?subEl.textContent:'';
  function recoveryMode(on){
    recBox.style.display=on?'block':'none';
    recToggle.style.display=on?'none':'';
    group.style.display=on?'none':'';
    go.style.display=on?'none':'';
    if(subEl)subEl.textContent=on?'输入一个未使用的 8 位恢复码（XXXX-XXXX）':subOriginal;
    msg.textContent='';
    if(on){try{recInput.focus()}catch(e){}}
  }
  recToggle.addEventListener('click',()=>recoveryMode(true));
  useTotp.addEventListener('click',()=>recoveryMode(false));
  function recoveryNotice(n){
    try{
      var d=document.createElement('div');
      d.textContent='验证成功，剩余恢复码 '+n+' 个';
      d.style.cssText='position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483647;padding:10px 18px;border-radius:999px;background:#111;color:#fff;font-size:13px;border:1px solid #333';
      document.body.appendChild(d);
      setTimeout(function(){if(d.parentNode)d.parentNode.removeChild(d)},6000);
    }catch(e){}
  }
  function recoveryFail(text){
    busy=false;
    recGo.disabled=false;recGo.textContent='使用恢复码并进入';
    msg.textContent=text;
    try{recInput.focus()}catch(e){}
  }
  function submitRecovery(){
    if(busy)return;
    const raw=(recInput.value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
    if(raw.length!==8){msg.textContent='请输入完整的 8 位恢复码（XXXX-XXXX）';recInput.focus();return}
    busy=true;msg.textContent='';recGo.disabled=true;recGo.textContent='正在校验…';
    fetch(__BC_P+'/browserctl-gate/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:raw,kind:'recovery'})})
      .then(r=>r.json())
      .then(j=>{
        if(j.ok){
          if(typeof j.recovery_remaining==='number')recoveryNotice(j.recovery_remaining);
          onOk();return;
        }
        var text=j.error||'恢复码验证失败';
        if((j.fail_left|0)>0)text+='（还可尝试 '+(j.fail_left|0)+' 次）';
        recInput.value='';
        recoveryFail(text);
      })
      .catch(()=>recoveryFail('网络错误，请重试'));
  }
  recGo.addEventListener('click',submitRecovery);
  recInput.addEventListener('keydown',e=>{if(e.key==='Enter')submitRecovery()});
  recInput.addEventListener('input',function(){
    var pos=this.selectionStart;
    this.value=this.value.toUpperCase();
    try{this.setSelectionRange(pos,pos)}catch(e){}
  });
  render();
  window.__verifyHook=null;
  function verify(code){
    // 开发演示:?demo 直接成功(不走真实闸机)
    if(location.search.indexOf('demo')>=0){setTimeout(()=>onOk(),400);return}
    fetch(__BC_P+'/browserctl-gate/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code})})
      .then(r=>r.json())
      .then(j=>{
        if(j.ok){onOk();return}
        if((j.locked_left|0)>0){fail(j.error||'已冻结');startLock(j.locked_left|0);return}
        var t=j.error||'验证失败';
        var fl=j.fail_left|0;
        if(fl>0)t+='（还可尝试 '+fl+' 次）';
        if(fl>0&&fl<=2)t+='；若手机时间不准请先校时';
        fail(t)})
      .catch(()=>fail('网络错误,请重试'));
  }
  function onOk(){
    // 隐藏表单
    document.getElementById('form').style.display='none';
    // 后台预加载 DeepSeek(隐藏 iframe,预热 DSH web boot 的 JS 缓存)
    const frame=document.createElement('iframe');
    frame.setAttribute('aria-hidden','true');
    frame.style.cssText='position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    frame.src=__BC_P+'/';
    document.body.appendChild(frame);
    window.__preloadFrame=frame;
    // 开场动画
    window.runIntro();
  }
})();

/* ---------- 进入动画：只保留 Welcome DeepSeek ---------- */
(function(){
  var $=function(id){return document.getElementById(id)},started=false;
  window.runIntro=function(){
    if(started)return;started=true;
    var v=$('introStageViewport');
    v.style.transition='opacity .45s ease';
    v.style.opacity='0';
    v.classList.add('on');
    requestAnimationFrame(function(){requestAnimationFrame(function(){v.style.opacity='1'})});
    var rl=$('readyLine');
    rl.textContent='正在启动…';
    rl.classList.add('show');
    var t0=Date.now();
    (function poll(){
      var f=window.__preloadFrame,dc=null,ready=false;
      try{dc=f&&f.contentDocument}catch(e){dc=null}
      try{
        ready=!!(dc&&dc.body&&((dc.body.innerText||'').trim()||dc.querySelector('#root>*')));
      }catch(e){ready=false}
      if(ready||Date.now()-t0>=20000){
        rl.textContent=ready?'正在进入…':'正在进入 DeepSeek…';
        setTimeout(function(){location.href=__BC_P+'/'},ready?420:700);
        return;
      }
      setTimeout(poll,300);
    })();
  };
})();

/* ---------- iOS 主屏容器提示:主屏 App 与 Safari 的 Cookie 存储相互独立 ---------- */
(function(){
  var isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent);
  if(!isIOS)return;
  var h=document.getElementById('iosHint');
  if(!h)return;
  h.style.display='block';
  h.textContent=(navigator.standalone===true)
    ? '检测到从主屏幕图标打开:此窗口的 Cookie 与 Safari 相互独立。请在此完成一次验证,之后 30 天内点主屏图标都免验证。'
    : '正在用 Safari 打开:主屏幕 App 与 Safari 的验证相互独立。请先验证进入面板,在面板页上「添加到主屏幕」,再从主屏图标打开并重新验证一次,之后 30 天免验。';
})();

</script>
</body></html>"""


def gate_page_html():
    """GATE_HTML + 顶部公告条(2026-12-21 弹窗公告批次三)。

    网关页(2FA)/配对页/webpair 页共用这个壳:心跳搭车的 popup_notice 落在 state
    (serve._gate_popup_tick 维护),这里注入一条公告条;无公告时原样返回(零变化)。
    设计⑦A/4.4:该页面向旧链接/未配对访客,一律按「普通档提示条」实现、不做阻断——
    三种档位都有关闭钮(本页没有 ack 入口,若 ack/block 不给关会永远关不掉)。
    任何异常都回落纯 GATE_HTML——公告绝不能挡住配对/验证(fail-open 红线)。"""
    try:
        pn = read_state().get("popup_notice")
        if not isinstance(pn, dict) or not str(pn.get("id") or ""):
            return GATE_HTML
        from html import escape as _e
        title = _e(str(pn.get("title") or "公告"))
        body = _e(str(pn.get("body") or ""))
        link = str(pn.get("link") or "")
        link_html = ""
        if re.match(r"^https?://", link, re.I):
            link_html = ("<a href='" + _e(link, quote=True)
                         + "' target='_blank' rel='noopener' style='display:inline-block;"
                           "margin-top:8px;padding:7px 14px;border-radius:9px;background:#f2f2f2;"
                           "color:#111;text-decoration:none;font-size:12px;font-weight:600'>查看链接</a>")
        # 三种档位都给关闭钮（设计 4.4「普通档形态,可关,本地记忆」;该页无 ack 入口）
        close_btn = ("<button id='bcNoticeClose' type='button' aria-label='关闭公告' "
                     "style='flex:0 0 auto;width:28px;height:28px;border:0;border-radius:8px;"
                     "background:transparent;color:#666;font-size:16px;cursor:pointer'"
                     ">&times;</button>")
        notice_id = _e(str(pn.get("id") or ""), quote=True)
        bar = ("<div id='bcNoticeBar' data-bc-notice='" + notice_id + "' style='position:fixed;top:0;left:0;right:0;z-index:99;"
               "background:#161616;border-bottom:1px solid #303030;padding:10px 14px;"
               "display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.6;"
               "font-family:var(--font)'>"
               "<span style='flex:0 0 auto;padding:2px 8px;border-radius:999px;border:1px solid #303030;"
               "color:#666;font-size:11px;letter-spacing:.5px'>公告</span>"
               "<div style='flex:1;min-width:0;color:#f2f2f2'><b>" + title + "</b>"
               + (("<div style='color:#b8b8c0;white-space:pre-wrap;word-break:break-word'>" + body + "</div>") if body else "")
               + link_html + "</div>" + close_btn + "</div>"
               # 条形高度按实测回填 body 顶部留白(公告多行时 54px 会盖住内容);
               # 普通档关闭后按消息 id 记 localStorage,同一公告不再反复出现("可关,本地记忆")。
               "<script>(function(){var b=document.getElementById('bcNoticeBar');if(!b)return;"
               "var id=b.getAttribute('data-bc-notice')||'';"
               "if(id){try{if(localStorage.getItem('bc_notice_closed')===id){b.remove();return}}catch(e){}}"
               "function fit(){document.body.style.paddingTop=(b.offsetHeight+8)+'px'}"
               "function close(){if(id){try{localStorage.setItem('bc_notice_closed',id)}catch(e){}}"
               "document.body.style.paddingTop='';b.remove()}"
               "var c=document.getElementById('bcNoticeClose');if(c)c.addEventListener('click',close);"
               "fit();window.addEventListener('resize',fit);})();</script>")
        return GATE_HTML.replace("<body>", "<body>" + bar, 1)
    except Exception:
        return GATE_HTML
# ---- 闸机 HTTP Handler ----

# ---- WS 压缩桥(permessage-deflate,2026-11-09) ----
# 背景:DSH 的 mux WS 不支持 permessage-deflate(握手探针实测 101 响应无
# sec-websocket-extensions),全量同步/会话切换历史/状态推送全部裸帧过隧道,
# 实测一次首同步 5.6-8.2MB(见 docs/notes/链路测速-20261109.md),按聚合
# 480KB/s 要 12-18s 独占链路 —— 这就是手机端「切换会话/重连后转圈」的主因。
# 方案:闸机对客户端宣称协商成功(在透传 DSH 的 101 时注入
# Sec-WebSocket-Extensions),对 DSH 保持裸帧(闸机=WS 客户端角色,帧必须掩码);
# 泵逐帧处理:DSH→客户端方向对 ≥ 阈值的 text/binary 完整帧用连接级压缩器压缩
# (2026-11-21 改 context takeover:跨帧共享字典,聊天记录/状态同步这类重复 JSON
# 的压缩比显著提升;不可压帧也发压缩块——共享器状态已推进,丢输出改发原文会与
# 客户端解压器失步);客户端→DSH 方向解压客户端的压缩帧再重新掩码
# 发给 DSH。控制帧(0x8/0x9/0xA)与分片帧原样透传 —— 不压缩任何消息在
# permessage-deflate 里永远合法,所以最坏情况只是「白转发」,不会破坏协议。
# 注意:_ws_pong_for_dsh 的代答 PONG 不受影响(RFC 7692 控制帧永不压缩)。
WS_PMD_MIN_BYTES = 256          # 小于该值的帧压缩无收益,直接透传
WS_PMD_INFLATE_CAP = 16 * 1024 * 1024  # 单条解压上限(内存护栏)
_WS_EXT_PMD = "permessage-deflate; client_no_context_takeover"
_WS_DEFLATE_TAIL = b"\x00\x00\xff\xff"  # permessage-deflate 会剥掉的块尾


def _ws_build_frame(opcode, payload, rsv1=False, mask_key=None, fin=True):
    """组装一个 WS 帧;mask_key 给定则按客户端角色加掩码,否则按服务端角色裸发。
    注意 MASK 位在字节 1 的最高位(与字节 0 的 FIN 位无关)。"""
    b0 = (0x80 if fin else 0) | (0x40 if rsv1 else 0) | (opcode & 0x0F)
    n = len(payload)
    if n <= 125:
        b1, ext = n, b""
    elif n <= 0xFFFF:
        b1, ext = 126, n.to_bytes(2, "big")
    else:
        b1, ext = 127, n.to_bytes(8, "big")
    if mask_key is None:
        return bytes([b0, b1]) + ext + payload
    return bytes([b0, b1 | 0x80]) + ext + mask_key + bytes(
        payload[i] ^ mask_key[i % 4] for i in range(n))


def _ws_compress_body(payload):
    """permessage-deflate 压缩一帧正文(server_no_context_takeover:逐帧复位,
    wbits=-15 = 原始 deflate 流);末尾块尾按 RFC 7692 剥掉。压缩不赚就返回 None。"""
    try:
        co = zlib.compressobj(6, zlib.DEFLATED, -15)
        # 必须用 Z_SYNC_FLUSH:块尾 00 00 FF FF 只由 sync flush 产生,剥掉后接收方
        # 补回即可解压;Z_FINISH 不生成该块尾,不符合 RFC 7692 帧格式
        data = co.compress(payload) + co.flush(zlib.Z_SYNC_FLUSH)
    except Exception:
        return None
    if not data.endswith(_WS_DEFLATE_TAIL):
        return None
    data = data[:-4]
    if len(data) >= len(payload):
        return None
    return data


def _ws_compress_body_co(co, payload):
    """context takeover 版:用连接级压缩器压一帧(跨帧共享字典,重复结构收益大)。
    Z_SYNC_FLUSH + 剥块尾同上。⚠️ 共享压缩器下没有「压了不赚就原样透传」——
    co.compress 已推进压缩器状态,丢弃输出改发原文会让客户端解压器(只对 RSV1 帧
    推进)与闸机失步,后续帧全成乱码。故恒发压缩块:不可压帧多付 ~5B stored 块开销。
    zlib 异常返回 None,调用方必须断链(fail-closed,上下文同步已不可保证)。"""
    try:
        data = co.compress(payload) + co.flush(zlib.Z_SYNC_FLUSH)
    except Exception:
        return None
    if not data.endswith(_WS_DEFLATE_TAIL):
        return None
    return data[:-4]


def _ws_frame_head(buf):
    """解析缓冲区首帧头。返回 (fin, rsv1, opcode, mask_key, hlen, plen) 或
    None(数据不足)。mask_key 为 b'' 表示未掩码(服务端帧)。"""
    if len(buf) < 2:
        return None
    b0, b1 = buf[0], buf[1]
    fin = bool(b0 & 0x80)
    rsv1 = bool(b0 & 0x40)
    opcode = b0 & 0x0F
    masked = bool(b1 & 0x80)
    ln = b1 & 0x7F
    off = 2
    if ln == 126:
        if len(buf) < 4:
            return None
        ln = int.from_bytes(buf[2:4], "big")
        off = 4
    elif ln == 127:
        if len(buf) < 10:
            return None
        ln = int.from_bytes(buf[2:10], "big")
        off = 10
    mask_key = b""
    if masked:
        if len(buf) < off + 4:
            return None
        mask_key = bytes(buf[off:off + 4])
        off += 4
    if len(buf) < off + ln:
        return None
    return (fin, rsv1, opcode, mask_key, off, ln)


def _ws_unmask(payload, mask_key):
    if not mask_key:
        return bytes(payload)
    return bytes(payload[i] ^ mask_key[i % 4] for i in range(len(payload)))


# ---- 远程链路字节统计(2026-11-16,用户要求状态面板只显示「通过远程实际消耗」) ----
# 所有远程流量(DSH 面板反代/WS 画面流/闸机自有端点)都经闸机进/出,所以直接在
# 客户端 socket 上计数:recv=收到(=手机上行 ↑),sendall=发出(=手机下行 ↓)。
# 本地插件/win_push 的轮询也走 3080,量级每分钟只有几 KB,并入后不影响量级。
_LINK_BYTES_LOCK = threading.Lock()
_LINK_RX = 0  # 闸机收到(手机→电脑,App 视角的上行)
_LINK_TX = 0  # 闸机发出(电脑→手机,App 视角的下行)


def _link_add_rx(n):
    global _LINK_RX
    if n > 0:
        with _LINK_BYTES_LOCK:
            _LINK_RX += n


def _link_add_tx(n):
    global _LINK_TX
    if n > 0:
        with _LINK_BYTES_LOCK:
            _LINK_TX += n


class _CountingSock(object):
    """包住客户端 socket 的薄壳:只加字节计数,其余属性全部透传给真 socket。
    WS 泵直接用 self.connection(recv/sendall)→ 走这里;
    HTTP 的 rfile/wfile 由 setup() 里 connection.makefile 创建 → 也走这里,
    所以一条连接的字节只入账一次(WS 握手走 rfile,泵在握手后才开始)。"""

    __slots__ = ("_sock",)

    def __init__(self, sock):
        self._sock = sock

    def recv(self, *a):
        d = self._sock.recv(*a)
        _link_add_rx(len(d))
        return d

    def recv_into(self, buf, nbytes=0):
        n = self._sock.recv_into(buf, nbytes)
        _link_add_rx(n)
        return n

    def sendall(self, b):
        self._sock.sendall(b)
        _link_add_tx(len(b))

    def send(self, b):
        n = self._sock.send(b)
        _link_add_tx(n)
        return n

    def makefile(self, *a, **kw):
        # socketserver 用 connection.makefile 建 rfile/wfile:包一层计数壳,
        # 否则缓冲流直接绑真 socket,HTTP 请求字节就不入账了。
        f = self._sock.makefile(*a, **kw)
        mode = (a[0] if a else kw.get("mode", "")) or ""
        if "r" in mode:
            return _CountingFile(f, True)
        if "w" in mode:
            return _CountingFile(f, False)
        return f

    def __getattr__(self, name):
        return getattr(self._sock, name)


class _CountingFile(object):
    """rfile/wfile 计数壳(经 makefile 交给 socketserver 的缓冲流)。"""

    __slots__ = ("_f", "_rx")

    def __init__(self, f, rx):
        self._f = f
        self._rx = rx  # True=入账 rx(读),False=入账 tx(写)

    def read(self, *a):
        d = self._f.read(*a)
        if self._rx:
            _link_add_rx(len(d))
        return d

    def readline(self, *a):
        d = self._f.readline(*a)
        if self._rx:
            _link_add_rx(len(d))
        return d

    def readinto(self, b):
        n = self._f.readinto(b)
        if self._rx:
            _link_add_rx(max(0, n))
        return n

    def write(self, b):
        n = self._f.write(b)
        if not self._rx:
            _link_add_tx(len(b) if n is None else max(0, n))
        return n

    def __getattr__(self, name):
        return getattr(self._f, name)


class GateHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    # keep-alive 空闲回收:浏览器/nginx 断开前不再占用线程死等(线程随连接存活)。
    # nginx 默认 60s keepalive_timeout,75s 比它长,正常回收都由客户端先发起。
    timeout = 75

    def log_message(self, fmt, *args):  # 静默,写文件由外层负责
        pass

    def setup(self):
        # 远程链路字节统计(见 _CountingSock 注释):包在 self.request 上。
        # ⚠️ 不能包 self.connection——父类 StreamRequestHandler.setup() 第一行
        # 就是 self.connection = self.request,会把包好的壳用裸 socket 冲掉,
        # rfile/wfile 全从裸 socket 建 → 计数恒 0(2026-11-18 用户截图实锤)。
        # 包 request 则父类随后自动把 connection 指向包好的对象,HTTP(rfile/wfile)
        # 与 WS 泵(self.connection)两条路都入账。
        try:
            self.request = _CountingSock(self.request)
        except Exception:
            pass
        super().setup()

    # ---- 工具 ----

    def _client_ip(self):
        """读取真实客户端 IP(H-01 修复:不再信任 X-Forwarded-For 首段)。

        信任边界:
        - 只有 TCP 对端是本机(loopback,即 nginx/frpc 在本机转发)时才读转发头;
          对端不是 loopback 时一律用对端 IP,防止有人直连 17901/3080 伪造头。
        - X-Real-IP 由 nginx 用 $remote_addr 覆盖写入,客户端无法伪造 → 优先取它。
        - X-Forwarded-For 取"最后一跳"(nginx 的 $proxy_add_x_forwarded_for 把真实
          $remote_addr 追加在末尾);前面的值都是客户端/中间层可伪造的,一律丢弃。
        - 一致性校验(2026-11-08 审计):X-Real-IP 与 XFF 最后一跳同时存在时两者
          必须相等(nginx 正常配置下都是真实 $remote_addr);不一致说明链路上有
          中间层改写或直连伪造,视为不可信,回退 socket 对端地址。配合防火墙把
          16000-16999 收口成 loopback-only 后,回环+转发头的来源只剩边缘 nginx。
        """
        peer = self.client_address[0] if self.client_address else ""
        if peer not in ("127.0.0.1", "::1", "::ffff:127.0.0.1"):
            return peer or "local"
        real = self.headers.get("X-Real-IP", "").strip()
        fwd = self.headers.get("X-Forwarded-For", "").strip()
        fwd_last = ""
        if fwd:
            ips = [x.strip() for x in fwd.split(",") if x.strip()]
            if ips:
                fwd_last = ips[-1]  # nginx 追加的最后一跳才是真实客户端
        if real:
            real = real.split(",")[0].strip()
            # R-13：孤立 X-Real-IP 不再可信。只有与 XFF 最后一跳同时存在
            # 且一致，才证明它来自边缘 nginx；否则按 socket 对端处理。
            if fwd_last and fwd_last == real:
                return real or peer
            # 头之间自相矛盾:不可信,退回 socket 对端(回环),交给单 IP 限速/
            # 黑名单按 127.0.0.1 处理,并叠加全局防爆破熔断兜底
            return peer or "local"
        if fwd_last:
            return fwd_last
        return peer or "local"

    def _stage_ws_cookie(self, dev):
        """给本次响应挂一张 bc-ws 短时票据(仅当已识别 dev)。"""
        if not dev:
            return
        if self._root_cache_separated():
            return  # 可缓存根页不带 Cookie；App 经 no-store /ws-ticket 独立换票
        try:
            val = _ws_ticket_mint(dev)
            if not val:
                return
            self._pending_set_cookies = getattr(self, "_pending_set_cookies", [])
            self._pending_set_cookies.append(
                "%s=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Lax%s"
                % (_WS_COOKIE, val, _WS_TICKET_TTL, self._cookie_secure()))
        except Exception:
            pass

    def _gate_update_deny(self):
        """低于服务端最低支持线时锁住远控；本机管理员仍可管理/重启闸机。"""
        if not _gate_update_required() or self._is_admin_call():
            return False
        from html import escape as _esc
        msg = str(_gate_update.get("force_update_message") or
                  "当前电脑闸机版本过低，请更新到最新版后重新打开远程面板。")
        latest = str(_gate_update.get("latest_version_name") or "最新版")
        url = str(_gate_update.get("download_url") or "")
        # 只允许 http(s) 下载链接，禁止配置里的 javascript: 进入强更页。
        if not re.match(r"^https?://", url, re.I):
            url = "https://" + public_host() + "/dsh-remote/"
        body = ("<!doctype html><html lang=zh-CN><head><meta charset=utf-8>"
                "<meta name=viewport content='width=device-width,initial-scale=1'>"
                "<title>闸机需要更新</title><style>body{margin:0;background:#101013;color:#ececef;"
                "font:16px/1.7 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}"
                "main{max-width:520px;margin:24px;padding:32px;border:1px solid #333;border-radius:16px;"
                "background:#1d1d22}h1{font-size:24px;margin:0 0 16px}p{color:#b8b8c0}"
                "a{display:inline-block;margin-top:16px;padding:12px 20px;border-radius:10px;"
                "background:#fff;color:#111;text-decoration:none;font-weight:600}</style></head>"
                "<body><main><h1>闸机需要更新</h1><p>" + _esc(msg) + "</p><p>当前版本 "
                + GATE_VERSION_NAME + " · 请更新到 " + _esc(latest) + "</p>"
                "<a href='" + _esc(url, quote=True) + "'>下载最新版</a>"
                "<p>更新电脑上的闸机后，重新打开本页面即可。</p></main></body></html>")
        self._send(403, body, "text/html; charset=utf-8")
        return True

    def _stage_gate_cookie_renewal(self, dev):
        """A1(2026-11-25)滑动续期:已验证请求的 bc-gate 剩余寿命不足时,
        顺手在同响应里换发新 cookie(同 dev 重签,ip/ua 取当前请求)。
        覆盖点=_gate_ok(面板全部路径 + 需会话的 gate 端点)与 heartbeat;
        App 端 PushService 负责把 Set-Cookie 持久化,30 天不开面板的设备
        不再掉进「过期→401→heal 失败→反复重载」死路(kb/06 #41 放大器)。"""
        if not dev:
            return
        if self._root_cache_separated():
            return  # 滑动续期由 App push-poll / ws-ticket 承担，别写进缓存条目
        try:
            st = gate_state()
            secret = st.get("link_secret")
            if not secret:
                return
            raw = self._gate_cookie_raw()
            # R-61：临时会话不得借任何一次成功请求滑动续期为 30 天。
            # 其 1 小时寿命已签进 payload；到期后必须重新扫码。
            if gate_cookie_is_temporary(raw, secret):
                return
            rem = gate_cookie_remaining_sec(raw, secret)
            if rem is None or rem >= GATE_COOKIE_RENEW_AHEAD_SEC:
                return
            cookie = gate_mint_cookie(secret, dev, self._client_ip(),
                                      (self.headers.get("User-Agent") or "")[:120])
            self._pending_set_cookies = getattr(self, "_pending_set_cookies", [])
            self._pending_set_cookies.append(
                "%s=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Lax%s"
                % (GATE_COOKIE, cookie, _gate_max_age(), self._cookie_secure()))
        except Exception:
            pass

    def send_response(self, code, message=None):
        """去掉默认 Server 指纹头(只发状态行 + Date)。"""
        self._resp_status = int(code)  # 逐请求日志记录状态码
        self.log_request(code)
        self.send_response_only(code, message)
        self.send_header("Date", self.date_time_string())

    @staticmethod
    def _semantic_headers(code):
        """把状态码语义表翻成响应头（A4 close 语义单点）。

        客户端据此判断「该不该自动重试」，不必各自硬编码状态码含义。
        头名一律 ASCII，动作文案 URL 编码（可能含中文）。
        任何异常都返回空列表——语义注解绝不允许影响响应本体。
        """
        try:
            sem = gate_semantic(code)
            out = [
                ("X-Gate-Retry", "1" if sem.get("retry") else "0"),
                ("X-Gate-Terminal", "1" if sem.get("terminal") else "0"),
                ("X-Gate-Backoff", str(sem.get("backoff") or "none")),
            ]
            act = sem.get("action") or ""
            if act:
                try:
                    from urllib.parse import quote as _q
                    out.append(("X-Gate-Action", _q(act, safe="")))
                except Exception:  # noqa: BLE001
                    pass
            return out
        except BaseException:  # noqa: BLE001
            return []

    def _send(self, code, body, content_type="text/html; charset=utf-8", headers=None):
        data = body.encode() if isinstance(body, str) else body
        # 2026-12-20:请求带了 body、但本条响应路径没有消费它时,残留字节会被同一
        # keep-alive 上的下一条请求读成"请求行"(实测 501 Unsupported method
        # ('{"type":"client-request",...}POST'))——官网 uid 反代(Node keep-alive)
        # 转发浏览器 chunked POST 时必现。统一在这里补 Connection: close 兜底:
        # 连接结束,内核丢弃残留,下一条请求重新建连。
        try:
            _had_body = bool(int(self.headers.get("Content-Length") or 0)) or \
                ("chunked" in str(self.headers.get("Transfer-Encoding") or "").lower())
            if _had_body and not getattr(self, "_req_body_consumed", False):
                self.close_connection = True
                headers = list(headers or []) + [("Connection", "close")]
        except (TypeError, ValueError):
            pass
        self._responded = True  # 供 _handle 兜底判断"是否已经回过响应"
        self._resp_bytes = len(data)  # 逐请求日志记录字节数
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        # 语义注解（A4）：所有响应都经过 _send，这里是注入「该不该重试」的唯一
        # 正确位置——不改任何调用点、不改 body 形态，旧客户端忽略这些头即可。
        for _k, _v in self._semantic_headers(code):
            self.send_header(_k, _v)
        # PWA 静态资源等需要自定义缓存时,headers 显式传 Cache-Control 覆盖默认 no-store
        if not any((k or "").lower() == "cache-control" for k, _ in (headers or [])):
            self.send_header("Cache-Control", "no-store")
        for k, v in (headers or []):
            self.send_header(k, v)
        for _c in getattr(self, "_pending_set_cookies", []):
            self.send_header("Set-Cookie", _c)
        self.end_headers()
        if (self.command or "").upper() == "HEAD":
            return  # HEAD 只回头不回体,写体会破坏响应语义
        try:
            self.wfile.write(data)
        except (ConnectionError, TimeoutError):
            # 良性断连一族(含 ConnectionAbortedError):此前只列 BrokenPipe/Reset,
            # Windows 上还会抛 Aborted,会掉进 _handle 的 BaseException 分支刷整段堆栈。
            # 2026-12-04 补 TimeoutError:Python 3.10+ 的 socket.timeout 不是
            # ConnectionError 子类,半开连接写超时会穿透到 BaseException 分支,
            # 每请求刷整段堆栈 + 事件环写放大(与 serve.py 线程层口径对齐)。
            pass

    def _send_json(self, code, obj, headers=None):
        # 恢复码验证成功后的一次性提示：首个成功 JSON 捎带剩余数量（随后清掉，不跨请求）。
        rem = getattr(self, "_gate_recovery_remaining", None)
        if rem is not None:
            if code == 200 and isinstance(obj, dict) and obj.get("ok") is True:
                obj = dict(obj)
                obj["recovery_remaining"] = int(rem)
            self._gate_recovery_remaining = None
        # 动态码恢复路径(dev-bind)种回的 bc-gate cookie:首个 JSON 响应捎带下发,
        # 让无 cookie 浏览器在恢复当次就拿到设备身份(见 _gate_bind_recover_code 尾部)。
        rc = getattr(self, "_gate_recover_cookie", None)
        if rc:
            self._gate_recover_cookie = None
            headers = list(headers or []) + [("Set-Cookie", rc)]
        self._send(code, json.dumps(obj, ensure_ascii=False),
                   "application/json; charset=utf-8", headers)

    def _is_app_ua(self):
        """请求是否来自 DSH Remote 手机 App（WebView UA 里带 DshRemote/）。
        App 需要靠 HTTP 状态码判断"未授权"，否则只能看到纯黑页无从处理；
        普通浏览器仍按原策略返回 200 纯黑页，裸 URL 不暴露任何信息。"""
        ua = self.headers.get("User-Agent") or ""
        return "DshRemote/" in ua

    def _pair_devid(self):
        """取「设备标识」用于配对幂等回执。**只认显式头，绝不从 UA 猜。**

        来源：`X-Dsh-Devid`（App 原生 claim 请求带上 PairingStore 的设备号）。

        为什么不再从 UA 兜底（2026-11-24 实测纠正）：
        真实 App 的 UA 段是 `DshRemote/<版本号>`（如 `DshRemote/1.0.87`），
        不是设备号。曾经尝试「取 UA 段、纯版本号就丢弃」，结果：
          - 真实流量永远取不到 devid → 幂等回执对生产完全不生效（功能形同虚设）；
          - 若放宽成「版本号也接受」则更糟：**同版本的两台手机会被当成同一台**，
            异设备可重放彼此的授权 —— 这是安全漏洞，不是易用性取舍。
        因此这里 fail-closed：取不到就返回空串，回执不启用，
        一次性 grant 的原有语义（用一次即失效）完全保留。

        也不用 IP：同出口 IP 会让 A 的失败重试命中 B 的授权。
        """
        try:
            h = (self.headers.get("X-Dsh-Devid") or "").strip()
            return h[:64] if h else ""
        except Exception:  # noqa: BLE001
            return ""

    def _deny_unauthorized(self):
        """未通过验证时的统一拒绝响应。
        「清除 bc-gate cookie」只对确实携带了无效 cookie 的请求执行(旧凭据卡死
        时清掉让它重新配对);裸请求(无任何 cookie——新装机/引导期/宽容期)不发
        删除头,否则 claim 刚种上的新 cookie 会被并发的 401 响应误删,装机死循环
        (kb/09 §9.8:claim→dev-boot→dev-bind 401→删 cookie→永远装不上)。

        2026-12-14 风控告警页(傍晚二次调整):浏览器通道的未授权——无论「完全无
        凭证」还是「带失效 cookie」——一律显示风控警告页(保持原状态码 200,不泄
        链接受保护信息;失效凭证继续带删除头),给拿到别人 uid 链接的人统一威慑面。
        但告警链路(登记→指纹合并→转发发风险邮件+事件环推手机)只对「档案外陌生
        IP」触发:近 14 天设备档案见过的 IP=主人自己(手机浏览器裸开/预取/cookie
        过期重连,用户实测自己点开也弹),页面照给、推送邮件静默(#72 误报修复)。
        App 通道保持 403 纯黑(App 靠状态码出原生态错误页)。"""
        app_ua = self._is_app_ua()
        had_cookie = bool(self._gate_cookie_raw())
        ua = self.headers.get("User-Agent") or ""
        ip = self._client_ip()
        headers = None
        if not app_ua and had_cookie:
            headers = [("Set-Cookie",
                        "%s=deleted; Max-Age=0; Path=/" % GATE_COOKIE)]
        if app_ua:
            self._send(403, DENIED_HTML)
            return
        # 做实 2FA(G10,2026-12-18):claim 后未过动态码的会话是「第二步没做完」,
        # 不是未授权——直接回动态码页(与 claim 响应同款),不走风控恐吓页/引导页,
        # 也不删 cookie(会话本身有效,验完码即用)。App 通道保持上方 403 原生错误页。
        if getattr(self, "_gate_need_verify", False):
            self._gate_need_verify = False
            self._send(200, gate_page_html(), "text/html; charset=utf-8",
                       headers=[("Referrer-Policy", "no-referrer"),
                                ("X-Robots-Tag", "noindex, nofollow")])
            return
        from urllib.parse import urlsplit as _us
        path = _us(self.path).path
        purpose = "%s %s" % (self.headers.get("Sec-Purpose") or "",
                             self.headers.get("Purpose") or "")
        # 预取/内部租约探针:响应会被丢弃或属机器自身,纯黑静默,不进任何告警面
        if ("prefetch" in purpose.lower() or "browserctl-lease-probe" in ua):
            self._send(200, DENIED_HTML, headers=headers)
            return
        # 2026-12-21:客户端「在线探活」不是访问行为。App 首页(旧版 startProbe)
        # 对每台已配对电脑发 HEAD 根路径,不带 UA/凭证;外部监控与租约探针也常发
        # HEAD。这类请求拿不到任何内容,却被下面的告警链路当成「未授权访问」推送,
        # 实测把主人自己的手机 IP 报成陌生人(移动网络换 IP 后必弹)。这里只静默
        # 告警面(事件/推送/指纹转发),拒绝语义与返回页面不变;新版 App 另带
        # X-Dsh-Probe 头与 `DshRemote/<版本> probe` UA,双保险。
        if ((self.command or "GET").upper() == "HEAD"
                or (self.headers.get("X-Dsh-Probe") or "").strip()
                or ("dshremote/" in ua.lower() and "probe" in ua.lower())):
            self._send(200, DENIED_HTML, headers=headers)
            return
        # 告警链路只对档案外陌生 IP(#72 误报修复);警告页本身主人也能看到
        # (用户要求「未授权就该有特别提示」),只是不登记不推送不转发。
        if not device_ip_known_recent(ip):
            _risk_stage_access(ip, ua, path)
            try:
                _append_event("risk", "未授权访问(%s) path=%s ip=%s dev=%s"
                              % ("无凭证" if not had_cookie else "失效凭证",
                                 path[:80], ip, _friendly_device_name(ua)),
                              cat="ban")
            except Exception:
                pass
        warn_headers = [("X-Robots-Tag", "noindex, nofollow")]
        if headers:
            warn_headers = headers + warn_headers
        # F6(防呆排查 2026-12-18):主人自己(档案内已知 IP)看「重新配对」引导页,
        # 陌生人保留威慑页。旧版主人也吃恐吓文案,且页内出路在 webpair 默认关时
        # 走不通;告警链路(#72)不变——主人静默,陌生人才登记转发。
        if device_ip_known_recent(ip):
            self._send(200, RISK_REPAIR_HTML, headers=warn_headers)
            return
        self._send(200, RISK_WARN_HTML, headers=warn_headers)

    def _gate_risk_report(self):
        """风控指纹上报接收端(2026-12-14):风控页 JS 把浏览器自报指纹 POST 回来,
        与 _risk_stage_access 登记的真实 IP/UA/路径合并,后台线程转发服务器
        (_risk_forward_server)由服务端发风险邮件给设备主人。
        无鉴权设计(见 l2sig.py _SIG_EXEMPT):端点只收「访问者自己的环境信息」
        并回 {ok},不吐任何数据;滥用防护 = 闸机按 IP 限频(10 分钟 2 次)+
        服务端按 uid 按天限额。指纹绝不信任:只挑白名单字段并截断。"""
        if (self.command or "GET").upper() != "POST":
            self._send_json(405, {"ok": False, "error": "method not allowed"})
            return
        body = self._read_json_body(16 * 1024)
        if body is None:
            return
        ip = self._client_ip()
        # 自己人豁免(#72):主人 IP 的指纹上报不登记不转发(403/200 警告页都会跑本
        # JS,主人自己的浏览器点开也会 POST;转发只会自己吓自己)。
        if device_ip_known_recent(ip):
            self._send_json(200, {"ok": True, "queued": False})
            return
        fp = body.get("fingerprint") if isinstance(body, dict) else None
        clean = {}
        if isinstance(fp, dict):
            for k in ("ua", "platform", "lang", "langs", "cores", "mem", "touch", "scr",
                      "dpr", "tz", "tzo", "ck", "dnt", "net", "ref", "href", "now",
                      "canvas", "gpu"):
                if k not in fp:
                    continue
                v = fp[k]
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    clean[k] = v
                elif isinstance(v, str):
                    clean[k] = v[:160]
        if not _risk_forward_ok(ip):
            self._send_json(200, {"ok": True, "queued": False})
            return
        pend = _risk_take_pending(ip)
        report = {
            "ip": ip,
            "ua": (self.headers.get("User-Agent") or "")[:200],
            "path": (pend.get("path") or "")[:200],
            "ts": float(pend.get("ts") or time.time()),
            "fp": clean,
        }
        self._send_json(200, {"ok": True, "queued": True})
        try:
            threading.Thread(target=_risk_forward_server, args=(report,), daemon=True).start()
        except Exception:
            pass

    def _ipbl_deny(self, cidr):
        """F-01:被封 IP 访问本 uid 链接的统一拒绝响应。
        恒 403(浏览器 HTML 拒绝页 / API JSON,与官网容器层语义一致;App 拒绝页必须
        403,kb/06 第 5 条,不得 200 文案页/302);不发任何 Set-Cookie(不碰既有
        bc-gate 会话链路,解封后原会话立即恢复)。"""
        accept = self.headers.get("Accept") or ""
        if "text/html" in accept:
            body, ctype = _IPBL_DENY_HTML, "text/html; charset=utf-8"
        else:
            body = json.dumps({"ok": False, "error": "你的 IP 已被设备主人封禁"}, ensure_ascii=False)
            ctype = "application/json; charset=utf-8"
        self._send(403, body, ctype)

    def _gate_cookie_values(self):
        """Cookie 头里全部 bc-gate 值(按出现顺序;同名多值是 WebView 竞态残留)。"""
        raw = self.headers.get("Cookie", "")
        vals = []
        for seg in raw.split(";"):
            k, _, v = seg.partition("=")
            if k.strip() == GATE_COOKIE:
                vals.append(v.strip())
        return vals

    def _gate_cookie_raw(self):
        """取 bc-gate 用于鉴权。同名多值时按「新值优先」逐个校验,取第一个通过
        签名+有效期的;全都不通过时返回最后一个,让上层校验给出正确的拒绝。
        背景(2026-11-07 手机端「未授权」根因):App WebView 里旧 cookie 未必被
        新配对覆盖,同一请求会带两个 bc-gate(旧值在前新值在后),旧值若属于
        已踢设备会把新值一起拖死。Chromium 同路径 cookie 按创建时间升序发送,
        最靠后的值最新,故从后往前找。"""
        vals = self._gate_cookie_values()
        if not vals:
            return None
        st = gate_state()
        secret = st.get("link_secret")
        if len(vals) == 1 or not secret:
            return vals[-1]
        # 第一优先:签名有效且会话仍在册(真正能过 gate_check_cookie 的那个)。
        # 旧实现只看签名,最新值属于已踢/已过期会话时会把活着的老值一起拖死
        # (审计 P1:App 重配对后间歇「设备授权已失效」)。
        with _gate_lock:
            live = set(_sessions.keys())
        for v in reversed(vals):
            try:
                dev = gate_cookie_dev_only(v, secret)
                if dev and dev in live:
                    return v
            except Exception:
                continue
        # 兜底:签名有效即可(2FA 关闭/首次恢复时可能还没有会话)
        for v in reversed(vals):
            try:
                if gate_cookie_dev_only(v, secret):
                    return v
            except Exception:
                continue
        return vals[-1]

    def _gate_cookie_dev(self):
        """仅取 Cookie 中的设备 id(不要求会话在册;用于 2FA 关闭时识别已踢设备)。
        踢人语义从严:只看最新的那个值(请求里最后一个),不做旧值回退——
        否则用户踢掉当前会话后,App 里残留的旧 cookie 会让踢下线形同虚设。"""
        st = gate_state()
        secret = st.get("link_secret")
        if not secret:
            return None
        vals = self._gate_cookie_values()
        if not vals:
            return None
        return gate_cookie_dev_only(vals[-1], secret)

    def _gate_active_dev(self):
        """当前请求真正有效的设备:优先「会话仍在册」的 bc-gate 值,而不是盲取
        最后一个。App WebView 重配对后可能同时带旧/新两个同名 cookie;旧值在
        最后会把新设备身份盖掉(审计 P1 多值 cookie 选错)。"""
        raw = self._gate_cookie_raw()
        st = gate_state()
        secret = st.get("link_secret")
        if not raw or not secret:
            return None
        return gate_cookie_dev_only(raw, secret)

    def _has_dsh_cookie(self):
        """请求是否带"已配对"的 DSH 授权 Cookie(仅由配对 claim / 引导 bootstrap 发放)。
        2FA 关闭时用它充当进入凭证:裸 URL 无此 Cookie → 不展示任何内容。"""
        if _DSH_REMOTE:
            return False
        try:
            st = gate_state()
            cn, cv = st.get("cookie_name"), st.get("cookie_value")
            if not cn or not cv:
                return False
            want = "%s=%s" % (cn, cv)
            for seg in self.headers.get("Cookie", "").split(";"):
                if seg.strip() == want:
                    return True
        except Exception:
            pass
        return False

    def _gate_ensure_device(self):
        """2FA 关闭时的免验证放行:首次访问自动登记一个设备会话(供在线列表/踢下线)。
        已被踢过的设备返回 (None, None) 表示拒绝;否则返回 (dev, set_cookie 或 None)。
        设备 dev 稳定复用:退出后重新扫码仍是同一台设备,不重复计数。"""
        st = gate_state()
        secret = st.get("link_secret")
        if not secret:
            return _secrets.token_hex(8), None
        raw = self._gate_cookie_raw()
        dev = gate_cookie_dev_only(raw, secret)
        if dev and dev in _gate_kicked_set():
            return None, None  # 已被踢下线,拒绝放行
        ip = self._client_ip()
        ua = self.headers.get("User-Agent", "")[:200]
        now = time.time()
        name = _friendly_device_name(ua)
        # 来源标记:App(WebView UA 带 DshRemote/) vs 网页(浏览器登录,含官网扫码)。
        # 面板用它区分「App 配对」和「网页登录」,渲染不同的来源徽标。
        kind = "app" if self._is_app_ua() else "web"
        prev_ip = ""
        known = False
        with _gate_lock:
            if dev and dev in _sessions:
                # 有效会话在册,复用(更新 IP/timestamp);旧会话缺 kind 时补上
                prev_ip = _sessions[dev].get("ip", "")
                _sessions[dev]["ts"] = now
                _sessions[dev]["ip"] = ip
                if not _sessions[dev].get("kind"):
                    _sessions[dev]["kind"] = kind
                return dev, None
            # 锁内再查一次已踢名单:请求可能在锁外通过检查后,与「解除配对」并发——
            # 踢出持锁期间已把设备写进已踢名单,这里必须拦下,否则踢完一两秒又跳回来
            if dev and dev in _gate_kicked_set():
                return None, None  # 已被踢下线,拒绝放行
            if dev is None:
                dev = _secrets.token_hex(8)
            # 复用 dev:设备重新扫码后仍是同一台设备(不在册时重新登记)
            # 2026-11-16 修复:ip_location 有 3s 网络超时且内部取 _gate_lock,
            # 绝不能在持 _gate_lock 时调用——新设备/换 IP 瞬间会长时间占锁,
            # pair_create/pair_status 全部排队(实测:面板「正在生成二维码」卡死、
            # App 长时间「正在连接」,py-spy 抓到 45+ 线程堵在 _gate_lock 上)。
            # 锁外补查归属地,和 _dump_sessions 的注释同一原则。
            _loc = ""
            _sessions[dev] = {"ip": ip, "ua": ua,
                              "name": name, "kind": kind,
                              "since": now, "ts": now,
                              "loc": _loc}
        # 浏览器临时配对没有 devid,以闸机 cookie 的 dev 作为稳定设备键。
        dev_key = _device_key({"dev": dev})
        known = bool(_device_known(dev_key))
        if not known:
            with _devices_lock:
                _d = _devices.get(dev_key)
                prev_ip = (_d or {}).get("ip", "")
        # A3(2026-11-25):归属地查询改后台线程——同步执行最长 3s,
        # 会拖住新会话(闸机重启后首开/新设备首开)的第一次响应。
        if not _loc:
            _spawn_loc_backfill(dev, ip)
        with _gate_lock:
            _sess_snapshot = dict(_sessions.get(dev) or {})
        _device_ensure(dev_key, _sess_snapshot)
        _dump_sessions()
        # 2026-11-16 新设备/新 IP 通知:档案里没见过 → 新设备;见过但 IP 变了 → 新 IP。
        # known 且同 IP 的重新登记属正常会话恢复,静默。通知失败绝不影响放行。
        try:
            if not known:
                _notify_session(dev, name, kind, ip, ua, "new_device", "auto")
            elif prev_ip and prev_ip != ip:
                _notify_session(dev, name, kind, ip, ua, "new_ip", "auto")
        except Exception:
            pass
        cookie = gate_mint_cookie(secret, dev, ip, ua)
        header = "%s=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Lax%s" % (
            GATE_COOKIE, cookie, _gate_max_age(), self._cookie_secure())
        return dev, header

    def _read_json_body(self, max_bytes=MAX_JSON_BODY_BYTES):
        """读 JSON 请求体;超限发 413、解析失败发 400,均返回 None(调用方直接 return)。
        H-02:此前四个 POST 端点都无上限地 rfile.read(Content-Length)。"""
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except (TypeError, ValueError):
            n = 0
        if n > max_bytes:
            self.close_connection = True
            self._send_json(413, {"ok": False, "error": "请求体过大"})
            return None
        self._req_body_consumed = True
        try:
            return json.loads(self.rfile.read(max(n, 0)) or b"{}")
        except Exception:
            # R-71：400 也必须关闭连接，防止 Content-Length 撒谎后的残留字节
            # 被 BaseHTTPRequestHandler 当成下一条请求行解析。
            self.close_connection = True
            self._send_json(400, {"ok": False, "error": "请求格式错误"})
            return None

    def _read_chunked_body(self, max_bytes):
        """按 RFC 7230 解码 chunked 请求体;超限/畸形返回 None。

        2026-12-20:BaseHTTPRequestHandler 原生不认 Transfer-Encoding: chunked,
        旧代码只按 Content-Length 读体——官网 uid 反代(Node keep-alive + 去掉
        Content-Length 的流式转发)把浏览器 chunked POST 送进来时,报文残留进
        连接缓冲,同连接的下一条请求行变成 `{json}POST` → 501 → 前端报「点不了」。
        这里按规范解码(含 trailer 丢弃、上限护栏),解码后由调用方重写
        Content-Length 再转发。
        """
        total = 0
        chunks = []
        try:
            while True:
                line = self.rfile.readline(1024)
                if not line:
                    return None
                size_s = line.split(b";", 1)[0].strip()
                size = int(size_s, 16)
                if size < 0:
                    return None
                if size == 0:
                    # 吃掉 trailer(可能多行)直到空行
                    while True:
                        t = self.rfile.readline(1024)
                        if not t or t in (b"\r\n", b"\n"):
                            break
                    break
                total += size
                if total > max_bytes:
                    return None
                chunk = self.rfile.read(size)
                if len(chunk) < size:
                    return None
                chunks.append(chunk)
                self.rfile.read(2)  # 每块末尾的 CRLF
            return b"".join(chunks)
        except (ValueError, OSError):
            return None

    def _gate_verify_device(self):
        """验证 nginx 传递的 X-Device-Id 与 bc-gate cookie 中的 dev 一致。
        这是三端验证的最后一层防线:即使请求绕过了 nginx 直接打到闸机端口,
        X-Device-Id 不存在时也放行(本地开发/直连场景)。"""
        xdev = self.headers.get("X-Device-Id")
        if xdev is None:
            return True  # 无此 header = 非 nginx 代理路径(本地直连),放行
        cookie_dev = self._gate_active_dev()
        if cookie_dev is None or cookie_dev != xdev:
            print("[gate] 设备 ID 不匹配:X-Device-Id=%s cookie_dev=%s" % (xdev, cookie_dev), flush=True)
            return False
        return True

    def _gate_ok(self):
        st = gate_state()
        # 先消费未处理的踢出请求,确保定向踢实时生效(不用等 2 秒巡检;2FA 关闭时同样生效)
        _process_kicks()
        if not st.get("totp_enabled"):
            # 2FA 关闭:免动态码放行,但仍执行"已踢设备"与黑名单拦截。
            # 且必须"已配对"——带 bc-gate cookie 或带配对/引导发放的 DSH 授权 cookie,
            # 裸 URL(无任何凭证)一律不放行,避免 2FA 关闭时把整个面板公开给陌生人。
            ip = self._client_ip()
            dev = self._gate_active_dev()
            if dev and dev in _gate_kicked_set():
                return False
            ban = _blacklist_check(ip, dev)
            if ban:
                _append_event("ban", "黑名单阻止 IP=%s dev=%s reason=%s" % (ip, dev, ban))
                return False
            if not dev and not self._has_dsh_cookie():
                return False
            if dev:
                self._stage_gate_cookie_renewal(dev)
            return True
        global _kick_seq_seen
        seq = st.get("gate_kick_seq", 0)
        if seq != _kick_seq_seen:
            with _gate_lock:
                # 2026-12-02：锁内重读，理由同 sessions._process_kicks——锁外的 seq
                # 可能是 kick-all 落盘前的旧值，会误判成新的一次踢人。
                seq_now = int(read_state().get("gate_kick_seq", 0) or 0)
                if seq_now > 0 and seq_now != _kick_seq_seen:
                    _kick_seq_seen = seq_now
                    _sessions.clear()
        dev = gate_check_cookie(self._gate_cookie_raw(), st["link_secret"])
        if dev is None:
            return False
        # 已踢名单兜底:会话在册才有效(gate_check_cookie),但闸机重启会从
        # sessions.json 恢复会话;被解除配对的设备即使恢复了也直接拒绝,
        # 与 2FA 关闭路径的检查对齐,踢下线才真正"持久"。
        if dev and dev in _gate_kicked_set():
            return False
        # 黑名单检查:IP 或设备在黑名单则拒绝
        ip = self._client_ip()
        ban = _blacklist_check(ip, dev)
        if ban:
            _append_event("ban", "黑名单阻止 IP=%s dev=%s reason=%s" % (ip, dev, ban))
            return False
        # 做实 2FA(G10,防呆排查 2026-12-18):claim/webpair 铸的会话必须过 /verify
        # 才放行面板。此前 kb/31 §31.3#4 记录的「不输动态码直连面板也能进」就堵在
        # 这里。verified 键缺省按 True:闸机重启恢复的历史会话与旧版本持久化会话
        # (做实上线前铸的)不被集体踢出重验。
        with _gate_lock:
            session = _sessions.get(dev) or {}
            # Remote 重启后不继承旧版缺少 verified 标志的 2FA 信任，先回到闸机验证页。
            _sess_verified = (session.get("verified") is True if _DSH_REMOTE
                              else bool(session.get("verified", True)))
        if not _sess_verified:
            self._gate_need_verify = True
            return False
        self._stage_gate_cookie_renewal(dev)
        return True
    # 可选 BC_DSH_AUTH_MODE=remote。入口仍在 _dispatch 的设备、签名、2FA 之后。
    # 只使用官方匿名配对协议；不获取桌面凭据、登录链接，也不代用户同意。
    _remote_grants = OrderedDict()  # (设备，外层会话摘要) -> 私有数据，不随会话落盘
    _remote_paths = ("/pairing/request", "/pairing/status", "/pairing/cancel")

    def _remote_session(self, port):
        if not BC_DSH_PIN or not BC_DSH_PORT or port != BC_DSH_PORT:
            return None
        st = gate_state()
        raw = self._gate_cookie_raw()
        if not raw or not st.get("link_secret"):
            return None
        dev = gate_check_cookie(raw, st["link_secret"])
        if not dev or dev in _gate_kicked_set() or gate_cookie_is_temporary(raw, st["link_secret"]):
            return None
        # 同一设备标识可能被重新使用，不能只凭 dev 继承授权。外层换票后需重新确认。
        slot = (dev, hashlib.sha256(raw.encode()).digest())
        with _gate_lock:
            session = _sessions.get(dev)
            if (not session or session.get("temp") or session.get("verified") is False or
                    (st.get("totp_enabled") and session.get("verified") is not True)):
                return None
            grants = GateHandler._remote_grants
            rec = grants.get(slot)
            if rec is None or rec["port"] != port or rec["session"] is not session:
                rec = {"session": session, "port": port, "slot": slot, "cookie": "", "ticket": None}
                grants[slot] = rec
            grants.move_to_end(slot)
            while len(grants) > 256:
                grants.popitem(last=False)
            return rec

    @staticmethod
    def _remote_live(rec):
        # 调用方持 _gate_lock。踢人、重配、闸机重启都会使旧申请/票据失效。
        return (GateHandler._remote_grants.get(rec["slot"]) is rec and
                _sessions.get(rec["slot"][0]) is rec["session"])

    @staticmethod
    def _remote_prune():
        # housekeeping 持锁调用；踢出、过期和重新配对后不必等到下次访问才释放私有数据。
        for slot, rec in list(GateHandler._remote_grants.items()):
            if not GateHandler._remote_live(rec):
                del GateHandler._remote_grants[slot]
            elif rec["ticket"] and rec["ticket"]["expires"] < time.monotonic():
                rec["ticket"] = None

    def _remote_login_page(self):
        # 复用 DSH 自带的匿名配对组件，而非把整张含 Token 输入框的本机登录页暴露给中继。
        self._send(401, """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>DSH 官方浏览器配对</title>
<style>body{color-scheme:light dark;margin:0;font:15px/1.6 system-ui,sans-serif;background:Canvas;color:CanvasText}
main{max-width:30rem;margin:8vh auto;padding:1.5rem}h1{font-size:1.4rem}p{margin:0 0 1rem}</style></head>
<body><main><h1>DSH 官方浏览器配对</h1><p>发起配对后，请电脑所有者在已登录的 DSH 网页中查看配对申请。核对两端的验证码，只批准自己信任的设备。批准后，此设备将获得该主机的所有者权限。</p>
<p>请勿发送登录链接或密钥。闸机重启后需重新确认。</p><dsh-device-pairing></dsh-device-pairing>
<noscript>请使用启用 JavaScript 的浏览器。</noscript></main><script defer src="./pairing/client.js"></script></body></html>""",
                   headers=[("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"),
                            ("Referrer-Policy", "no-referrer"), ("X-Content-Type-Options", "nosniff")])

    def _remote_exchange(self, rec, path):
        """官方网页申请/取结果/取消。只关联本次申请；收据、正文和票据不落盘、不写日志。"""
        if (self.command != "POST" or not self._csrf_ok() or
                (self.headers.get("Sec-Fetch-Site") or "").lower() != "same-origin" or
                (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower() != "application/json"):
            self._send_json(403, {"status": "invalid"})
            return
        try:
            if any(len(self.headers.get_all(k) or []) > 1 for k in ("Content-Length", "Transfer-Encoding", "Content-Type")):
                raise ValueError()
            if self.headers.get("Transfer-Encoding"):
                if self.headers.get("Content-Length") or self.headers["Transfer-Encoding"].lower() != "chunked":
                    raise ValueError()
                raw = self._read_chunked_body(1024)
            else:
                length = int(self.headers.get("Content-Length") or 0)
                if not 0 < length <= 1024:
                    raise ValueError()
                raw = self.rfile.read(length)
            if not raw or (not self.headers.get("Transfer-Encoding") and len(raw) != length):
                raise ValueError()
            self._req_body_consumed = True
            data = json.loads(raw.decode("utf-8"))
            if (not isinstance(data, dict) or set(data) != {"id", "secret"} or
                    not re.fullmatch(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", data["id"]) or
                    not re.fullmatch(r"[A-Za-z0-9_-]{43}", data["secret"])):
                raise ValueError()
        except (TypeError, ValueError, RecursionError, OSError):
            self.close_connection = True
            self._send_json(400, {"status": "invalid"})
            return
        # DSH 的已批准结果可以重复领取。每台设备独立生成上游请求秘密，不能跨设备重放。
        with _gate_lock:
            ticket = rec["ticket"]
            if not ticket or ticket["expires"] < time.monotonic() or ticket["client"] != data:
                ticket = None
                if path == "/pairing/request" and self._remote_live(rec):
                    ticket = {"client": data, "secret": _secrets.token_urlsafe(32),
                              "expires": time.monotonic() + 300}
                    rec["ticket"] = ticket
            cookie = rec["cookie"]
        if not ticket:
            self._send_json(200, {"status": "expired"})
            return
        origin = "http://127.0.0.1:%d" % rec["port"]
        headers = {"Origin": origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json",
                   "User-Agent": (self.headers.get("User-Agent") or "")[:200], "Connection": "close"}
        if cookie:
            headers["Cookie"] = cookie
        conn = http.client.HTTPConnection("127.0.0.1", rec["port"], timeout=6)
        try:
            conn.request("POST", path, json.dumps({"id": data["id"], "secret": ticket["secret"]}), headers)
            with conn.getresponse() as resp:
                status = resp.status
                if status == 401:
                    self._remote_rejected(rec, cookie)
                if status != 200:
                    self._send_json(status if status in (400, 403, 429) else 503,
                                    {"status": "busy" if status == 429 else "unavailable"})
                    return
                payload = resp.read(8193)
                if len(payload) > 8192 or resp.headers.get_content_type() != "application/json":
                    raise ValueError()
                reply = json.loads(payload.decode("utf-8"))
                issued = resp.headers.get_all("Set-Cookie") or []
            if not isinstance(reply, dict):
                raise ValueError()
            if path == "/pairing/request":
                if (reply.get("id") != data["id"] or reply.get("secret") != ticket["secret"] or
                        reply.get("authority") != origin or not re.fullmatch(r"[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}", reply.get("code", "")) or
                        any(type(reply.get(k)) is not int or reply[k] <= 0 for k in ("expiresInMs", "pollIntervalMs"))):
                    raise ValueError()
                result = {**data, "code": reply["code"], "authority": origin, "sourceIp": None,
                          "expiresInMs": reply["expiresInMs"], "pollIntervalMs": reply["pollIntervalMs"]}
            else:
                state = reply.get("status")
                if state not in ("pending", "expired", "denied", "cancelled", "completed"):
                    raise ValueError()
                result = {"status": state}
                if state == "completed":
                    if path != "/pairing/status" or len(issued) != 1:
                        raise ValueError()
                    grant = issued[0].split(";", 1)[0]
                    expected = "dsh-remote-" + b64url_encode(hashlib.sha256(origin.encode()).digest())
                    name, _, value = grant.partition("=")
                    if name != expected or not re.fullmatch(r"v[23]\.[A-Za-z0-9_-]{1,4096}\.[A-Za-z0-9_-]{43}", value):
                        raise ValueError()
                    with _gate_lock:
                        if (not self._remote_live(rec) or rec["ticket"] is not ticket or
                                ticket["expires"] < time.monotonic()):
                            raise ValueError()
                        rec["cookie"] = grant
            self._send_json(200, result)
        except (OSError, http.client.HTTPException, TypeError, ValueError, RecursionError):
            self._send_json(503, {"status": "unavailable"})
        finally:
            conn.close()

    def _remote_prepare(self, port, websocket=False):
        """已过闸机门禁；None 表示已应答，元组表示允许继续由上游鉴权。"""
        rec = self._remote_session(port)
        if rec is None:
            self._send_json(403, {"error": "请先完成长期配对，再由 DSH 所有者确认浏览器登录。"})
            return None
        target = urllib.parse.urlsplit(self.path)
        path = target.path
        query = urllib.parse.parse_qs(target.query, keep_blank_values=True)
        decoded = urllib.parse.unquote(path)
        if (not self.path.startswith("/") or target.netloc or "\\" in decoded or
                any(s in (".", "..") for s in decoded.split("/")) or
                decoded.rstrip("/") == "/connect" or "token" in query or "login" in query or
                (decoded.startswith("/pairing/") and (websocket or path != decoded or target.query or
                  path not in self._remote_paths + ("/pairing/client.js",)))):
            self._send_json(403, {"error": "官方浏览器模式仅支持所有者确认配对。"})
            return None
        if path in self._remote_paths and not websocket:
            self._remote_exchange(rec, path)
            return None
        cookie = rec["cookie"]
        if path == "/pairing/client.js":
            if self.command in ("GET", "HEAD"):
                return rec, ""  # 脚本是匿名资源
            self._send_json(405, {"status": "invalid"})
            return None
        if not cookie:
            if path == "/" and self.command in ("GET", "HEAD") and not websocket:
                self._remote_login_page()
            else:
                self._send_json(401, {"error": "请先在 DSH 网页上核对并批准这台设备的配对。"})
            return None
        if websocket and (self.command != "GET" or (self.headers.get("Upgrade") or "").lower() != "websocket"):
            self._send_json(400, {"status": "invalid"})
            return None
        return rec, cookie

    @staticmethod
    def _remote_rejected(rec, used):
        # 较早请求的 401 不能撤掉之后新批准的授权。
        with _gate_lock:
            if used and rec["cookie"] == used:
                rec["cookie"] = ""
                rec["ticket"] = None
    # ---- WebSocket 原始中继 ----

    # 防呆 B(2026-11-28):WS 槽饱和自愈状态。用类属性而非模块级全局——
    # 与 GateHandler 同生命周期,进程重启自然归零(自愈冷却「重启后归零」的
    # 语义正好由此免费获得)。打满计时点在 _relay_ws 的槽管理锁内,消费在
    # serve.py 的 housekeeping(_ws_saturation_tick,每 2s)。
    _ws_saturated_since = 0.0   # 首次观测到 WS 槽打满的墙钟;0=当前未打满
    _ws_selfheal_at = 0.0       # 上次饱和自愈触发时刻(1 小时冷却用)
    _ws_gentle_at = 0.0         # F8:上次「温和回收」时刻(无效则下一窗口升级重启)
    _ws_conns = set()           # F8:在册 WS 连接(handler),温和回收时强制断开
    # R-65：SSE 同款饱和观测/回收状态（此前只有 WS 有防呆 B，SSE 是盲区）。
    _sse_saturated_since = 0.0
    _sse_selfheal_at = 0.0
    _sse_gentle_at = 0.0
    _sse_conns = set()

    def _relay_ws(self):
        global _ws_active
        # R-57/R-58：临时会话不得借 WebSocket 打开 CDP/终端等 owner 级通道。
        # HTTP 反代里的同一判定覆盖不到 upgrade，必须在泵启动之前单独拦截。
        if self._temp_dsh_denied(None):
            self._send_json(403, {"ok": False, "error": "临时会话不允许此操作，请使用长期配对或本机管理员"})
            return
        # WebSocket 升级后这条连接承载的是 WS 帧,中继结束必须物理断开,
        # 不能回到 keep-alive 请求循环(否则下一轮会把 WS 帧当 HTTP 请求行解析)。
        self.close_connection = True
        self._resp_status = 0
        self._resp_bytes = 0
        _t0 = time.time()
        # 按设备记账：先取设备身份（cookie 解析，纯内存），再在锁内同时判定
        # 全局与单设备额度。无 dev（未登录/匿名）只受全局约束——否则所有匿名流
        # 会挤在同一个空 key 上互相踢。
        try:
            _dev = self._gate_active_dev() or ""
        except BaseException:
            _dev = ""
        with _gate_lock:
            if _ws_active >= MAX_WS_CONCURRENT:
                # 防呆 B:记录「首次打满」时刻。housekeeping 连续观测 ≥5min 判
                # 「疑似卡死」自动重启自愈——正常高峰的瞬时打满在 75s 泵超时内
                # 必然回落(下面的释放/占槽路径都会清零),不会误杀。
                if GateHandler._ws_saturated_since <= 0.0:
                    GateHandler._ws_saturated_since = time.time()
                # 可行动文案:占用是临时的(断线连接的泵线程最长 75s 超时回收),
                # 稍后重试即可;不是配置错误,也无需改任何设置。
                self._send(503, "WS 连接暂时占满,几十秒内自动释放,请稍后重试", "text/plain")
                return
            if _dev and _ws_per_dev.get(_dev, 0) >= MAX_WS_PER_DEV:
                # 只拒这一台:提示明确到「本设备」,避免用户误以为是全局故障。
                self._send(429, "本设备的 WS 连接数已达上限(%d),请关闭多余标签页/窗口后重试"
                           % MAX_WS_PER_DEV, "text/plain")
                return
            _ws_active += 1
            if _dev:
                _ws_per_dev[_dev] = _ws_per_dev.get(_dev, 0) + 1
            GateHandler._ws_conns.add(self)   # F8:在册,供温和自愈强制回收
            GateHandler._ws_saturated_since = 0.0  # 防呆 B:占到槽=未打满,清零计时
        try:
            self._relay_ws_inner(meter_dev=_dev)
        finally:
            with _gate_lock:
                _ws_active -= 1
                GateHandler._ws_conns.discard(self)   # F8:出册
                if _dev:
                    _n = _ws_per_dev.get(_dev, 0) - 1
                    if _n > 0:
                        _ws_per_dev[_dev] = _n
                    else:
                        _ws_per_dev.pop(_dev, None)  # 归零即删，防字典无界增长
                # 防呆 B:任一槽释放=「连续打满」中断,重新计时
                GateHandler._ws_saturated_since = 0.0
            try:
                _reqlog_record(self, _t0, is_ws=True)
            except Exception:
                pass

    def _relay_ws_inner(self, meter_dev=""):
        port = resolve_dsh()
        if not port:
            self._send(502, "闸机暂时无法确认本机 DSH Web 服务，请稍后重试。", "text/plain; charset=utf-8")
            return
        native = self._remote_prepare(port, websocket=True) if _DSH_REMOTE else None
        if _DSH_REMOTE and native is None:
            return
        authority = "127.0.0.1:%d" % port if native else AUTHORITY
        head = self.raw_requestline
        _seg = []
        try:
            _st = {} if native else gate_state()
            _cn, _cv = _st.get("cookie_name"), _st.get("cookie_value")
        except Exception:
            _cn = _cv = None
        # 2026-11-07:与 HTTP 反代对齐——① 边缘 Lua 会留两份大小写不同的 Cookie 头,
        # 必须合并成一份;② 请求自带的同名 DSH cookie 必须整体替换而非"有就不注"
        # (App 恢复的旧 dsh cookie 直达 DSH → WS 握手 401 → 面板永远「重新连接中」)。
        for k, v in self.headers.items():
            if native and k.lower() in ("cookie", "authorization", "proxy-authorization", "x-bc-admin"):
                continue
            if k.lower() == "cookie":
                for s in (v or "").split(";"):
                    if s.strip():
                        _seg.append(s.strip())
                continue
            if k.lower() == "host":
                # Host 无条件改写 authority(与 HTTP 反代同一修复对齐,2026-11-08):
                # WS 握手同样校验 dsh-auth Cookie 的 authority,Host 带端口
                # (本机直连 127.0.0.1:3080)时 DSH 401,面板永远「重新连接中」。
                head += ("Host: %s\r\n" % authority).encode("latin-1")
                continue
            if k.lower() == "origin":
                head += ("Origin: http://%s\r\n" % authority).encode("latin-1")
                continue
            head += ("%s: %s\r\n" % (k, v)).encode("latin-1", "replace")
        if native:
            _seg = [native[1]]
        elif _cn and _cv:
            _seg = [s for s in _seg if not s.startswith(_cn + "=")]
            _seg.append("%s=%s" % (_cn, _cv))
        if _seg:
            head += ("Cookie: %s\r\n" % "; ".join(_seg)).encode("latin-1", "replace")
        head += b"\r\n"
        remote = socket.create_connection(("127.0.0.1", port), timeout=10)
        remote.sendall(head)
        # WS 压缩桥:客户端报价 permessage-deflate 时,对客户端注入协商应答,
        # 由闸机泵双向压/解压(DSH 侧保持裸帧,见模块级注释)。
        try:
            inject_pmd = "permessage-deflate" in (
                self.headers.get("Sec-WebSocket-Extensions") or "").lower()
        except Exception:
            inject_pmd = False
        _pmd_active = [False]  # 注入成功后置 True,上游泵据此压缩帧
        _ws_write_lock = threading.Lock()

        def _close_sockets():
            # 任一泵结束后把两端 socket 都物理关闭(不只 SHUT_WR):对端泵阻塞中的
            # recv/sendall 会立刻以 OSError 退出。半开连接(手机网络突断,无 FIN)
            # 不再把 WS 槽位占满到 75s 超时 —— PONG 代答之后 DSH 侧不再主动杀连接,
            # 这里是唯一的确定性回收路径(2026-11-07 审计 G1)。
            for sock in (remote, self.connection):
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
                try:
                    sock.close()
                except OSError:
                    pass

        def _send_remote(data):
            # 两个泵线程都可能写 remote,必须串行,否则大块转发和代答帧可能交错
            with _ws_write_lock:
                remote.sendall(data)

        def _ws_pong_for_dsh(payload):
            # 闸机在 DSH 面板前是"客户端":RFC 6455 要求客户端帧必须掩码
            key = os.urandom(4)
            n = min(len(payload), 65535)  # 126 长度上限;>65535 会 OverflowError,截断防御
            payload = payload[:n]
            if n <= 125:
                headb = bytes([0x8A, 0x80 | n])
            else:
                headb = bytes([0x8A, 0x80 | 126]) + n.to_bytes(2, "big")
            masked = bytes(payload[i] ^ key[i % 4] for i in range(n))
            return headb + key + masked

        def _pump_upstream_to_client(src, dst):
            pmd_co = zlib.compressobj(6, zlib.DEFLATED, -15)  # context takeover:连接级压缩器
            # DSH→客户端方向。DSH 的 mux 心跳很苛刻:2s 一次 ping,漏 2 次直接 terminate
            # (MAX_MISSED_HEARTBEATS=2)。大流量同步(实测首连 ~5MB)把 KCP 上行灌满时,
            # 真实客户端的 pong 会被排队延迟数秒 → 服务端误杀 → 面板「重新连接中」死循环。
            # 这里逐帧解析,看到 PING 就立刻代答一个 PONG 给 DSH(回环微秒级),让连接扛过
            # 拥塞;其余字节原样转发。
            buf = bytearray()
            try:
                # 2026-11-07 修复:DSH 返回的第一段是 HTTP/1.1 101 响应头,不是 WS 帧!
                # 必须先原样透传完头,确认状态码是 101 之后才开始逐帧解析;
                # 否则把握手头当帧数据切,隧道路径直接 502(本地直连乱流侥幸像活着)。
                buf = bytearray()  # 重置:先攒头
                hdr_done = False
                while True:
                    data = src.recv(65536)
                    if not data:
                        break
                    if not hdr_done:
                        buf.extend(data)
                        i = buf.find(b"\r\n\r\n")
                        if i < 0:
                            continue
                        head = bytes(buf[:i + 4])
                        del buf[:i + 4]
                        if native:
                            head = b"\r\n".join(line for line in head.split(b"\r\n")
                                                if not line.lower().startswith(b"set-cookie:"))
                            if head.startswith(b"HTTP/1.1 401 "):
                                self._remote_rejected(*native)
                        if inject_pmd and b"101 Switching Protocols" in head \
                                and b"sec-websocket-extensions" not in head.lower():
                            # 对客户端注入压缩协商(客户端报价了,DSH 不支持 → 闸机桥接)
                            _ext_line = ("Sec-WebSocket-Extensions: %s\r\n" % _WS_EXT_PMD).encode("latin-1")
                            head = head[:-2] + _ext_line + b"\r\n"
                            _pmd_active[0] = True
                        dst.sendall(head)
                        hdr_done = head.split(b"\r\n", 1)[0].endswith(b"101 Switching Protocols")
                        data = bytes(buf)
                        del buf[:]
                        if not hdr_done:
                            # 非 101(403 拒绝页/502 等):剩余字节纯透传
                            dst.sendall(data)
                            while True:
                                d2 = src.recv(65536)
                                if not d2:
                                    break
                                dst.sendall(d2)
                            break
                    buf.extend(data)
                    while len(buf) >= 2:
                        opcode = buf[0] & 0x0F
                        fin = buf[0] & 0x80
                        rsv1 = bool(buf[0] & 0x40)
                        ln = buf[1] & 0x7F
                        off = 2
                        if ln == 126:
                            if len(buf) < 4:
                                break
                            ln = int.from_bytes(buf[2:4], "big")
                            off = 4
                        elif ln == 127:
                            if len(buf) < 10:
                                break
                            ln = int.from_bytes(buf[2:10], "big")
                            off = 10
                        if len(buf) < off + ln:
                            break
                        frame = bytes(buf[:off + ln])
                        del buf[:off + ln]
                        _duration_ws_touch(meter_dev)
                        if opcode == 0x9 and fin:  # PING → 立即代答 PONG
                            _send_remote(_ws_pong_for_dsh(frame[off:off + ln]))
                        if opcode in (0x0, 0x1, 0x2):
                            _business_touch()
                        # 压缩桥:完整 text/binary 帧 + 对客户端注入过协商 → 现场压缩
                        # (分片/控制帧/已在压缩的帧一律原样透传,不压缩永远合法)
                        fw = frame
                        if _pmd_active[0] and opcode in (0x1, 0x2) and fin \
                                and not rsv1 and ln >= WS_PMD_MIN_BYTES:
                            # context takeover:共享压缩器;异常=上下文同步不可保,断链
                            body = _ws_compress_body_co(pmd_co, frame[off:off + ln])
                            if body is None:
                                raise OSError("ws pmd compress failed")
                            fw = _ws_build_frame(opcode, body, rsv1=True)
                        dst.sendall(fw)
                        self._resp_bytes += len(fw)  # 逐请求日志字节数(实际下行字节)
            except (OSError, ValueError, zlib.error):
                # kb/06 #61(2026-12-07):异常集与客户端→DSH 方向的 pump() 对齐——
                # 压缩桥的 ValueError/zlib.error 之前不在这条腿的捕获集里,会以
                # 「线程未捕获异常」形式炸出 traceback;单连接隔离靠 finally 收摊,
                # 但错误页/日志噪音大。补齐后同口径:连接级异常只断本条 WS。
                pass
            except BaseException:
                # 兜底:任何未预期异常也不允许绕过 finally 的收摊逻辑
                pass
            finally:
                try:
                    dst.shutdown(socket.SHUT_WR)
                except OSError:
                    pass
                _close_sockets()

        def pump(src, dst):
            # 客户端→DSH 方向。客户端帧带掩码;若对客户端注入了压缩协商,数据帧可能
            # 带 RSV1(permessage-deflate):解压后按"闸机=客户端"重新掩码发给 DSH
            # (DSH 侧从未协商压缩,只认裸帧)。分片压缩消息攒齐后整条解压、以单帧
            # 转发(把分片合并成单帧在协议里永远合法)。控制帧原样转发(解掩再掩)。
            buf = bytearray()
            infl = zlib.decompressobj(-15)   # 每连接一个,不复位(兼容客户端 context takeover)
            frag = None                      # (opcode, [parts]) 分片压缩消息重组
            try:
                while True:
                    data = src.recv(65536)
                    if not data:
                        break
                    buf.extend(data)
                    while True:
                        h = _ws_frame_head(buf)
                        if h is None:
                            break
                        fin, rsv1, opcode, mask_key, off, ln = h
                        _duration_ws_touch(meter_dev)
                        if opcode in (0x0, 0x1, 0x2):
                            _business_touch()
                        payload = bytes(buf[off:off + ln])
                        del buf[:off + ln]
                        if mask_key:
                            payload = _ws_unmask(payload, mask_key)
                        mk = os.urandom(4)
                        if opcode in (0x1, 0x2):
                            if rsv1 and not fin:
                                frag = (opcode, [payload])  # 分片压缩消息开始
                                continue
                            if frag is not None:
                                # 未完成分片中间插入独立帧:连接状态未知,断开回收
                                raise ValueError("ws pmd: frame inside fragmented message")
                            if rsv1:
                                # 安全:max_length 流式解压,超限立刻断——压缩炸弹帧
                                # (几 KB 压缩可膨胀 GB 级)不能先整块展开再检查长度
                                payload = infl.decompress(
                                    payload + _WS_DEFLATE_TAIL, WS_PMD_INFLATE_CAP + 1)
                                if infl.unconsumed_tail or len(payload) > WS_PMD_INFLATE_CAP:
                                    raise ValueError("ws pmd: inflate bomb rejected")
                            _send_remote(_ws_build_frame(opcode, payload, mask_key=mk))
                        elif opcode == 0x0:
                            if frag is None:
                                raise ValueError("ws pmd: continuation without start")
                            frag[1].append(payload)
                            if sum(len(p) for p in frag[1]) > WS_PMD_INFLATE_CAP:
                                raise ValueError("ws pmd: fragmented body over raw cap")
                            if fin:
                                whole = infl.decompress(
                                    b"".join(frag[1]) + _WS_DEFLATE_TAIL, WS_PMD_INFLATE_CAP + 1)
                                if infl.unconsumed_tail or len(whole) > WS_PMD_INFLATE_CAP:
                                    raise ValueError("ws pmd: inflate bomb rejected")
                                _send_remote(_ws_build_frame(frag[0], whole, mask_key=mk))
                                frag = None
                        else:
                            # 0x8 close / 0x9 ping / 0xA pong:控制帧不压缩,原样转发
                            _send_remote(_ws_build_frame(opcode, payload, mask_key=mk))
            except (OSError, ValueError, zlib.error):
                pass
            except BaseException:
                # kb/06 #61:同 upstream 泵,兜底保证 finally 收摊必然执行
                pass
            finally:
                try:
                    remote.shutdown(socket.SHUT_WR)
                except OSError:
                    pass
                _close_sockets()

        threads = [threading.Thread(target=_pump_upstream_to_client, args=(remote, self.connection), daemon=True),
                   threading.Thread(target=pump, args=(self.connection, None), daemon=True)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

    # ---- HTTP 反代 ----

    HOP_HEADERS = {"connection", "transfer-encoding", "content-length", "date", "server",
                   "keep-alive", "x-powered-by", "x-aspnet-version", "x-aspnetmvc-version"}

    @staticmethod
    def _gzip_compress(data, level=None):
        co = zlib.compressobj(GZIP_LEVEL if level is None else level,
                              zlib.DEFLATED, 16 + zlib.MAX_WBITS)
        return co.compress(data) + co.flush()

    def _accepts_gzip(self):
        """Accept-Encoding 是否真接受 gzip(按 q-value 解析 gzip 这个 token)。
        2026-12-04 修复:旧判据是子串 "gzip" in AE,会把明确拒绝压缩的 `gzip;q=0`
        (HTTP 规范允许,含义=不接受)也当接受,给声明无法解压的客户端回了 gzip 响应。
        304 变体记录/静态缓存命中同用本判据,口径一致。"""
        ae = (self.headers.get("Accept-Encoding") or "").lower()
        if "gzip" not in ae:
            return False
        for part in ae.split(","):
            piece = part.split(";", 1)
            if piece[0].strip() == "gzip":
                if len(piece) == 1:
                    return True
                q = piece[1].strip()
                if q.startswith("q="):
                    try:
                        return float(q[2:]) > 0
                    except ValueError:
                        return True
        return False

    def _maybe_gzip(self, data, resp_headers):
        """非流式响应压缩:客户端接受 gzip、类型可压、上游未压、≥1KB、且压完更小才发。
        闸机是链路里最靠近 DSH 的一环,在这里压一次,frpc 隧道(家里上行)只跑压缩字节。"""
        headers = dict((k.lower(), v) for k, v in resp_headers)
        if not self._accepts_gzip():
            return data
        if headers.get("content-encoding"):
            return data  # 上游已压缩
        ctype = headers.get("content-type", "").lower()
        if not any(ctype.startswith(p) or p in ctype for p in COMPRESSIBLE_TYPES):
            return data
        if len(data) < GZIP_MIN_BYTES:
            return data
        # 静态资源(内容寻址、进 _asset_cache 只压一次)用 9 档多榨线路字节;
        # JSON API 不进缓存、每请求现压,维持 6 档省 CPU(2026-12-15,工单 T-20261215-0b7be1)。
        gz = self._gzip_compress(data, 9 if self._cache_policy(self.path) else GZIP_LEVEL)
        if len(gz) >= len(data):
            return data  # 压了没变小,白费 CPU
        resp_headers.append(("Content-Encoding", "gzip"))
        resp_headers.append(("Vary", "Accept-Encoding"))
        return gz

    # ---- 静态资源缓存(内容寻址的 URL 才允许长缓存) ----
    # 远程面板"每次打开都要转圈很久"的主因:DSH 对 /plugins/??... 返回 no-store、
    # 对 /assets/* 干脆不给任何缓存头,浏览器每次刷新都要重新穿过 frpc 隧道拉 13 MB+。
    # 这里按 URL 判定"文件名里带内容哈希"的资源,改写成可缓存并附 ETag:
    # 首次之后浏览器直接命中本地缓存,强制刷新也只是一次 304(零字节正文)。
    CACHE_IMMUTABLE_MAX_AGE = 31536000   # 1 年:/assets/<name>-<hash>.js|css(文件名即内容指纹)
    CACHE_PLUGIN_MAX_AGE = 7 * 86400     # 7 天:/plugins/??a,b,c&rev=<hash>(rev 变则 URL 变)
    MAX_CACHEABLE_BYTES = 8 * 1024 * 1024  # 可缓存静态资源读全量的上限(超了仍走流式)
    # JSON API(如 /api/session/page ≈3.3MB、/api/session/list ≈0.7MB)在弱网下未压缩
    # 裸奔是会话历史加载 25s 的主因(kb/07 §7.9):DSH 对这些接口走 chunked,被上面的
    # 流式判定接走,永远到不了 _maybe_gzip。收敛到读全量走 gzip;上限取资产上限的 2 倍
    # (分页单页 ≤500 条实测最大 3.3MB,16MB 余量充足;已知长度超限仍流式,读全量封顶
    # 64MB 的既有防线不变)。
    MAX_JSON_BUFFER_BYTES = 16 * 1024 * 1024  # JSON API 收敛读全量的上限(超了仍走流式)
    CACHE_HASHED_NAME = re.compile(
        r"-[A-Za-z0-9_-]{6,}\.(?:js|mjs|css|map|json|woff2?|ttf|otf|svg|png|webp|jpe?g|gif|avif)$")

    # ---- 静态资源压缩缓存 ----
    # 冷加载 10MB 每次都要:闸机从 DSH 拉全量 + gzip level 6 现场重压。而这些 URL 是
    # 内容寻址的(/assets/<name>-<hash> 与 /plugins/?rev=<hash>):内容变 = URL 变,
    # 按 URL 缓存压缩字节绝对安全(旧条目只会随 LRU 淘汰,不会读到过期内容)。
    # 只存 gzip 版:客户端不带 Accept-Encoding: gzip 时按 miss 走上游(正确性优先)。
    # 面板根 HTML 不进这个缓存(内容带 UA/端口注入,交给 ETag/304 revalidate)。
    ASSET_CACHE_MAX_TOTAL = 64 * 1024 * 1024
    _asset_cache = OrderedDict()   # self.path -> {"status","headers","data","etag"}
    _asset_lock = threading.Lock()

    # ---- 面板根 HTML 304 早退短路(2026-11-09) ----
    # 面板根 / 的成本大头在 DSH 端动态生成(实测 0.43-0.50s/次;连 304 revalidate 都要
    # 0.63s——旧链路里 304 命中也得先把 DSH 全量拉回来才能算 ETag)。而注入后的根
    # HTML 对同一 UA 变体字节级稳定(见 _cache_policy 注释),于是把「最近一次完整
    # 拉取算出的 ETag」留在内存:HTML_304_TTL 内、同 UA 变体 + 同 gzip 接受度的
    # If-None-Match 命中,直接回 304,不碰 DSH。TTL 过期/未命中照常回源;DSH 内容
    # 变了最多延迟 TTL 才被发现(浏览器 304 复用旧缓存 ≤60s,可接受)。只存 etag/
    # 时间戳/gzip 标志,不存正文,内存可忽略。附带收益:DSH 重启/未就绪时,浏览器
    # 缓存的根页面 revalidate 仍能秒过(短路发生在 resolve_dsh 之前)。
    HTML_304_TTL = 60.0
    # App(separated)请求的短路窗口放长到 300s(2026-12-16,用户拍板):App 侧 cc=no-cache
    # 每开都带 If-None-Match 重验,验证义务与浏览器等价;超 60s 的重进此前必须走全链路
    # (先让 DSH 全量生成才能比对 ETag),实测 hdr 恒 ~250ms。放宽只是放宽「内容陈旧上界」
    # (启动图/Peer 类变化最多 5 分钟才被发现),换回每开 ~100ms;浏览器维持 60s 不动。
    HTML_304_TTL_APP = 300.0
    _html_304_cache = {}          # UA 变体("web"/"app") -> {"etag","gz","t"}
    _html_304_lock = threading.Lock()

    @classmethod
    def _asset_cache_get(cls, key):
        with cls._asset_lock:
            ent = cls._asset_cache.get(key)
            if ent is not None:
                cls._asset_cache.move_to_end(key)
            return ent

    def _asset_cache_put(self, key, headers, data, etag):
        if not data or len(data) > self.MAX_CACHEABLE_BYTES:
            return
        with GateHandler._asset_lock:
            cache = GateHandler._asset_cache
            cache[key] = {"headers": list(headers), "data": data, "etag": etag}
            cache.move_to_end(key)
            total = sum(len(e["data"]) for e in cache.values())
            while total > self.ASSET_CACHE_MAX_TOTAL and cache:
                _, old = cache.popitem(last=False)
                total -= len(old["data"])

    def _cache_policy(self, path):
        """返回 Cache-Control 值;不是内容寻址资源(HTML/API/SSE)返回 None。
        只认 GET:HEAD 走 _proxy 时正文是空的,加缓存头会把空资源写进浏览器缓存。"""
        if self.command != "GET":
            return None
        p = path.split("?", 1)[0]
        # 面板根 HTML:内容实测字节级稳定(同 UA 两次 sha1 一致),可以 ETag/304。
        # 用 no-cache 强制每次 revalidate:命中 304 省下 147KB 隧道传输,不命中也就一次 200。
        # Vary: User-Agent 由调用方补(App 注入的 HTML 与浏览器不同,不能共缓存条目)。
        if p == "/" or p == "":
            return "no-cache"
        if p.startswith("/assets/") and self.CACHE_HASHED_NAME.search(p):
            return "public, max-age=%d, immutable" % self.CACHE_IMMUTABLE_MAX_AGE
        # 插件组合包与单独 chunk:rev 是内容指纹；插件目录里的哈希图片同样可缓存。
        if p.startswith("/plugins/") and ("rev=" in path or self.CACHE_HASHED_NAME.search(p)):
            return "public, max-age=%d" % self.CACHE_PLUGIN_MAX_AGE
        return None

    def _panel_ua_variant(self):
        """根页面缓存变体:App(UA 带 DshRemote/,不注工具条)与浏览器(注入)两种,
        判定与 _inject_pwa_tags 的 is_app 保持一致。"""
        try:
            ua = (self.headers.get("User-Agent") or "").lower()
        except Exception:
            ua = ""
        return "app" if "dshremote/" in ua else "web"

    def _root_cache_separated(self):
        """v1.1.35+ App：根页完整重验且不带会话 Cookie，缓存与短时票分离。"""
        try:
            return self.command == "GET" \
                and self.path.split("?", 1)[0] in ("/", "") \
                and self.headers.get("X-Dsh-Root-Cache") == "separated-v1"
        except Exception:
            return False

    def _root_vary(self):
        base = "Accept-Encoding, User-Agent"
        return base + ", X-Dsh-Root-Cache" if self._root_cache_separated() else base

    def _flush_pending_cookies(self):
        """把本请求积攒的 Set-Cookie（bc-gate 滑动续期 / bc-ws 票据）挂到正在拼的响应上。
        2026-11-25:304 早退与静态资源缓存命中两条快速出口不经过 _send，会漏发续期头——
        而「第二次进来秒开」恰好走 304，导致 A1 只在偶尔的 200 上生效。所有自拼响应的
        出口统一在 end_headers 前调用本方法。"""
        for _c in getattr(self, "_pending_set_cookies", []):
            self.send_header("Set-Cookie", _c)

    def _html_304_shortcircuit(self, extra_set_cookie):
        """面板根 / 的 If-None-Match 早退 304:命中直接应答并返回 True(不再碰 DSH)。"""
        # 2026-12-16 放开 separated(App)请求的 60s 短路:浏览器一直享受同款 60s 窗口,
        # App 侧 cc=no-cache 每次都带 If-None-Match 重验,内容陈旧上界与浏览器完全一致;
        # 变体按 UA 分键(app/web),启动图/Peer 变化最迟 60s 被发现,可接受。原先
        # 「灰度 App 必须完整重验」的保守禁用让 App 每开都白付一次 DSH 全量生成
        # (gate 注释实测 0.43-0.50s/次),真机打开主框架 hdr 恒 250ms 级。
        if self.command != "GET" or extra_set_cookie:
            return False
        if self.path.split("?", 1)[0] not in ("/", ""):
            return False
        inm = (self.headers.get("If-None-Match") or "").replace(" ", "")
        if not inm or inm == "*":
            return False
        gz = self._accepts_gzip()
        ttl = self.HTML_304_TTL_APP if self._root_cache_separated() else self.HTML_304_TTL
        with GateHandler._html_304_lock:
            ent = GateHandler._html_304_cache.get(self._panel_ua_variant())
        if not ent or (time.time() - ent["t"]) > ttl:
            return False
        if ent["gz"] != gz or ent["etag"] not in inm.split(","):
            return False
        # 与下方完整链路的 304 应答同头:Cache-Control/ETag/Vary 一致,浏览器无感
        self.send_response(304)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("ETag", ent["etag"])
        self.send_header("Vary", "Accept-Encoding, User-Agent")
        self._flush_pending_cookies()   # A1:304 快开同样续期,别让「秒开」把续期饿死
        self.end_headers()
        return True

    def _html_304_record(self, etag, gz):
        """完整拉取(304 完整链路或 200)算出根页面 ETag 后刷新短路缓存。"""
        if not etag:
            return
        with GateHandler._html_304_lock:
            GateHandler._html_304_cache[self._panel_ua_variant()] = {
                "etag": etag, "gz": bool(gz), "t": time.time()}

    @staticmethod
    def _upstream_err_hint(e):
        """502 页人话化(F7,防呆排查 2026-12-18):底层 OSError 翻成用户能懂的短语,
        原始异常仍进 fwd.log/事件环,不丢排查信息。"""
        try:
            s = str(e)
        except Exception:
            return "连接异常"
        low = s.lower()
        if "refused" in low or "[errno 111]" in low:
            return "助手未在本机运行或端口未就绪"
        if "timed out" in low or "timeout" in low:
            return "连接超时"
        if "no such host" in low or "getaddrinfo" in low:
            return "地址解析失败"
        if "reset" in low or "broken pipe" in low:
            return "连接被中断"
        return "连接异常"

    def _note_upstream_error(self, status, resp_headers, data):
        """面板排障捕捉(2026-12-18,工单 T-20261218-930aa1):已验签会话经闸机代理
        给 DSH 的响应 ≥400 时,把「方法 路径 → 状态码 + content-type + body 前 120
        字节摘要」记进事件环。远程用户报「插件面板打不开/未返回预期的 JSON/请使用
        一次性安全链接」这类问题时,诊断导出自带事件环,拦截层与拦截页文案原文
        一目了然,不用再猜是闸机、nginx 还是 DSH/插件拦的。限频:同 (方法,路径,状态)
        30s 窗口只记 1 条,防 webpair 3s 轮询这类 403 刷爆事件环;只记 path 不记
        query(?k=/at=/g= 等凭据参数不落盘,与全文件脱敏口径一致)。流式响应
        (chunked/SSE)不读正文,不在此捕捉。"""
        try:
            p = urllib.parse.urlsplit(self.path).path
            key = (self.command, p, int(status))
            now = time.time()
            table = getattr(GateHandler, "_UPSTREAM_ERR_NOTE", None)
            if table is None:
                table = {}
                GateHandler._UPSTREAM_ERR_NOTE = table
            if now - (table.get(key) or 0.0) < 30.0:
                return
            if len(table) > 256:
                table.clear()
            table[key] = now
            ctype = ""
            for k, v in (resp_headers or []):
                if str(k).lower() == "content-type":
                    ctype = str(v)[:60]
                    break
            head = ""
            try:
                head = re.sub(r"\s+", " ",
                              (data or b"")[:160].decode("utf-8", "replace")).strip()
            except Exception:
                head = ""
            _append_event("upstream_err", "%s %s -> %d ct=%s body=%s"
                          % (self.command, p, int(status), ctype, head[:120]))
        except BaseException:
            pass

    def _proxy(self, extra_set_cookie=None):
        """反代 DSH：计时并记录逐请求日志（New API 风格使用详情）。"""
        self._resp_status = 0
        self._resp_bytes = 0
        _t0 = time.time()
        try:
            self._proxy_inner(extra_set_cookie)
        finally:
            try:
                _reqlog_record(self, _t0)
            except Exception:
                pass

    def _temp_dsh_denied(self, body):
        """临时会话的 DSH owner 级能力黑名单（R-57/R-58/R-63）。

        长期配对继续沿用「面板等价权限」的既有产品语义；这里只裁剪带签名
        temp 标记的 1 小时会话。URL 与 client-request 方法名两条通道同时覆盖，
        畸形/未知方法体 fail-closed，避免用非 JSON/嵌套 envelope 绕过。
        """
        try:
            secret = gate_state().get("link_secret")
            if not gate_cookie_is_temporary(self._gate_cookie_raw(), secret):
                return False
            from urllib.parse import urlsplit
            path = urlsplit(self.path or "/").path.lower()
            is_api = path.endswith("/api") or "/api/" in path
            denied_prefixes = (
                "/api/file", "/inspector/devtools/cdp", "/api/terminal",
                "/api/plugin-manager", "/api/plugin_manager", "/api/settings",
                "/api/credentials", "/open-in-app/open",
            )
            if any(path.startswith(p) or p in path for p in denied_prefixes):
                return True
            if body is None:
                return False
            try:
                obj = json.loads(body) if isinstance(body, (bytes, bytearray)) else body
            except Exception:
                return is_api  # 临时会话的 API 畸形 body 一律 fail-closed
            if not isinstance(obj, dict):
                return is_api
            candidates = []
            for key in ("method", "action", "endpoint"):
                if obj.get(key):
                    candidates.append(str(obj.get(key)))
            for key in ("request", "_request", "params", "payload"):
                sub = obj.get(key)
                if isinstance(sub, dict):
                    for sk in ("method", "action", "endpoint"):
                        if sub.get(sk):
                            candidates.append(str(sub.get(sk)))
            denied_methods = (
                "terminal/", "plugin-manager", "plugin_manager", "pluginmanager",
                "settings/mutate", "settings/replace", "credentials/",
                "workspace/delete", "workspace/archivesession", "session/delete",
                "open-in-app/open", "workspace.desktopfiles.open", "workspace/desktopfiles.open", "workspace/desktopfiles/open",
            )
            for method in candidates:
                norm = method.strip().lower()
                if any(norm.startswith(p) for p in denied_methods):
                    return True
            # 有 API body 但找不到方法名：不允许临时会话探到任意 RPC。
            return is_api and not candidates
        except Exception:
            # 判定本身出错时只拦临时会话，不影响长期会话与正常面板。
            try:
                secret = gate_state().get("link_secret")
                return gate_cookie_is_temporary(self._gate_cookie_raw(), secret)
            except Exception:
                return False

    def _proxy_set_source_headers(self, fwd_headers):
        """R-18：反代来源头不可由客户端自报，按信任链重新生成/剥离。

        远程请求一律覆盖为 _client_ip 已验证的来源；本机直连则剥离伪造的
        X-Real-IP/XFF，让插件 isLocalCall 保持「无转发头才是本机」语义。
        """
        incoming_real = self.headers.get("X-Real-IP")
        incoming_fwd = self.headers.get("X-Forwarded-For")
        ip = self._client_ip()
        if ip in ("127.0.0.1", "::1", "::ffff:127.0.0.1") and not incoming_real and not incoming_fwd:
            fwd_headers.pop("X-Real-IP", None)
            fwd_headers.pop("X-Forwarded-For", None)
        else:
            fwd_headers["X-Real-IP"] = ip
            fwd_headers["X-Forwarded-For"] = ip

    def _proxy_inner(self, extra_set_cookie=None):
        # URL 级高危面先行拦截（CDP/文件读/插件/终端/设置等），不能落在 304 后。
        if self._temp_dsh_denied(None):
            self._send_json(403, {"ok": False, "error": "临时会话不允许此操作，请使用长期配对或本机管理员"})
            return
        # 面板根 / 304 早退:60s 内同变体 If-None-Match 命中直接 304,
        # 省掉 DSH 全量生成(实测 0.45s/次)。kb/06 第 15 条:发送阶段客户端断开
        # (BrokenPipe 等)必须就地吞掉,否则线程静默死亡 → 公网 502 无日志。
        try:
            if not _DSH_REMOTE and self._html_304_shortcircuit(extra_set_cookie):
                return
        except (BrokenPipeError, ConnectionResetError, OSError):
            return
        except Exception:
            pass
        port = resolve_dsh()
        if not port:
            if _dsh_probe_state.get("reason") == "auth":
                self._send(502, "<h1>DSH 登录服务未就绪</h1><p>已连接到电脑，但 DSH 没有返回登录页。"
                                "请在电脑端打开远程助手的“连接体检”，检查官方认证服务和凭据锁。</p>",
                           headers=[("X-Gate-Diagnostic", "dsh_login_unavailable")])
                return
            self._send(502, "<h1>502</h1><p>已连接到电脑，但闸机暂时无法确认 DeepSeek 助手的 Web 服务。</p>"
                            "<p>请确认电脑上的助手已启动，稍后刷新。若持续出现，请在远程助手插件中导出诊断日志。</p>")
            return
        native = self._remote_prepare(port) if _DSH_REMOTE else None
        if _DSH_REMOTE and native is None:
            return
        body = None
        length = self.headers.get("Content-Length")
        if length:
            # H-02:请求体上限。超过上限不读、直接 413 并断连,
            # 防止攻击者用超大 Content-Length 把闸机内存灌满。
            # (1GB→256MB:只有面板大文件上传会走这里,而 APK 上传走专用端点
            # 独立限 200MB(_gate_app_apk_upload);256MB 已覆盖一切合法反代请求,
            # 把单请求内存峰值压回可控范围。)
            try:
                n = int(length)
            except ValueError:
                n = 0
            if n < 0:
                # 非法负值:rfile.read(n) 对负数是"读到 EOF",线程会一直挂到 75s 超时
                self.close_connection = True
                self._send(400, "<h1>400 Bad Request</h1>")
                return
            if n > MAX_PROXY_BODY_BYTES:
                self.close_connection = True
                self._send(413, "<h1>413 Payload Too Large</h1>")
                return
            body = self.rfile.read(n)
        elif "chunked" in str(self.headers.get("Transfer-Encoding") or "").lower():
            # 2026-12-20:chunked 请求体(官网 uid 反代转发浏览器流式 POST 的常态)。
            # 旧代码此处不读体 → 残留字节污染同连接的下一条请求行
            # (实测 501 Unsupported method ('{json}POST'),面板「预览版说明」点不动)。
            body = self._read_chunked_body(MAX_PROXY_BODY_BYTES)
            if body is None:
                self.close_connection = True
                self._send(400, "<h1>400 Bad Request</h1>")
                return
        # 标记请求体已消费:否则 _send 会按「未消费」补 Connection: close(见 auth.py)。
        if body is not None or not (self.headers.get("Content-Length")
                                    or self.headers.get("Transfer-Encoding")):
            self._req_body_consumed = True
        # RPC envelope 级拦截（terminal/create、plugin-manager、settings/mutate 等）。
        if body is not None and self._temp_dsh_denied(body):
            self._send_json(403, {"ok": False, "error": "临时会话不允许此操作，请使用长期配对或本机管理员"})
            return
        # 静态资源压缩缓存命中:内容寻址 URL + 客户端收 gzip + 本次不带 Set-Cookie。
        # 命中即回,不再碰 DSH 上游(省一次上游往返 + gzip 重压)。
        if not native and self.command == "GET" and not extra_set_cookie \
                and self._accepts_gzip():
            hit = GateHandler._asset_cache_get(self.path)
            if hit:
                etag = hit["etag"]
                inm = (self.headers.get("If-None-Match") or "").replace(" ", "")
                if inm and (inm == "*" or etag in inm.split(",")):
                    self.send_response(304)
                    self.send_header("Cache-Control",
                                     dict((k.lower(), v) for k, v in hit["headers"]).get("cache-control", "public"))
                    self.send_header("ETag", etag)
                    self.send_header("Vary", "Accept-Encoding")
                    self._flush_pending_cookies()   # A1:缓存命中也续期
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("Content-Length", str(len(hit["data"])))
                for k, v in hit["headers"]:
                    self.send_header(k, v)
                self._flush_pending_cookies()   # A1:缓存 200 也续期
                self.end_headers()
                self._resp_bytes = len(hit["data"])  # 逐请求日志字节数
                try:
                    self.wfile.write(hit["data"])
                except (BrokenPipeError, ConnectionResetError, OSError):
                    pass
                return
        conn = _upstream_acquire(port)
        fwd_headers = {}
        for k, v in self.headers.items():
            if k.lower() in self.HOP_HEADERS or k.lower() == "host":
                continue
            fwd_headers[k] = v
        self._proxy_set_source_headers(fwd_headers)
        # Host/Origin/Referer 无条件改写为 authority(kb/08 H-06 对齐 nginx 侧):DSH 的
        # dsh-auth Cookie 绑定 authority=127.0.0.1,Host 带端口(如本机直开 127.0.0.1:3080)
        # 时 authority 对不上 → 恒 401「reopen the URL」(2026-11-08 本机实测)。
        # ⚠️ 必须先按大小写无关删掉客户端自带的 host/origin/referer 再写规范键:
        # Node 反代(如 dsh-remote-server 的 uid 路径 proxyToPort)发来的是全小写
        # origin/_REFERER,Python 字典里 origin 与 Origin 是两个键,两个都转发会让
        # DSH 看到 "https://127.0.0.1, http://127.0.0.1" 双值 → isSameAuthorityOrigin
        # 解析失败 → 核心 API 全 403 forbidden(2026-11-09 手机端全面故障根因)。
        for _rw_key in [k for k in fwd_headers.keys()
                        if k.lower() in ("host", "origin", "referer")]:
            del fwd_headers[_rw_key]
        authority = "127.0.0.1:%d" % port if native else AUTHORITY
        fwd_headers["Host"] = authority
        fwd_headers["Origin"] = "http://%s" % authority
        fwd_headers["Referer"] = "http://%s/" % authority
        # 上游 keep-alive:池按端口分桶,DSH 换端口时 resolve_dsh 整池作废
        fwd_headers["Connection"] = "keep-alive"
        # 2026-11-07:边缘 Lua 改写 Cookie 时会同时保留原 Cookie 头和重写后的
        # Cookie 头(大小写不同,如 Cookie/cookie),两条都会原样转发到 DSH,
        # DSH 取其中一条 → 过期值复活 → 401。这里先把所有 Cookie 头合并成一份。
        try:
            _ck_merge = native[1] if native else "; ".join(
                seg for k, v in self.headers.items() if k.lower() == "cookie"
                for seg in (v or "").split(";") if seg.strip())
            for _ck_key in [k for k in fwd_headers.keys() if k.lower() == "cookie"]:
                del fwd_headers[_ck_key]
            if _ck_merge:
                fwd_headers["Cookie"] = _ck_merge
        except Exception:
            pass
        # 闸机已通过 2FA:自动注入 DSH 授权 Cookie。
        # 这样用户只需输入动态码,无需先走 dsh-auth.html 写入 Cookie。
        # 2026-11-07:请求自带的同名 DSH cookie 必须整体替换而非跳过——
        # App 端 restoreCookies 会把几天前的旧 dsh cookie 一并恢复,旧值对着
        # 已重启的 DSH web 恒 401,曾经"缺了才补"的策略让 App 端永远打不开面板。
        try:
            _st = {} if native else gate_state()
            _cn, _cv = _st.get("cookie_name"), _st.get("cookie_value")
            if _cn and _cv:
                _ck = fwd_headers.get("Cookie") or ""
                if _ck:
                    _keep = [p for p in _ck.split(";")
                             if p.strip() and not p.strip().startswith(_cn + "=")]
                    _ck = "; ".join(_keep)
                fwd_headers["Cookie"] = (_ck + "; " if _ck else "") + "%s=%s" % (_cn, _cv)
        except Exception:
            pass
        if native:
            # 上游逐设备登录：绝不附带代理、桌面或共享认证；外层插件路由仍需已验证的闸机会话。
            for key in list(fwd_headers):
                if key.lower() in ("authorization", "proxy-authorization", "x-bc-admin", "cookie",
                                    "if-none-match", "if-modified-since"):
                    del fwd_headers[key]
            if native[1]:
                fwd_headers["Cookie"] = native[1]
                if urllib.parse.urlsplit(self.path).path.startswith("/browserctl/api/"):
                    fwd_headers["Cookie"] += "; %s=%s" % (GATE_COOKIE, self._gate_cookie_raw())
        if body is not None:
            # 同理:客户端(尤其 Node 反代)的 content-length 是小写键,直接再写
            # 大写 Content-Length 会双值重复,先按大小写无关清干净再写。
            for _cl_key in [k for k in fwd_headers.keys() if k.lower() == "content-length"]:
                del fwd_headers[_cl_key]
            fwd_headers["Content-Length"] = str(len(body))
        # ---- 上游请求:发送/响应分阶段失败处理(2026-12-15,工单 T-20261215-0b7be1)----
        # 池化连接可能已被上游静默关闭(探测后 FIN 才到)。两种失败分开对待:
        #   request() 失败 = 请求字节未发出(或未进上游),任何方法原样重发都无副作用;
        #   getresponse() 失败 = 请求可能已被上游处理,只对幂等的 GET/HEAD 整发重试
        #   一次,POST 等带副作用方法维持 502 绝不重复执行(2026-11-07 语义不变)。
        # 背景:启动爆发期 ~30 并发里 3 个 POST 撞上池内失效连接各吃一个 502
        # (53B「上游连接已失效」),前端虽自愈但观感是「报错」。
        try:
            conn.request(self.command, self.path, body=body, headers=fwd_headers)
        except (OSError, http.client.HTTPException):
            try:
                conn.close()
            except Exception:
                pass
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=600)
            try:
                conn.request(self.command, self.path, body=body, headers=fwd_headers)
            except (OSError, http.client.HTTPException) as e2:
                _upstream_release(port, conn, reusable=False)
                self._send(502, "<h1>502</h1><p>助手服务暂时无法访问（%s），请稍后重试；"
                                "若持续出现，请在电脑端确认 DeepSeek 助手已启动。</p>"
                                % self._upstream_err_hint(e2))
                return
        try:
            resp = conn.getresponse()
        except (OSError, http.client.HTTPException):
            try:
                conn.close()
            except Exception:
                pass
            if self.command not in ("GET", "HEAD"):
                self._send(502, "<h1>502</h1><p>上游连接已失效,请重试。</p>")
                return
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=600)
            try:
                conn.request(self.command, self.path, body=body, headers=fwd_headers)
                resp = conn.getresponse()
            except (OSError, http.client.HTTPException) as e2:
                _upstream_release(port, conn, reusable=False)
                self._send(502, "<h1>502</h1><p>助手服务暂时无法访问（%s），请稍后重试；"
                                "若持续出现，请在电脑端确认 DeepSeek 助手已启动。</p>"
                                % self._upstream_err_hint(e2))
                return
        if native and resp.status == 401:
            self._remote_rejected(*native)
            if self._is_panel_root():
                resp.close()
                _upstream_release(port, conn, reusable=False)
                self._remote_login_page()
                return
        streaming = False
        resp_headers = []
        upstream_len = 0
        for k, v in resp.getheaders():
            lk = k.lower()
            if native and lk == "set-cookie":
                continue
            if lk in self.HOP_HEADERS:
                if lk == "transfer-encoding" and "chunked" in v.lower():
                    streaming = True
                if lk == "content-length":
                    try:
                        upstream_len = int(v)
                    except ValueError:
                        upstream_len = 0
                continue
            if lk == "content-type" and "event-stream" in v.lower():
                streaming = True
            resp_headers.append((k, v))
        if upstream_len > MAX_RESPONSE_BYTES:
            streaming = True  # 超大响应改流式透传,防一次性读入内存
        # DSH 对 /assets/*.js 是用 chunked 返回的,不这么处理就会被判成流式,
        # 于是既不走 _maybe_gzip(隧道里白跑 1.2 MB 未压缩字节),也算不出 ETag。
        # 这些是构建产物(≤1 MB 级),读全量安全;超过 MAX_CACHEABLE_BYTES 仍流式。
        if streaming and resp.status == 200 and self._cache_policy(self.path) \
                and (not upstream_len or upstream_len <= self.MAX_CACHEABLE_BYTES):
            streaming = False
        # PWA:面板根 HTML 要注入 manifest/apple-touch 标签,强制非流式读全量
        # (HTML 是 ≤1 MB 级;超上限仍走流式,那次就不注入,功能不受影响)。
        panel_root_html = (resp.status == 200 and self._is_panel_root()
                           and "text/html" in dict((k.lower(), v) for k, v in resp_headers).get("content-type", ""))
        if streaming and panel_root_html \
                and (not upstream_len or upstream_len <= self.MAX_CACHEABLE_BYTES):
            streaming = False
        # 移动端工具条(返回/视口调整)也注入到非根 HTML 页面,不只是面板首页
        is_html_doc = (resp.status == 200
                       and "text/html" in dict((k.lower(), v) for k, v in resp_headers).get("content-type", "")
                       and not panel_root_html)
        if streaming and is_html_doc \
                and (not upstream_len or upstream_len <= self.MAX_CACHEABLE_BYTES):
            streaming = False
        # JSON API 收敛(2026-12-12,kb/07 §7.9):DSH 对 /api/* JSON 接口也用 chunked
        # 返回,按上面的判定会一路流式透传——session/page 3.3MB 未压缩裸奔,弱网
        # (~150KB/s)单次会话历史加载 ≈25s。读全量交给 _maybe_gzip(application/json
        # 已在压缩白名单,实测 3.28MB→0.87MB),弱网降到 ≈6s。上限 16MB:观测最大
        # 3.3MB,超限(已知长度)仍流式,旧行为不变;读全量本身仍受 64MB 封顶保护。
        # 不碰 event-stream(SSE 保活依赖流式)与非 200 错误响应;JSON API 不在
        # _cache_policy 辖区,无 ETag/缓存副作用。
        is_json_api = (resp.status == 200
                       and "application/json" in dict((k.lower(), v) for k, v in resp_headers).get("content-type", ""))
        if streaming and is_json_api \
                and (not upstream_len or upstream_len <= self.MAX_JSON_BUFFER_BYTES):
            streaming = False
        # SSE 并发上限:必须在发头之前判定,超限直接 503
        rh = dict((k.lower(), v) for k, v in resp_headers)
        sse_mode = ("event-stream" in rh.get("content-type", "") and not rh.get("content-encoding"))
        global _sse_active
        _sse_dev = ""
        if sse_mode:
            try:
                _sse_dev = self._gate_active_dev() or ""
            except BaseException:
                _sse_dev = ""
            with _gate_lock:
                if _sse_active >= MAX_SSE_CONCURRENT:
                    if GateHandler._sse_saturated_since <= 0.0:
                        GateHandler._sse_saturated_since = time.time()
                    _upstream_release(port, conn, reusable=False)  # 响应未消费,不可回池
                    self._send(503, "SSE 连接暂时占满,几十秒内自动释放,请稍后重试", "text/plain")
                    return
                if _sse_dev and _sse_per_dev.get(_sse_dev, 0) >= MAX_SSE_PER_DEV:
                    _upstream_release(port, conn, reusable=False)
                    self._send(429, "本设备的实时连接数已达上限(%d),请关闭多余标签页/窗口后重试"
                               % MAX_SSE_PER_DEV, "text/plain")
                    return
                _sse_active += 1
                if _sse_dev:
                    _sse_per_dev[_sse_dev] = _sse_per_dev.get(_sse_dev, 0) + 1
                GateHandler._sse_conns.add(self)
                GateHandler._sse_saturated_since = 0.0
        # 非流式:先读全量,再按准确 Content-Length 发头(顺序不能反,否则帧错位)
        data = None
        cache_ctl = None
        etag = None
        if not streaming:
            # 有界读(2026-11-08 审计 P2):上游 Content-Length 未知(chunked)时,
            # 上面缓存面板/HTML 分支的 (not upstream_len or ...) 恒真 → 会无条件
            # resp.read() 把整个响应读进内存。改为分块累计,超过 MAX_RESPONSE_BYTES
            # (64MB,与非流式/流式分界同一条线,注释见常量定义处)立即中止:
            # 上游连接关闭不回池、客户端回 502(与既有错误页同风格)、记一条事件。
            # 已知长度超限的响应在前面的 upstream_len > MAX_RESPONSE_BYTES 分支
            # 已改判流式透传,不会走到这里。
            parts = []
            total = 0
            over_limit = False
            while True:
                chunk = resp.read(262144)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_RESPONSE_BYTES:
                    over_limit = True
                    break
                parts.append(chunk)
            if over_limit:
                _upstream_release(port, conn, reusable=False)
                # 日志只记路径,不带 ?k=/at= 等 query(与本文件异常兜底同一脱敏口径)
                _p = urllib.parse.urlsplit(self.path).path
                _append_event("error", "上游响应超过 %dMB 上限,中止转发 %s %s"
                              % (MAX_RESPONSE_BYTES // (1024 * 1024), self.command, _p))
                self._send(502, "<h1>502</h1><p>上游响应超过 %dMB 上限,已中止转发。</p>"
                           % (MAX_RESPONSE_BYTES // (1024 * 1024),))
                return
            data = b"".join(parts)
            # 上游(DSH/插件)返回 4xx/5xx:把拦截层与响应体摘要记进事件环,
            # 诊断导出可直读(见 _note_upstream_error 注释,2026-12-18)。
            if resp.status >= 400 and not native:
                self._note_upstream_error(resp.status, resp_headers, data)
            if panel_root_html:
                data = self._inject_pwa_tags(data)  # 在压缩前注入,ETag 才覆盖注入后的字节
            elif is_html_doc:
                data = self._inject_pwa_tags(data, toolbar_only=True)  # 非根页面只注工具条
            if resp.status == 200:
                cache_ctl = self._cache_policy(self.path)
                # 本次响应要种设备 Cookie(2FA-off 首次登记):内容与常规请求不同,不缓存不 304
                if cache_ctl and extra_set_cookie:
                    cache_ctl = None
            if panel_root_html and self._root_cache_separated():
                # 这条协议的可缓存根页必须是无会话元数据的纯文档。bc-ws 由
                # App 在交付 HTML 前经 no-store /ws-ticket 换发；bc-gate 滑动
                # 续期由 push-poll / ws-ticket 承担，不能藏进系统 HTTP 缓存。
                resp_headers = [(k, v) for k, v in resp_headers
                                if k.lower() != "set-cookie"]
                # 即使本次 extra_set_cookie 令 cache_ctl=None（2FA-off 补建会话），
                # 也必须声明能力，让 App 先独立换 bc-ws；否则首屏 WS 必 403。
                if not any(k.lower() == "x-dsh-root-cache" for k, _ in resp_headers):
                    resp_headers.append(("X-Dsh-Root-Cache", "separated-v1"))
            data = self._maybe_gzip(data, resp_headers)  # 先压缩:ETag 必须对应真实发出的字节
            if native:
                cache_ctl = None  # 不按 UA 共享认证后的文档、身份相关资源或 304
            if cache_ctl:
                etag = '"%s"' % hashlib.sha1(data).hexdigest()[:20]
                # 记录最近一次真实拉取的根页面 ETag,供 _html_304_shortcircuit 早退;
                # 304 完整链路与 200 两种出口都经过这里,缓存时间戳随之刷新
                if panel_root_html:
                    self._html_304_record(etag, self._accepts_gzip())
                inm = (self.headers.get("If-None-Match") or "").replace(" ", "")
                if inm and (inm == "*" or etag in inm.split(",")):
                    # 命中:304 零字节正文,强制刷新也只花一个 RTT(keep-alive 保持)
                    self.send_response(304)
                    self.send_header("Cache-Control", cache_ctl)
                    self.send_header("ETag", etag)
                    self.send_header("Vary", "Accept-Encoding")
                    if panel_root_html or is_html_doc:
                        # App(无工具条)与浏览器(有工具条)注入的 HTML 不同,缓存条目按 UA 分开
                        self.send_header("Vary", self._root_vary())
                        if self._root_cache_separated():
                            self.send_header("X-Dsh-Root-Cache", "separated-v1")
                    self._flush_pending_cookies()   # A1:完整链路 304 也续期
                    self.end_headers()
                    _upstream_release(port, conn, reusable=True)
                    return
                # 上游的 no-store / 过期头一律覆盖掉,否则浏览器还是不敢缓存
                resp_headers = [(k, v) for k, v in resp_headers
                                if k.lower() not in ("cache-control", "expires", "pragma")]
                resp_headers.append(("Cache-Control", cache_ctl))
                resp_headers.append(("ETag", etag))
                if panel_root_html or is_html_doc:
                    resp_headers.append(("Vary", self._root_vary()))
                elif not any(k.lower() == "vary" for k, _ in resp_headers):
                    resp_headers.append(("Vary", "Accept-Encoding"))
                # 内容寻址静态资源(非面板根、非注入过工具条的 HTML)存进压缩缓存
                if not panel_root_html and not is_html_doc and self.command == "GET" and not extra_set_cookie:
                    self._asset_cache_put(self.path, resp_headers, data, etag)
        elif resp.status == 200 and not native:
            # 流式(chunked)响应拿不到完整正文,算不了 ETag,但缓存头照样能给:
            # DSH 的 /assets/* 就是 chunked 返回的,不给头的话只能靠 nginx 兜。
            cache_ctl = self._cache_policy(self.path)
            if cache_ctl:
                resp_headers = [(k, v) for k, v in resp_headers
                                if k.lower() not in ("cache-control", "expires", "pragma")]
                resp_headers.append(("Cache-Control", cache_ctl))
                if not any(k.lower() == "vary" for k, _ in resp_headers):
                    resp_headers.append(("Vary", "Accept-Encoding"))
        # 下游 keep-alive:HTTP/1.1 下不强制断开,由 BaseHTTPRequestHandler 按请求的
        # Connection 头决定(客户端发 close 才断)。非流式有准确 Content-Length、
        # 流式有 chunked 终止符,两种帧格式都支持复用,不会再出现"响应帧错位"。
        stream_drained = False
        if native:
            resp_headers = [(k, v) for k, v in resp_headers if k.lower() not in ("cache-control", "etag", "expires")]
            resp_headers.append(("Cache-Control", "private, no-store"))
        self.send_response(resp.status)
        if streaming:
            self.send_header("Transfer-Encoding", "chunked")
        else:
            self.send_header("Content-Length", str(len(data)))
        for k, v in resp_headers:
            if k.lower() == "content-length":
                continue
            self.send_header(k, v)
        if extra_set_cookie:
            self.send_header("Set-Cookie", extra_set_cookie)
        for _c in getattr(self, "_pending_set_cookies", []):
            self.send_header("Set-Cookie", _c)
        self.end_headers()
        try:
            if streaming:
                # SSE 空闲保活:静默 25s 注入 ': keepalive' 注释帧,防中间链路掐死流。
                # 三条护栏:仅 event-stream、流式(无 content-length)、上游未压缩。
                write_lock = threading.Lock()
                stream_done = threading.Event()

                def _sse_keepalive():
                    while not stream_done.wait(SSE_KEEPALIVE_SECONDS):
                        frame = b": keepalive\n\n"
                        try:
                            with write_lock:
                                if stream_done.is_set():
                                    break
                                self.wfile.write(("%x\r\n" % len(frame)).encode() + frame + b"\r\n")
                                self.wfile.flush()
                        except (BrokenPipeError, ConnectionResetError, OSError):
                            break

                if sse_mode:
                    threading.Thread(target=_sse_keepalive, daemon=True).start()
                try:
                    while True:
                        chunk = resp.read(65536)
                        if not chunk:
                            stream_drained = True
                            break
                        self._resp_bytes += len(chunk)  # 逐请求日志字节数
                        with write_lock:
                            self.wfile.write(("%x\r\n" % len(chunk)).encode() + chunk + b"\r\n")
                            self.wfile.flush()
                    stream_done.set()  # 先停保活再发终止符,防止终止符后出现游离帧
                    with write_lock:
                        self.wfile.write(b"0\r\n\r\n")
                except (BrokenPipeError, ConnectionResetError, OSError):
                    pass
                finally:
                    stream_done.set()
            else:
                stream_drained = True
                self._resp_bytes = len(data)  # 逐请求日志字节数
                self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            if sse_mode:
                with _gate_lock:
                    GateHandler._sse_conns.discard(self)
                    _sse_active = max(0, _sse_active - 1)
                    if _sse_dev:
                        _n = _sse_per_dev.get(_sse_dev, 0) - 1
                        if _n > 0:
                            _sse_per_dev[_sse_dev] = _n
                        else:
                            _sse_per_dev.pop(_sse_dev, None)  # 归零即删，防字典无界增长
                    GateHandler._sse_saturated_since = 0.0
            # 上游连接:响应体已完整消费才能回池;客户端中途断开(未排干)一律关闭
            _upstream_release(port, conn, reusable=not streaming or stream_drained)
    # ---- 本机管理员授权的回环 HTTP 只读预览 ----

    def _gate_local_fail(self, code, message, kind):
        self._send_json(code, {"ok": False, "error": message}, headers=[
            ("Cache-Control", "no-store"),
            ("X-Gate-Local", "1"),
            ("X-Gate-Local-Error", kind),
        ])

    def _gate_local_acquire(self):
        global _local_port_active
        with _local_port_lock:
            if _local_port_active >= LOCAL_PORT_MAX_CONCURRENT:
                return False
            _local_port_active += 1
            return True

    def _gate_local_release(self):
        global _local_port_active
        with _local_port_lock:
            _local_port_active = max(0, _local_port_active - 1)

    def _gate_local_ports_admin(self):
        """GET 列表；POST ?port=N&enabled=1|0 增删。写操作 CSRF 由路由层把关。"""
        if not self._is_admin_call():
            self._gate_local_fail(403, "仅限本机管理员管理本机端口预览", "auth")
            return
        if self.command == "GET":
            self._send_json(200, {"ok": True, "grants": _local_port_public_grants()}, headers=[
                ("Cache-Control", "no-store"), ("X-Gate-Local", "1")])
            return
        if self.command != "POST":
            self._gate_local_fail(405, "仅支持 GET/POST", "denied")
            return
        from urllib.parse import parse_qs, urlsplit
        try:
            q = parse_qs(urlsplit(self.path).query)
            port = (q.get("port") or [""])[0]
            enabled = (q.get("enabled") or [""])[0]
            if enabled not in ("0", "1"):
                raise ValueError("enabled 必须为 0 或 1")
            grants = _local_port_set_grant(port, enabled == "1")
            self._send_json(200, {"ok": True, "enabled": enabled == "1", "grants": grants},
                            headers=[("Cache-Control", "no-store"), ("X-Gate-Local", "1")])
        except ValueError as e:
            self._gate_local_fail(400, str(e), "denied")
        except BaseException:
            self._gate_local_fail(500, "本机端口授权保存失败", "upstream")

    def _gate_local_port(self, port, upstream_path):
        """只读代理 127.0.0.1:port。鉴权/授权全部先于任何上游连接。

        设备签名仍由 _serve_gate 的统一中间件校验；本端点不得加入 _SIG_EXEMPT。
        首版仅 GET/HEAD，不做 POST、WS、透明登录态或自动重定向跟随。
        """
        from urllib.parse import urlsplit
        if self.command not in ("GET", "HEAD"):
            self._gate_local_fail(405, "本机预览仅支持 GET/HEAD", "denied")
            return
        connection = (self.headers.get("Connection") or "").lower()
        if "upgrade" in connection or self.headers.get("Upgrade"):
            self._gate_local_fail(501, "本机只读预览不支持 WebSocket", "denied")
            return
        try:
            content_length = int(self.headers.get("Content-Length") or 0)
        except (TypeError, ValueError):
            content_length = -1
        if content_length != 0 or self.headers.get("Transfer-Encoding"):
            self._gate_local_fail(400, "只读预览不接受请求体", "denied")
            return
        if not (self._gate_ok() or self._is_admin_call()):
            self._gate_local_fail(401, "未通过验证", "auth")
            return
        number = _local_port_number(port)
        if number is None or _local_port_reserved(number):
            # 已配对设备就是授权边界，不再要求逐端口手工配置。
            # 仅闸机/DSH 自身端口永拒；此处绝不创建 HTTPConnection。
            self._gate_local_fail(403, "该端口属于闸机或 DSH 自身，不能作为本机预览目标", "denied")
            return
        try:
            parsed_target = urlsplit(upstream_path)
            # __bc_panel 只是远程适配器的返回上下文，不能泄漏给本机应用。
            clean_query = "&".join(
                part for part in parsed_target.query.split("&")
                if part and not part.startswith("__bc_panel="))
            target = _local_port_upstream_target(
                parsed_target.path + (("?" + clean_query) if clean_query else ""))
        except ValueError:
            self._gate_local_fail(400, "本机预览路径不合法", "denied")
            return
        if not self._gate_local_acquire():
            self._gate_local_fail(503, "本机预览连接数已满，请稍后重试", "upstream")
            return

        conn = None
        try:
            request_headers = _local_port_request_headers(self.headers, number)
            conn = http.client.HTTPConnection("127.0.0.1", number, timeout=LOCAL_PORT_TIMEOUT)
            conn.request(self.command, target, body=None, headers=request_headers)
            response = conn.getresponse()
            raw_headers = response.getheaders()
            content_type = response.getheader("Content-Type") or "application/octet-stream"
            content_encoding = (response.getheader("Content-Encoding") or "").strip().lower()
            if content_encoding not in ("", "identity"):
                raise ValueError("upstream returned unsupported content encoding")

            document_path = urlsplit(target).path or "/"
            text_kind = _local_port_text_type(content_type)
            if self.command == "HEAD":
                body = b""
            else:
                limit = LOCAL_PORT_MAX_TEXT_BYTES if text_kind else LOCAL_PORT_MAX_BODY_BYTES
                try:
                    body = _local_port_read_body(response, limit)
                except ValueError:
                    self._gate_local_fail(502, "本机服务响应超过预览上限", "upstream")
                    return

            if response.status == 200 and text_kind == "html" and self.command != "HEAD":
                body = _local_port_rewrite_html(body, document_path, number, _REMOTE_URL_ADAPTER_TAG)
            elif response.status == 200 and text_kind == "css" and self.command != "HEAD":
                body = _local_port_rewrite_css(body.decode("utf-8", "replace"),
                                               document_path, number).encode("utf-8")

            response_headers = _local_port_response_headers(raw_headers, document_path, number)
            filtered = []
            for name, value in response_headers:
                key = (name or "").lower()
                if key in ("content-type", "cache-control", "expires", "pragma"):
                    continue
                if text_kind and key in ("etag", "content-md5", "digest", "last-modified"):
                    continue
                if key == "www-authenticate":
                    # 不让本机服务把认证挑战投到面板域；远程 Cookie 也从未回传。
                    continue
                filtered.append((name, value))
            filtered.extend([
                ("Cache-Control", "no-store"),
                ("X-Gate-Local", "1"),
                ("X-Content-Type-Options", "nosniff"),
            ])
            if response.status >= 400:
                filtered.append(("X-Gate-Local-Error", "upstream"))
            self._send(response.status, body, content_type, headers=filtered)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except BaseException as e:
            if not getattr(self, "_responded", False):
                self._gate_local_fail(502, "本机服务连接或读取失败: " + type(e).__name__, "upstream")
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
            self._gate_local_release()
    # ---- 闸机端点 ----

    PAIR_PAGE = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DSH 远程助手 · 配对</title><style>
body{margin:0;padding:16px 0;box-sizing:border-box;font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif;
background:#151517;color:#e7e9ee;display:flex;align-items:center;justify-content:center;min-height:100vh}
.box{width:min(340px,92vw);padding:24px 22px;box-sizing:border-box;border:1px solid #2a2c33;border-radius:14px;background:#1b1d22;text-align:center}
h1{font-size:16px;margin:0 0 8px;line-height:1.4}p{color:#8b8f98;font-size:13px;line-height:1.65;margin:0 0 16px;word-break:break-word}
.actions{display:flex;flex-direction:column;gap:10px}
.btn{display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:100%%;min-height:44px;padding:10px 16px;border-radius:10px;font-family:inherit;font-size:14px;line-height:1.3;text-decoration:none;cursor:pointer;border:1px solid transparent}
.btn-primary{background:#3d7eff;color:#fff}
.btn-secondary{background:#262932;color:#dfe3ea;border-color:#3a3f4b}
.btn:active{opacity:.82}
</style></head><body><div class="box"><h1 id="pairTitle">%s</h1><p id="pairDetail">%s</p>%s</div></body></html>"""

    def _is_loopback_call(self):
        """双门禁:本机直连(loopback)且未经 Nginx 隧道转发。
        经隧道进来的请求即使源被终结成 127.0.0.1,Nginx 也必然带上
        X-Real-IP/X-Forwarded-For 头——见头即拒,公网永远创建不了 grant。"""
        ip = self._client_ip()
        if ip not in ("127.0.0.1", "::1", "::ffff:127.0.0.1"):
            return False
        if self.headers.get("X-Real-IP") or self.headers.get("X-Forwarded-For"):
            return False
        return True

    def _is_admin_call(self):
        """本机直连 **且** 持有本地管理令牌 = 管理员。

        以前「loopback 即管理员」:本机任何进程(其它用户的程序、沙箱里跑的其他
        智能体会话)都能生成不限次数的引导链接、改推送开关、读 TOTP 明文密钥。
        现在这些特权端点额外要求 X-BC-Admin 头(或 ?at= 查询参数),令牌在
        browserctl_admin_token(0600),由闸机启动时创建、插件/CLI 读取后带上。
        令牌文件缺失时**拒绝**(fail-closed),不退回旧行为。"""
        if not self._is_loopback_call():
            return False
        want = admin_token(create=False)
        if not want:
            return False
        got = (self.headers.get("X-BC-Admin") or "").strip()
        if not got:
            try:
                from urllib.parse import urlsplit, parse_qs
                got = (parse_qs(urlsplit(self.path).query).get("at") or [""])[0].strip()
            except Exception:
                got = ""
        return bool(got) and hmac.compare_digest(got, want)

    # 有副作用的端点:集中在这里做 CSRF 判定(路由入口一处,避免每个端点各写一遍)
    _CSRF_GUARDED = ("/notify", "/push-config", "/blacklist", "/blacklist/remove",
                     "/kick", "/kick-all", "/verify", "/session-days", "/computer-name",
                     "/sig-toggle", "/local-ports",
                     "/app/release-config", "/app/apk/upload", "/app/apk/delete")

    def _csrf_ok(self):
        """H-03:写操作的 CSRF 防护。

        bc-gate 是 SameSite=Lax:跨站子资源(<img>/fetch)本来就带不上 Cookie,
        剩下的唯一入口是**顶层导航**——受害者点一个链接就会带上 Cookie 发 GET。
        这里用浏览器自己发的 Sec-Fetch-* 判定,Referer 兜底:

        - Sec-Fetch-Site: cross-site            → 拒绝(典型 CSRF)
        - Sec-Fetch-Site: same-origin/same-site → 放行
        - 没有 Sec-Fetch 头(老浏览器)时看 Referer 主机是否白名单
        - 两者都没有(本机 curl/CLI/智能体) → 放行:那条路径已要求管理令牌
        """
        sfs = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
        if sfs:
            return sfs in ("same-origin", "same-site", "none")
        ref = self.headers.get("Referer") or ""
        if not ref:
            return True
        try:
            from urllib.parse import urlsplit
            host = (urlsplit(ref).hostname or "").lower()
        except Exception:
            return False
        # Referer 主机白名单:官方域名 + 本机;自建部署用 BC_SERVER_ORIGIN 追加
        # 自己的公网域名(逗号分隔),否则老浏览器(无 Sec-Fetch 头)的写操作会被误拒。
        allowed = {"remote.ymzcc.com", "127.0.0.1", "localhost", "::1"}
        extra = (os.environ.get("BC_SERVER_ORIGIN") or "").strip()
        if extra:
            allowed.update(h.strip().lower() for h in extra.split(",") if h.strip())
        return host in allowed

    def _pair_url(self, grant, kind="pair"):
        st = read_state()
        # 绝不回退写死端口:端口没分配说明隧道没起来,此时生成 /p/17901/ 的码会指向
        # 别人(作者)的机器,扫码必然 502。宁可报错,也不给一条假链接。
        port = int(st.get("remote_port") or 0)
        if port <= 0:
            raise SystemExit("尚未建立隧道(远端端口未分配),无法生成配对链接;\n"
                             "请先在插件里登录官方账号并启动隧道")
        # 端口有值 != 隧道通了:frpc 可能在无限重试(服务器地址错/端口被旧会话占用/token 失效)。
        # 这种状态下出码,手机配对成功但打开面板 502 —— 必须先把真实原因告诉用户。
        ok, why = _tunnel_ready_or_reason()
        if not ok:
            raise SystemExit(why)
        # kind 参数让 App 扫码时能识别这张码是「临时配对」还是「长期配对」:
        # pair      → 一次性会话(App 不保存 Cookie,关掉需重扫)
        # long_pair → 登记设备,App 保存 Cookie,下次免扫码直连
        # 实例标识(2026-11-29 防呆):同一账号可能有多个闸机副本同时在线(如
        # 生产位 3080 + 工作区测试 3081),服务器注册表按 uid 只登记一个端口,
        # claim 可能被路由到另一台副本——那台没有这个 grant,旧逻辑只会回
        # "配对链接已失效"误导用户反复重扫。把生成机的 remote_port 写进 URL,
        # claim 侧就能明确回 wrong_instance(见 _gate_pair_claim)。
        # 电脑名(2026-12-18):出码 URL 带上 name=,App 扫码后设备列表直接显示
        # 电脑名,不再全是「我的电脑」。优先面板设置的自定义名,缺省 Windows 主机名。
        # 旧 App 不认识该参数会忽略;网页/闸机 claim 侧只读 g/kind/inst,同样无感。
        try:
            cname = str((st.get("settings") or {}).get("computer_name") or "").strip()
        except Exception:
            cname = ""
        if not cname:
            cname = _gate_hostname()
        url = ("https://%s/p/%d/browserctl-gate/pair/claim?g=%s&kind=%s&inst=%d"
               % (public_host(), port, grant, kind, port))
        if cname:
            from urllib.parse import quote
            url += "&name=" + quote(cname, safe="")
        return url

    def _gate_pair_create(self):
        if not self._is_admin_call():
            self._send_json(403, {"ok": False, "error": "配对创建仅限本机管理员调用"})
            return
        # 支持 ?ttl=long → 手机 App 长期配对(7 天有效,签发 30 天 bc-gate cookie)
        # 支持 ?uses=N   → 该码可被扫码次数(默认 1;本地面板扫码后自动换码)
        long_pair = False
        uses = 1
        try:
            from urllib.parse import urlsplit, parse_qs
            q = parse_qs(urlsplit(self.path).query)
            long_pair = (q.get("ttl") or [""])[0].lower() in ("long", "7d")
            uses = int((q.get("uses") or ["1"])[0])
        except Exception:
            long_pair = False
        # 本机实例标识(2026-11-29):面板卡片可展示,方便和 App 报错里的实例对照
        try:
            inst = int((read_state() or {}).get("remote_port") or 0)
        except Exception:
            inst = 0
        if long_pair:
            grant = pair_create_long()
            try:
                url = self._pair_url(grant, kind="long_pair")
            except SystemExit as e:
                # 隧道类失败带上 tunnel 字段(2026-12-02):插件据此区分「自愈中,值得
                # 等待」与「没人会修,直接把错误和重建按钮摆出来」,不再只凭错误文案猜。
                self._send_json(409, _pair_fail_payload(str(e)))
                return
            self._send_json(200, {"ok": True, "url": url,
                                  "ttl": LONG_PAIR_GRANT_TTL, "long": True,
                                  "uses": 1, "remaining": 1, "grant": grant, "kind": "long_pair",
                                  "inst": inst})
            return
        grant = pair_create(uses=uses)
        try:
            url = self._pair_url(grant, kind="pair")
        except SystemExit as e:
            self._send_json(409, _pair_fail_payload(str(e)))
            return
        self._send_json(200, {"ok": True, "url": url,
                              "ttl": PAIR_GRANT_TTL, "uses": uses,
                              "remaining": uses, "grant": grant, "kind": "pair",
                              "inst": inst})

    def _gate_pair_status(self):
        """查询配对码剩余次数(本地面板轮询:检测到有人扫码 → 自动换码)。"""
        if not self._is_admin_call():
            self._send_json(403, {"ok": False, "error": "仅限本机管理员调用"})
            return
        from urllib.parse import urlsplit, parse_qs
        try:
            q = parse_qs(urlsplit(self.path).query)
            grant = (q.get("g") or [""])[0]
        except Exception:
            grant = ""
        if not grant:
            self._send_json(400, {"ok": False, "error": "缺少 g 参数"})
            return
        self._send_json(200, pair_status(grant))

    def _issue_cookie_and_redirect(self, session_only=False):
        """铸 DSH 签名 Cookie(配对 claim / 引导 bootstrap 共用)。
        2FA 开启:直接展示 2FA 登录页(与 Claude Remote 一致,裸 URL 未验证时什么都不显示);
        2FA 关闭:免动态码,302 跳到面板根 —— 裸 URL 仍要求携带此 Cookie 才放行,不公开泄漏。
        session_only=True:临时配对被手机 App 扫到,只签发短时(1 小时)DSH cookie——
        App 即使把 Cookie 存下来,payload 的 expiresAt 很快过期,下次打开仍需重扫,
        杜绝"临时链接被 App 长期占用"。"""
        headers = [("Referrer-Policy", "no-referrer")]
        if _DSH_REMOTE:
            # 外层配对只建立闸机会话；官方登录另由所有者确认，绝不在此签发或转交。
            st = gate_state()
        else:
            days = TEMP_APP_COOKIE_HOURS / 24.0 if session_only else _session_days()
            name, value, _ = mint_cookie(days=days)
            cookie = "%s=%s; path=/;%s SameSite=Lax; max-age=%d" % (
                name, value, self._cookie_secure(), int(days * 86400))
            st = update_state(lambda s: s.update({"cookie_name": name, "cookie_value": value}))
            headers.insert(0, ("Set-Cookie", cookie))
        # 配对 claim / 引导链接同时种 bc-gate 会话:否则 enforce_dev_sig 开启时,
        # 第一次面板请求就被引导页拦下,而引导页没有 bc-gate cookie,
        # /dev-bind 必然 400「无法识别设备身份」→ 扫码后永远循环(2026-11-18 审计)。
        # 2026-12-12(工单 T-20261212-b3c510 复盘):「302 成功形态但没带 bc-gate」
        # 有两种成因,旧代码一个静默一个只落 fwd.log,工单里完全不可见——
        #   a) state 缺 link_secret:直接跳过,零痕迹;
        #   b) 铸会话途中抛异常:只 print 到本地日志。
        # 两者现在都记事件(管理端「日志」页签可见)+ 在响应头挂
        # X-Gate-Claim-Err: bc_gate_mint_failed,App 据此给「电脑端内部异常」
        # 文案(修复动作=重启电脑端浏览器控制),不再让用户重扫死循环;旧 App 忽略该头。
        bc_err = ""
        try:
            secret = st.get("link_secret")
            if not secret:
                bc_err = "no_link_secret"
                try:
                    _append_event("pair", "claim/bootstrap 未种 bc-gate: state 缺 link_secret(响应无会话凭据)")
                except Exception:
                    pass
            else:
                old_dev = self._gate_active_dev()
                dev = old_dev if (old_dev and old_dev not in _gate_kicked_set()) else _secrets.token_hex(8)
                ip = self._client_ip()
                ua = self.headers.get("User-Agent", "")[:200]
                now = time.time()
                with _gate_lock:
                    _sessions[dev] = {
                        "ip": ip, "ua": ua,
                        "name": _friendly_device_name(ua),
                        "kind": "app" if self._is_app_ua() else "web",
                        # 配对 grant 是管理员当面生成的一次性授权,允许首次登记公钥
                        "_fresh_pair": True,
                        # 做实 2FA(G10,防呆排查 2026-12-18):claim 铸的会话在动态码
                        # 通过前不给面板权限(2FA 开启时);关闭时免动态码=已验证。
                        "verified": not bool(st.get("totp_enabled")),
                        "temp": bool(session_only),
                        "since": now, "ts": now}
                with _gate_lock:
                    _sess_snapshot = dict(_sessions.get(dev) or {})
                _device_ensure(dev, _sess_snapshot)
                _dump_sessions()
                max_age = (TEMP_APP_COOKIE_HOURS * 3600 if session_only
                           else _gate_max_age())
                bc = gate_mint_cookie(secret, dev, ip, ua,
                                      max_age=max_age, temp=session_only)
                headers.append(("Set-Cookie",
                                "%s=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Lax%s"
                                % (GATE_COOKIE, bc, max_age, self._cookie_secure())))
        except Exception as e:
            bc_err = "mint_failed"
            # 配对主流程不能被设备登记失败拖死:至少 DSH cookie 已下发,便于排查
            print("[gate] claim 种 bc-gate 会话失败: %r" % (e,), flush=True)
            try:
                _append_event("pair", "claim/bootstrap 种 bc-gate 会话失败: %s" % str(e)[:80])
            except Exception:
                pass
        if bc_err:
            headers.append(("X-Gate-Claim-Err", "bc_gate_mint_failed"))
        try:
            _gb = self._gate_build_stamp()
            if _gb:
                headers.append(("X-Gate-Build", _gb))
        except Exception:
            pass
        if not st.get("totp_enabled"):
            # 2FA 关闭:免动态码直接进面板;相对 ../.. 回到面板根(保留 /p/17901 前缀)
            self._send(302, "redirecting…", "text/html; charset=utf-8",
                       headers=headers + [("Location", "../..")])
            return
        self._send(200, gate_page_html(), "text/html; charset=utf-8",
                   headers=headers)

    def _cookie_secure(self):
        """Set-Cookie 的 Secure 属性条件化:公网链路(经反代/隧道,_client_ip 为
        真实 IP,生产必为 https 入口)带 Secure;真实本机直连(127.0.0.1,http)
        不带——否则现代 Chrome 拒绝在 http://127.0.0.1 上落地 Secure cookie,
        本机浏览器闭环(claim→dev-boot)永远种不上会话(kb/09 §9.8)。"""
        try:
            return "" if self._client_ip() == "127.0.0.1" else "; Secure"
        except Exception:
            return "; Secure"

    def _gate_build_stamp(self):
        """闸机构建时间戳(X-Gate-Build 响应头,2026-12-12 工单 T-20261212-b3c510)。

        browserctl.py 是单文件构建产物:文件 mtime ≈ build_gate.py 写盘 / 插件
        更新替换的时间。claim 家族响应(429/拒绝页/成功 302)都带上它,App 诊断包
        的 claim_http 行据此直接读出「玩家电脑闸机是哪天构建的」——本案里若早有
        此头,一眼就能看出电脑端闸机是 2026-11-18 之前的旧版。旧闸机不发此头,
        缺席本身也是信息(= 旧到连可观测性都没有)。本地时间,与工单时间线同区。
        绝不抛。"""
        try:
            import datetime as _dt
            mt = os.path.getmtime(__file__)
            return _dt.datetime.fromtimestamp(mt).strftime("%Y%m%d-%H%M")
        except Exception:
            return ""

    def _gate_pair_claim(self):
        if not claim_allowed(self._client_ip()):
            # 2026-11-29 防呆:限流也要能被 App 区分(避免被误报成"二维码过期"),
            # 并记一条事件——每次扫码被拒都该在事件页签留痕。
            _append_event("pair", "claim 拒绝 code=too_many_attempts ip=%s"
                          % self._mask_ip(self._client_ip()))
            _rl_headers = [("X-Gate-Claim-Err", "too_many_attempts")]
            try:
                _gb = self._gate_build_stamp()
                if _gb:
                    _rl_headers.append(("X-Gate-Build", _gb))
            except Exception:
                pass
            # 修 F7(防呆排查 2026-12-18):手机浏览器曾直接渲染裸 JSON——改人话
            # HTML 页;App 仍按 X-Gate-Claim-Err 头分档,不读 body。
            self._send(429, self.PAIR_PAGE % (
                "尝试过于频繁",
                "这个配对入口的尝试次数太多了(每分钟最多 30 次)。请等一分钟后再扫,"
                "或回电脑端重新生成二维码。", ""),
                headers=_rl_headers)
            return
        # 解析 ?g=
        from urllib.parse import urlsplit, parse_qs
        query = {}
        try:
            query = parse_qs(urlsplit(self.path).query)
            grant = (query.get("g") or [""])[0]
        except Exception:
            grant = ""
        # 先读 grant 的种类(kind),再消费删除——pair_claim 是"先删后验",
        # 消费后 grant 已被删除,种类必须在删除前读出。
        kind = "pair"
        with _gate_lock:
            _rec = _grants.get(grant)
            if _rec is not None:
                kind = _rec.get("kind", "pair")
        # 实例防呆(2026-11-29):必须在 pair_claim 之前判——pair_claim 是"先删后验",
        # 一旦消费 grant 就没了。码里的 inst=<生成机 remote_port> 与本机不符时
        # 说明它属于另一台闸机副本,直接拒绝且**不消费**(那张码在它的机器上仍然有效)。
        if self._claim_wrong_instance(query):
            return
        # E2 App 签名指纹校验(2026-12-10,防同名仿冒):app_verify_enabled 开启时,
        # App UA 的 claim 必须带有效签名指纹;与实例防呆同层——在消费 grant 之前拒绝。
        if not self._claim_app_sig_ok():
            return
        # 幂等重试（2026-11-24）：手机弱网丢响应后会重试同一个 ?g=。
        # 命中回执 = 同一 devid 上一次真的领取成功过，直接放行，
        # 不再报「链接已失效」把用户赶去重扫二维码（kb/06 反复出现的投诉）。
        _devid_q = (query.get("devid") or [""])[0] or self._pair_devid()
        _receipt = _pair_receipt_lookup(grant, _devid_q)
        if _receipt is not None:
            kind = _receipt.get("kind", kind)
            _append_event("pair", "配对幂等重试命中(devid=%s…)" % str(_devid_q)[:8])
            if kind == "long_pair":
                self._gate_long_pair_claim()
                return
            self._issue_cookie_and_redirect(session_only=self._is_app_ua())
            return
        # 先删后验:pair_claim 内部无论结果都把 grant 从表里删掉,重放无结果
        if not grant or not pair_claim(grant, devid=_devid_q):
            # 防呆 A(2026-11-28):幂等回执只存内存(TTL 600s),闸机重启即失,grant 也
            # 已被消费删除。此时请求若自带有效 bc-gate 会话 cookie(面板/App 的
            # remote-access 自动「重开会话」重放已消费配对码的形态),按幂等成功处理,
            # 不再弹「配对链接已失效」误导页(2026-11-28 11:28 事故:用户差点清掉有效
            # 登录)。无 cookie 的真新设备照旧走拒绝页——本来就该重扫。
            if grant and self._gate_claim_idem_pass(
                    (query.get("kind") or [""])[0], _devid_q):
                return
            self._claim_deny(403, "expired_or_used", "配对链接已失效",
                             "链接是一次性的,有效期内只能使用一次。"
                             "电脑端屏幕上通常已自动换出新二维码——请直接扫描屏幕上当前显示的那张;"
                             "若电脑端已不在配对页,请回电脑重新生成。")
            return
        if kind == "long_pair":
            # 手机 App 长期配对:用户在本机 DSH 面板上主动授权 → 直接登记设备会话
            # 并签发 30 天 bc-gate cookie(免 2FA),302 跳到面板根(保留 /p/<port> 前缀)。
            self._gate_long_pair_claim()
            return
        # 临时配对(浏览器):30 天 remember-me Cookie 进面板。
        # 临时配对被手机 App 扫到:只发 1 小时短时 Cookie,防止被 App 长期占用。
        self._issue_cookie_and_redirect(session_only=self._is_app_ua())

    def _claim_wrong_instance(self, query):
        """claim 实例防呆(2026-11-29):码里的 inst 与本机 remote_port 不符时,
        记事件 + 回 wrong_instance 并返回 True;inst 缺失(历史码)或匹配返回 False。"""
        try:
            inst_q = (query.get("inst") or [""])[0].strip()
        except Exception:
            inst_q = ""
        if not inst_q:
            return False
        own = 0
        try:
            own = int((read_state() or {}).get("remote_port") or 0)
        except Exception:
            own = 0
        if own <= 0:
            return False
        try:
            inst_n = int(inst_q)
        except Exception:
            inst_n = -1
        if inst_n == own:
            return False
        # P-01:错实例页额外说明「码属于哪台电脑」,端口沿用 claim URL 里的 inst 与本机
        # remote_port(都在本方法已有变量里,不新增 PAIR_PAGE 的 %s 占位符)。
        # 2026-12-04:inst_q 的 HTML 转义已统一到 _claim_deny 出口,此处不再重复转义
        # (避免双重转义把 inst 显示成 &amp; 形态);拼串改 + 连接,字面 % 不再炸 % 格式化。
        self._claim_deny(403, "wrong_instance", "不是这台电脑面板的配对码",
                         "这张码属于端口 " + str(inst_q) + " 的助手面板,本机面板端口是 " + str(own)
                         + "。若两个面板在同一台电脑上(装了两个助手副本),请切换到另一个"
                         "面板窗口重新生成二维码;若在另一台电脑,请回到那台电脑操作。")
        return True

    def _claim_app_sig_ok(self):
        """E2 App 签名指纹校验(2026-12-10,防同名仿冒)。

        开关 app_verify_enabled 默认关;开启后,App UA 的 claim 必须带
        X-App-Sig-Fp 头,且指纹在 app_sig_fps 白名单(逗号分隔 sha256,大小写不敏感)。
        白名单为空 = 尚未配置,放行(避免开了开关却没配指纹把所有 App 锁死)。
        浏览器/网页配对不带此头,不校验。

        边界说明:这是「提高仿冒门槛」的入口校验,不是密码学证明——头值可以被
        知情方复制;真正的防伪靠官方渠道分发。校验失败在消费 grant 之前拒绝,
        一次性码不被浪费;err_code=app_unverified 已在 authcore 登记表(kb/06 #60)。"""
        st = {}
        try:
            st = read_state() or {}
        except Exception:
            st = {}
        if not st.get("app_verify_enabled"):
            return True
        try:
            if not self._is_app_ua():
                return True
        except Exception:
            return True
        fps = []
        try:
            raw = str(st.get("app_sig_fps") or "")
            fps = [x.strip().lower() for x in raw.replace(";", ",").split(",") if x.strip()]
        except Exception:
            fps = []
        if not fps:
            return True
        fp = ""
        try:
            fp = (self.headers.get("X-App-Sig-Fp") or "").strip().lower()
        except Exception:
            fp = ""
        if fp in fps:
            return True
        self._claim_deny(403, "app_unverified", "App 未通过官方性校验",
                         "本机开启了 App 签名校验,而这次请求没有携带有效的官方签名指纹。"
                         "请确认手机上安装的是官网 remote.ymzcc.com 下载的官方 App"
                         "(包名 com.dsh.remote),然后回到电脑端重新生成配对码再扫。")
        return False

    def _mask_ip(self, ip):
        """事件日志里的 IP 打码:保留前两段,后两段 x(与知识库脱敏口径一致)。"""
        try:
            parts = str(ip or "").split(".")
            if len(parts) == 4:
                return ".".join(parts[:2] + ["x", "x"])
        except Exception:
            pass
        return str(ip or "")

    def _claim_deny(self, code, err_code, title, detail, cat="pair"):
        """claim 拒绝统一出口(2026-11-29 防呆):事件留痕 + 拒绝页 + 错误码头。

        事件只放 grant 前 4 位与打码 IP,不把可用凭据/真实地址写进 events.json;
        X-Gate-Claim-Err 给 App 做分档文案,旧客户端忽略该头即可。
        kb/06 #60(2026-12-07):err_code 必须取自 authcore.CLAIM_ERR_CODES 登记表;
        未登记的码在这里归一化为 link_invalid——App 按「码→分档文案」映射展示,
        未经登记的新码会落进未知档,与其让文案落空,不如收口成已知档并在事件里留痕。
        「不隐式重放」纪律:claim/rotate 这类**会替换状态**的操作,拒绝时绝不附带
        「已帮你重试/重发」语义;恢复路径(重生成二维码)必须由用户显式触发。"""
        try:
            if str(err_code) not in CLAIM_ERR_CODES:
                _append_event(cat, "claim 拒绝码未登记,已归一化: %s" % str(err_code)[:60])
                err_code = "link_invalid"
        except Exception:
            pass
        # 2026-12-04:title/detail 在出口统一 HTML 转义——PAIR_PAGE 是 %s 原样插值,
        # 任何调用方把 query 派生文案传进来就是反射注入;原来只在 wrong_instance
        # 调用点逐处转义,出口统一后新增调用方不再需要记得转义。
        # actions 是本方法自建的受信 HTML,不转义。
        from html import escape as _html_escape
        html_title = _html_escape(str(title or ""))
        html_detail = _html_escape(str(detail or ""))
        # % 格式化兜底:detail 可能含字面 %(query 派生),双写以免 PAIR_PAGE % 炸页
        html_title = html_title.replace("%", "%%")
        html_detail = html_detail.replace("%", "%%")
        try:
            from urllib.parse import urlsplit, parse_qs
            q = parse_qs(urlsplit(self.path).query)
            grant = (q.get("g") or [""])[0]
            inst_q = (q.get("inst") or [""])[0]
            own = 0
            try:
                own = int((read_state() or {}).get("remote_port") or 0)
            except Exception:
                own = 0
            _append_event(cat, "claim 拒绝 code=%s grant=%s… inst=%s 本机=%s ip=%s ua=%s"
                          % (err_code, (grant or "")[:4], inst_q or "-", own or "-",
                             self._mask_ip(self._client_ip()),
                             (self.headers.get("User-Agent") or "")[:36]))
        except BaseException:
            pass
        # P-01(修 F5,防呆排查 2026-12-18):第三个 %s 是 PAIR_PAGE 预留的动作槽。
        # 旧版所有拒绝码共用「打开官网重新登录」主按钮——对过期/已用/错实例完全
        # 无效(正文让回电脑,按钮却去官网,互相拆台);现在动作槽只留「复制这段说明」,
        # 每个码的下一步指引由各自 detail 文案承担(过期→扫屏幕上新码、错实例→
        # 切到另一个面板)。clipboard 不可用或被拒时降级 execCommand,纯本地实现。
        actions = (
            '<div class="actions">'
            '<button type="button" class="btn btn-secondary" id="pairCopyBtn"'
            ' onclick="pairCopyNotice()">复制这段说明</button>'
            '</div>'
            '<script>'
            'function pairCopyDone(ok){var b=document.getElementById("pairCopyBtn");'
            'if(!b){return;}'
            'b.textContent=ok?"已复制":"复制失败，请长按选择文字";'
            'setTimeout(function(){b.textContent="复制这段说明";},2400);}'
            'function pairCopyFallback(text){'
            'try{var a=document.createElement("textarea");a.value=text;'
            'a.setAttribute("readonly","");a.style.position="fixed";a.style.top="0";'
            'a.style.left="0";a.style.opacity="0";document.body.appendChild(a);'
            'a.select();a.setSelectionRange(0,text.length);'
            'var ok=document.execCommand("copy");document.body.removeChild(a);'
            'pairCopyDone(!!ok);}catch(e){pairCopyDone(false);}}'
            'function pairCopyNotice(){'
            'var t=document.getElementById("pairTitle"),'
            'd=document.getElementById("pairDetail");'
            'var text=((t?t.textContent:"")+"\\n\\n"+(d?d.textContent:"")).trim();'
            'if(!text){return;}'
            'if(navigator.clipboard&&navigator.clipboard.writeText){'
            'navigator.clipboard.writeText(text).then('
            'function(){pairCopyDone(true);},'
            'function(){pairCopyFallback(text);});'
            '}else{pairCopyFallback(text);}}'
            '</script>'
        )
        deny_headers = [("X-Gate-Claim-Err", err_code)]
        try:
            _gb = self._gate_build_stamp()
            if _gb:
                deny_headers.append(("X-Gate-Build", _gb))
        except Exception:
            pass
        self._send(code, self.PAIR_PAGE % (html_title, html_detail, actions),
                   headers=deny_headers)

    def _gate_claim_idem_pass(self, kind_hint, devid_q):
        """防呆 A(2026-11-28,§7.5):claim 撞已消费 grant + 请求自带有效 bc-gate
        会话 cookie → 幂等放行。返回 True 表示已按幂等成功响应,调用方直接 return。

        事故(2026-11-28 11:28-11:42):闸机连跑 14.5h 后 WS 槽卡死,面板 HTTP 仍通,
        App remote-access 自动「重开会话」重放已消费配对码;幂等回执只在内存
        (_pair_receipts,TTL 600s),闸机重启即失 → App 弹误导性的「配对未完成:
        二维码已过期」,用户差点清掉有效登录。

        安全论证(cookie 是比配对码更强的凭据):
        - 持有效 bc-gate cookie 者本就无需配对码即可进面板(_gate_ok 直接过),
          故「凭 cookie 幂等放行」没有新增任何攻击面;
        - 跨设备重放(X 出示 Y 的码):X 必须持自己的有效 cookie 才走到这里,而 X
          有 cookie 本就不需要 Y 的码;Y 的会话/密钥不被本方法触碰,无增量风险;
        - 三道拦截与 _gate_ok 同口径:已踢名单拦截(被踢设备无法借重放复活)、
          黑名单拦截、2FA 开启时额外要求 cookie 签名有效且会话仍在册
          (gate_check_cookie 与 2FA 分支完全一致);
        - kind 判定信 claim URL 自带的 ?kind=(grant 已删,服务端 kind 无处可读;
          配对 URL 由本机管理员当面生成,唯一持有渠道是扫码)。猜错 kind 的最坏
          后果只是响应形态差异(2FA 页/302/cookie 时长),且前提仍是持有效 cookie。"""
        dev = self._gate_active_dev()
        if not dev:
            return False
        if dev in _gate_kicked_set():
            return False
        if _blacklist_check(self._client_ip(), dev):
            return False
        st = gate_state()
        if st.get("totp_enabled"):
            # 2FA 开启:与 _gate_ok 的 2FA 分支同强度(签名+有效期+会话在册);
            # 闸机重启后 sessions.json 恢复的会话也算在册——这正是要救的形态。
            if gate_check_cookie(self._gate_cookie_raw(),
                                 st.get("link_secret") or "") is None:
                return False
        _append_event("pair", "claim 重放但设备已有有效会话,幂等放行 devid=%s(dev=%s)"
                      % (str(devid_q or "")[:8], str(dev or "")[:8]))
        kind = kind_hint if kind_hint in ("pair", "long_pair") else "pair"
        if kind == "long_pair":
            self._gate_long_pair_claim(dev_hint=dev)
        else:
            # 临时配对重放:响应形态与首次成功完全一致(App 1h/浏览器 30d,2FA 开→2FA 页)
            self._issue_cookie_and_redirect(session_only=self._is_app_ua())
        return True

    def _gate_long_pair_claim(self, dev_hint=None):
        """长期配对 claim:登记设备会话 + 种 30 天 bc-gate cookie + 302 进面板。
        服务端设备注册表形成三端验证(手机 devid → 公网 nginx → 本地闸机)。
        同一 devid 的手机重复扫码时复用已有 dev,不重复计数。
        注意:无论服务端注册成功与否,必须给手机发 302+Cookie。
        _server_register_device 已加固(捕获 BaseException),此处再把登记会话/落盘/
        记事件整体兜一层,防止任何异常静默杀死处理线程→公网 502。"""
        # 先消费挂起的"踢全部"(gate_kick_seq 变更):claim 端点不经过 _gate_ok,
        # 若不先处理,新会话会在下一个面板请求被 _process_kicks 清掉,
        # 表现为"重新配对也没用、一直 403"。
        _process_kicks()
        ip = self._client_ip()
        ua = self.headers.get("User-Agent", "")[:200]
        # 读取手机传过来的持久设备标识(客户端侧生成的 device_id)
        from urllib.parse import urlsplit, parse_qs
        try:
            devid_q = (parse_qs(urlsplit(self.path).query).get("devid") or [""])[0][:40]
        except Exception:
            devid_q = ""
        name = _friendly_device_name(ua) or "手机 App"
        now = time.time()
        # 如果同一 devid 已有会话,复用该 dev
        if devid_q:
            with _gate_lock:
                existing = next((d for d, i in _sessions.items() if i.get("devid") == devid_q), None)
            dev = existing if existing else hashlib.md5(devid_q.encode()).hexdigest()[:16]
        elif dev_hint:
            # 防呆 A 幂等放行(浏览器无 devid):沿用请求 cookie 里的现有设备身份,
            # 不另发新 dev,否则同一设备在设备列表里一变二、旧会话成孤儿。
            dev = dev_hint
        else:
            dev = _secrets.token_hex(8)
        with _gate_lock:
            _sessions[dev] = {"ip": ip, "ua": ua,
                              "name": name, "kind": "app",
                              "devid": devid_q,
                              # 本次会话来自管理员当面扫码授权:只允许这种会话做
                              # 「首次登记公钥」;服务端伪造 cookie 恢复的会话没有此标记。
                              "_fresh_pair": True,
                              # 长期配对=管理员当面授权,免 2FA(矩阵 long_pair_bypass_2fa)
                              "verified": True,
                              "since": now, "ts": now}
        # 2026-11-15(第 35 条):显式重扫配对 = 管理员当面重新授权,把该设备移出
        # "已踢名单"。否则确定性 dev 映射(同一 devid 永远映射同一个 dev)会让被踢
        # 设备重扫码后依然被 _gate_ok 的已踢名单兜底拒绝 →「踢了下线就再也连不上」
        # 死循环(重试/自愈/删记录重扫全部无效,唯一出路是清 App 数据换 devid)。
        # 语义边界:踢下线/解除配对仍阻止旧 Cookie 自动重登记(_gate_ensure_device
        # 的名单拦截保留,防「踢完一两秒又跳回来」),只有拿新二维码主动重扫才解除。
        try:
            update_state(lambda s: {**s, "gate_kicked_devs":
                                    [d for d in (s.get("gate_kicked_devs") or []) if d != dev]})
            _append_event("pair", "设备 %s 重新配对,移出已踢名单" % dev)
        except Exception:
            pass
        # 先铸 Cookie:这是手机能不能进面板的唯一凭据,必须最先算出来
        st = gate_state()
        secret = st.get("link_secret")
        if not secret:
            # gate_state() 已保证非空;这里只防极端竞态(文件刚被清空),同样字段级写
            secret = _secrets.token_hex(16)
            update_state(lambda s: {**s, "link_secret": secret})
            st["link_secret"] = secret
        cookie = gate_mint_cookie(secret, dev, ip, ua)
        headers = [("Set-Cookie", "%s=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Lax%s"
                    % (GATE_COOKIE, cookie, _gate_max_age(), self._cookie_secure())),
                   ("Referrer-Policy", "no-referrer"),
                   ("Location", "../..")]
        try:
            _gb = self._gate_build_stamp()
            if _gb:
                headers.append(("X-Gate-Build", _gb))
        except Exception:
            pass
        # 登记会话 / 落盘 / 服务端注册 / 记事件:全部属于"锦上添花",
        # 任何一步失败都不允许影响下发的 302+Cookie(否则手机端就是
        # "配对已失效或未授权",而本地日志一片空白,极难排查)。
        try:
            known = bool(_device_known(dev))
            _device_ensure(dev, _sessions[dev])
            _dump_sessions()
            _server_register_device(
                dev, name + (" devid=" + devid_q if devid_q else ""), ip, ua)
            _append_event("pair", "手机 App 长期配对成功 IP=%s UA=%s" % (ip, ua[:40]))
            # 配对成功通知(2026-11-16):这是把「谁能控制这台电脑」握在手里的事件,
            # 必须让机主第一时间知道;重新配对(管理员当面操作)不重复打扰。
            if not known:
                _notify_once("system", "配对成功: %s" % name,
                             "设备 %s 已通过配对授权连接本机 · IP %s · 有异常请到「日志」页签踢出"
                             % (name, ip),
                             cat=NOTIF_CAT_SECURITY,
                             seen_key="pair|%s|%s" % (dev, ip))
        except BaseException as e:
            print("[gate] 长期配对登记步骤异常(不影响下发 Cookie): %s"
                  % _redact_exc(e), flush=True)
            traceback.print_exc()
        self._send(302, "redirecting…", "text/html; charset=utf-8", headers=headers)

    def _gate_bootstrap(self):
        """引导链接入口(/dsh-auth.html?k=):HMAC+过期校验通过才种 Cookie。
        取代旧方案(nginx 里明文比较静态密钥)——过期即失效,且比较在 Python 侧用
        hmac.compare_digest 完成,不泄漏时序。"""
        from urllib.parse import urlsplit, parse_qs
        st = gate_state()
        link_secret = st.get("link_secret")
        if not link_secret:
            self._send(403, self.PAIR_PAGE % ("未初始化", "缺少链接密钥;请在电脑端运行 browserctl.py nginx", ""),
                       headers=[("X-Gate-Claim-Err", "not_initialized")])
            return
        try:
            query = parse_qs(urlsplit(self.path).query)
            token = (query.get("k") or [""])[0]
        except Exception:
            token = ""
        # 旧「静态密钥直比」路径已删除:link_secret 嵌在服务器 nginx 配置里,
        # 留着这条路径等于给知道配置的人一把永不过期、不限次数的万能引导链(C-05 残留)。
        # 现在所有链接都是 HMAC token(带过期+次数),密钥也轮换过,旧路径没有存在价值。
        payload = verify_bootstrap_token(link_secret, token)
        if payload is None:
            self._send(403, self.PAIR_PAGE % ("链接无效或已过期",
                                              "引导链接有有效期(默认 24 小时);请在电脑端重新生成二维码。", ""),
                       headers=[("X-Gate-Claim-Err", "link_invalid")])
            return
        # 使用次数限制:旧 token 没有 u 字段时按"单次"处理(宁可收紧,不可放松)。
        try:
            uses = int(payload.get("u", 1))
        except Exception:
            uses = 1
        nonce = str(payload.get("n") or "") or hashlib.sha256(token.encode()).hexdigest()[:24]
        ok, used, limit = bootstrap_consume(nonce, int(payload.get("exp") or 0), uses)
        if not ok:
            self._send(403, self.PAIR_PAGE % (
                "链接已用完",
                "该引导链接最多可用 %d 次(已用 %d 次);请在电脑端重新生成。" % (limit, used), ""),
                headers=[("X-Gate-Claim-Err", "link_invalid")])
            return
        self._issue_cookie_and_redirect()

    def _gate_link_create(self):
        """生成带过期时间的引导链接;仅本机管理员(loopback + 令牌)可调用。"""
        if not self._is_admin_call():
            self._send_json(403, {"ok": False, "error": "引导链接生成仅限本机管理员调用"})
            return
        st = gate_state()
        secret = st.get("link_secret")
        if not secret:
            self._send_json(503, {"ok": False, "error": "缺少链接密钥;先运行 browserctl.py nginx"})
            return
        from urllib.parse import urlsplit, parse_qs
        try:
            q = parse_qs(urlsplit(self.path).query)
            ttl = int((q.get("ttl") or ["86400"])[0])
            uses = int((q.get("uses") or ["1"])[0])
        except Exception:
            ttl, uses = 86400, 1
        ttl = max(60, min(ttl, 7 * 86400))   # 夹在 [60s, 7d] 防配置漂移
        uses = max(0, min(uses, 99))         # 0 = 不限次数;缺省 1 次(一次性)
        token = make_bootstrap_token(secret, ttl, uses)
        url = bootstrap_link_url(token)
        # p=0 表示端口未分配(隧道没起来):给假链接会让用户扫码必然 502,宁可报错
        if "?p=0&" in url or url.endswith("?p=0"):
            self._send_json(409, {"ok": False, "error": "尚未建立隧道(远端端口未分配),无法生成引导链接;\n"
                                                         "请先在插件里登录官方账号并启动隧道"})
            return
        # 端口有值但 frpc 没真正注册成功(在重试)时同样拒绝:否则扫码进 502
        ok, why = _tunnel_ready_or_reason()
        if not ok:
            self._send_json(503, {"ok": False, "error": why})
            return
        self._send_json(200, {
            "ok": True,
            "url": url,
            "ttl": ttl,
            "exp": int(time.time()) + ttl,
            "uses": uses,
        })

    def _serve_gate(self):
        from urllib.parse import urlsplit
        path = urlsplit(self.path).path.rstrip("/")  # 剥掉查询串再匹配
        # H-03:有副作用的端点先过 CSRF 判定(跨站顶层导航带 Cookie 的 GET 也会被拒)
        if path.endswith(self._CSRF_GUARDED) and not self._csrf_ok():
            self._send_json(403, {"ok": False, "error": "跨站请求被拒绝(CSRF 防护)"})
            return
        # L1 设备密钥签名(批次3):验签失败返回 (code, body);
        # body 为 str 时按引导页 HTML 发送(enforce 开启时无签名导航的落点)
        sig_fail = _dev_sig_verify(self, path)
        if sig_fail is not None:
            code, body = sig_fail
            if isinstance(body, str):
                self._send(code, body, "text/html; charset=utf-8")
            else:
                self._send_json(code, body)
            return
        # 本机端口只读预览：保留上游目录尾斜杠，签名仍走上面的统一中间件。
        raw_path = urlsplit(self.path).path
        local_match = re.match(
            r"^/(?:browserctl-gate|browserctl-test-gate)/local/([0-9]{1,5})(?P<rest>/.*)?$",
            raw_path)
        if local_match:
            rest = local_match.group("rest") or "/"
            query = urlsplit(self.path).query
            self._gate_local_port(local_match.group(1), rest + (("?" + query) if query else ""))
            return
        if path.endswith("/local-ports"):
            self._gate_local_ports_admin()
            return
        if path.endswith("/ws-ticket"):
            # WebSocket 短时票据的 HTTP 换发端点（2026-12-03）。
            # 背景：bc-ws 只有 180s，浏览器只会在「普通 HTTP 响应」上接受
            # Set-Cookie——WebSocket 握手响应（101/403）里的 Set-Cookie 会被
            # Chromium 直接丢弃（实测）。App 后台超过 3 分钟后，DSH 页面内的
            # 重连只发 WS、不发 HTTP，于是每次握手都 403，永远连不上，只有
            # 整页导航（GET /）重新种票才恢复。这里给页面一个轻量 HTTP 出口：
            # 它只对「已通过会话校验」的设备续一张 bc-ws，不改变任何权限。
            if not self._gate_ok():
                self._send_json(401, {"ok": False, "error": "未通过验证"})
                return
            dev = self._gate_active_dev()
            if not dev:
                self._send_json(401, {"ok": False, "error": "无设备会话"})
                return
            self._stage_ws_cookie(dev)
            self._send_json(200, {"ok": True})
            return
        if path.endswith("/risk-report"):
            # 风控指纹上报(2026-12-14):无凭证访问的风控页 JS 回传,见 handler/auth.py
            self._gate_risk_report()
            return
        if path.endswith("/pair/status"):
            self._gate_pair_status()
            return
        # ---- 同账号网页一键配对（webpair）----
        # claim 必须在 /pair/claim 之前判：/webpair/claim 也以 /claim 结尾，
        # 但用 endswith("/pair/claim") 不会误命中，这里显式前置更稳妥。
        if path.endswith("/webpair/claim"):
            self._gate_webpair_claim()
            return
        if path.endswith("/webpair/admin"):
            self._gate_webpair_admin()
            return
        if path.endswith("/pair/claim"):
            self._gate_pair_claim()
            return
        if path.endswith("/pair"):
            self._gate_pair_create()
            return
        if path.endswith("/bootstrap"):
            self._gate_bootstrap()
            return
        if path.endswith("/link"):
            self._gate_link_create()
            return
        if path.endswith("/heartbeat"):
            # 设备心跳:刷新当前会话的最后活跃时间。
            # 浏览器关闭后心跳停止 -> stale 会话由 housekeeping 自动清理。
            dev = self._gate_active_dev()
            if dev and dev in _sessions:
                with _gate_lock:
                    if dev in _sessions:
                        _sessions[dev]["ts"] = time.time()
                        _sessions[dev]["ip"] = self._client_ip()
                # 用 _device_key 取稳定 key(App 走 devid,浏览器走 dev),
                # 否则 App 心跳会按 dev 另建一条档案,同一台手机变成两台设备。
                _device_ensure(_device_key({"dev": dev, **_sessions.get(dev, {})}),
                               {"dev": dev, **_sessions.get(dev, {})})
                # A1(2026-11-25):心跳是浏览器侧最规律的已验证请求,顺带续期 cookie
                self._stage_gate_cookie_renewal(dev)
                self._send_json(200, {"ok": True})
            else:
                self._send_json(200, {"ok": False, "reason": "no_session"})
            return
        if path.endswith("/events"):
            # 事件日志:必须已通过 2FA(否则会公开泄漏设备 IP)。
            # 2026-11-16 支持 ?cat= 分类过滤(日志页签分屏用);非法 cat 原样按 other 归并。
            if not self._gate_ok():
                self._send_json(401, {"ok": False, "error": "未通过验证"})
                return
            from urllib.parse import urlsplit, parse_qs
            try:
                cat = (parse_qs(urlsplit(self.path).query).get("cat") or [""])[0][:20]
            except Exception:
                cat = ""
            self._send_json(200, {"ok": True, "events": _read_events(cat or None)})
            return
        if path.endswith("/sysinfo"):
            # 主机遥测:CPU/内存/磁盘。需已通过 2FA(硬件信息不公开)。
            self._gate_sysinfo()
            return
        if path.endswith("/versions"):
            # 客户端版本存档(2026-12-14):GET 读(会话/管理令牌),POST 写(仅本机管理令牌)。
            self._gate_versions()
            return
        if path.endswith("/files/list"):
            # 远控端「取文件」目录浏览(2026-11-27):与下载端点同锁同安全闸
            self._gate_files_list()
            return
        if path.endswith("/files/thumb"):
            # 远控端「取文件」图片缩略图(2026-11-28):Pillow 现场生成 + LRU
            self._gate_files_thumb()
            return
        if path.endswith("/files/text"):
            # 远控端「取文件」文本/代码分页预览(2026-12-02,对齐原生 documentpreview)
            self._gate_file_text()
            return
        if path.endswith("/files/doc"):
            # 远控端「取文件」xlsx/docx/csv/tsv 结构化预览(2026-12-02)
            self._gate_file_doc()
            return
        if path.endswith("/files/officepdf"):
            # 远控端「取文件」Office → PDF(复用 DSH LibreOffice Kit)
            self._gate_office_pdf()
            return
        if path.endswith("/files/pdfview"):
            # 远控端「取文件」统一预览页(PDF/Office/图片/HTML/Markdown/文本)
            self._gate_pdf_view()
            return
        m = re.search(r"/files/pdfjs/([A-Za-z0-9._-]+)$", path)
        if m:
            # pdf.js 静态资源(文件名白名单,2026-12-02)
            self._gate_pdfjs_asset(m.group(1))
            return
        if path.endswith("/usage/query"):
            # 用量聚合(2026-11-29):数据源=DSH 本体 RPC,不再依赖第三方用量插件
            self._gate_usage_query()
            return
        if path.endswith("/usage/records"):
            self._gate_usage_records()
            return
        if path.endswith("/usage/snapshot"):
            self._gate_usage_snapshot()
            return
        if path.endswith("/usage/pricing"):
            self._gate_usage_pricing()
            return
        if path.endswith("/usage/status"):
            self._gate_usage_status()
            return
        if path.endswith("/dev-bind"):
            # L1 密钥分发:已验证会话换取本设备 dev_key(豁免签名,见 _SIG_EXEMPT)
            self._gate_dev_bind()
            return
        if path.endswith("/dev-boot"):
            # L1.5 引导页(手动访问入口;enforce 开启时 401 也返回同款页面)
            self._send(200, _sig_boot_html(), "text/html; charset=utf-8")
            return
        if path.endswith("/sig-toggle"):
            # L1 强制开关:GET 读状态(会话或管理员),POST 切换(仅本机管理员)
            self._gate_sig_toggle()
            return
        if path.endswith("/session-days"):
            # 会话有效期:GET 读(需会话),POST 改(仅本机管理员,CSRF 名单内)。
            self._gate_session_days()
            return
        if path.endswith("/computer-name"):
            # 电脑名:GET 读(会话或管理员),POST 改(仅本机管理员,CSRF 名单内)。
            self._gate_computer_name()
            return
        # ---- 消息推送 ----
        if path.endswith("/push-config"):
            # 读:需通过会话验证;写:仅本机 loopback(开关属于安全敏感设置)
            if self.command == "POST":
                self._gate_push_config_write()
            else:
                self._gate_push_config_read()
            return
        if path.endswith("/healthz"):
            self._gate_healthz()
            return
        # /livez 必须在 /healthz 之前判定（前者是后缀，追加判断开销可忽略），
        # 且**不经过 _gate_ok() / _is_admin_call()**——见 _gate_livez 的说明。
        if path.endswith("/livez"):
            self._gate_livez()
            return
        if path.endswith("/push-poll"):
            self._gate_push_poll()
            return
        if path.endswith("/push-history"):
            # 推送历史(只读,2026-11-21):App 消息中心把闸机历史推送并进消息列表。
            # 不受 push_enabled 影响——历史是既成事实,开关只管"弹不弹"。
            self._gate_push_history()
            return
        if path.endswith("/notify"):
            self._gate_push_notify()
            return
        # 黑名单:列表需通过会话验证(2026-11-07 审计 G6:原"无需验证"会把封禁的
        # IP 列表公开给任意未过闸请求 —— 虽然这些 IP 已在公网暴露过,但没必要再给
        # 攻击者一份"你被封了"的确认通道);增删需验证。
        if path.endswith("/blacklist") and self.command == "GET":
            if not self._gate_ok():
                self._send_json(401, {"ok": False, "error": "未通过验证"})
                return
            self._send_json(200, {"ok": True, "blacklist": _read_blacklist()})
            return
        if self.command == "POST":
            if path.endswith("/blacklist/remove"):
                self._gate_blacklist_remove()
                return
            if path.endswith("/blacklist"):
                self._gate_blacklist_add()
                return
            if path.endswith("/kick"):
                self._gate_kick()
                return
            if path.endswith("/kick-all"):
                self._gate_kick_all()
                return
            if path.endswith("/gate-restart"):
                self._gate_restart()
                return
            if path.endswith("/revoke-all"):
                self._gate_revoke_all()
                return
            if path.endswith("/verify"):
                self._gate_verify()
                return
        # ---- App 发布管理 ----
        if path.endswith("/app/version"):
            self._gate_app_version()
            return
        if path.endswith("/app/release-config"):
            if self.command == "POST":
                self._gate_app_release_config_write()
            else:
                self._gate_app_release_config_read()
            return
        if path.endswith("/app/apks"):
            self._gate_app_apks_list()
            return
        if self.command == "POST":
            if path.endswith("/app/apk/upload"):
                self._gate_app_apk_upload()
                return
            m = re.search(r"/app/apk/delete/(.+)$", path)
            if m:
                self._gate_app_apk_delete(m.group(1))
                return
        # ---- App APK 下载(公网,无鉴权) ----
        m = re.search(r"/app/download/(.+)$", path)
        if m:
            self._gate_app_apk_download(m.group(1))
            return
        # ---- 文件卡片「下载」按钮:按文件名发本机文件(已验证会话) ----
        if self.command in ("GET", "HEAD") and path in (
                GATE_PREFIX.rstrip("/") + "/file", "/browserctl-test-gate/file"):
            self._gate_file_download()
            return
        if path.rstrip("/") in (GATE_PREFIX.rstrip("/"), "/browserctl-test-gate"):
            self._send(200, gate_page_html())
            return
        # 2026-11-27:兜底 404 改 JSON+埋点。真机「取文件」报 Unexpected token 'o',
        # "not found" = 新面板页面与旧闸机的纯文本 404 来自不同代码版本的闸机
        # (请求逃逸到别的隧道)。①改 JSON 让新面板报人话;②记事件,复现即知
        # 什么路径打到了哪台(只到鉴权墙之后,扫描器噪音进不来,不刷爆环形日志)。
        _append_event("gate404", "未匹配闸机路由 %s %s" % (self.command, path[:120]))
        self._send_json(404, {"ok": False,
                              "error": "闸机无此接口(版本较旧或请求走错隧道)"})
    # ---- 同账号网页一键配对（webpair） ----
    # 契约：docs/notes/同账号网页一键配对-设计.md
    #
    # 安全边界（放宽任何一条之前先读设计 §6）：
    #   票据 = base64url(payload) + "." + base64url(HMAC-SHA256(link_secret, "webpair\n" + payload))
    #   验签通过后**还必须**过：exp 时间窗 / v / uid 格式 / port==本机 / inst==本机 /
    #   本地已同意账号表 / nonce 一次性 / 总开关。任何一条不过一律 403，不种 Cookie。
    #   总开关 webpair_enabled 默认关；打开它本身就是一次电脑侧同意。

    _WEBPAIR_NONCE = OrderedDict()   # nonce -> 过期时刻（验签通过后才登记，防预烧）
    _WEBPAIR_NONCE_MAX = 400
    _WEBPAIR_NONCE_TTL = 420         # 票据 60s + 过期宽限 60s + 慢钟容忍(未来票上限 300s)

    def _webpair_enabled(self):
        return bool(gate_state().get("webpair_enabled"))

    def _webpair_bindings(self):
        rows = gate_state().get("webpair_bindings")
        if not isinstance(rows, list):
            return []
        return [r for r in rows if isinstance(r, dict) and r.get("uid")]

    def _webpair_inst(self):
        """本机稳定实例 id：首次生成后永久落 state（端口会变，绑定按它索引）。"""
        try:
            st = gate_state()
            inst = str(st.get("inst_id") or "").strip()
            if re.match(r"^[A-Za-z0-9_-]{8,64}$", inst):
                return inst
            inst = _secrets.token_hex(16)
            # 字段级写，避免覆盖并发写者
            update_state(lambda s: s if s.get("inst_id") else {**s, "inst_id": inst})
            return inst
        except Exception:
            # 生成失败回空串:验签侧落 wrong_instance 拒绝,绝不让 claim 线程 500
            return ""

    def _webpair_nonce_take(self, nonce):
        """票据 nonce 一次性：已见过直接拒。登记发生在全部校验通过之后。"""
        now = time.time()
        with _gate_lock:
            for k in [k for k, v in self._WEBPAIR_NONCE.items() if v <= now]:
                self._WEBPAIR_NONCE.pop(k, None)
            if nonce in self._WEBPAIR_NONCE:
                return False
            self._WEBPAIR_NONCE[nonce] = now + self._WEBPAIR_NONCE_TTL
            while len(self._WEBPAIR_NONCE) > self._WEBPAIR_NONCE_MAX:
                self._WEBPAIR_NONCE.popitem(last=False)
        return True

    def _webpair_verify(self, token):
        """验签 + 全部语义校验。返回 (payload, "") 或 (None, 错误码)。"""
        st = gate_state()
        secret = str(st.get("link_secret") or "")
        if not secret:
            return None, "not_initialized"
        s = str(token or "")
        dot = s.find(".")
        if dot <= 0 or dot >= len(s) - 1:
            return None, "bad_ticket"
        body, sig = s[:dot], s[dot + 1:]
        try:
            want = base64.urlsafe_b64encode(
                hmac.new(secret.encode("utf-8"), ("webpair\n" + body).encode("utf-8"),
                         hashlib.sha256).digest()).decode("ascii").rstrip("=")
        except Exception:
            return None, "bad_ticket"
        if not hmac.compare_digest(sig, want):
            return None, "bad_sig"
        try:
            raw = body + "=" * (-len(body) % 4)
            payload = json.loads(base64.urlsafe_b64decode(raw.encode("ascii")).decode("utf-8"))
        except Exception:
            return None, "bad_ticket"
        if not isinstance(payload, dict) or payload.get("v") != 1:
            return None, "bad_ticket"
        now = time.time()
        try:
            exp = float(payload.get("exp") or 0) / 1000.0
        except (TypeError, ValueError):
            return None, "bad_ticket"
        # 2026-12-19 时钟宽容:票据的 exp 由服务器时钟签发,却用电脑端本地钟判定,
        # 原实现零容忍——电脑钟快 ~58s 每张票秒过期、慢 ≥2min 全落 bad_ticket
        # (文案还误报「被篡改」)。过期判定加 60s 宽限、未来票上限放宽到 300s
        # (正常票最远 exp=签发+60s,超出仍按伪造拒,防「长效票据」绕过一次性);
        # nonce TTL 同步放宽到 420s,兜住最坏情况下的重放窗。
        if exp <= now - 60:
            return None, "expired"
        if exp > now + 300:
            return None, "bad_ticket"
        uid = str(payload.get("uid") or "")
        if not re.match(r"^u[a-f0-9]{16}$", uid):
            return None, "bad_ticket"
        # 绑实例：票据只能在本机用（别的闸机副本拿到也没用）
        if str(payload.get("inst") or "") != self._webpair_inst():
            return None, "wrong_instance"
        try:
            port = int(payload.get("port") or 0)
            own = int((read_state() or {}).get("remote_port") or 0)
        except (TypeError, ValueError):
            return None, "bad_ticket"
        if port <= 0 or port != own:
            return None, "wrong_port"
        if not self._webpair_enabled():
            return None, "disabled"
        bound = {str(b.get("uid") or "") for b in self._webpair_bindings()}
        if uid not in bound:
            return None, "not_bound"
        nonce = str(payload.get("nonce") or "")
        if not re.match(r"^[a-f0-9]{16,64}$", nonce):
            return None, "bad_ticket"
        if not self._webpair_nonce_take(nonce):
            return None, "replay"
        return payload, ""

    @staticmethod
    def _webpair_err_text(code):
        return {
            "not_initialized": "本机闸机尚未初始化，请先在电脑端启动一次控制。",
            "bad_ticket": "配对票据无效，请在网页重新点击「连接」；若反复出现，请检查这台电脑的系统时钟是否准确。",
            "bad_sig": "配对票据签名无效，可能被篡改，请重新发起。",
            "expired": "配对票据已过期（有效期 60 秒），请回到网页重新点击「连接」；若每次都提示过期，请检查电脑系统时钟。",
            "wrong_instance": "这张票据不是给这台电脑的，请确认当前连接的设备。",
            "wrong_port": "电脑端口已变化，请回到网页重新点击「连接」。",
            "disabled": "这台电脑未开启「允许同账号网页配对」，请在电脑面板打开后再试。",
            "not_bound": "这个账号还没有获得本机授权，请先在网页发起配对并在电脑端同意。",
            "replay": "配对票据已使用过（一次性），请重新发起。",
        }.get(code, "配对失败，请回到网页重新发起。")

    def _gate_webpair_claim(self):
        """网页一键配对入口：验票 → 种 DSH + bc-gate 双 Cookie → 302 进面板。"""
        if not claim_allowed(self._client_ip()):
            _append_event("webpair", "网页配对票据拒绝 code=too_many_attempts ip=%s"
                          % self._mask_ip(self._client_ip()))
            # F7 对齐(pair 侧 2026-12-18):claim 是浏览器整页导航,429 不能回裸 JSON
            # (手机浏览器会直接渲染);App 仍按 X-Gate-Claim-Err 头分档,不读 body。
            self._claim_deny(429, "too_many_attempts", "尝试过于频繁",
                             "这个配对入口的尝试次数太多了。请等一分钟后再试，"
                             "或回官网重新点击「连接」。", cat="webpair")
            return
        from urllib.parse import urlsplit, parse_qs
        try:
            token = (parse_qs(urlsplit(self.path).query).get("t") or [""])[0]
        except Exception:
            token = ""
        payload, err = self._webpair_verify(token)
        if payload is None:
            # 2026-12-19:拒绝统一走 _claim_deny 出口——错误码归一化(未登记码落
            # link_invalid)+X-Gate-Build 头+「复制这段说明」动作槽,与 pair claim
            # 同口径;cat=webpair 让事件留在「网页配对」分类。
            self._claim_deny(403, err, "网页配对失败", self._webpair_err_text(err),
                             cat="webpair")
            return
        self._webpair_issue_cookie(payload)

    def _webpair_issue_cookie(self, payload):
        """种 Cookie（仅本次=会话级 / 记住 30 天=持久），失败也不影响主流程。"""
        ttl_days = 30 if int(payload.get("ttlDays") or 0) == 30 else 0
        uid = str(payload.get("uid") or "")
        email = str(payload.get("email") or "")[:120]
        # 先消费挂起的「踢全部」：claim 不经过 _gate_ok，否则新会话下一请求即被清掉
        _process_kicks()
        ip = self._client_ip()
        ua = self.headers.get("User-Agent", "")[:200]
        name = _friendly_device_name(ua) or "网页浏览器"
        dev = _secrets.token_hex(8)
        now = time.time()
        with _gate_lock:
            _sessions[dev] = {"ip": ip, "ua": ua, "name": name, "kind": "web",
                              "webpair": True,
                              # 2026-12-19:与 pair claim 同为「电脑侧授权」链路(票据=
                              # link_secret HMAC + 本地同意表双重把关),允许首次登记
                              # 设备公钥;缺这个标记时 enforce_dev_sig 机器上网页配对
                              # 用户永远过不了 L1 验签引导页(dev-bind 拒绝无标记会话)。
                              "_fresh_pair": True,
                              # 做实 2FA(G10,防呆排查 2026-12-18):与 claim 同口径,
                              # 2FA 开启时需过动态码才放行面板
                              "verified": not bool(gate_state().get("totp_enabled")),
                              "since": now, "ts": now}
            _sess_snapshot = dict(_sessions.get(dev) or {})
        st = gate_state()
        secret = st.get("link_secret")
        headers = [("Referrer-Policy", "no-referrer")]
        if not secret:
            # 与 pair claim 同口径(2026-12-12):缺 link_secret 不静默——记事件+挂
            # X-Gate-Claim-Err 头,否则「跳转成功但面板被引导页拦下」零痕迹可查。
            try:
                _append_event("webpair", "网页配对未种 bc-gate: state 缺 link_secret")
            except BaseException:
                pass
            headers.append(("X-Gate-Claim-Err", "bc_gate_mint_failed"))
        try:
            _device_ensure(dev, _sess_snapshot)
            _dump_sessions()
        except Exception as e:
            print("[gate] webpair 设备登记异常(不影响下发 Cookie): %r" % (e,), flush=True)
        try:
            # DSH 签名 Cookie：ttlDays=0 时 header 不带 max-age → 浏览器会话级
            if not _DSH_REMOTE:
                cname, cvalue, _ = mint_cookie(days=_session_days())
                max_attr = ("; max-age=%d" % (_session_days() * 86400)) if ttl_days == 30 else ""
                headers.append(("Set-Cookie", "%s=%s; path=/;%s SameSite=Lax%s"
                                % (cname, cvalue, self._cookie_secure(), max_attr)))
                update_state(lambda s: s.update({"cookie_name": cname, "cookie_value": cvalue}))
            if secret:
                bc = gate_mint_cookie(secret, dev, ip, ua)
                bc_max = ("; Max-Age=%d" % _gate_max_age()) if ttl_days == 30 else ""
                headers.append(("Set-Cookie",
                                "%s=%s%s; Path=/; HttpOnly; SameSite=Lax%s"
                                % (GATE_COOKIE, bc, bc_max, self._cookie_secure())))
        except Exception as e:
            print("[gate] webpair 种 Cookie 失败: %r" % (e,), flush=True)
        try:
            _append_event("webpair", "网页配对成功 uid=%s ttlDays=%d ip=%s UA=%s"
                          % (uid[:12], ttl_days, self._mask_ip(ip), ua[:40]))
            _notify_once("system", "网页配对成功: %s" % (email or uid[:12]),
                         "账号 %s 已通过网页一键配对连接本机（%s）· IP %s · 有异常请到「日志」页签踢出"
                         % (email or uid[:12], "记住 30 天" if ttl_days == 30 else "仅本次",
                            self._mask_ip(ip)),
                         cat=NOTIF_CAT_SECURITY,
                         seen_key="webpair|%s|%s" % (uid, ip))
        except BaseException:
            pass
        if not st.get("totp_enabled"):
            self._send(302, "redirecting…", "text/html; charset=utf-8",
                       headers=headers + [("Location", "../..")])
            return
        self._send(200, gate_page_html(), "text/html; charset=utf-8", headers=headers)

    def _webpair_local_apply(self, action, uid):
        """同意/拒绝/移除后立即同步本地表（服务端仍是权威源，这只是消除心跳窗口）。

        原来点完同意要等下一班心跳（≤60s）本地才有绑定，期间网页拿票跳 claim 会撞
        not_bound 403 —— 首连直接失败。现在乐观更新本地 bindings/pending，下一班
        心跳（或 5s 轮询）用服务端权威表覆盖回来。
        """
        def apply(s):
            bindings = [b for b in (s.get("webpair_bindings") or []) if isinstance(b, dict)]
            pending = [x for x in (s.get("webpair_pending") or []) if isinstance(x, dict)]
            if action == "approve":
                email = ""
                rest = []
                for x in pending:
                    if str(x.get("uid") or "") == uid:
                        email = str(x.get("email") or "")[:120]
                    else:
                        rest.append(x)
                if not any(str(b.get("uid") or "") == uid for b in bindings):
                    bindings.append({"uid": uid, "email": email,
                                     # 2026-12-19:毫秒口径对齐服务端,避免下次心跳
                                     # 同步因单位不同把整表当「已变化」重写一遍。
                                     "approvedAt": int(time.time() * 1000)})
                pending = rest
            elif action == "deny":
                pending = [x for x in pending if str(x.get("uid") or "") != uid]
            elif action == "revoke":
                bindings = [b for b in bindings if str(b.get("uid") or "") != uid]
            return {**s, "webpair_bindings": bindings, "webpair_pending": pending}
        try:
            update_state(apply)
        except Exception:
            pass

    def _gate_webpair_admin(self):
        """面板/插件用：GET 读状态；POST 开关、同意/拒绝待绑定申请。仅本机管理员。"""
        if not self._is_admin_call():
            self._send_json(403, {"ok": False, "error": "仅限本机管理员调用"})
            return
        if self.command == "GET":
            st = gate_state()
            self._send_json(200, {
                "ok": True,
                "enabled": bool(st.get("webpair_enabled")),
                "inst": self._webpair_inst(),
                "bindings": self._webpair_bindings(),
                "pending": st.get("webpair_pending") if isinstance(st.get("webpair_pending"), list) else [],
            })
            return
        body = self._read_json_body()
        if body is None:
            return          # 413/400 已由 _read_json_body 发出
        if not isinstance(body, dict):
            self._send_json(400, {"ok": False, "error": "请求格式错误"})
            return
        action = str(body.get("action") or "").strip()
        if action == "toggle":
            enabled = bool(body.get("enabled"))
            update_state(lambda s: {**s, "webpair_enabled": enabled})
            _append_event("webpair", "网页配对开关 %s" % ("开启" if enabled else "关闭"))
            self._send_json(200, {"ok": True, "enabled": enabled})
            return
        if action not in ("approve", "deny", "revoke"):
            self._send_json(400, {"ok": False, "error": "未知操作"})
            return
        uid = str(body.get("uid") or "").strip()
        if not re.match(r"^u[a-f0-9]{16}$", uid):
            self._send_json(400, {"ok": False, "error": "缺少申请账号"})
            return
        if action == "approve" and not self._webpair_enabled():
            # 2026-12-19:开关未开时明确拦下同意。原实现放行 → 绑定写进服务端 →
            # 网页跳 claim 恒 403 disabled,用户被引进死胡同(通知/申请卡/同意全程
            # 都没人拦)。拒绝/移除不受限——清理动作随时可做。
            self._send_json(409, {"ok": False,
                                  "error": "请先打开「允许同账号网页配对」开关，再同意网页申请"})
            return
        ok, msg = _webpair_gate_approve(action, uid)
        if not ok:
            self._send_json(502, {"ok": False, "error": msg or "服务器未响应"})
            return
        # 服务端写成功即乐观更新本地表（消除 ≤60s 心跳窗口内 claim 撞 not_bound 的竞态）
        self._webpair_local_apply(action, uid)
        _append_event("webpair", "网页配对 %s uid=%s"
                      % ({"approve": "已同意", "deny": "已拒绝", "revoke": "已移除授权"}[action],
                         uid[:12]))
        self._send_json(200, {"ok": True, "action": action, "uid": uid})
    # ---- 消息推送 ----

    def _gate_push_config_read(self):
        """读推送配置。已验证会话或本机管理令牌。

        只认会话会把桌面面板锁死:本机 GUI 经插件反代调闸机,不带 bc-gate Cookie,
        只有管理令牌(X-BC-Admin,且 _is_admin_call 要求回环)——原实现一律 401,
        面板红字「未通过验证」永不消失(开关却显示开启,因为 push-poll 认 admin)。
        改为与 push-poll/notify/写开关同一放行口径;公网陌生人既无回环也无令牌,
        开关状态不外泄。"""
        if not (self._is_admin_call() or self._gate_ok()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        st = gate_state()
        self._send_json(200, {"ok": True,
                              "enabled": bool(st.get("push_enabled")),
                              "system": bool(st.get("push_system")),
                              "since": _notifs_seq})

    def _gate_push_config_write(self):
        """写推送配置。本机 loopback 或已通过 bc-gate 验证的设备(远程面板开关)可写。
        开关属安全敏感设置,未验证的陌生请求一律 403。"""
        if not (self._is_admin_call() or self._gate_ok()):
            self._send_json(403, {"ok": False, "error": "仅限本机或已验证设备"})
            return
        from urllib.parse import urlsplit, parse_qs
        try:
            q = parse_qs(urlsplit(self.path).query)
        except Exception:
            q = {}

        def _flag(key, default):
            v = (q.get(key) or [""])[0].strip().lower()
            if v in ("1", "true", "yes", "on"):
                return True
            if v in ("0", "false", "no", "off"):
                return False
            return default

        cur = gate_state()
        enabled = _flag("enabled", bool(cur.get("push_enabled")))
        system = _flag("system", bool(cur.get("push_system")))
        update_state(lambda st: st.update({"push_enabled": enabled, "push_system": system}))
        self._send_json(200, {"ok": True, "enabled": enabled, "system": system})

    def _gate_push_poll(self):
        """App/本机长轮询拉取推送。需 bc-gate Cookie 或本机管理令牌。

        2026-12-21:通过 Cookie 鉴权的轮询顺手把当前出口 IP 记进该设备的近期
        IP 列表。手机移动网络换 IP 后,App 只轮询、不开面板,旧实现里档案 IP
        一直停在旧值 → 首页 HEAD 探测被当成陌生人推送。这里只记 IP 历史,
        不刷新 last_seen/在线状态,也不产生任何通知。"""
        admin = self._is_admin_call()
        if not (admin or self._gate_ok()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        if not admin:
            try:
                _dev = self._gate_active_dev()
                if _dev:
                    _device_touch_ip(_dev, self._client_ip())
            except Exception:
                pass
        from urllib.parse import urlsplit, parse_qs
        try:
            q = parse_qs(urlsplit(self.path).query)
            last = int((q.get("last") or ["0"])[0])
        except Exception:
            last = 0
        if last < 0:
            last = 0
        st = gate_state()
        enabled = bool(st.get("push_enabled"))
        with _notifs_lock:
            if last == 0:
                items = _notifs[-PUSH_POLL_BACKLOG:]
            else:
                items = [r for r in _notifs if r.get("id", 0) > last][-PUSH_POLL_MAX_ITEMS:]
            since = _notifs_seq
        # 批次②(kb/06 #64):单轮返回内同 (kind,title) 只留最新(保序删除)——
        # 同一逻辑事件的重复演进不挤占 50 条额度、不连续弹同类通知。
        # 队列本体与水位不动,消息中心(push-history)历史完整。
        items = _coalesce_batch(items)
        self._send_json(200, {"ok": True, "enabled": enabled,
                              "since": since, "items": items})

    def _gate_push_history(self):
        """最近推送历史(只读,2026-11-21)。App 消息中心「电脑推送」数据源:
        鉴权与 push-poll 同口径(bc-gate Cookie 或本机管理令牌);响应不受
        push_enabled 影响——历史已发生,总开关只决定"要不要弹"。
        ?limit=N(1-200,默认 100),按 id 新→旧返回,App 直接按时间倒序并表。"""
        if not (self._is_admin_call() or self._gate_ok()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        from urllib.parse import urlsplit, parse_qs
        try:
            q = parse_qs(urlsplit(self.path).query)
            limit = int((q.get("limit") or ["100"])[0])
        except Exception:
            limit = 100
        limit = max(1, min(200, limit))
        with _notifs_lock:
            items = list(_notifs)[-limit:]
            since = _notifs_seq
        items.reverse()
        self._send_json(200, {"ok": True, "since": since, "items": items})

    def _gate_push_notify(self):
        """入队一条推送。本机 loopback(智能体/CLI)或已通过 bc-gate 验证的设备
        (远程面板「发送测试推送」)可调用;push_enabled 关闭时静默丢弃(返回
        pushed:false),不报错。"""
        if not (self._is_admin_call() or self._gate_ok()):
            self._send_json(403, {"ok": False, "error": "仅限本机或已验证设备"})
            return
        from urllib.parse import urlsplit, parse_qs
        try:
            q = parse_qs(urlsplit(self.path).query)
            title = (q.get("title") or [""])[0]
            body = (q.get("body") or [""])[0]
            kind = (q.get("kind") or [""])[0] or "system"
            # C7(2026-11-20):可选深链载荷,原样进通知行(白名单校验在 _push_notify)。
            # 面板端约定:面板页 hash 里的 dshremote-open 参数,App 点通知后拼回面板 URL。
            link = (q.get("link") or [""])[0]
        except Exception:
            title = body = ""
            kind = "system"
            link = ""
        nid = _push_notify(kind, title, body, link=link)
        self._send_json(200, {"ok": True, "id": nid, "pushed": nid is not None})

    def _gate_sysinfo(self):
        """主机遥测:CPU/内存/磁盘(需会话验证或管理令牌;闸机侧 10s 缓存)。"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        self._send_json(200, {"ok": True, "sysinfo": _gate_sysinfo_data()})

    def _gate_versions(self):
        """客户端版本存档(2026-12-14,工单诊断「版本信息」三件套的闸机侧)。

        POST:仅本机管理令牌(插件 host 半直连,带 X-BC-Admin)。body=
        {plugin, edition, hostApp, hostAppVersion, dsh} —— 插件版本 + 宿主环境
        (DeepSeek 官方 / DSH.Next / 其他软件 + 各自版本号)。白名单清洗后写
        state.client_versions(字段级 update_state,防呆:非 dict 直接丢弃)。
        GET:已验证会话或管理令牌 —— 返回存档 + 闸机构建号,面板/调试用。
        版本消费方:① _inject_pwa_tags 往面板 HTML 注 <meta name=bc-versions>
        (App SHIM_JS 读走经 DshDiag 桥进诊断包;网页端也能读);② /healthz 透出。
        """
        if str(self.command or "GET").upper() == "POST":
            # 写入口:只认本机管理令牌(插件 host)。公网已验证设备不能代宿主伪造版本。
            if not self._is_admin_call():
                self._send_json(403, {"ok": False, "error": "仅限本机管理令牌"})
                return
            try:
                body = self._read_json_body(max_bytes=8192)
            except Exception:
                body = None
            if body is None:
                return  # 413/400 已由 _read_json_body 发出
            if not isinstance(body, dict):
                self._send_json(400, {"ok": False, "error": "JSON body 必须是对象"})
                return
            clean = {}
            for key in ("plugin", "edition", "hostApp", "hostAppVersion", "dsh"):
                v = body.get(key)
                if v is None:
                    continue
                s = str(v).strip()[:40]
                if s:
                    clean[key] = s
            if not clean:
                self._send_json(400, {"ok": False, "error": "没有可用的版本字段"})
                return
            clean["at"] = time.time()

            def _mut(st):
                st["client_versions"] = clean
                return st
            update_state(_mut)
            self._send_json(200, {"ok": True, "versions": clean})
            return
        # GET:读存档(会话或管理令牌;版本号不敏感但也不必公开)
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        st = gate_state()
        cv = st.get("client_versions")
        self._send_json(200, {"ok": True, "versions": cv if isinstance(cv, dict) else None,
                              "gate": self._gate_build_stamp()})

    def _gate_files_list(self):
        """远控端「取文件」目录浏览(2026-11-27):App 状态面板「取文件」页签用。

        鉴权:必须已通过 2FA/会话(_gate_ok) —— 与下载端点 /file 同一把锁。
        不带 ?path= → 返回快速根(常用目录 + 本副本目录 + 各盘符),供首屏点选;
        ?path=<绝对路径> → 列该目录(文件名/大小/修改时间/是否目录/完整路径)。
        安全闸(2026-11-27 用户拍板「全盘可浏览」的边界):
        - 浏览目标必须过 _path_in_denied_roots(家目录点目录/AppData/Windows/
          Program Files 硬拒绝),不过与「不存在」同口径 404,不暴露原因;
        - 逐条目再过同一道闸 + _download_denied(凭据/密钥族文件不在列表露出;
          下载端点 /file 还会再拦一次,这里先隐掉更干净);
        - 单次最多 _FILES_LIST_MAX 条,超出带 truncated 标记。
        下载本身仍走 /file?path= 的既有安全闸,这里只负责"看得见"。"""
        if not self._gate_ok():
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        from urllib.parse import urlsplit, parse_qs
        q = parse_qs(urlsplit(self.path).query)
        raw = (q.get("path") or [""])[0].strip()
        # 入口埋点(2026-11-27):之前只在拒绝时记,真机复现「请求逃逸」时看不到
        # 正常请求落到哪台;现在每次列目录都留痕(events 环形 60 条,够用)。
        _append_event("files_ls", "列目录 path=%s" % (raw[:120] or "<快速根>"))
        if not raw:
            roots, drives = [], []
            home = Path.home()
            for nm, label in (("Desktop", "桌面"), ("Downloads", "下载"),
                              ("Documents", "文档"), ("Videos", "视频"),
                              ("Pictures", "图片"), ("Music", "音乐")):
                p = home / nm
                try:
                    if p.is_dir():
                        roots.append({"path": str(p), "name": label})
                except OSError:
                    pass
            roots.append({"path": str(HERE), "name": "工作区"})
            for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
                d = c + ":\\"
                try:
                    if os.path.isdir(d):
                        drives.append(d)
                except OSError:
                    pass
            self._send_json(200, {"ok": True, "roots": roots, "drives": drives})
            return
        try:
            p = Path(raw)
            if not p.is_absolute():
                raise ValueError(raw)
            rp = p.resolve()
            is_dir = rp.is_dir()
        except (OSError, ValueError):
            rp, is_dir = None, False
        if not is_dir or _path_in_denied_roots(rp):
            # 与下载端点同口径:不区分「不存在」与「被拒绝」
            _append_event("files_ls", "目录未放行或不存在 path=%s" % raw[:120])
            self._send_json(404, {"ok": False, "error": "目录不存在或不可浏览"})
            return
        try:
            entries = []
            for e in rp.iterdir():
                try:
                    entries.append((e.is_dir(), e))
                except OSError:
                    continue
            entries.sort(key=lambda x: (not x[0], x[1].name.lower()))
        except OSError:
            self._send_json(403, {"ok": False, "error": "无法读取该目录"})
            return
        items, truncated, shown = [], False, 0
        for isd, e in entries:
            if shown >= _FILES_LIST_MAX:
                truncated = True
                break
            try:
                # 凭据文件与敏感根下的条目不在列表露出(下载层还会再拦一次)
                if _download_denied(e) or _path_in_denied_roots(e):
                    continue
                st = e.stat()
            except OSError:
                continue
            items.append({"name": e.name, "path": str(e), "dir": isd,
                          "size": None if isd else st.st_size,
                          "mtime": int(st.st_mtime)})
            shown += 1
        crumbs = []
        par = rp
        while True:
            crumbs.append({"path": str(par),
                           "label": par.name or (str(par).rstrip("\\") or str(par))})
            pp = par.parent
            if pp == par:
                break
            par = pp
        crumbs.reverse()
        self._send_json(200, {"ok": True, "path": str(rp),
                              "parent": (str(rp.parent) if rp.parent != rp else None),
                              "crumbs": crumbs,
                              "items": items, "truncated": truncated})

    def _gate_files_thumb(self):
        """「取文件」图片缩略图(2026-11-28):Pillow 现场生成 JPEG,
        进程内 LRU 缓存(键含 mtime,文件一变自动失效)。
        安全闸与 files/list、file 下载完全同口径:路径必须过
        _path_in_denied_roots + _download_denied,不过按 404 同口径回,
        不暴露是拒绝还是不存在。第三方部署缺 Pillow 时 503,
        手机端 onerror 回退到扩展名徽标,页面不破。"""
        if not self._gate_ok():
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        from urllib.parse import urlsplit, parse_qs
        q = parse_qs(urlsplit(self.path).query)
        raw = (q.get("path") or [""])[0].strip()
        try:
            w = int((q.get("w") or ["240"])[0])
        except ValueError:
            w = 240
        w = max(40, min(640, w))
        if not raw:
            self._send_json(400, {"ok": False, "error": "缺少 path"})
            return
        try:
            p = Path(raw)
            if not p.is_absolute():
                raise ValueError(raw)
            rp = p.resolve()
            is_file = rp.is_file()
        except (OSError, ValueError):
            rp, is_file = None, False
        if (not is_file or _download_denied(rp) or _path_in_denied_roots(rp)
                or rp.suffix.lower() not in _THUMB_EXTS):
            self._send_json(404, {"ok": False, "error": "没有可用的缩略图"})
            return
        try:
            mtime = rp.stat().st_mtime
        except OSError:
            self._send_json(404, {"ok": False, "error": "没有可用的缩略图"})
            return
        key = (str(rp), int(mtime), w)
        with _THUMB_LOCK:
            body = _THUMB_CACHE.get(key)
            if body is not None:
                try:
                    _THUMB_CACHE_ORDER.remove(key)
                except ValueError:
                    pass
                _THUMB_CACHE_ORDER.append(key)
        if body is None:
            try:
                import io
                from PIL import Image
                with Image.open(rp) as im:
                    if im.mode not in ("RGB", "L"):
                        im = im.convert("RGB")
                    im.thumbnail((w, w * 4))
                    buf = io.BytesIO()
                    im.save(buf, "JPEG", quality=80)
                    body = buf.getvalue()
            except ImportError:
                self._send_json(503, {"ok": False, "error": "缩略图组件不可用(缺少 Pillow)"})
                return
            except Exception:
                self._send_json(415, {"ok": False, "error": "该图片无法生成缩略图"})
                return
            with _THUMB_LOCK:
                _THUMB_CACHE[key] = body
                _THUMB_CACHE_ORDER.append(key)
                while len(_THUMB_CACHE_ORDER) > _THUMB_CACHE_MAX:
                    old = _THUMB_CACHE_ORDER.pop(0)
                    _THUMB_CACHE.pop(old, None)
        try:
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "private, max-age=86400")
            self.end_headers()
            self._responded = True
            if self.command == "HEAD":
                return
            self.wfile.write(body)
        except (ConnectionError, OSError):
            pass



    # ---- 取文件在线预览(2026-12-02,对齐 DSH 原生 documentpreview) ----
    # 与 /file 同一把锁(_gate_ok)+同一套安全闸(_resolve_download_by_path:
    # 凭据名单 + 敏感根拒绝,不过按「没找到」同口径 404)。预览只读,不落盘。
    def _preview_target(self):
        """预览端点共用的路径解析:query ?path= → 安全闸 → (Path,size,mtime) 或 None。"""
        from urllib.parse import urlsplit, parse_qs
        q = parse_qs(urlsplit(self.path).query)
        raw = (q.get("path") or [""])[0].strip()
        target = _resolve_download_by_path(raw) if raw else None
        if target is None or not target.is_file():
            return None
        try:
            st = target.stat()
        except OSError:
            return None
        return target, st.st_size, int(st.st_mtime)

    def _gate_file_text(self):
        """取文件·文本/代码分页预览:?path=&page=N。
        每页 1000 行(前端「加载更多」翻页),单行 2000 字符截断;
        前 8KB 嗅探到 NUL 判二进制回 415,前端落「不支持预览」。"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        from urllib.parse import urlsplit, parse_qs
        q = parse_qs(urlsplit(self.path).query)
        try:
            page = max(1, int((q.get("page") or ["1"])[0]))
        except ValueError:
            page = 1
        got = self._preview_target()
        if got is None:
            self._send_json(404, {"ok": False, "error": "文件不存在或不可预览"})
            return
        target, size, mtime = got
        if size > _TEXT_MAX_BYTES:
            self._send_json(413, {"ok": False, "error": "文件超过 64MB，不支持文本预览"})
            return
        try:
            with open(target, "rb") as f0:
                if b"\x00" in f0.read(8192):
                    self._send_json(415, {"ok": False, "binary": True,
                                          "error": "二进制文件不支持文本预览"})
                    return
            lines_out = []
            start_line = (page - 1) * _TEXT_PAGE_LINES + 1
            eof, truncated = True, False
            with open(target, "r", encoding="utf-8", errors="replace",
                      newline="") as f:
                for i, ln in enumerate(f, 1):
                    if i > _TEXT_MAX_LINES:
                        truncated = True
                        break
                    if i < start_line:
                        continue
                    if i >= start_line + _TEXT_PAGE_LINES:
                        eof = False
                        break
                    ln = ln.rstrip("\r\n")
                    if len(ln) > _TEXT_MAX_LINE_CHARS:
                        ln = ln[:_TEXT_MAX_LINE_CHARS] + " …"
                    lines_out.append(ln)
            self._send_json(200, {"ok": True, "page": page, "startLine": start_line,
                                  "lines": lines_out, "eof": eof,
                                  "truncated": truncated, "size": size, "mtime": mtime})
        except OSError:
            self._send_json(500, {"ok": False, "error": "文件读取失败"})

    def _gate_file_doc(self):
        """取文件·表格/文档结构化预览:xlsx / docx / csv / tsv → JSON。
        只用标准库(zipfile + ElementTree + csv);限额对齐 native excel
        (16MB / 500 行 × 40 列 / 25 万格),超出带 truncated 标记。"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        got = self._preview_target()
        if got is None:
            self._send_json(404, {"ok": False, "error": "文件不存在或不可预览"})
            return
        target, size, _mtime = got
        ext = target.suffix.lower()
        if ext == ".xlsx":
            return self._doc_xlsx(target)
        if ext == ".docx":
            return self._doc_docx(target)
        if ext in (".csv", ".tsv"):
            return self._doc_csv(target, ext)
        self._send_json(415, {"ok": False, "error": "该类型不支持结构化预览"})

    def _doc_xlsx(self, target):
        import zipfile
        import xml.etree.ElementTree as ET
        NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        RNS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
        PRNS = "{http://schemas.openxmlformats.org/package/2006/relationships}"

        def col_index(ref):
            col = 0
            for ch in ref:
                if ch.isalpha():
                    col = col * 26 + (ord(ch.upper()) - 64)
                else:
                    break
            return col - 1
        try:
            if target.stat().st_size > _DOC_MAX_BYTES:
                self._send_json(413, {"ok": False, "error": "表格超过 16MB，不支持预览"})
                return
            with zipfile.ZipFile(target) as z:
                names = set(z.namelist())
                shared = []
                if "xl/sharedStrings.xml" in names:
                    root = ET.fromstring(z.read("xl/sharedStrings.xml"))
                    for si in root.findall(NS + "si"):
                        shared.append("".join(t.text or "" for t in si.iter(NS + "t")))
                wb = ET.fromstring(z.read("xl/workbook.xml"))
                rel_map = {}
                if "xl/_rels/workbook.xml.rels" in names:
                    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
                    for rel in rels.iter(PRNS + "Relationship"):
                        rel_map[rel.get("Id")] = rel.get("Target") or ""
                sheets = []
                for sh in wb.iter(NS + "sheet"):
                    tgt = rel_map.get(sh.get(RNS + "id") or "", "")
                    if tgt.startswith("/"):
                        tname = tgt.lstrip("/")
                    elif tgt.startswith("xl/"):
                        tname = tgt
                    else:
                        tname = "xl/" + tgt
                    sheets.append((sh.get("name") or "Sheet", tname))
                out, total_cells = [], 0
                for name, tname in sheets[:_DOC_MAX_SHEETS]:
                    if tname not in names:
                        continue
                    sx = ET.fromstring(z.read(tname))
                    rows, seen, tr, total_rows = [], 0, False, 0
                    for row in sx.iter(NS + "row"):
                        total_rows += 1
                        if len(rows) >= _DOC_MAX_ROWS or total_cells >= _DOC_MAX_CELLS:
                            tr = True
                            break
                        grid, width = {}, 0
                        for c in row.findall(NS + "c"):
                            ci = col_index(c.get("r") or "")
                            if ci < 0 or ci >= _DOC_MAX_COLS:
                                continue
                            t = c.get("t")
                            if t == "inlineStr":
                                val = "".join(tt.text or "" for tt in c.iter(NS + "t"))
                            else:
                                v = c.find(NS + "v")
                                if v is None or v.text is None:
                                    val = ""
                                elif t == "s":
                                    try:
                                        val = shared[int(v.text)]
                                    except (ValueError, IndexError):
                                        val = ""
                                elif t == "b":
                                    val = "FALSE" if v.text in ("0", "") else "TRUE"
                                else:
                                    val = v.text
                            grid[ci] = val
                            width = max(width, ci + 1)
                            seen += 1
                            total_cells += 1
                        rows.append([grid.get(i, "") for i in range(width)])
                    out.append({"name": name, "rows": rows, "truncated": tr,
                                "totalRows": total_rows})
            self._send_json(200, {"ok": True, "kind": "xlsx", "sheets": out})
        except Exception:
            self._send_json(415, {"ok": False, "error": "表格解析失败（不是有效的 xlsx?）"})

    def _doc_docx(self, target):
        import zipfile
        import xml.etree.ElementTree as ET
        WNS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        try:
            if target.stat().st_size > _DOC_MAX_BYTES:
                self._send_json(413, {"ok": False, "error": "文档超过 16MB，不支持预览"})
                return
            with zipfile.ZipFile(target) as z:
                root = ET.fromstring(z.read("word/document.xml"))
            paras, tr = [], False
            for p in root.iter(WNS + "p"):
                if len(paras) >= _DOCX_MAX_PARAS:
                    tr = True
                    break
                paras.append("".join(t.text or "" for t in p.iter(WNS + "t")))
            self._send_json(200, {"ok": True, "kind": "docx",
                                  "paragraphs": paras, "truncated": tr})
        except Exception:
            self._send_json(415, {"ok": False, "error": "文档解析失败（不是有效的 docx?）"})

    def _doc_csv(self, target, ext):
        import csv as _csv
        import io
        try:
            with open(target, "rb") as f:
                raw = f.read(4 * 1024 * 1024)
        except OSError:
            self._send_json(500, {"ok": False, "error": "文件读取失败"})
            return
        text = raw.decode("utf-8-sig", "replace")
        delim = "\t" if ext == ".tsv" else ","
        if ext == ".csv":
            head = text.splitlines()[:1]
            if head and head[0].count(";") > head[0].count(","):
                delim = ";"
        rows, tr = [], False
        try:
            for row in _csv.reader(io.StringIO(text), delimiter=delim):
                if len(rows) >= _DOC_MAX_ROWS:
                    tr = True
                    break
                rows.append([c[:500] for c in row[:_DOC_MAX_COLS]])
        except csv.Error:
            pass
        self._send_json(200, {"ok": True, "kind": ext.lstrip("."), "rows": rows,
                              "truncated": tr})

    def _gate_pdfjs_asset(self, name):
        """pdf.js 静态资源(白名单两文件,legacy build 离线自带)。
        鉴权用会话:viewer 在同源 iframe 里,cookie 自动携带。"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        ctype = _PDFJS_MIME.get(name)
        if ctype is None:
            self._send_json(404, {"ok": False, "error": "no such asset"})
            return
        try:
            data = (_PDFJS_DIR / name).read_bytes()
        except OSError:
            self._send_json(404, {"ok": False,
                                  "error": "pdf.js 资源缺失(browserctl_pwa/pdfjs/)"})
            return
        self._send(200, data, ctype,
                   # R-6：带会话 Cookie 的 iframe 文档不能落 public 共享缓存
                   # （同代理缓存命中会把 A 用户的 viewer 页发给 B 用户）。
                   headers=[("Cache-Control", "private, max-age=86400")])

    def _gate_pdf_view(self):
        """取文件·统一预览页:PDF/Office/图片/HTML/Markdown/文本。
        Office 经 files/officepdf 转 PDF 后复用 pdf.js;页内自带缩放胶囊。"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        got = self._preview_target()
        if got is None:
            self._send_json(404, {"ok": False, "error": "文件不存在或不可预览"})
            return
        target = got[0]
        if target.suffix.lower() not in _PREVIEW_PAGE_EXTS:
            self._send_json(415, {"ok": False, "error": "该类型不支持在线预览"})
            return
        path_json = json.dumps(str(target), ensure_ascii=False).replace("</", "<\\/")
        self._send(200, _PDFVIEW_HTML.replace("__PATH__", path_json),
                   "text/html; charset=utf-8",
                   headers=[("Cache-Control", "no-store")])

    def _gate_office_pdf(self):
        """Office → PDF 字节；鉴权与路径安全闸和原文件下载完全一致。"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        got = self._preview_target()
        if got is None:
            self._send_json(404, {"ok": False, "error": "文件不存在或不可预览"})
            return
        target, _size, _mtime = got
        if target.suffix.lower() not in _OFFICE_EXTS:
            self._send_json(415, {"ok": False, "error": "不是可转换的 Office 文件"})
            return
        try:
            data = _office_convert_pdf(target)
        except _OfficePreviewError as e:
            self._send_json(e.status, {"ok": False, "error": e.message})
            return
        except Exception:
            self._send_json(500, {"ok": False, "error": "Office 预览内部错误，请稍后重试"})
            return
        self._send(200, data, "application/pdf",
                   headers=[("Cache-Control", "private, no-store")])
    # ---- 用量聚合端点（数据源 = DSH 本体 RPC，聚合引擎见 gate/usage.py）----
    # 与 files/list 同级同锁（_gate_ok 会话鉴权）；供手机端「主机状态 → 用量」页调用。

    def _usage_q(self):
        from urllib.parse import urlsplit, parse_qs
        q = parse_qs(urlsplit(self.path).query)

        def g(name, default=""):
            v = q.get(name) or [default]
            return str(v[0] if v[0] is not None else default)
        return g

    def _usage_range(self, g):
        # 新 App 传 range 时以电脑本地日期为准，避免手机/电脑跨时区选错“今日”。
        named = g("range")
        if named in ("day", "week", "m30", "month"):
            end_d = _dt.date.today()
            if named == "day":
                start_d = end_d
            elif named == "week":
                start_d = end_d - _dt.timedelta(days=6)
            elif named == "m30":
                start_d = end_d - _dt.timedelta(days=29)
            else:
                start_d = end_d.replace(day=1)
            return start_d.isoformat(), end_d.isoformat()
        start, end = g("start"), g("end")
        if not _usage_valid_date(start):
            start = _usage_today()
        if not _usage_valid_date(end) or end < start:
            end = start
        return start, end

    def _gate_usage_query(self):
        """区间聚合：GET /browserctl-gate/usage/query?start=YYYY-MM-DD&end=YYYY-MM-DD
        返回 {ok, totals, daily[], perModel[], perWorkspace[], hourly[], heatmap[], partial}。
        200 响应就是聚合对象本体（ok 字段仅为兼容面板判读而附带）。"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        try:
            g = self._usage_q()
            start, end = self._usage_range(g)
            refresh = g("refresh").lower() in ("1", "true", "yes")
            with _usage_lock:
                cold = not _usage["scan"]["done"] and _usage["scan"]["scanned"] == 0
                # 手动刷新必须等点击之后的新轮次，不能拿旧缓存改个查询时间就报成功。
                wait_pass = int(_usage["scan"].get("pass") or 0) + 1 if refresh else 0
            # 首次冷启动等最近一批；手动刷新最多等 10 秒，超时仍返回并保留 partial 真态。
            _usage_kick(wait_sec=10.0 if refresh else (6.0 if cold else 0.0),
                        min_scanned=0 if refresh else 25, wait_pass=wait_pass)
            self._send_json(200, _usage_query_cached(start, end))
        except _UsageError as e:
            self._send_json(502, {"ok": False, "error": str(e)[:300]})
        except BaseException as e:
            self._send_json(500, {"ok": False, "error": "用量聚合失败: %s" % (str(e)[:200])})

    def _gate_usage_records(self):
        """请求明细分页：GET /browserctl-gate/usage/records?start&end&limit&cursor&modelKey
        返回 {ok, items[], hasMore, nextCursor, total}；cursor 为 base64(offset)。"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        try:
            g = self._usage_q()
            start, end = self._usage_range(g)
            try:
                limit = int(g("limit", "50") or 50)
            except ValueError:
                limit = 50
            limit = max(1, min(200, limit))
            model_key = g("modelKey")[:1024]
            offset = 0
            cur = g("cursor")
            if cur:
                try:
                    pad = "=" * (-len(cur) % 4)
                    decoded = json.loads(base64.urlsafe_b64decode((cur + pad).encode("utf-8")).decode("utf-8"))
                    offset = int(decoded.get("o") or 0)
                    if offset < 0:
                        raise ValueError
                except Exception:
                    self._send_json(400, {"ok": False, "error": "游标已失效，请刷新重试"})
                    return
            _usage_kick(0.0)
            self._send_json(200, _usage_build_records(start, end, model_key, offset, limit))
        except _UsageError as e:
            self._send_json(502, {"ok": False, "error": str(e)[:300]})
        except BaseException as e:
            self._send_json(500, {"ok": False, "error": "明细读取失败: %s" % (str(e)[:200])})

    def _gate_usage_snapshot(self):
        """快照（价格页/工作区映射/写令牌）：GET /browserctl-gate/usage/snapshot"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        try:
            _usage_kick(0.0)
            self._send_json(200, _usage_snapshot())
        except BaseException as e:
            self._send_json(500, {"ok": False, "error": "快照读取失败: %s" % (str(e)[:200])})

    def _gate_usage_pricing(self):
        """价格配置：GET 读（含目录来源）；POST 保存手动覆盖并即时生效（重算在查询侧）。
        POST 需快照下发的 x-all-usage-request-token 头（不可跨站伪造的写能力）。"""
        if self.command == "POST":
            if not self._gate_ok():
                self._send_json(401, {"ok": False, "error": "未通过验证"})
                return
            site = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
            if site == "cross-site":
                self._send_json(403, {"ok": False, "error": "跨站请求被拒绝"})
                return
            with _usage_lock:
                want = _usage_request_token
            got = self.headers.get("x-all-usage-request-token") or ""
            if not want or not got or not hmac.compare_digest(got, want):
                self._send_json(403, {"ok": False, "error": "写令牌缺失或已轮换，请重新打开用量页"})
                return
            data = self._read_json_body()
            if data is None:
                return
            body = data.get("pricing") if isinstance(data.get("pricing"), dict) else data
            overrides = body.get("overrides") if isinstance(body, dict) else None
            result, err = _usage_pricing_write(overrides, data.get("backfill") is True)
            if err:
                self._send_json(400, {"ok": False, "error": err})
                return
            self._send_json(200, result)
            return
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        try:
            _usage_kick(0.0)
            self._send_json(200, _usage_pricing_read())
        except BaseException as e:
            self._send_json(500, {"ok": False, "error": "价格配置读取失败: %s" % (str(e)[:200])})

    def _gate_usage_status(self):
        """扫描进度（诊断用）：GET /browserctl-gate/usage/status"""
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        with _usage_lock:
            scan = dict(_usage["scan"])
            rows = sum(len(m) for m in _usage["rows"].values())
            turns = sum(len(m) for m in _usage["turns"].values())
        self._send_json(200, {"ok": True, "scan": scan, "rows": rows, "turns": turns,
                              "sessions": len(_usage["sessions"])})
    def _gate_session_days(self):
        """会话有效期(C2):GET 读(需会话验证),POST 改(仅本机管理员,query ?days=N,1-365)。
        只影响之后新签发的会话;已在线设备要立即收紧用 kick-all。"""
        if self.command == "POST":
            if not self._is_admin_call():
                self._send_json(403, {"ok": False, "error": "仅限本机管理员调用"})
                return
            from urllib.parse import urlsplit, parse_qs
            try:
                q = parse_qs(urlsplit(self.path).query)
                days = int((q.get("days") or ["0"])[0])
            except Exception:
                days = 0
            if days < 1 or days > 365:
                self._send_json(400, {"ok": False, "error": "days 须为 1-365 的整数"})
                return

            def _set(s):
                cfg = dict(s.get("settings") or {})
                cfg["session_days"] = days
                s["settings"] = cfg
                return s

            update_state(_set)
            _append_event("settings", "会话有效期改为 %d 天" % days)
            self._send_json(200, {"ok": True, "session_days": days})
            return
        if not (self._gate_ok() or self._is_admin_call()):
            # 插件 host 服务端代理调用没有 bc-gate cookie,走管理令牌通道
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        self._send_json(200, {"ok": True, "session_days": _session_days()})

    def _gate_computer_name(self):
        """电脑名(2026-12-18):GET 读(会话或管理令牌),POST 改(仅本机管理员,?name=)。
        空 name=恢复默认(用 Windows 主机名)。出码 URL 的 name 参数与 /sysinfo 的
        name/hostname 字段都以它为最高优先;长度 ≤40,控制字符就地剥掉。"""
        if self.command == "POST":
            if not self._is_admin_call():
                self._send_json(403, {"ok": False, "error": "仅限本机管理员调用"})
                return
            from urllib.parse import urlsplit, parse_qs
            try:
                q = parse_qs(urlsplit(self.path).query)
                name = (q.get("name") or [""])[0].strip()
            except Exception:
                name = ""
            name = "".join(ch for ch in name if ord(ch) >= 32)[:40]

            def _set(s):
                cfg = dict(s.get("settings") or {})
                if name:
                    cfg["computer_name"] = name
                else:
                    cfg.pop("computer_name", None)
                s["settings"] = cfg
                return s

            update_state(_set)
            _append_event("settings", "电脑名改为 %s" % (name if name else "(默认主机名)"))
            self._send_json(200, {"ok": True, "computer_name": name,
                                  "name": name or _gate_hostname(),
                                  "hostname": _gate_hostname()})
            return
        if not (self._gate_ok() or self._is_admin_call()):
            # 插件 host 服务端代理调用没有 bc-gate cookie,走管理令牌通道
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        try:
            custom = str((read_state().get("settings") or {}).get("computer_name") or "").strip()
        except Exception:
            custom = ""
        self._send_json(200, {"ok": True, "computer_name": custom,
                              "name": custom or _gate_hostname(),
                              "hostname": _gate_hostname()})

    def _gate_bind_recover_code(self):
        """dev-bind 的动态码恢复通道。成功返回 True(会话已重建),失败已自行回包并返回 False。"""
        st = gate_state()
        secret = st.get("totp_secret")
        code = ""
        try:
            from urllib.parse import urlsplit, parse_qs
            q = parse_qs(urlsplit(self.path).query)
            code = (q.get("code") or [""])[0].strip()
        except Exception:
            code = ""
        if not code:
            try:
                ln = int(self.headers.get("Content-Length") or 0)
                body = json.loads((self.rfile.read(ln) if 0 < ln <= 8192 else b"{}").decode("utf-8", "replace") or "{}")
                code = str(body.get("code") or "").strip()
            except Exception:
                code = ""
        # ① 免动态码兜底**仅限 2FA 关闭**。2FA 开启时 bc-gate cookie 只证明
        #    「某个持有 link_secret 的服务器签过它」,而 link_secret 就在服务器
        #    nginx 里:若这里认 cookie 就重建会话,服务器沦陷即可绕过 TOTP,再配合
        #    dev-bind 覆盖公钥完成设备 takeover(2026-11-18 审计 P0)。2FA 开启
        #    必须走下面的动态码;2FA 关闭本来就是低安全模式,保留自愈。
        ip = self._client_ip()
        cookie_dev = self._gate_active_dev()
        if not code:
            if (cookie_dev and cookie_dev not in _gate_kicked_set()
                    and _device_known(cookie_dev) and not st.get("totp_enabled")):
                ua = self.headers.get("User-Agent", "")[:200]
                name = _friendly_device_name(ua)
                kind = "app" if self._is_app_ua() else "web"
                with _gate_lock:
                    _sessions[cookie_dev] = {
                        "ip": ip, "ua": ua, "name": name, "kind": kind,
                        # 非管理员当面扫码:只有 enforce 关闭时才允许首次登记公钥
                        "_fresh_pair": not _sig_enforced(),
                        "since": time.time(), "ts": time.time()}
                _device_ensure(cookie_dev, _sessions[cookie_dev])
                _dump_sessions()
                _append_event("recover", "Cookie 信任自动恢复(2FA 关闭) dev=%s IP=%s"
                              % (cookie_dev[:8], ip))
                return True
            # 2FA 开启:统一提示重新扫码,绝不凭 cookie 建会话
            self._send_json(401, {"ok": False,
                                  "error": "设备会话已失效,请重新扫码配对",
                                  "need_pair": True,
                                  "need_code": bool(st.get("totp_enabled") and secret)})
            return False
        if not (st.get("totp_enabled") and secret):
            self._send_json(401, {"ok": False, "error": "未通过验证,请先完成动态码校验",
                                  "need_code": True})
            return False
        ip = self._client_ip()
        if verify_global_tripped():
            self._send_json(429, {"ok": False, "error": "验证尝试过多,已临时关闭,请约 15 分钟后再试"})
            return False
        if not brute_check(ip):
            self._send_json(429, {"ok": False, "error": "错误次数过多,已冻结 15 分钟"})
            return False
        if not (len(code) == 6 and code.isdigit()):
            rr = totp_recovery_consume(code)
            if not rr.get("ok"):
                brute_fail(ip)
                verify_global_fail_bump()
                self._send_json(401, {"ok": False, "error": "恢复码错误或已使用",
                                      "need_code": True})
                return False
            brute_clear(ip)
            self._gate_recovery_remaining = int(rr.get("remaining") or 0)
            _append_event("recover", "恢复码验证通过 IP=%s 剩余=%d"
                          % (ip, self._gate_recovery_remaining))
        else:
            if totp_replay_hit(code):
                self._send_json(409, {"ok": False, "error": "该动态码刚刚已使用,请等下一个动态码(约 30 秒)后再试"})
                return False
            if not totp_verify(secret, code):
                brute_fail(ip)
                verify_global_fail_bump()
                self._send_json(401, {"ok": False, "error": "动态码错误", "need_code": True})
                return False
            brute_clear(ip)
        # 动态码恢复是用户显式重新授权:保留原 dev 并移出已踢名单,不能换新
        # dev——这里不像 /verify 会重发 bc-gate cookie,换了身份会让旧 cookie
        # 永远对不上,表现为「输完动态码还是 401」。
        dev = self._gate_active_dev()
        if not dev:
            cand = ""
            try:
                from urllib.parse import urlsplit as _us, parse_qs as _pq
                cand = (_pq(_us(self.path).query).get("dev") or [""])[0].strip().lower()
            except Exception:
                cand = ""
            if not re.fullmatch(r"[0-9a-f]{8,64}", cand or ""):
                cand = ""
            # 引导页带上 SW IndexedDB 里的旧 dev(?dev=):沿用同一设备身份,避免每次
            # 恢复都新建一台「幽灵设备」;头/参数都没有才发新 dev。
            dev = (self.headers.get("X-BC-Dev") or "").strip() or cand or _secrets.token_hex(8)
        if dev in _gate_kicked_set():
            try:
                update_state(lambda s: {**s, "gate_kicked_devs":
                                        [d for d in (s.get("gate_kicked_devs") or []) if d != dev]})
            except Exception:
                pass
        ua = self.headers.get("User-Agent", "")[:200]
        name = _friendly_device_name(ua)
        kind = "app" if self._is_app_ua() else "web"
        with _gate_lock:
            _sessions[dev] = {"ip": ip, "ua": ua, "name": name, "kind": kind,
                              # 动态码=第二因子,等同管理员当面授权,允许首次登记公钥
                              "_fresh_pair": True,
                              # 做实 2FA(G10):动态码已通过
                              "verified": True,
                              "since": time.time(), "ts": time.time()}
        _device_ensure(dev, _sessions[dev])
        _dump_sessions()
        _append_event("recover", "动态码恢复设备凭证 dev=%s IP=%s UA=%s" % (dev[:8], ip, ua[:40]))
        try:
            _server_register_device(dev, name, ip, ua)
        except Exception:
            pass
        # Cookie 已丢失(被 deny 清掉/无痕窗口)时,把恢复出的新身份顺手种回浏览器,
        # 否则 dev-bind 仍然 400「无法识别设备身份」,闭环断在最后一步(2026-11-27 用户
        # 实测「输完 6 位动态码还是未授权」的根因之一)。_send_json 会消费这个头。
        if not self._gate_active_dev():
            try:
                bc = gate_mint_cookie(st.get("link_secret") or "", dev, ip, ua)
                self._gate_recover_cookie = (
                    "%s=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Lax%s"
                    % (GATE_COOKIE, bc, _gate_max_age(), self._cookie_secure()))
                self._gate_recover_dev = dev
            except Exception:
                pass
        return True

    def _bind_proof_ok(self, dev, pk_hex, old_pk):
        """公钥**换绑**必须证明持有旧私钥:签名串 bind\\n<dev>\\n<new_pk>\\n<ts>。
        正常重连用同一把 Keystore key(幂等),不需要证明;只有换 key 才要。
        这样即使服务器伪造 cookie,也不能把已绑定设备的公钥换成自己的。"""
        proof = (self.headers.get("X-BC-Bind-Sig") or "").strip().lower()
        ts = (self.headers.get("X-BC-Bind-Ts") or "").strip()
        if not proof or not ts:
            try:
                from urllib.parse import urlsplit, parse_qs
                q = parse_qs(urlsplit(self.path).query)
                proof = (q.get("bind_sig") or [""])[0].strip().lower()
                ts = (q.get("bind_ts") or [""])[0].strip()
            except Exception:
                pass
        try:
            ts_i = int(float(ts))
        except Exception:
            return False
        if abs(time.time() - ts_i) > _SIG_WINDOW:
            return False
        msg = ("bind\n%s\n%s\n%d" % (dev, pk_hex, ts_i)).encode()
        try:
            return _p256_verify(bytes.fromhex(old_pk), msg, bytes.fromhex(proof))
        except Exception:
            return False

    def _bind_self_ok(self, pk_hex):
        """首次登记公钥时,用**新私钥**对公钥自证:bind-new\\n<pk>\\n<ts>。
        服务器能改 dev-bind 请求的 query(路径签名不覆盖 query),不拦就能把
        用户刚生成的公钥换成服务器自己的公钥(审计 P0)。老客户端可用
        settings.require_bind_self=false 临时兼容,默认强制。"""
        try:
            st = gate_state()
            if (st.get("settings") or {}).get("require_bind_self") is False:
                return True
        except Exception:
            pass
        proof = (self.headers.get("X-BC-Bind-Self") or "").strip().lower()
        ts = (self.headers.get("X-BC-Bind-Self-Ts") or "").strip()
        if not proof or not ts:
            try:
                from urllib.parse import urlsplit, parse_qs
                q = parse_qs(urlsplit(self.path).query)
                proof = (q.get("bind_self") or [""])[0].strip().lower()
                ts = (q.get("bind_self_ts") or [""])[0].strip()
            except Exception:
                pass
        try:
            ts_i = int(float(ts))
        except Exception:
            return False
        if abs(time.time() - ts_i) > _SIG_WINDOW:
            return False
        msg = ("bind-new\n%s\n%d" % (pk_hex, ts_i)).encode()
        try:
            return _p256_verify(bytes.fromhex(pk_hex), msg, bytes.fromhex(proof))
        except Exception:
            return False

    def _gate_dev_bind(self):
        """L1/L2 密钥分发:已验证会话(bc-gate cookie)换本设备签名凭证。
        - GET:已登记 ECDSA 公钥 → 只回 mode=ecdsa;未登记且 enforce ON → 也不下发
          对称 dev_key(否则服务器伪造 cookie 就能领走 HMAC key,绕过 L2)。
          只有 enforce OFF 的兼容模式才下发旧 dev_key。
        - POST(L2):设备上送 ECDSA P-256 公钥(私钥在设备端生成且不出设备)。
          已绑定公钥的设备只允许「同一把公钥」幂等重登;换绑必须旧私钥签名,
          防止服务器沦陷后覆盖公钥做设备 takeover。"""
        if not self._gate_ok():
            # 免二维码恢复(2026-11-17):「全部踢下线」/2FA 开关会清会话,设备密钥也可能已被撤销,
            # 此时旧链路只剩「重新扫码配对」一条路,手机端等于彻底进不去。这里允许用一次动态码
            # (第二因子)恢复:校验通过就为当前 Cookie 设备重建会话,再照常下发/登记密钥。
            if not self._gate_bind_recover_code():
                return
        dev = self._gate_active_dev() or (getattr(self, "_gate_recover_dev", "") or "")
        self._gate_recover_dev = ""
        if not dev:
            self._send_json(400, {"ok": False,
                                  "error": "无法识别设备身份,请用配对链接重新打开",
                                  "need_code": True})
            return
        with _gate_lock:
            sess = dict(_sessions.get(dev) or {})
        fresh = bool(sess.get("_fresh_pair"))
        admin = self._is_admin_call()
        if self.command == "POST":
            pk_hex = ""
            try:
                from urllib.parse import urlsplit, parse_qs
                q = parse_qs(urlsplit(self.path).query)
                pk_hex = (q.get("pubkey") or [""])[0].strip().lower()
            except Exception:
                pk_hex = ""
            if not pk_hex:
                try:
                    ln = int(self.headers.get("Content-Length") or 0)
                    body = json.loads((self.rfile.read(ln) if 0 < ln <= 8192 else b"{}").decode("utf-8", "replace") or "{}")
                    pk_hex = str(body.get("pubkey") or "").strip().lower()
                except Exception:
                    pk_hex = ""
            if not re.fullmatch(r"[0-9a-f]{130}", pk_hex or "") or not pk_hex.startswith("04"):
                self._send_json(400, {"ok": False,
                                      "error": "公钥格式无效(需 65 字节非压缩 P-256 点的 hex)"})
                return
            if not _p256_pubkey_valid(bytes.fromhex(pk_hex)):
                self._send_json(400, {"ok": False, "error": "公钥不在 P-256 曲线上"})
                return
            reject = None
            with _devices_lock:
                d = _devices.get(dev)
                if d is None:
                    self._send_json(400, {"ok": False, "error": "设备档案不存在,请重新配对"})
                    return
                old_pk = (d.get("dev_pubkey") or "").strip().lower()
                if old_pk and old_pk != pk_hex:
                    if not admin and not self._bind_proof_ok(dev, pk_hex, old_pk) \
                            and not (fresh and self._bind_self_ok(pk_hex)):
                        # 动态码恢复/当面扫码的会话(_fresh_pair)=管理员第二因子,允许换绑:
                        # 引导页历史版本 genkeys 会先冲掉本机旧私钥,「旧私钥签名」永远凑
                        # 不出来,用户被 409 死锁只能重扫码(2026-11-27 用户实测
                        # 「该设备已绑定其他密钥」)。换绑仍要求新私钥自证(_bind_self_ok),
                        # 服务器伪造 cookie 的会话没有 _fresh_pair,拿不到这个口子。
                        reject = "该设备已绑定其他密钥,需旧设备签名或重新扫码配对"
                elif not old_pk and not fresh and not admin:
                    # 首次绑定只允许「刚扫码/刚输动态码」的会话;服务器伪造的
                    # cookie 恢复会话没有 _fresh_pair,不能抢先登记公钥。
                    reject = "配对授权已失效,请重新扫码后再登记设备密钥"
                if reject is None and not old_pk and not admin \
                        and not self._bind_self_ok(pk_hex):
                    # 新公钥必须自证持有对应私钥:防服务器在配对请求里换 pubkey。
                    reject = "公钥自证失败,请更新客户端后重新扫码配对"
                if reject is None:
                    d["dev_pubkey"] = pk_hex
                    d.pop("dev_key", None)  # 升级 ECDSA 后对称密钥立即作废(防降级)
            if reject:
                self._send_json(409, {"ok": False, "error": reject,
                                      "need_pair": True})
                return
            _dump_devices()
            _append_event("devbind", "登记设备公钥 dev=%s…(ECDSA,私钥不出设备)" % dev[:8])
            self._send_json(200, {"ok": True, "dev": dev, "mode": "ecdsa"})
            return
        pk = _device_pubkey(dev)
        if pk:
            self._send_json(200, {"ok": True, "dev": dev, "mode": "ecdsa"})
            return
        if _sig_enforced():
            # enforce ON 时绝不下发 HMAC key:它一旦被服务器拿走,设备签名即被伪造。
            # 新版引导页拿到 mode=ecdsa 会直接生成 ECDSA key 并 POST 公钥。
            self._send_json(200, {"ok": True, "dev": dev, "mode": "ecdsa",
                                  "need_bind": True})
            return
        key = _device_devkey(dev)
        if not key:
            self._send_json(400, {"ok": False, "error": "设备档案不存在,请重新配对"})
            return
        _append_event("devbind", "下发设备密钥 dev=%s…(兼容模式)" % dev[:8])
        self._send_json(200, {"ok": True, "dev": dev, "key": key})

    def _gate_sig_toggle(self):
        """L1 强制开关:GET 读(会话或管理员);POST ?enforce=0/1 仅本机管理员。
        开启后无签名请求一律 401+引导页;切之前确认各端已拿到密钥(宽容期事件归零)。"""
        if self.command == "POST":
            if not self._is_admin_call():
                self._send_json(403, {"ok": False, "error": "仅限本机管理员"})
                return
            try:
                from urllib.parse import urlsplit, parse_qs
                q = parse_qs(urlsplit(self.path).query)
            except Exception:
                q = {}
            want = (q.get("enforce") or [""])[0].strip() in ("1", "true", "on")
            # 启用护栏：只在「活跃设备覆盖率达标」时允许打开。
            # 关掉永远不受限（回滚必须随时可用）。--force 语义走 ?force=1，
            # 留给「我知道有一台还没升级，先开」的明确决策。
            if want:
                _force = (q.get("force") or [""])[0].strip() in ("1", "true", "on")
                _rd = _sig_readiness()
                if not _rd["ready"] and not _force:
                    self._send_json(409, {
                        "ok": False,
                        # F7(防呆排查 2026-12-18):API 参数(?force=1)不再写进用户
                        # 文案——面板有「仍要开启(我已确认风险)」按钮兜住 force 语义。
                        "error": "活跃设备里仍有 %d 台没有设备密钥（%d/%d，需 ≥%d%%）；"
                                 "此时开启强制会让它们全部被拦在引导页。"
                                 "确认所有常用设备都已升级并完成绑定后，"
                                 "请在面板「强制签名」卡片使用「仍要开启(我已确认风险)」按钮。"
                                 % (_rd["remaining"], _rd["recent_with_key"],
                                    _rd["recent_total"], int(SIG_READY_RATIO * 100)),
                        "readiness": _rd,
                    })
                    return
            update_state(lambda s: {**s, "settings": {**(s.get("settings") or {}),
                                                      "enforce_dev_sig": want}})
            _append_event("settings", "L1 设备签名强制已%s" % ("开启" if want else "关闭"),
                          state_key="sig_enforce")
            self._send_json(200, {"ok": True, "enforce": want,
                                  "readiness": _sig_readiness()})
            return
        if not (self._gate_ok() or self._is_admin_call()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        # 设备明细(IP/名称/最后在线)只给本机管理员;普通已配对设备只拿计数,
        # 否则任一被授权的手机都能枚举这台电脑的全部配对设备(审计 P1 信息泄露)。
        _admin_view = self._is_admin_call()
        _self_dev = self._gate_active_dev()
        with _devices_lock:
            n = sum(1 for d in _devices.values() if d.get("dev_key"))
            npk = sum(1 for d in _devices.values() if d.get("dev_pubkey"))
            _all_rows = sorted(_devices.values(), key=lambda d: -(d.get("last_seen") or 0))[:100]
            rows = (_all_rows if _admin_view
                    else [d for d in _all_rows if d.get("key") == _self_dev])
            device_list = [{
                "dev": d.get("key") or "",
                "name": d.get("name") or "",
                "kind": d.get("kind") or "",
                "ip": d.get("ip") or "",
                "last_seen": int(d.get("last_seen") or 0),
                "times": int(d.get("times") or 0),
                "online": bool(d.get("online")),
                "has_key": bool(d.get("dev_key")),
                "has_pubkey": bool(d.get("dev_pubkey")),
            } for d in rows]
        self._send_json(200, {"ok": True, "enforce": _sig_enforced(),
                              "devices": len(_devices), "devices_with_key": n,
                              "devices_with_pubkey": npk, "device_list": device_list})
    # ---- App 发布管理 ----

    def _gate_app_version(self):
        """公共版本信息接口(无鉴权)。手机 App 检查更新时调用。"""
        config = _app_config_read()
        apks = _app_apks_list()
        self._send_json(200, {
            "ok": True,
            "enabled": config.get("enabled", False),
            "latest_version_name": config.get("latest_version_name", ""),
            "latest_version_code": config.get("latest_version_code", 0),
            "min_supported_version_code": config.get("min_supported_version_code", 0),
            "download_url": config.get("download_url", ""),
            "release_notes": config.get("release_notes", ""),
            "force_update_message": config.get("force_update_message", ""),
            "apks": apks,
        })

    def _gate_app_release_config_read(self):
        """读发布配置(管理员)。"""
        if not self._gate_ok():
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        config = _app_config_read()
        apks = _app_apks_list()
        self._send_json(200, {"ok": True, "config": config, "apks": apks})

    def _gate_app_release_config_write(self):
        """写发布配置(管理员)。"""
        # 必须是本机管理员(127.0.0.1 回环 + X-BC-Admin/?at= 令牌),不能只 _gate_ok():
        # 任意已配对设备(30 天 cookie)改 download_url/最低版本 = App 更新投毒链
        # (2026-11-07 审计 S2;插件面板不直连本端点,走官方 /api/admin/app/*,无调用方受影响)。
        if not (self._is_admin_call() and self._gate_ok()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        data = self._read_json_body()
        if data is None:
            return
        config = _app_config_read()
        for key in ("enabled", "latest_version_name", "latest_version_code",
                     "min_supported_version_code", "download_url",
                     "release_notes", "force_update_message"):
            if key in data:
                config[key] = data[key]
        _app_config_write(config)
        self._send_json(200, {"ok": True, "config": config})

    def _gate_app_apks_list(self):
        """列出已上传 APK(管理员)。"""
        if not self._gate_ok():
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        apks = _app_apks_list()
        self._send_json(200, {"ok": True, "apks": apks})

    def _gate_app_apk_upload(self):
        """上传 APK 文件(管理员)。原始字节流 + X-Appk-Filename 头,
        不用 cgi 模块(Python 3.13 已移除;multipart 解析也省了)。上限 200MB。"""
        # 同 release-config:已配对会话可上传任意 APK 供无鉴权的 /app/download 分发 = 投毒面,
        # 收紧为本机管理员(2026-11-07 审计 S2)。
        if not (self._is_admin_call() and self._gate_ok()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        from urllib.parse import urlsplit, parse_qs
        filename = (self.headers.get("X-Appk-Filename") or "").strip()
        if not filename:
            try:
                q = parse_qs(urlsplit(self.path).query)
                filename = (q.get("filename") or [""])[0]
            except Exception:
                filename = ""
        safe_name = Path(filename or "").name
        if not safe_name or ".." in safe_name or "/" in safe_name or "\\" in safe_name:
            self._send_json(400, {"ok": False, "error": "缺少或非法的文件名(X-Appk-Filename 头)"})
            return
        if not safe_name.lower().endswith(".apk"):
            self._send_json(400, {"ok": False, "error": "仅支持 .apk 文件"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > 200 * 1024 * 1024:
            self._send_json(413, {"ok": False, "error": "文件为空或超过 200MB 上限"})
            return
        APP_DIR.mkdir(parents=True, exist_ok=True)
        target = APP_DIR / safe_name
        remaining = length
        with open(target, "wb") as out:
            while remaining > 0:
                chunk = self.rfile.read(min(65536, remaining))
                if not chunk:
                    break
                out.write(chunk)
                remaining -= len(chunk)
        harden_file_perms(target)
        version_name, version_code = _app_parse_version_from_filename(safe_name)
        self._send_json(200, {
            "ok": True,
            "filename": safe_name,
            "size": target.stat().st_size,
            "version_name": version_name,
            "version_code": version_code,
            "url": "/browserctl-gate/app/download/" + safe_name,
        })

    def _gate_app_apk_delete(self, filename):
        """删除已上传的 APK(管理员)。"""
        if not (self._is_admin_call() and self._gate_ok()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        ok = _app_apk_delete(filename)
        self._send_json(200, {"ok": ok})

    def _gate_download_response(self, f, st, ctype, disposition, cache_control):
        """按 Range/If-Range 流式发送下载响应（调用方已完成鉴权/白名单/大小闸）。

        f 为已打开的二进制文件，st 是其 fstat()。200/206 都按固定大小分块从
        磁盘读，不把大文件整包读进内存；HEAD 只回头不写体。
        """
        total = int(st.st_size)
        etag, lastmod = _download_validators(st)
        rng_all = self.headers.get_all("Range") or []
        rng = ",".join(rng_all) if rng_all else None   # 多行 Range 等价于多段，416
        if rng is not None:
            if_range = self.headers.get("If-Range")
            if if_range is not None and not _if_range_matches(if_range, etag, lastmod):
                rng = None        # 验证器不匹配：忽略 Range，回退完整 200
        start, end = 0, total - 1
        status = 200
        if rng is not None:
            got = _http_range_parse(rng, total)
            if got is None:
                self._gate_download_416(total, etag, lastmod)
                return
            start, end = got
            status = 206
        length = (end - start + 1) if total > 0 else 0
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, total))
        self.send_header("ETag", etag)
        self.send_header("Last-Modified", lastmod)
        self.send_header("Content-Disposition", disposition)
        self.send_header("Cache-Control", cache_control)
        self.end_headers()
        self._responded = True
        if (self.command or "").upper() == "HEAD":
            return
        if length <= 0:
            return
        try:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(262144, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)
        except ConnectionError:
            pass
        except OSError:
            pass

    def _gate_download_416(self, total, etag, lastmod):
        """Range 非法/越界/多段：416 + Content-Range: bytes */total，不发文件字节。"""
        self._send(416, "range not satisfiable\n", "text/plain; charset=utf-8",
                   headers=[("Content-Range", "bytes */%d" % total),
                            ("Accept-Ranges", "bytes"),
                            ("ETag", etag),
                            ("Last-Modified", lastmod)])

    def _gate_app_apk_download(self, filename):
        """公共 APK 下载(无鉴权)。支持单段 Range/If-Range；分块流式发送不读整包。"""
        safe_name = Path(filename).name
        if ".." in safe_name or "/" in safe_name or "\\" in safe_name:
            self._send(403, "forbidden", "text/plain")
            return
        target = APP_DIR / safe_name
        if not target.is_file() or target.suffix.lower() != ".apk":
            self._send(404, "not found", "text/plain")
            return
        try:
            f = open(target, "rb")
        except OSError:
            self._send(404, "not found", "text/plain")
            return
        try:
            st = os.fstat(f.fileno())
            self._gate_download_response(
                f, st, "application/vnd.android.package-archive",
                'attachment; filename="%s"' % safe_name,
                "public, max-age=3600")
        except ConnectionError:
            pass  # 客户端中途取消下载属正常(含 ConnectionAbortedError)
        except OSError:
            pass
        finally:
            try:
                f.close()
            except OSError:
                pass

    def _gate_file_download(self):
        """按文件名/路径把本机文件发给远控端(面板文件卡片上的「下载」按钮用)。

        鉴权:必须已通过 2FA/会话(_gate_ok) —— 这个端点等于把电脑上的文件
        发到对面手机,和面板同一把锁,公网陌生人拿不到任何东西。
        ① ?name=<文件名>:路径由闸机在白名单根里自己找(App 发布目录 > 工作区 >
           兄弟项目 > 用户常用目录 > DSH 附件库,同名取最新),天然无目录穿越;
        ② ?path=<完整路径>(2026-11-09 新增):交付文件可能落在工作区之外
           (桌面 video/promo/out 实锤),纯文件名解析会 404 —— 客户端把卡片
           aria-label 里的完整路径一并带来,闸机只认通过安全闸的路径
           (_resolve_download_by_path:存在 + 凭据名单 + 敏感根拒绝),
           任何一条不过都按「没找到」同口径 404,不暴露原因。
        流式分块发送,不整包进内存;中文文件名走 RFC 5987 双写法。"""
        if not self._gate_ok():
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        from urllib.parse import urlsplit, parse_qs
        q = parse_qs(urlsplit(self.path).query)
        name = (q.get("name") or [""])[0].strip()
        raw_path = (q.get("path") or [""])[0].strip()
        if raw_path and ("\\" in raw_path or "/" in raw_path):
            target = _resolve_download_by_path(raw_path)
            if target is None:
                # 与「没找到」同口径:不暴露是拒绝名单还是真不存在
                _append_event("file_dl", "路径未放行或不存在 name=%s"
                              % (name or target or "?")[:80])
                self._send_json(404, {"ok": False,
                                      "error": "电脑上没找到这个文件（可能已被移动或删除）"})
                return
            safe_name = target.name   # 以真实路径的名字为准,不信任 name 参数
        else:
            safe_name = Path(name).name if name else ""
            if (not safe_name or safe_name in (".", "..")
                    or "/" in name or "\\" in name or len(safe_name) > 200
                    or any(ord(c) < 32 for c in safe_name)):
                self._send_json(400, {"ok": False, "error": "缺少或非法的文件名"})
                return
            target = _resolve_download_candidate(safe_name)
            if target is None or _download_denied(target):
                # 拒绝名单二次复核(纵深防御):解析层已过滤,这里再拦一次,
                # 且拒绝与"没找到"同口径回复,不暴露文件是否存在
                _append_event("file_dl", "未找到 name=%s" % safe_name[:80])
                self._send_json(404, {"ok": False,
                                      "error": "电脑上没找到这个文件（可能已被移动或删除）"})
                return
        try:
            f = open(target, "rb")
        except OSError:
            self._send_json(404, {"ok": False, "error": "文件读取失败"})
            return
        try:
            st = os.fstat(f.fileno())
            size = int(st.st_size)
            if size > 512 * 1024 * 1024:
                self._send_json(413, {"ok": False,
                                      "error": "文件超过 512MB，暂不支持手机下载"})
                return
            _append_event("file_dl", "发送 name=%s %dB" % (safe_name[:80], size))
            ctype = _DL_MIME.get(target.suffix.lower(), "application/octet-stream")
            self._gate_download_response(f, st, ctype,
                                         _content_disposition(safe_name), "no-store")
        except ConnectionError:
            pass  # 客户端中途取消下载属正常(含 ConnectionAbortedError)
        except OSError:
            pass
        finally:
            try:
                f.close()
            except OSError:
                pass
    def _gate_verify(self):
        ip = self._client_ip()
        # 全局熔断优先于单 IP 限速:跨 IP 汇总失败数超阈值(200 次/15min)说明
        # 正在被分布式爆破,所有 /verify 一律 429,不给任何 IP 继续试码的机会。
        if verify_global_tripped():
            _append_event("verify", "全局熔断中,拒绝 /verify IP=%s" % ip)
            self._send_json(429, {"ok": False,
                                  "error": "验证尝试过多,已临时关闭,请约 15 分钟后再试"})
            return
        if not brute_check(ip):
            # 防呆排查 F4(2026-12-18):区分「自己输错被冻」与「表满连坐」,并给
            # 倒计时数据(前端显示)。此前三种成因共用一句文案且无任何出路提示。
            snap = brute_snapshot(ip)
            if snap.get("table_full"):
                self._send_json(429, {"ok": False,
                                      "error": "安全防护已临时收紧(服务器正在被试探),请约 15 分钟后再试",
                                      "reason": "table_full"})
            else:
                left = int(snap.get("locked_left") or 0)
                self._send_json(429, {"ok": False,
                                      "error": "错误次数过多,已冻结 %d 分钟,到点自动解锁"
                                               % max(1, (left + 59) // 60),
                                      "locked_left": left, "reason": "ip_locked"})
            return
        data = self._read_json_body()
        if data is None:
            return
        st = gate_state()
        secret = st.get("totp_secret")
        if not st.get("totp_enabled") or not secret:
            self._send_json(400, {"ok": False, "error": "2FA 未启用"})
            return
        code = str(data.get("code", "")).strip()
        recovery_remaining = None
        use_recovery = (str(data.get("kind", "")).strip().lower() in ("recovery", "recover", "backup")
                        or not (len(code) == 6 and code.isdigit()))
        if use_recovery:
            rr = totp_recovery_consume(code)
            if not rr.get("ok"):
                brute_fail(ip)
                verify_global_fail_bump()
                snap = brute_snapshot(ip)
                hint = ""
                if snap.get("locked_left"):
                    hint = "，已触发冻结"
                elif snap.get("fail_left"):
                    hint = "，还可尝试 %d 次" % snap["fail_left"]
                self._send_json(401, {"ok": False, "error": "恢复码错误或已使用" + hint,
                                      "fail_left": int(snap.get("fail_left") or 0),
                                      "locked_left": int(snap.get("locked_left") or 0)})
                return
            brute_clear(ip)
            recovery_remaining = int(rr.get("remaining") or 0)
            _append_event("verify", "恢复码验证通过 IP=%s 剩余=%d" % (ip, recovery_remaining))
        else:
            if totp_replay_hit(code):
                self._send_json(409, {"ok": False,
                                      "error": "该动态码刚刚已使用,请等下一个动态码(约 30 秒)后再试"})
                return
            if not totp_verify(secret, code):
                brute_fail(ip)
                verify_global_fail_bump()  # 全局熔断计数:跨 IP 汇总(见防爆破区常量)
                # 防呆排查 F4:带剩余次数;接近冻结时提示校时(TOTP ±30s 窗口,时钟漂移
                # 的正常用户会「每次都输对还是错」连错到冻结,此前无任何提示)。
                snap = brute_snapshot(ip)
                hint = ""
                if snap.get("locked_left"):
                    hint = "，已触发冻结"
                elif snap.get("fail_left"):
                    hint = "，还可尝试 %d 次" % snap["fail_left"]
                    if snap["fail_left"] <= 2:
                        hint += "；若手机时间不准请先校时"
                self._send_json(401, {"ok": False, "error": "动态码错误" + hint,
                                      "fail_left": int(snap.get("fail_left") or 0),
                                      "locked_left": int(snap.get("locked_left") or 0)})
                return
            brute_clear(ip)
        # 时长余额拦截(阶段4):余额用尽时阻止新设备验证。
        # 仅拦「新建会话」;30 天设备信任 Cookie 的签发不动(fail-open:异常放行)。
        if not _gate_balance_allowed():
            self._send_json(403, {"ok": False,
                                  "error": "时长用尽，请前往 remote.ymzcc.com 个人中心签到获取更多时长"})
            return
        # 复用已有设备标识(退出后重新扫码仍是同一台设备)
        dev = self._gate_active_dev()
        if _DSH_REMOTE and dev and gate_cookie_is_temporary(self._gate_cookie_raw(), st["link_secret"]):
            self._send_json(403, {"ok": False, "error": "官方浏览器配对不支持临时会话。"})
            return
        if dev and dev in _gate_kicked_set():
            dev = None
        if not dev:
            dev = _secrets.token_hex(8)
        ua = self.headers.get("User-Agent", "")[:200]
        name = _friendly_device_name(ua)
        kind = "app" if self._is_app_ua() else "web"
        # 新设备/新 IP 通知(2026-11-16):known 判定要在 _device_ensure 之前取
        dev_key = _device_key({"dev": dev})
        known = bool(_device_known(dev_key))
        with _gate_lock:
            _sessions[dev] = {"ip": ip, "ua": ua,
                              "name": name, "kind": kind,
                              # 动态码验证=管理员当面授权,允许首次登记公钥
                              "_fresh_pair": True,
                              # 做实 2FA(G10,防呆排查 2026-12-18):验码通过才放行面板
                              "verified": True,
                              "since": time.time(), "ts": time.time()}
        with _gate_lock:
            _sess_snapshot = dict(_sessions.get(dev) or {})
        _device_ensure(dev_key, _sess_snapshot)
        _dump_sessions()
        _append_event("verify", "设备验证通过 IP=%s UA=%s" % (ip, ua[:40]))
        if not known:
            _notify_session(dev, name, kind, ip, ua, "new_device", "2fa")
        else:
            # 已知设备重验证:IP 变了才提醒(同一 IP 重验证属正常会话刷新,静默)。
            # 注意 _device_ensure 已把档案 ip 刷成本次 ip,这里读到的是「上次」值;
            # 同一 IP 重验证时 prev_ip == ip,不发通知。
            prev_ip = ""
            with _devices_lock:
                _d = _devices.get(_device_key(dev))
                prev_ip = (_d or {}).get("ip", "")
            if prev_ip and prev_ip != ip:
                _notify_session(dev, name, kind, ip, ua, "new_ip", "2fa")
        # 向服务端注册表登记设备(使 nginx 三端验证可通过;SSH 失败不阻塞)
        try:
            _server_register_device(dev, name, ip, ua)
        except Exception:
            pass
        cookie = gate_mint_cookie(st["link_secret"], dev, ip, ua)
        ok_body = {"ok": True}
        if recovery_remaining is not None:
            ok_body["recovery_remaining"] = recovery_remaining
        self._send_json(200, ok_body, headers=[
            ("Set-Cookie", "%s=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Lax%s"
             % (GATE_COOKIE, cookie, _gate_max_age(), self._cookie_secure()))])
    _BLACKLIST_MAX_ROWS = 1000

    @staticmethod
    def _dev_id_ok(dev):
        """R-68：设备 ID 只接受真实 dev 形态，拒绝数组/超大串/任意文本。"""
        return bool(re.fullmatch(r"[0-9a-f]{8,64}", str(dev or "")))

    @staticmethod
    def _blacklist_ip_normalize(raw):
        """R-69：仅接受合法单 IP，拒绝回环/未指定地址，返回 canonical 或 ''。"""
        import ipaddress
        try:
            addr = ipaddress.ip_address(str(raw or "").strip())
        except (ValueError, TypeError):
            return ""
        if addr.is_loopback or addr.is_unspecified:
            return ""
        return addr.compressed

    @staticmethod
    def _kick_cap_reject(dev, kicked):
        """R-69：已踢名单满时拒绝新增，绝不让垃圾 kick 淘汰真实被踢设备。"""
        return dev not in set(kicked or []) and len(kicked or []) >= 200

    def _gate_kick(self):
        """定向踢出:立即从 sessions 中删除设备,不需要等 housekeeping 2 秒巡检。
        无论 2FA 是否开启都把设备记入"已踢"名单(与 pop 同一把锁),彻底杜绝
        「释放锁到写盘之间,设备并发请求重新登记 → 踢完一两秒又跳回来」的竞态:
        - 2FA 关闭:Cookie 有效性不依赖会话在册,靠已踢名单拦住重登记;
        - 2FA 开启:踢出即弹会话,旧 Cookie 随之失效,已踢名单再做一层保险。
        插件/CLI 可用 X-BC-Admin(本机 loopback)直调本端点做同步踢出。
        DSH webServer/插件反代会排空请求体,body 可能读不到 → 兼容 ?dev= 查询串。
        body 可带 purge:1——管理员(仅本机)连同设备档案一起删除并回 purged:true;
        非 purge/非管理员一律普通踢出(purged 恒 false,响应不含歧义)。"""
        if not (self._is_admin_call() or self._gate_ok()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        data = self._read_json_body()
        if data is None:
            return
        dev = str(data.get("dev", "")).strip()
        if not dev:
            try:
                from urllib.parse import urlsplit, parse_qs
                dev = (parse_qs(urlsplit(self.path).query).get("dev") or [""])[0].strip()
            except Exception:
                dev = ""
        if not dev:
            self._send_json(400, {"ok": False, "error": "缺少 dev 参数"})
            return
        if not self._dev_id_ok(dev):
            self._send_json(400, {"ok": False, "error": "dev 必须是 8-64 位十六进制设备 ID"})
            return
        # 在任何会话删除/密钥撤销之前判定容量：满员时新增失败而不是 FIFO
        # 淘汰旧记录，否则第二台配对设备灌 200 个假 dev 即可洗白受害者。
        if self._kick_cap_reject(dev, gate_state().get("gate_kicked_devs") or []):
            self._send_json(409, {"ok": False, "error": "已踢名单已满，请先在设备页清理后再踢出"})
            return
        # purge(2026-11-24 面板「一键去重」):除踢出/作废密钥外,把设备档案从
        # 注册表里一并删除。此前 kick 只作废密钥,档案 husk 留在 devices 里,
        # device_list 照样列出 → 去重后按钮还是 (27),用户看到「去重完成」却
        # 什么都不变。响应带 purged 字段,面板据此如实报数。
        with _gate_lock:
            dev_info = _sessions.pop(dev, None)
            # 已踢名单与 pop 同锁写入:此刻起任何重新登记(含在锁外通过检查、
            # 正等锁的并发请求,见 _gate_ensure_device 锁内复查)都会被拦下
            st = gate_state()
            st["gate_kicked_devs"] = _cap_kicked([*(st.get("gate_kicked_devs") or []), dev])
        # 无论设备当前是否在线都要撤密钥:旧实现只在 dev_info 存在时撤,
        # 离线设备的公钥会一直留着,面板显示「已踢」但手机仍能签名(审计 P1)。
        _device_close(dev)
        _device_revoke_key(dev)  # L1:踢出=密钥作废,须重新配对才能拿到新密钥
        # purge 仅限本机管理员(远程面板无 X-BC-Admin,自动降级为普通 kick,
        # 防止被授权设备越权删除别人的档案)。_dump_devices 自持锁,须锁外调。
        purged = False
        if data.get("purge") and self._is_admin_call():
            with _devices_lock:
                purged = _devices.pop(dev, None) is not None
            if purged:
                try:
                    _dump_devices()
                except Exception:
                    pass
        _append_event("kick", ("删除设备档案 %s (IP=%s)" if purged else "踢出设备 %s (IP=%s)")
                      % (dev, (dev_info or {}).get("ip", "离线")))
        _dump_sessions()
        # 兜底:pop 与写盘之间若仍有已过闸的并发请求把设备挤回 _sessions,再清一次
        with _gate_lock:
            if dev in _sessions:
                _sessions.pop(dev, None)
        _dump_sessions()
        # 字段级写:只动 gate_kicked_devs(kb/06 第 24 条),不回写整份旧快照
        try:
            update_state(lambda s: {**s, "gate_kicked_devs": st.get("gate_kicked_devs")})
        except Exception:
            pass
        self._send_json(200, {"ok": True, "purged": purged})

    def _gate_revoke_all(self):
        """一键清除所有授权(2026-11-18 用户需求):撤销全部设备的登录会话与签名密钥,
        并作废所有未使用的配对码/引导 token。执行后每台设备都必须重新扫码。

        与「全部踢下线」的区别:踢下线只遍历在线设备,离线设备的档案密钥会留着,
        回来照旧能用;这里是真·全清——设备档案(含 dev_pubkey / dev_key)整个清空,
        面板「设备凭据」列表同步归零(2026-11-24 用户需求:空壳档案行也要清掉)。
        幂等:没有任何授权时返回 0/0/0,不报错、不改动任何东西。
        """
        if not self._is_admin_call():
            self._send_json(403, {"ok": False, "error": "仅限本机管理员"})
            return
        with _gate_lock:
            n_sess = len(_sessions)
            _sessions.clear()
        n_dev = 0
        n_rec = 0
        dev_ids = []
        try:
            rows = json.loads(DEVICES_FILE.read_text(encoding="utf-8")) if DEVICES_FILE.exists() else []
        except Exception:
            rows = []
        if isinstance(rows, list):
            for r in rows:
                if not isinstance(r, dict):
                    continue
                n_rec += 1
                if r.get("dev_pubkey") or r.get("dev_key"):
                    n_dev += 1
                if r.get("dev"):
                    dev_ids.append(r["dev"])
            try:
                _atomic_write_file(DEVICES_FILE, "[]")
            except Exception:
                pass
        # kb/06 第 40 条(2026-11-19):验签走内存 _devices,只清文件当场无效,
        # 任何一次 housekeeping 落盘都会把旧数据写回复活。这里连档案行整档全清,
        # 内存/文件同时归零,后续落盘交给 housekeeping 统一做(与内存态一致)。
        with _devices_lock:
            _devices.clear()
        n_grant = 0
        try:
            if GRANTS_FILE.exists():
                g = json.loads(GRANTS_FILE.read_text(encoding="utf-8"))
                if isinstance(g, dict):
                    n_grant = len(g)
                GRANTS_FILE.write_text("{}", encoding="utf-8")
        except Exception:
            pass

        def _bump(st):
            st["gate_kick_seq"] = int(st.get("gate_kick_seq") or 0) + 1
            st["gate_kicked_devs"] = _cap_kicked(list(st.get("gate_kicked_devs") or []) + dev_ids)
            return st

        update_state(_bump)
        # 2FA 关闭时同样要吊销共享 dsh cookie（2026-12-02）：否则「清除所有授权」后，
        # 带着旧 cookie 的设备下一次请求仍会被放行并自动重建 dev。
        self._rotate_shared_dsh_cookie()
        _append_event("settings", "一键清除所有授权:会话 %d / 密钥 %d / 配对码 %d / 设备记录 %d"
                      % (n_sess, n_dev, n_grant, n_rec))
        self._send_json(200, {"ok": True, "sessions": n_sess, "devices": n_dev,
                              "grants": n_grant, "records": n_rec})

    def _gate_restart(self):
        """面板上一键重启闸机(2026-11-18 用户需求:改完设置不用再手动重启)。

        实现:先回 200 让浏览器拿到结果,再 os._exit —— 看门狗每 5s 巡检,
        发现端口没人监听会用新代码重新拉起(最多约 8s)。不弹 UAC、不碰 frpc。
        幂等/防呆:重启期间公网会短暂 502,面板会显示「闸机未响应」,5~10s 后自动恢复。
        """
        if not self._is_admin_call():
            self._send_json(403, {"ok": False, "error": "仅限本机管理员"})
            return
        _append_event("settings", "闸机重启(面板操作)")
        self._send_json(200, {"ok": True, "restarting": True, "hint": "约 5~10 秒后自动恢复"})
        try:
            self.wfile.flush()
        except Exception:
            pass
        threading.Timer(0.5, lambda: os._exit(0)).start()

    def _gate_healthz(self):
        """闸机自检(面板状态灯用):强制开关是否生效、已授权设备数、在线会话数。"""
        if not (self._is_admin_call() or self._gate_ok()):
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        st = gate_state()
        n_pk = 0
        try:
            rows = json.loads(DEVICES_FILE.read_text(encoding="utf-8"))
            if isinstance(rows, list):
                n_pk = sum(1 for r in rows if isinstance(r, dict) and r.get("dev_pubkey"))
        except Exception:
            n_pk = 0
        self._send_json(200, {
            "ok": True, "pid": os.getpid(), "dshAuthMode": _DSH_AUTH_MODE,
            "enforce": bool((st.get("settings") or {}).get("enforce_dev_sig")),
            "devices_with_pubkey": n_pk, "sessions": len(_sessions),
            "kick_seq": st.get("gate_kick_seq") or 0,
            # 防呆 D(2026-11-28):WS 槽位可观测(B 的饱和自愈判据同步对外,
            # 面板/诊断一眼看到是否逼近打满)
            "ws_active": int(_ws_active), "ws_max": int(MAX_WS_CONCURRENT),
            # 就绪度：面板据此决定「开启强制」按钮是否可点、以及提示还差几台。
            # 与开关端点共用 _sig_readiness()，避免两边口径漂移。
            "sig_readiness": _sig_readiness(),
            # 批次②(kb/06 #65):启动诊断快照——只有映射后人话字段(code/canRetry/
            # message/hint/ts),无原始异常;启动顺畅时为 null。面板/手机读取展示=待办。
            "startupDiag": _startup_diag_payload(),
            # kb/06 #67-#68(2026-12-08):配置号码牌与生效指纹透出——排查「开关自己变回去」
            # 与「显示就绪但实际不通」时,一眼看出声明值与实际生效值是否一致。
            "config_rev": int(st.get("config_rev") or 0),
            "effective_gate": st.get("effective_gate") or None,
            "effective_tunnel": st.get("effective_tunnel") or None,
            # 2026-12-14 版本三件套:插件版本+宿主环境(官方/DSH.Next/其他)存档,
            # 与面板 <meta name=bc-versions> 同源,诊断一眼核对本机版本链路。
            "client_versions": st.get("client_versions") if isinstance(st.get("client_versions"), dict) else None,
        })

    def _gate_livez(self):
        """存活探针（**无鉴权**，专供外部监控/负载均衡/看门狗）。

        与 /healthz 的分工（liveness vs readiness）：
          - /livez 只回答「进程还活着吗」：不读盘、不联网、不查隧道，永远秒回 200。
            任何能达到 200 的探针都证明 HTTP 线程池还在服务。
          - /healthz 回答「现在能否正常服务」：需要会话/管理员令牌，会读设备表。

        为什么不给 /livez 加鉴权：外部探针（1Panel / uptime / 手机脚本）拿不到也不该
        拿会话 Cookie；把它做成无鉴权才能区分「进程死了」与「进程活着但隧道断了」——
        此前两者对外都是 401，无法归因（kb/03 自检 5 步里最常误判的一步）。

        泄露面控制：只回 ok/pid/uptime/版本号这类非敏感常量。**不回**端口号、
        设备数、会话数、开关状态——那些仍只在鉴权的 /healthz 里。
        """
        self._send_json(200, {
            "ok": True,
            "pid": os.getpid(),
            "uptime_s": int(time.time() - _GATE_STARTED_AT),
            # 语义表随存活探针一起下发（体积很小）：客户端/诊断脚本拿一次就能
            # 按 close 语义判断"该不该重试"，不必把状态码含义硬编码进各端。
            "semantics": {str(k): v for k, v in sorted(GATE_SEMANTICS.items())},
        })

    def _rotate_shared_dsh_cookie(self):
        """重铸 state 里那张**全体共享**的 DSH Cookie（2026-12-02 安全修复）。

        背景：2FA 关闭（新装默认态）时，`_gate_ok()` 只要「有 dev」或「带对了这张 dsh cookie」
        之一就放行；而踢人/清授权从来不吊销它 → 被踢设备丢了 bc-gate 但 dsh cookie 还在，
        下一次请求就放行并自动生成一个全新 dev，等于「踢了又自己复活」。
        修法：2FA 关闭时，踢人/清授权顺手重铸 cookie_name/cookie_value，旧值立刻失效。
        2FA 开启时不动它：那条路径的判据是 bc-gate + 设备密钥，重铸反而会打断正常面板。
        """
        if _DSH_REMOTE:
            return False
        try:
            if gate_state().get("totp_enabled"):
                return False
        except Exception:
            return False
        try:
            name, value, _payload = mint_cookie()
        except Exception:
            return False
        try:
            update_state(lambda s: {**s, "cookie_name": name, "cookie_value": value,
                                    "cookie_expires": int(time.time() * 1000) + COOKIE_LIFETIME_DAYS * 86400_000})
        except Exception:
            return False
        return True

    def _gate_kick_all(self):
        """全部踢下线:立即清空所有会话,但保留当前管理员(自己)。
        2FA 关闭时把其余设备记入"已踢"名单,防止它们重新登记。
        ⚠️ SSH(服务器注册表反注册)必须在 _gate_lock 外做:单次 SSH 最多 ~15s,
        锁内做会把 TOTP 验证/会话校验等全部闸机请求冻结 ~15s×N(2026-11-07 审计 G3)。"""
        if not self._gate_ok():
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        # R-62：全部踢下线会清空全部会话、撤销全部设备密钥并轮换共享
        # DSH cookie，不能只凭一张远程配对会话就开放。必须同时持有本机
        # 管理令牌；普通配对设备/临时会话一律 403，且不得产生任何副作用。
        if not self._is_admin_call():
            self._send_json(403, {"ok": False, "error": "仅本机管理员可全部踢下线"})
            return
        st = gate_state()
        st["gate_kick_seq"] = (st.get("gate_kick_seq") or 0) + 1
        global _kick_seq_seen
        admin_dev = self._gate_active_dev()
        ssh_pending = []
        with _gate_lock:
            admin_info = _sessions.pop(admin_dev, None) if admin_dev else None
            kicked_devs = list(_sessions.keys())
            # 关闭所有被踢设备的在线记录(本地关闭在锁内;SSH 挪到锁外)
            for d in kicked_devs:
                info = _sessions.get(d)
                if info:
                    _device_close(_device_key({"dev": d, **info}))
                    ssh_pending.append(d)
            _sessions.clear()
            if admin_info:
                _sessions[admin_dev] = admin_info
            # 2026-12-02 修:先把新 seq 落盘、再标记「已消费」,两步都在 _gate_lock 内完成。
            # 原来落盘在 SSH 反注册之后(窗口最长 ~15s),并发请求/每 2s 的 housekeeping
            # 会读到「磁盘旧 seq + 内存新值」→ 误判成又踢了一次,把管理员刚恢复的会话清掉。
            # 2FA 开启/关闭都必须写已踢名单(2026-11-18 审计 P0「全部踢下线无效」的兜底)。
            st["gate_kicked_devs"] = _cap_kicked([*(st.get("gate_kicked_devs") or []), *kicked_devs])
            try:
                update_state(lambda s: {**s,
                                        "gate_kick_seq": st["gate_kick_seq"],
                                        "gate_kicked_devs": st["gate_kicked_devs"]})
            except Exception:
                pass
            _kick_seq_seen = st["gate_kick_seq"]  # 落盘之后才标记,管理员本人不被 seq 清除
        # 撤密钥必须在 _gate_lock 外:_device_revoke_key 会 _dump_devices,
        # 后者补 IP 归属地时要拿 _gate_lock,锁内调用=同线程自死锁。
        for d in kicked_devs:
            _device_revoke_key(d)
        # 服务器注册表反注册(SSH)挪到锁外:失败只记日志,不影响本地踢出
        for d in ssh_pending:
            try:
                _server_unregister_device(d)
            except BaseException:
                pass
        _dump_sessions()
        # 2FA 关闭时顺手吊销那张全体共享的 dsh cookie，否则被踢设备下一次请求就复活。
        self._rotate_shared_dsh_cookie()
        _append_event("kick", "全部踢下线(保留本管理员)")
        self._send_json(200, {"ok": True})

    def _gate_blacklist_add(self):
        """添加 IP 到黑名单。需要验证。"""
        if not self._gate_ok():
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        data = self._read_json_body()
        if data is None:
            return
        ip = str(data.get("ip") or "").strip()
        dev = str(data.get("dev") or "").strip()
        name = str(data.get("name") or "").strip()[:40]
        reason = str(data.get("reason") or "").strip()[:80]
        if not ip and not dev:
            self._send_json(400, {"ok": False, "error": "缺少 ip 或 dev 参数"})
            return
        if ip:
            ip = self._blacklist_ip_normalize(ip)
            if not ip:
                self._send_json(400, {"ok": False, "error": "IP 格式非法或不允许封禁回环/未指定地址"})
                return
        if dev and not self._dev_id_ok(dev):
            self._send_json(400, {"ok": False, "error": "dev 必须是 8-64 位十六进制设备 ID"})
            return
        rows = _read_blacklist()
        # 找现成的 IP 条目
        existing = next((r for r in rows if r.get("ip") == ip), None)
        if existing:
            # 更新
            existing["reason"] = reason or existing.get("reason", "")
            if name:
                existing["name"] = name
        else:
            if len(rows) >= self._BLACKLIST_MAX_ROWS:
                self._send_json(409, {"ok": False, "error": "黑名单最多 1000 条，请先清理后再添加"})
                return
            rows.append({"ip": ip, "dev": dev, "name": name or "未知", "reason": reason or "管理员封禁",
                         "since": time.time()})
        _write_blacklist(rows)
        _append_event("ban", "添加黑名单 IP=%s name=%s reason=%s" % (ip, name, reason))
        self._send_json(200, {"ok": True, "blacklist": _read_blacklist()})

    def _gate_blacklist_remove(self):
        """从黑名单移除 IP。需要验证。"""
        if not self._gate_ok():
            self._send_json(401, {"ok": False, "error": "未通过验证"})
            return
        data = self._read_json_body()
        if data is None:
            return
        ip = str(data.get("ip") or "").strip()
        if not ip:
            self._send_json(400, {"ok": False, "error": "缺少 ip 参数"})
            return
        rows = _read_blacklist()
        new_rows = [r for r in rows if r.get("ip") != ip]
        if len(new_rows) == len(rows):
            self._send_json(404, {"ok": False, "error": "未找到该 IP"})
            return
        _write_blacklist(new_rows)
        _append_event("ban", "移出黑名单 IP=%s" % ip)
        self._send_json(200, {"ok": True, "blacklist": _read_blacklist()})
    # ---- PWA(面板「添加到主屏幕」) ----

    def _is_panel_root(self):
        """面板根页判断。公网 /p/<port>/ 经 nginx 剥掉前缀后,闸机收到的就是 /。"""
        from urllib.parse import urlsplit
        return (urlsplit(self.path).path.rstrip("/") or "/") == "/"

    def _serve_pwa(self):
        """面板 PWA 静态资源:manifest(端口动态,程序内生成)/ 图标 / sw.js。
        公网路径已由 nginx 做过 bc-gate Cookie 门禁,这里直接返回静态内容即可。"""
        from urllib.parse import urlsplit
        p = urlsplit(self.path).path.rstrip("/") or "/"
        port = int(gate_state().get("remote_port") or 0)
        if p == "/manifest.webmanifest":
            if port <= 0:
                return self._send(503, b"tunnel not ready", "text/plain")
            # 用 replace 而非 format:manifest 本身是 JSON,花括号会被 format 当占位符
            self._send(200, PWA_MANIFEST.replace("{port}", str(port)),
                       "application/manifest+json; charset=utf-8",
                       headers=[("Cache-Control", "public, max-age=3600")])
            return True
        m = re.match(r"^/icon-(180|192|512)\.png$", p)
        if m:
            try:
                data = (PWA_DIR / ("icon-%s.png" % m.group(1))).read_bytes()
            except OSError:
                self._send(404, "icon not found", "text/plain")
                return True
            self._send(200, data, "image/png",
                       headers=[("Cache-Control", "public, max-age=86400")])
            return True
        if p == "/sw.js" or p.endswith("/sw.js"):
            # 面板前缀形态(/p/<port>/sw.js、/dsh-remote/p/<uid>/sw.js)也要吃到真 JS:
            # 引导页按面板根注册 SW,脚本 URL 带前缀时旧判据只认根路径 → 返回了
            # DSH 反代 HTML → "script resource is behind a redirect" 引导链路全断
            # (kb/06 第 35 条强制签名失败的根因之一)。
            try:
                data = (PWA_DIR / "sw.js").read_bytes()
            except OSError:
                self._send(404, "service worker not found", "text/plain")
                return True
            # Service-Worker-Allowed 放行到根:L1.5 签名 SW 的 scope = /p/<port>/
            # (面板根),脚本 URL 也在根下,默认 scope 即可,此头兜底页面目录差异。
            self._send(200, data, "application/javascript; charset=utf-8",
                       headers=[("Cache-Control", "no-store"),
                                ("Service-Worker-Allowed", "/")])
            return True
        return False

    def _serve_app_page(self):
        """公共 App 下载页面: /app 和 /app/。
        返回包含版本信息的静态 HTML 下载页(JS 动态加载版本数据)。"""
        from urllib.parse import urlsplit
        p = urlsplit(self.path).path.rstrip("/") or "/"
        port = int(gate_state().get("remote_port") or 0)
        if p not in ("/app", "/app/index.html"):
            return False
        if port <= 0:
            return self._send(503, b"tunnel not ready", "text/plain")
        html = _APP_DOWNLOAD_PAGE_TEMPLATE.replace("{port}", str(port))
        self._send(200, html.encode("utf-8"), "text/html; charset=utf-8",
                   headers=[("Cache-Control", "no-cache")])
        return True

    def _versions_meta_tag(self):
        """面板 HTML <head> 注入的 <meta name="bc-versions">(2026-12-14,版本三件套闸机侧)。

        内容 = state.client_versions(插件版本+宿主环境:DeepSeek 官方/DSH.Next/其他软件
        + 各自版本号,由插件 host 半经 /versions 端点写入)+ 闸机构建号。消费方:
        App SHIM_JS 读它经 DshDiag.setVersions 落进工单诊断包;网页端/调试 curl 可读。
        任何异常返回空串 —— 注入失败绝不能影响页面本身的注入链(PWA/工具条/换票 keeper)。
        """
        try:
            data = {"gate": str(self._gate_build_stamp())[:40]}
            cv = gate_state().get("client_versions")
            if isinstance(cv, dict):
                for k in ("plugin", "edition", "hostApp", "hostAppVersion", "dsh"):
                    v = cv.get(k)
                    if v:
                        data[k] = str(v)[:40]
            payload = json.dumps(data, ensure_ascii=True, separators=(",", ":"))
            # 进 HTML 属性:先 JSON 转义过了引号?没有 —— 手工按属性安全再转一遍
            payload = (payload.replace("&", "&amp;").replace("<", "&lt;")
                       .replace(">", "&gt;").replace('"', "&quot;"))
            return ('<meta name="bc-versions" content="' + payload + '">').encode("ascii")
        except Exception:
            return b""

    def _inject_pwa_tags(self, html, toolbar_only=False):
        """往面板根 HTML 的 <head> 里塞 PWA 标签(manifest/apple-touch-icon/meta/SW 注册)
        和移动端工具条(返回/全屏/视口,见 _MOBILE_TOOLBAR_JS,仅触屏设备自行显示)。
        toolbar_only=True 时只注入工具条,跳过 PWA 标签(用于非根 HTML 页面)。
        App(UA 含 DshRemote/)不注入工具条——App 有自己的原生导航,不需要悬浮按钮;
        但注入主机状态面板(_SYS_PANEL_TAG,顶栏「状态」按钮触发)和
        文件卡片「下载」按钮(_FILE_DL_TAG,触屏自生效)。
        全部用相对路径:面板无论从 /p/<port>/ 还是 /dsh-remote/p/<uid>/(uid 稳定配对)
        打开,都解析到当前前缀下的本闸机静态资源 —— 端口变化后 PWA 图标/SW 照常工作。
        必须在校验 / 压缩之前调用,让 ETag 覆盖注入后的真实字节。"""
        # App 不注入移动端工具条(返回/全屏/视口),App 自有原生导航
        ua = (self.headers.get("User-Agent") or "").lower()
        is_app = "dshremote/" in ua
        if toolbar_only:
            # 2026-12-04:非根 HTML 文档也要带 WS 换票 keeper。原来只注面板根页,非根
            # HTML 文档作为顶层文档打开(DSH 子路径直达/书签)时没有换票通道,bc-ws 180s
            # 过期后重连必 403(kb/06 #53 同族);gate 自带的 pdfview /app 等静态页没有
            # button[data-phase],keeper 注入后 stuck() 恒 False,是零请求 no-op,无副作用。
            if is_app:
                # App:不注工具条(原生导航),但注主机状态面板(顶栏「状态」按钮触发)
                tags = _REMOTE_URL_ADAPTER_TAG + _SYS_PANEL_TAG + _FILE_DL_TAG + _WS_TICKET_KEEPER_TAG + _BOOT_DL_HINT_TAG
            else:
                tags = _REMOTE_URL_ADAPTER_TAG + _MOBILE_TOOLBAR_TAG + _FILE_DL_TAG + _WS_TICKET_KEEPER_TAG + _BOOT_DL_HINT_TAG
        else:
            # L2 批次4(2026-11-16):App WebView 绝不能有 PWA SW——sw.js 在 App 里没有
            # 设备密钥,fetch handler 把页面请求(主框架导航/<img> 等)无签名透传,且透传
            # 走 SW 自己的网络栈,既绕过 App 的 WebViewClient/ServiceWorkerClient 双
            # 拦截器(实测漏签),又不进 WebView HTTP 缓存(实测「加载变慢/没走缓存」)。
            # App UA(含 DshRemote/)改注「注销已有注册」脚本自愈历史装机;浏览器 PWA 不变。
            sw_tag = (
                b'<script>try{navigator.serviceWorker&&navigator.serviceWorker.getRegistrations()'
                b'.then(function(rs){rs.forEach(function(r){r.unregister()})}).catch(function(){})}catch(e){}</script>'
                if is_app else
                # 浏览器 PWA:注册 SW + v1.2.2 绑定失效自愈——SW 广播 rebind(被踢撤销
                # 密钥后连续 401)时,页面清引导页的 sessionStorage 标记并跳 dev-boot 重装,
                # 网页版用户全程无感,无需重扫码(dev-boot 靠 bc-gate cookie 走通)。
                b'<script>try{navigator.serviceWorker.addEventListener("message",function(e){'
                b'if(e.data&&e.data.type==="rebind"){try{sessionStorage.removeItem("bc-devkey-ok")}catch(e2){}'
                b'location.href="browserctl-gate/dev-boot"}});'
                b'navigator.serviceWorker.register("sw.js")}catch(e){}</script>'
            )
            tags = (
                _REMOTE_URL_ADAPTER_TAG +
                b'<meta name="apple-mobile-web-app-capable" content="yes">'
                b'<meta name="mobile-web-app-capable" content="yes">'
                b'<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">'
                b'<meta name="theme-color" content="#121316">'
                b'<link rel="manifest" href="manifest.webmanifest">'
                b'<link rel="apple-touch-icon" href="icon-180.png">'
                + sw_tag
                + (_SYS_PANEL_TAG if is_app else _MOBILE_TOOLBAR_TAG)
                + _FILE_DL_TAG
                # 2026-12-03：bc-ws 只活 180s，而 WS 握手响应的 Set-Cookie 会被
                # 浏览器丢弃；页面内重连必须靠普通 HTTP 换票（见常量注释）。
                + _WS_TICKET_KEEPER_TAG
                + _BOOT_DL_HINT_TAG
            )
        idx = html.lower().find(b"<head")
        if idx < 0:
            return html
        end = html.find(b">", idx)
        if end < 0:
            return html
        # 旧内核兼容层必须是 <head> 后的第一段脚本(2026-12-01):DSH 的内联 boot-ready
        # 脚本和 <head> 里 parser-blocking 的 /plugins/?? 组合包都早于任何 client 插件,
        # 这一处是网页版唯一能赢的注入点(详见 _BC_POLYFILL_JS 头上注释)。
        # 2026-12-14:版本 meta 紧随其后(纯 meta 无副作用,App SHIM_JS 读走进诊断包)。
        html = html[:end + 1] + _BC_POLYFILL_TAG + self._versions_meta_tag() + tags + html[end + 1:]
        # 加载动效:在 </body> 前插入全屏 spinner(仅根页 + 非 App 注入;
        # 非根页是站内跳转,再盖一层开屏会闪一下,工具条本身已够用)
        # rfind 而不是 find(2026-12-01):<head> 里现在会先注入旧内核兼容层(十几 KB JS),
        # 万一脚本/注释里出现 </body> 字样,find 会把开屏塞进脚本中间、把兼容层截断。
        # 取最后一个 </body> 才是真正的文档收尾。
        if not is_app and not toolbar_only:
            body_end = html.lower().rfind(b"</body>")
            if body_end >= 0:
                html = html[:body_end] + _LOADING_SPLASH_TAG + html[body_end:]
        return html

    # ---- 请求入口 ----

    def _handle(self):
        """请求总入口:任何未预期异常都必须变成 5xx + 本地日志,不能静默断连。

        socketserver 的 process_request_thread 只兜 Exception 且不打印 traceback,
        所以一旦 handler 里冒出 Exception 之外的异常(BaseException 子类,例如
        _ssh() 在主机密钥未固定时抛的 SystemExit),线程会静默死亡:不返回响应、
        不打印堆栈 → 公网侧只看到 TCP 被断开,表现为 502 socket hang up,
        手机端则显示"配对已失效或未授权"(2026-11-06 同学实测)。
        这里统一兜住并记录,以后同类问题一眼能从日志看到。"""
        self._responded = False
        try:
            self._dispatch()
        except (ConnectionError, TimeoutError):
            pass  # 客户端提前断开/写超时属正常(BrokenPipe/Reset/Aborted/timeout 一族),不刷堆栈
        except BaseException as e:
            try:
                # 2026-11-08 审计 P2:self.path 含 query,而配对/引导链路用 ?k=/&kind=、
                # 管理端点支持 ?at=<管理令牌>——把完整 self.path 写进 fwd.log/events
                # 等于把凭据落盘。这里与所有日志口径统一只记路径部分。
                _p = urllib.parse.urlsplit(self.path).path
                # 脱敏：异常文本可能携带请求体/凭据片段；traceback 里有局部变量，
                # 用 _redact_exc 渲一行即可（本行以前直接用 %r 打原始异常）。
                print("[gate] 请求处理异常 %s %s: %s"
                      % (self.command, _p, _redact_exc(e)), flush=True)
                traceback.print_exc()
                _append_event("error", "请求异常 %s %s: %s"
                              % (self.command, _p, _redact_exc(e, 120)))
            except BaseException:
                pass
            if not self._responded:
                try:
                    # F7(防呆排查 2026-12-18):远程手机用户不可能去看电脑上的日志
                    # 文件——页面给人话+出路,细节留给本地日志与事件环。
                    self._send(500, "<h1>500</h1><p>助手面板内部错误，请稍后重试；"
                                    "若持续出现，请在电脑端重启一次「浏览器控制」。</p>")
                except BaseException:
                    pass

    def _dispatch(self):
        self._pending_set_cookies = []
        self._req_body_consumed = False  # 同一 keep-alive 连接上的下一次请求必须独立判断
        # F-01 用户侧 IP 黑名单兜底层:执行点=请求入口、_client_ip 之后、2FA/Cookie
        # 校验之前(设计 §6.3),命中即 403,覆盖该 uid 链接的任何路径/方法(含面板页/
        # 静态资源/api/WS/gate 端点)。全局黑名单(_blacklist_check)仍在 _gate_ok 里
        # 独立判断,两层互不干扰;TOTP/会话链路对未命中 IP 完全不变。
        # 任何异常一律兜住:黑名单故障绝不能让闸机 500(fail-open,边缘/容器层仍在兜)。
        try:
            _ipbl_ip = self._client_ip()
            _ipbl_cidr = _ipbl_hit(_ipbl_ip)
            if _ipbl_cidr:
                _append_event("ipbl_block", "用户黑名单拦截 IP=%s cidr=%s" % (_ipbl_ip, _ipbl_cidr))
                self._ipbl_deny(_ipbl_cidr)
                return
        except BaseException:
            pass
        # 最低版本强更锁：覆盖根页/静态/API/WS；gate 管理端点与本机管理员保留。
        if self._gate_update_deny():
            return
        # 面板 PWA 静态资源:公网路径已由 nginx 做过 Cookie 门禁,直接返回
        if self.command in ("GET", "HEAD") and self._serve_pwa():
            return
        # 公共 App 下载页:无鉴权
        if self.command == "GET" and self._serve_app_page():
            return
        # 闸机自己的端点永不需要会话(官方前缀和测试副本前缀都认)
        if self.path.startswith(GATE_PREFIXES):
            self._serve_gate()
            return
        # L1.5 数据面验签(批次3):反代/WS 也在防线内——enforce ON 时无签名请求
        # 只能看到引导页,拿不到面板内容(闸机代持的 DSH cookie 不会漏给攻击者)。
        # PWA 静态资源与 App 下载页在上方已 return(不拦:SW/图标/下载页须可载)。
        # WS 握手由 _dev_sig_verify 内部豁免(防护靠 bc-gate cookie)。
        from urllib.parse import urlsplit as _us
        sig_fail = _dev_sig_verify(self, _us(self.path).path)
        if sig_fail is not None:
            code, body = sig_fail
            if isinstance(body, str):
                self._send(code, body, "text/html; charset=utf-8")
            else:
                self._send_json(code, body)
            return
        st = gate_state()
        if not st.get("totp_enabled"):
            # 2FA 关闭:免验证放行,但先做拦截检查(已踢/黑名单),再自动登记设备会话
            if not self._gate_ok():
                self._deny_unauthorized()
                return
            # 三端验证:nginx 传递的 X-Device-Id 必须与 cookie 的 dev 一致
            if not self._gate_verify_device():
                self._deny_unauthorized()
                return
            _dev, extra_cookie = self._gate_ensure_device()
            if _dev is None:
                # 已被踢下线：App 拿到 403 会提示重新配对，浏览器仍只看到纯黑页
                self._deny_unauthorized()
                return
            self._stage_ws_cookie(_dev)
            if "upgrade" in self.headers.get("Connection", "").lower():
                if not _ws_ticket_ok(self):
                    self._stage_ws_cookie(_dev)
                    self._send(403, "WebSocket 握手缺少有效设备票据,请刷新页面重试。",
                               "text/plain; charset=utf-8")
                    return
                self._relay_ws()
            else:
                if self.command == "GET" and _business_http_path(self.path):
                    _business_touch()
                self._proxy(extra_set_cookie=extra_cookie)
            return
        if self._gate_ok():
            if not self._gate_verify_device():
                self._deny_unauthorized()
                return
            _dev = self._gate_active_dev()
            self._stage_ws_cookie(_dev)
            if "upgrade" in self.headers.get("Connection", "").lower():
                if not _ws_ticket_ok(self):
                    self._stage_ws_cookie(_dev)
                    self._send(403, "WebSocket 握手缺少有效设备票据,请刷新页面重试。",
                               "text/plain; charset=utf-8")
                    return
                self._relay_ws()
            else:
                if self.command == "GET" and _business_http_path(self.path):
                    _business_touch()
                self._proxy()
            return
        # 未通过验证:裸 URL 不展示任何内容(连 2FA 页都不给)。
        # 2FA 页只在带 token 的配对/引导链接之后出现。
        self._deny_unauthorized()

    do_GET = _handle
    do_POST = _handle
    do_PUT = _handle
    do_DELETE = _handle
    do_PATCH = _handle
    do_HEAD = _handle
    do_OPTIONS = _handle
def _bc_apply_fwd_port():
    """子进程(fwd/watch)从环境变量继承闸机端口,父进程 start 时选好再 spawn。"""
    p = os.environ.get("BC_FWD_PORT")
    if p:
        try:
            globals()["FWD_PORT"] = int(p)
        except ValueError:
            pass


def _cli_gate_port():
    """CLI 探活/调用用的闸机端口:以 state.fwd_port 为准(自动避让后不是 3080)。"""
    try:
        p = int(read_state().get("fwd_port") or 0)
        if p > 0:
            return p
    except Exception:
        pass
    return int(os.environ.get("BC_FWD_PORT") or FWD_PORT)


# R-64：预鉴权连接硬上限。accept 即开线程的旧模型下，slowloris 每 75 秒
# 喂 1 字节即可永久占线程；256 足够覆盖正常页面并发与 WS/SSE 长连接，
# 满员快速失败，不再允许无限线程/栈内存增长。
_GATE_CONN_SEM = threading.BoundedSemaphore(256)


class _GateHTTPServer(ThreadingHTTPServer):
    """闸机 HTTP 服务：客户端断连类异常不打完整 traceback。

    BaseHTTPRequestHandler 在读取请求行阶段遇到 RST/中止时，会把异常交给
    socketserver.handle_error() 打印整段堆栈。本机 fwd.log 实测 6% 的行都是这种
    噪声（ConnectionReset/Aborted），真异常会被淹没。这里只静默连接类异常，
    其它异常仍走默认的完整堆栈。
    """

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionError, TimeoutError)):
            return
        super().handle_error(request, client_address)

    def process_request(self, request, client_address):
        """在线程创建前限量；满员立即 503 并关闭，不进入任何鉴权/解析逻辑。"""
        if not _GATE_CONN_SEM.acquire(blocking=False):
            try:
                request.sendall(b"HTTP/1.1 503 Service Unavailable\r\n"
                                b"Content-Length: 0\r\nConnection: close\r\n\r\n")
            except OSError:
                pass
            try:
                request.close()
            except OSError:
                pass
            return
        try:
            # super 返回只表示线程已创建，绝不可在这里释放信号量。
            super().process_request(request, client_address)
        except BaseException:
            _GATE_CONN_SEM.release()
            raise

    def process_request_thread(self, request, client_address):
        """额度持有到线程真正退出，慢速连接在 75s 超时前也占一格。"""
        try:
            super().process_request_thread(request, client_address)
        finally:
            _GATE_CONN_SEM.release()


def _publish_effective_gate():
    """回写本闸机的生效指纹(kb/06 #68)。任何失败都不影响服务本身。"""
    try:
        st = read_state()
        eff = {
            "port": int(FWD_PORT),
            "sha": _self_fingerprint()["sha"],
            "enforce": bool((st.get("settings") or {}).get("enforce_dev_sig")),
            "totp": bool(st.get("totp_enabled")),
            "ts": time.time(),
        }
        eff["digest"] = _effective_digest(**eff)
        update_state(lambda s: {**s, "effective_gate": eff})
    except Exception as e:  # noqa: BLE001
        try:
            print("[提示] 生效指纹回写失败(不影响服务): %r" % (e,), flush=True)
        except Exception:
            pass


def gate_serve():
    _bc_apply_fwd_port()
    """127.0.0.1:FWD_PORT 闸机:TOTP 2FA → 反代 DSH(支持 WS/SSE 长连接)。
    外层自杀重启循环:任何致命异常打崩 HTTP 服务后 1 秒重建,链路自愈。"""
    global _kick_seq_seen
    _kick_seq_seen = read_state().get("gate_kick_seq", 0)
    # 单实例守卫:3080 已有转发器在服务时,本进程(重复拉起/竞态产物)直接退出,
    # 不再无限重试抢占 —— 双进程会互相覆盖 browserctl_sessions.json 导致设备列表丢失。
    try:
        if _port_open(FWD_PORT):
            print("闸机已在 127.0.0.1:%d 运行,本副本退出" % FWD_PORT, flush=True)
            return
    except Exception:
        pass
    # 先加载设备档案(全部置离线),再恢复会话(只补元数据/最后活跃时间,不置在线),
    # 顺序不能反:否则 _load_devices 会用文件里的旧 online 状态覆盖会话恢复结果。
    dev_count = _load_devices()
    if dev_count:
        print("已恢复 %d 台设备历史记录" % dev_count, flush=True)
    bs_count = _load_bootstrap()
    if bs_count:
        print("已恢复 %d 条引导链接使用计数" % bs_count, flush=True)
    # 本地管理令牌:启动即确保存在,插件/CLI 读它来调特权端点。
    # 不创建的话 _is_admin_call 会一律拒绝(fail-closed),面板就点不动了。
    admin_token()
    harden_credential_files()
    # kb/06 #58:fwd 自发布回环租约进 owner 记录——沙箱(tasklist 被拒)里,
    # cmd_start/stop 与另一份副本靠「连 127.0.0.1:lock_port 答 token」判本 fwd 活/死,
    # 不再因判不了 pid 而重复拉起(红线 #4 的根治件之一)。
    _owner_lease_publish()
    # kb/06 #68:回写「本闸机实际生效的配置指纹」——面板/healthz 可据此识别
    # 「state 声明的开关/端口」与「真实生效的」是否一致(声明≠生效即旧快照)。
    _publish_effective_gate()
    # 归属地缓存先恢复到内存(纯本地读盘,不联网):随后 _load_sessions 落盘时
    # 就能直接命中,不必在启动路径上串行查 15 个 IP(2026-12-03 冷启动 48s→0.34s)。
    loc_restored = _ip_loc_load()
    if loc_restored:
        print("已恢复 %d 条 IP 归属地缓存" % loc_restored, flush=True)
    restored = _load_sessions()
    if restored:
        print("已恢复 %d 台已认证设备(免重复 2FA)" % restored, flush=True)
    _notifs_load()
    if _notifs:
        print("已恢复 %d 条推送通知记录" % len(_notifs), flush=True)
    _grants_restored = _load_grants()
    if _grants_restored:
        print("已恢复 %d 条配对 grant(长期二维码继续有效)" % _grants_restored, flush=True)
    _ipbl_load_cache()  # F-01:恢复上次拉取的用户黑名单缓存(离线也有兜底;拉取线程稍后自动刷新)
    print("browserctl 闸机: 127.0.0.1:%d (TOTP 2FA) → DSH(自动探测)" % FWD_PORT, flush=True)

    def housekeeping():
        while True:
            time.sleep(2)
            try:
                # 心跳(按真实流逝时间累计) + 逐请求日志批量上报：必须在本进程跑，
                # _sessions 在这里才是活的（看门狗是独立进程、恒空）。
                _gate_heartbeat_tick()
                _dsh_cookie_refresh_tick()   # 2026-12-19:DSH 0.3 轮换签名密钥后自动重铸代持 cookie(见 probe.py)
                _owner_lease_tick()    # kb/06 #58:owner 租约字段低频续期(60s 节流,防被覆盖)
                _webpair_poll_tick()   # webpair 开启时 5s 轻量轮询待同意申请(函数自带节流)
                _ipbl_pull_tick()  # F-01 用户黑名单拉取(~5min 节流,失败沿用上次列表)
                _sysinfo_idle_tick()   # 状态面板关了(60s 无请求)就停掉常驻遥测采样
                _process_kicks()
                _prune_bootstrap()   # 丢弃已过期的引导链接使用计数
                _ws_saturation_tick()   # 防呆 B:WS 槽连续打满≥5min 自动重启自愈
                _sse_saturation_tick()  # R-65:SSE 同形态盲区,连续打满也回收/自愈
                # 清理老旧会话:超过 10 分钟未收到心跳的设备自动移除
                now = time.time()
                stale = []
                # 2026-12-02：原来在「每个设备」循环里调 gate_state()（= 每次读盘），
                # 在线设备一多就是锁内 N 次磁盘 IO。这里挪到循环外只读一次。
                try:
                    keep_days = 30 * 86400 if gate_state().get("totp_enabled") else 600
                except Exception:
                    keep_days = 600
                with _gate_lock:
                    for dev, info in list(_sessions.items()):
                        # 2FA 启用时保留 30 天(与 Cookie Max-Age 一致),
                        # 2FA 关闭时只保留 10 分钟(浏览器关后自动消失)
                        if now - info.get("ts", info.get("since", now)) > keep_days:
                            stale.append(dev)
                    for d in stale:
                        info = _sessions.pop(d, None)
                        if info:
                            _device_close(_device_key({"dev": d, **info}))
                    if _DSH_REMOTE:
                        GateHandler._remote_prune()
                # 设备空闲下线:2FA 开启时会话会保留 30 天(免验信任),但那不代表设备还连着。
                # 超过 DEVICE_IDLE_SECONDS 没有任何请求/心跳 -> 标记离线,累计在线时长,
                # 并保留真实 last_seen(空闲下线不把"最后活跃"改写成"现在")。
                # 会话本身不动,所以重新打开面板仍免 2FA。
                idle = []
                with _devices_lock:
                    for k, d in _devices.items():
                        if not d.get("online"):
                            continue
                        seen = d.get("last_seen") or 0
                        if now - seen > DEVICE_IDLE_SECONDS:
                            idle.append((k, seen))
                for k, seen in idle:
                    _device_close(k, at=seen)
                _dump_sessions()
            except Exception:
                pass

    threading.Thread(target=housekeeping, daemon=True).start()
    # 日志单独一个消费者；慢上报不阻塞心跳、网页配对和会话清理。服务重建循环外只启动一次。
    threading.Thread(target=_reqlog_worker, name="bc-reqlog", daemon=True).start()
    # Windows 上 SO_REUSEADDR 允许多个进程绑同一端口(连接随机落到死进程,公网时好时坏)。
    # 改用 SO_EXCLUSIVEADDRUSE:独占绑定,第二个闸机绑不上就明确报错等待,而不是暗中劫持。
    if os.name == "nt":
        ThreadingHTTPServer.allow_reuse_address = False
    ThreadingHTTPServer.request_queue_size = 128  # 默认 backlog 只有 5,页面并发一冲就拒绝连接
    while True:
        try:
            server = _GateHTTPServer(("127.0.0.1", FWD_PORT), GateHandler)
            if os.name == "nt":
                server.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        except OSError as e:
            # 端口已被他人独占:若是仍在服务的转发器,本副本退出(单实例);
            # 否则可能只是瞬时占用,稍后重试。
            if _port_open(FWD_PORT):
                print("闸机端口已被在运行实例占用,本副本退出", flush=True)
                return
            # 批次②:持续被占写进启动诊断快照(人话;bind 成功即清)
            _startup_diag_record("fwd_bind", code="port_in_use",
                                 message="闸机端口 %d 被其他程序占用" % FWD_PORT,
                                 hint="用 netstat -ano 查占用进程并关闭它,"
                                      "或重启电脑后重新点「开始控制」")
            print("闸机端口被占(%r),5 秒后重试" % e, flush=True)
            time.sleep(5)
            continue
        # bind 成功:端口占用类诊断作废
        _startup_diag_clear("fwd_bind")
        try:
            server.serve_forever(poll_interval=0.5)
        except Exception as e:
            print("闸机异常重启: %r" % e, flush=True)
            try:
                server.server_close()
            except Exception:
                pass
            time.sleep(1)


def _ctl_lock(acquire=True, timeout=30):
    """跨进程互斥锁:串行化 start/stop,防并发调用竞态产生重复 fwd/frpc/watchdog。
    用法:with _ctl_lock(): ...  超时后抛 SystemExit(清晰报错而非静默失败)。"""
    lock_path = HERE / "browserctl_ctl.lock"
    try:
        f = open(str(lock_path), "w+")
    except OSError as e:
        raise SystemExit("无法创建控制锁: %s" % e)
    if os.name == "nt":
        import msvcrt
        deadline = time.time() + timeout
        while True:
            try:
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                return f
            except OSError:
                if time.time() > deadline:
                    f.close()
                    raise SystemExit("另一个 browserctl 操作正在进行中(锁等待超时),请稍后再试")
                time.sleep(0.2)
    else:
        import fcntl
        fcntl.flock(f, fcntl.LOCK_EX)
        return f


class _ctl_release:
    """释放 msvcrt/文件锁(Windows LK_UNLCK;Unix flock 在 close 时自动释放)。"""
    def __init__(self, f):
        self.f = f
    def __enter__(self):
        return self
    def __exit__(self, *exc):
        try:
            if os.name == "nt":
                import msvcrt
                try:
                    msvcrt.locking(self.f.fileno(), msvcrt.LK_UNLCK, 1)
                except OSError:
                    pass
        finally:
            try:
                self.f.close()
            except OSError:
                pass
        return False


def _port_open(port, timeout=1.0):
    try:
        s = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        s.close()
        return True
    except OSError:
        return False


# ---- 主机遥测(sysinfo,批次 1;契约见 docs/notes/功能批次-链路加固与文件遥测-2026-11-14.md) ----

# 2026-11-17 改版(常驻采样):App 状态面板要「打开期间每 1 秒同步」,旧版「过期后起一个
# powershell 采一次(成功缓存 10s)」拿不出 1s 级新鲜度,每秒起一次进程(~0.3-0.8s CPU)又会
# 打爆 CPU。现在:首次 /sysinfo 拉起一条常驻 powershell 循环采样(每行一个 JSON),
# Python 读线程只留最新样本;60s 无请求自动停掉省资源;父进程(fwd)退出时 powershell
# 自检退出,不留孤儿进程。
_SYSINFO_SAMPLE_MS = 800       # powershell 内采样间隔(前端按 1s 拉,留 ~200ms 余量)
_SYSINFO_IDLE_SHUTDOWN = 60.0  # 多久没有 /sysinfo 请求就停掉常驻采样(面板关了别空转)
_SYSINFO_FIRST_WAIT = 2.5      # 首次请求(或采样刚重启)最多等首样本的秒数
_SYSINFO_STALE_RESTART = 10.0  # 超过这么久没新样本=采样进程僵死,杀掉等下次请求重启
_sysinfo_lock = threading.Lock()
_sysinfo_cache = {"ts": 0.0, "data": None}
_sysinfo_req_ts = 0.0          # 最近一次 /sysinfo 请求时刻(面板开着的信号)
_sysinfo_ps = {"proc": None, "started_at": 0.0}

# 常驻 pwsh 采样循环(2026-11-17):一个 powershell 进程内 while 循环,每 ~0.8s 采一轮
# CPU/内存/磁盘,每行输出一个 JSON,由 Python 读线程消费。全部走 CIM(Win32_*),不用
# Get-Counter/typeperf——计数器名在中文 Windows 上是本地化的(「处理器时间」),硬编码
# 英文路径必炸。输出纯 ASCII 单行 JSON(ConvertTo-Json 转义非 ASCII)→ 解码无坑。
# 自保两件套:① 父进程(fwd)退出 → 每 5 拍查一次父进程,死了就退出,不留孤儿;
# ② Python 侧闲置关停/僵死重启(见 _sysinfo_idle_tick/_gate_sysinfo_data)。
_SYSINFO_PS = (
    "$ErrorActionPreference='Continue';"
    "$i=0;"
    "while($true){"
    "try{"
    "$os=Get-CimInstance Win32_OperatingSystem;"
    "$cpus=@(Get-CimInstance Win32_Processor | ForEach-Object { $_.LoadPercentage }"
    " | Where-Object { $_ -ne $null });"
    "$cpu=0; if($cpus.Count){ $cpu=[math]::Round((($cpus | Measure-Object -Average).Average),1) };"
    "$disks=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {"
    " [ordered]@{ drive=$_.DeviceID; size=[int64]$_.Size; free=[int64]$_.FreeSpace } });"
    # 物理盘活动(2026-11-16):任务管理器「活动时间」口径=100-%IdleTime,不是容量;
    # 首样本 PercentIdleTime 可能为 null → active 置 null,前端显示待采样
    "$pdisks=@();"
    "try{ $pdisks=@(Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk |"
    " Where-Object { $_.Name -ne '_Total' } | ForEach-Object {"
    " [ordered]@{ name=$_.Name;"
    " active=$(if ($null -ne $_.PercentIdleTime) { [math]::Max(0,[math]::Min(100,[math]::Round(100-[double]$_.PercentIdleTime,1))) } else { $null });"
    " read=[int64]$_.DiskReadBytesPersec; write=[int64]$_.DiskWriteBytesPersec } }) }catch{};"
    # 网卡整机流量已按用户要求移除(2026-11-16):App 只看「通过远程实际消耗」的
    # 上下行 —— 那部分在闸机侧计数,见 _CountingSock/link.rxBytes/txBytes。
    # GPU(2026-11-16):各引擎类型利用率求和取最大(≈任务管理器 GPU%);专用显存=LocalUsage 求和。
    # 旧系统/服务器没有这两个 CIM 类 → 保持 null,前端显示「—」
    "$gpu=$null; $gpumem=$null;"
    "try{ $eng=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine);"
    "if($eng.Count){"
    "$gpu=($eng | ForEach-Object { $t='';"
    "if ($_.Name -match 'engtype_([A-Za-z0-9_]+)'){ $t=$Matches[1] }"
    " [pscustomobject]@{ t=$t; u=[double]$_.UtilizationPercentage } } | Group-Object t |"
    "ForEach-Object { ($_.Group | Measure-Object u -Sum).Sum } | Measure-Object -Maximum).Maximum;"
    "if($gpu -ne $null -and $gpu -gt 100){ $gpu=100 } } }catch{};"
    "try{ $gm=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory"
    " | ForEach-Object { [int64]$_.LocalUsage });"
    "if($gm.Count){ $gpumem=($gm | Measure-Object -Sum).Sum } }catch{};"
    "$sj=([ordered]@{ ok=$true; cpu=$cpu; memTotal=[int64]$os.TotalVisibleMemorySize;"
    " memFree=[int64]$os.FreePhysicalMemory; boot=$os.LastBootUpTime.ToString('o');"
    " os=$os.Caption; procs=[uint32]$os.NumberOfProcesses;"
    " disks=$disks; pdisks=$pdisks; gpu=$gpu; gpuMem=$gpumem }"
    " | ConvertTo-Json -Compress -Depth 4);"
    # [Console]::Out 直写 stdout 且 AutoFlush:重定向管道下逐行送达,不吃宿主缓冲
    "[Console]::Out.WriteLine($sj);"
    "}catch{};"
    "$i++;"
    "if(($i % 5) -eq 0){"
    "try{ $ppid=(Get-CimInstance Win32_Process -Filter ('ProcessId=' + $PID)).ParentProcessId;"
    "if(-not (Get-Process -Id $ppid -ErrorAction SilentlyContinue)){ break } }catch{}"
    "};"
    f"Start-Sleep -Milliseconds {_SYSINFO_SAMPLE_MS}"
    "}"
)


def _sysinfo_kill_locked():
    """持锁杀掉常驻采样进程(闲置关停/僵死重启用)。读线程检测到 EOF 会自行清指针。"""
    p = _sysinfo_ps["proc"]
    _sysinfo_ps["proc"] = None
    if p is not None:
        try:
            p.kill()
        except Exception:
            pass


def _sysinfo_start_locked():
    """持锁确保常驻采样在跑(僵死/刚启动则重新拉起)。返回 True=有采样在跑。
    文本捕获 errors=replace(kb/04 第 12 条);读线程为 daemon,进程退出不阻塞。"""
    p = _sysinfo_ps["proc"]
    if p is not None and p.poll() is None:
        return True
    try:
        proc = subprocess.Popen(
            ["powershell", "-NoProfile", "-Command", _SYSINFO_PS],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, errors="replace", bufsize=1,
            creationflags=CREATE_NO_WINDOW)
    except Exception:
        _sysinfo_ps["proc"] = None
        return False
    _sysinfo_ps["proc"] = proc
    _sysinfo_ps["started_at"] = time.time()

    def _read():
        # 读线程:每行一个 JSON 样本,只留最新(旧样本没人要,直接覆盖)
        try:
            for line in proc.stdout:
                line = (line or "").strip()
                if not line:
                    continue
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                if isinstance(d, dict) and d.get("ok"):
                    _sysinfo_cache["data"] = d
                    _sysinfo_cache["ts"] = time.time()
        except Exception:
            pass
        finally:
            try:
                if _sysinfo_ps["proc"] is proc:
                    _sysinfo_ps["proc"] = None
            except Exception:
                pass

    threading.Thread(target=_read, name="dsh-sysinfo-reader", daemon=True).start()
    return True


def _sysinfo_idle_tick():
    """fwd housekeeping 每 2s 调一次:面板关了(60s 无 /sysinfo 请求)就停掉常驻采样。
    只动内存里的进程句柄,任何异常都吞掉,绝不影响 housekeeping 其他职责。"""
    try:
        if time.time() - _sysinfo_req_ts > _SYSINFO_IDLE_SHUTDOWN:
            with _sysinfo_lock:
                if _sysinfo_ps["proc"] is not None:
                    _sysinfo_kill_locked()
    except Exception:
        pass


# 闸机进程启动时刻(≈加载本模块的时间):link.gateUptime 用(fwd 子进程各自计时)
_SYS_PROC_START = time.time()


# ---- 防呆 B:WS 槽饱和自愈(2026-11-28) ----
WS_SATURATION_HEAL_AFTER = 300   # 连续打满 ≥5 分钟才判「疑似卡死」(断线泵最长 75s 超时回收,正常高峰必回落)
WS_SELFHEAL_COOLDOWN = 3600      # 自愈后 1 小时内不再自愈(内存标志,重启归零)


def _ws_saturation_tick():
    """fwd housekeeping 每 2s 调一次(防呆 B,2026-11-28 §7.5)。

    WS 槽连续打满 ≥5 分钟 = 泵线程卡死——正是 2026-11-28 11:28 事故根因形态:
    镜像闸机连跑 14.5h 后 WS 槽全卡,HTTP 通、WS 全拒,面板反复「connection lost」。
    处置:记 gate 事件 → 进程自退,看门狗重拉(与面板 gate-restart 完全同一条
    threading.Timer + os._exit 路径;11:38 的真实重启已验证恢复路径,恢复 3 台
    设备+32 grants)。打满计时点在 handler/proxy.py 的 _relay_ws 槽管理锁内
    (GateHandler._ws_saturated_since),任一槽释放/占到槽即清零,「连续」语义由
    双侧共同维护。

    频控:5 分钟连续打满阈值 + 自愈后 1 小时冷却(内存标志,进程重启归零),
    天然限频;冷却期内再次连续打满,只在冷却到期后才再触发。
    os._exit 跳过清理可接受:state/sessions/devices 落盘都是周期性的
    (housekeeping 条件写盘),事件在退出前同步写盘完成。
    """
    try:
        sat = GateHandler._ws_saturated_since
        if not sat:
            return
        now = time.time()
        if now - sat < WS_SATURATION_HEAL_AFTER:
            return
        last = GateHandler._ws_selfheal_at
        if last and now - last < WS_SELFHEAL_COOLDOWN:
            return   # 冷却期内静默:5 分钟饱和阈值 + 1 小时冷却,天然限频
        GateHandler._ws_selfheal_at = now
        # 温和档(F8,防呆排查 2026-12-18):先强制回收全部在册 WS socket——卡死的
        # 泵线程随 socket 关闭走到 finally 释放槽位,正常客户端断开后自动重连(几秒),
        # 避免「一人触发、全站闪断 ~8s」的最大杀伤档。回收后计时清零重新观察;
        # 若 5 分钟后仍连续打满(真死锁,回收无效)→ 升级进程重启(下方原路径)。
        _gentle_recent = GateHandler._ws_gentle_at and \
            (now - GateHandler._ws_gentle_at) < (WS_SATURATION_HEAL_AFTER + 60)
        if not _gentle_recent:
            GateHandler._ws_gentle_at = now
            _n = 0
            for _h in list(GateHandler._ws_conns):
                _s = getattr(_h, "connection", None)
                if _s is not None:
                    try:
                        _s.shutdown(socket.SHUT_RDWR)
                    except Exception:
                        pass
                    try:
                        _s.close()
                        _n += 1
                    except Exception:
                        pass
                try:
                    _h.close_connection = True
                except Exception:
                    pass
            GateHandler._ws_saturated_since = 0.0   # 回收后重新计时观察
            _append_event("gate", "WS 槽连续打满≥5min,温和自愈:强制回收 %d 条 WS 连接(无效则下一窗口重启)"
                          % _n)
            print("[gate] WS 槽温和自愈:强制回收 %d 条 WS 连接" % _n, flush=True)
            return
        GateHandler._ws_saturated_since = 0.0   # 清零防退出前的重复记事件
        _append_event("gate", "WS 槽连续打满≥5min,温和回收无效,自动重启闸机自愈")
        print("[gate] WS 槽连续打满≥5min,温和回收无效,自动重启闸机自愈", flush=True)
        threading.Timer(0.5, lambda: os._exit(0)).start()
    except Exception:
        pass


def _sse_saturation_tick():
    """R-65：SSE 槽连续打满 ≥5min 的自愈（与 WS 防呆 B 同口径）。

    先温和关闭全部在册 SSE socket，让 finally 正常释放槽位；下一窗口仍满
    才升级进程自退。冷却 1h，避免把正常高峰变成重启风暴。
    """
    try:
        sat = GateHandler._sse_saturated_since
        if not sat:
            return
        now = time.time()
        if now - sat < WS_SATURATION_HEAL_AFTER:
            return
        last = GateHandler._sse_selfheal_at
        if last and now - last < WS_SELFHEAL_COOLDOWN:
            return
        # 只有真正升级重启才进入 1h 冷却；温和回收后的下一窗口仍要允许升级。
        gentle_recent = GateHandler._sse_gentle_at and \
            (now - GateHandler._sse_gentle_at) < (WS_SATURATION_HEAL_AFTER + 60)
        if not gentle_recent:
            GateHandler._sse_gentle_at = now
            n = 0
            for h in list(GateHandler._sse_conns):
                s = getattr(h, "connection", None)
                if s is not None:
                    try:
                        s.shutdown(socket.SHUT_RDWR)
                    except Exception:
                        pass
                    try:
                        s.close()
                        n += 1
                    except Exception:
                        pass
                try:
                    h.close_connection = True
                except Exception:
                    pass
            GateHandler._sse_saturated_since = 0.0
            _append_event("gate", "SSE 槽连续打满≥5min,温和自愈:强制回收 %d 条实时连接" % n)
            return
        GateHandler._sse_selfheal_at = now
        GateHandler._sse_saturated_since = 0.0
        _append_event("gate", "SSE 槽连续打满≥5min,温和回收无效,自动重启闸机自愈")
        threading.Timer(0.5, lambda: os._exit(0)).start()
    except Exception:
        pass


def _gate_link_info(now):
    """闸机/链路自况,并入 /sysinfo 响应的 link 字段(2026-11-16,App 状态面板用)。
    只读 state 与内存会话表,不发网络/子进程请求;任何失败静默返回空表,不拖垮遥测端点。"""
    info = {}
    try:
        st = read_state()
        # kb/06 #58:frpc 存活三态化——只有「确认活着」才算 alive;无法验证(None)
        # 时 alive=False 但 frpcAliveUnknown=True,插件/面板可区分「未运行」与「判不了」
        _frpc_tri = _pid_alive(int(st["frpc_pid"])) if st.get("frpc_pid") else False
        info = {
            "remotePort": int(st.get("remote_port") or 0),
            "frpcAlive": _frpc_tri is True,
            "frpcAliveUnknown": _frpc_tri is None,
            "tunnelOk": bool(st.get("tunnel_ok")),
            "tunnelError": str(st.get("tunnel_error") or "")[:160],
            "dshOk": bool(_gate_cache["port"] if _gate_cache.get("checked") else
                          st.get("dsh_port") and (not BC_DSH_PIN or not BC_DSH_PORT
                          or st.get("dsh_port") == BC_DSH_PORT)) and not _dsh_probe_state["reason"],
            "gateUptime": max(0, int(now - _SYS_PROC_START)),
            # 远程链路字节(闸机本次运行以来累计;recv=上行/收,sendall=下行/发)
            "rxBytes": _LINK_RX,
            "txBytes": _LINK_TX,
            # 防呆 D(2026-11-28):WS 槽位可观测——面板状态页/诊断一眼看到是否
            # 逼近打满(防呆 B 自愈判据同步对外)
            "wsActive": int(_ws_active),
            "wsMax": int(MAX_WS_CONCURRENT),
            "sseActive": int(_sse_active),
            "sseMax": int(MAX_SSE_CONCURRENT),
        }
        with _reqlog_lock:
            info["reqlogPending"] = len(_reqlog_buf)
            info["reqlogDropped"] = _reqlog_dropped
            info["reqlogFailures"] = _reqlog_failures
        active = 0
        with _gate_lock:
            for dev in _sessions.values():
                try:
                    if now - float(dev.get("ts") or 0) <= 10:
                        active += 1
                except (TypeError, ValueError):
                    continue
        info["activeSessions"] = active
        # 版本过旧三面提示之二(2026-12-21 批次三):App 状态面板横幅数据源
        # (一面=网关 403 强更页 auth._gate_update_deny;三面=首发现时手机推送)。
        info["gateUpdate"] = {
            "required": bool(_gate_update_required()),
            "current": GATE_VERSION_NAME,
            "latest": str(_gate_update.get("latest_version_name") or ""),
            "message": str(_gate_update.get("force_update_message") or ""),
            "url": str(_gate_update.get("download_url") or ""),
        }
        # 应用内弹窗公告搭车(批次三):状态面板公告卡数据源。
        _pn = st.get("popup_notice")
        if isinstance(_pn, dict) and _pn.get("id"):
            info["popupNotice"] = {
                "id": str(_pn.get("id") or "")[:64],
                "title": str(_pn.get("title") or "")[:200],
                "body": str(_pn.get("body") or "")[:800],
                "link": str(_pn.get("link") or "")[:500],
            }
    except Exception:
        pass
    return info


def _linux_sysinfo():
    """Linux 主机遥测:只用 /proc + statvfs,字段与 Windows PowerShell 采样同构。"""
    cpu = 0.0
    try:
        with open("/proc/stat", "r", encoding="ascii", errors="replace") as fh:
            parts = fh.readline().split()
        vals = [int(x) for x in parts[1:9]]  # user nice system idle iowait irq softirq steal
        idle = vals[3] + vals[4]
        total = sum(vals)
        prev = _linux_sysinfo_prev
        dt = total - prev["total"]
        di = idle - prev["idle"]
        if dt > 0 and prev["total"] > 0:
            cpu = round(max(0.0, min(100.0, 100.0 * (dt - di) / dt)), 1)
        _linux_sysinfo_prev.update(idle=idle, total=total)
    except Exception:
        pass
    mem_total = mem_free = 0
    try:
        mi = {}
        with open("/proc/meminfo", "r", encoding="ascii", errors="replace") as fh:
            for line in fh:
                k, _, rest = line.partition(":")
                mi[k.strip()] = rest.strip()
        mem_total = int(mi.get("MemTotal", "0 kB").split()[0])
        avail = mi.get("MemAvailable") or mi.get("MemFree") or "0 kB"
        mem_free = int(avail.split()[0])
    except Exception:
        pass
    btime = 0
    try:
        with open("/proc/stat", "r", encoding="ascii", errors="replace") as fh:
            for line in fh:
                if line.startswith("btime "):
                    btime = int(line.split()[1])
                    break
    except Exception:
        pass
    boot = ""
    if btime:
        try:
            import datetime as _dt
            boot = _dt.datetime.fromtimestamp(btime).astimezone().isoformat()
        except Exception:
            boot = ""
    osname = "Linux"
    try:
        with open("/etc/os-release", "r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if line.startswith("PRETTY_NAME="):
                    osname = line.split("=", 1)[1].strip().strip('"')
                    break
    except Exception:
        pass
    procs = 0
    try:
        procs = sum(1 for n in os.listdir("/proc") if n.isdigit())
    except OSError:
        pass
    disks = []
    try:
        st = os.statvfs("/")
        disks.append({"drive": "/", "size": int(st.f_blocks) * int(st.f_frsize),
                      "free": int(st.f_bavail) * int(st.f_frsize)})
    except Exception:
        pass
    return {"ok": True, "cpu": cpu, "memTotal": mem_total, "memFree": mem_free,
            "boot": boot, "os": osname, "procs": procs, "disks": disks,
            "pdisks": [], "gpu": None, "gpuMem": None}


_linux_sysinfo_prev = {"idle": 0, "total": 0}


def _gate_sysinfo_finish(out, now):
    """link / 主机名等每次现算的字段(Windows / Linux 共用)。"""
    out["link"] = _gate_link_info(now)
    # 电脑名(2026-12-18):App 状态面板拿到后把「我的电脑」默认名升级成真名;
    # 面板设置过自定义名则以它为准,否则主机名。失败不影响遥测。
    try:
        _cn = str((read_state().get("settings") or {}).get("computer_name") or "").strip()
    except Exception:
        _cn = ""
    out["hostname"] = _gate_hostname()
    if _cn:
        out["computer_name"] = _cn
    out["name"] = _cn or _gate_hostname()
    return out


def _gate_sysinfo_data():
    """常驻采样版遥测:硬件部分是最新样本(最长 ~1s 旧),link/会话部分每次现算。
    首次请求(或采样刚重启)同步等首样本,最多 _SYSINFO_FIRST_WAIT 秒;之后零等待。
    采样进程跑了很久却一个样本都没出(环境坏)→ 不等,直接报错,别拖住每个请求。
    Linux 没有 PowerShell:改用 /proc + statvfs 现算同构字段(见 _linux_sysinfo)。"""
    global _sysinfo_req_ts
    now = time.time()
    if os.name != "nt":
        return _gate_sysinfo_finish(_linux_sysinfo(), now)
    with _sysinfo_lock:
        _sysinfo_req_ts = now
        started = _sysinfo_start_locked()
        # 采样进程僵死(很久没新样本):杀掉重启,本次请求稍等首样本
        if started and _sysinfo_cache["data"] is not None \
                and now - _sysinfo_cache["ts"] > _SYSINFO_STALE_RESTART:
            _sysinfo_kill_locked()
            started = _sysinfo_start_locked()
    if _sysinfo_cache["data"] is None:
        # 冷启动:等首样本;但采样进程明显跑不动(远超启动预算仍零样本)就别等了
        born = _sysinfo_ps.get("started_at") or 0
        hopeless = born and (now - born) > (_SYSINFO_FIRST_WAIT + 5.0)
        deadline = now + _SYSINFO_FIRST_WAIT
        while not hopeless and _sysinfo_cache["data"] is None and time.time() < deadline:
            if not _sysinfo_start_locked():
                break
            time.sleep(0.1)
    d = _sysinfo_cache["data"]
    if d is None:
        return {"ok": False, "error": "遥测采集启动中,请稍候再刷新"}
    out = dict(d)
    # 链路/闸机自况每次现算(失败静默,不影响硬件遥测部分):速率/累计字节/活跃会话实时
    return _gate_sysinfo_finish(out, now)


def _gate_is_ours(port, timeout=1.5):
    """端口上监听的闸机是否「本副本」。

    双副本并存(工作区测试版 + 镜像正式版)时,两份 browserctl.py 各自读**自己目录**的
    browserctl_admin_token。带本副本令牌 GET /browserctl-gate/pair/status:
      200 + JSON 有 ok 键 = 本副本(令牌同一目录,闸机才会放行);
      403               = 另一份副本的闸机(它校验的是它目录的令牌,必拒);
      连接失败/非 JSON   = 非闸机程序或端口已空。
    再加一道反证:换一个**错误令牌**再探一次,必须被拒(403)。双 200 说明监听者
    不是直连闸机——例如 DSH 里另一份 browserctl 插件把 /browserctl-gate 反代给了
    真闸机(反代会替请求补上它自己的管理令牌),绝不能认成自己的。
    这是端口被占时唯一可靠的身份判据——端口开着只说明「有东西在听」,
    不说明是自己的闸机(2026-11-08 绑定竞态实测:state 指着镜像副本的闸机,
    插件 QR 恒报「配对创建仅限本机管理员调用」且点开始控制也自愈不了)。"""
    def _probe(tok):
        try:
            req = urllib.request.Request(
                "http://127.0.0.1:%d/browserctl-gate/pair/status?g=__identity_probe__" % int(port),
                headers={"X-BC-Admin": tok} if tok else {})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                if r.status != 200:
                    return False
                body = json.loads(r.read().decode("utf-8", "replace"))
                return isinstance(body, dict) and ("ok" in body or "exists" in body)
        except Exception:
            return False
    if not _probe(admin_token(create=False)):
        return False
    # 反证:错误令牌必须被拒。双 200 = 监听者是反代/宽松服务,不是本副本直连闸机。
    return not _probe("__wrong_token__")


# ---- 闸机心跳（阶段4：时长计量，契约 docs/notes/签到与时长后台增强计划.md §2.5）----
# 由看门狗每 5s 调一次：有活跃会话就累计秒数，每 60s 向服务器 POST 一次，
# 服务器据此扣减该用户余额并记录设备明细。完全静默失败，绝不拖垮闸机主流程。
# ⚠️ 2026-11-07 修复：心跳只能在 fwd 进程(gate_serve)里跑——_sessions 只有 fwd 是活的，
# 看门狗是独立进程、_sessions 恒为空，以前放 watch 里永远算不出 active → 心跳从未发出，
# 服务器既不扣时长、使用统计也恒为 0。现在改由 fwd 的 housekeeping 每 2s 调一次。
_heartbeat_acc = 0.0
_heartbeat_next = 0.0
_heartbeat_last = 0.0  # 上次 tick 的墙钟，用于按真实流逝时间累计

# 连续鉴权失败计数(2026-12-19,「更新后不重启 DSH 一直提示端口已释放」根治件):
# 服务端回收端口/密钥失效时心跳会连续 401/403,而本机 frpc 可能还连着、日志仍是
# start proxy success —— 只看本地证据会「假就绪」,二维码照样出,扫码全是 502。
# 连败达阈值写 state.lease_lost=1(专用新字段:看门狗只认 tunnel_ok,旧插件不认识
# 该字段,都不会打架;跨版本天然安全)。插件据此拦下二维码并自动 stop→claim 新
# 端口→start 重建;任一次心跳成功(含服务端自动重绑)即清零,链路无感恢复。
_heartbeat_auth_fail = 0
_HEARTBEAT_AUTH_FAIL_LIMIT = 3

# 时长计量（2026-12-18 A 档）：面板/远控页连接活跃才计，闸机空转不计。
# HTTP 轮询可能 15-30s 一次，旧 10s 窗口会把大部分真实使用误判为空闲；
# WS 由双向泵在收到完整帧时 touch（DSH mux 心跳约 2s 一次），30s 无帧才视为断开。
_DURATION_HTTP_ACTIVE_SECONDS = 60.0
_DURATION_WS_ACTIVE_SECONDS = 30.0
_DURATION_WS_TOUCH_INTERVAL = 2.0  # 高频帧只每 2s 写一次会话，避免帧速转成锁竞争
_DURATION_ACC_CAP = 3600.0         # 心跳连败时最多暂存 1 小时，防恢复后单次爆量

# 首个机器可读闸机版本。旧版心跳没有版本字段，服务端不得据此强更存量用户。
GATE_VERSION_NAME = "1.0.0"
GATE_VERSION_CODE = 10000
_gate_update = {}
_update_deny_pushed = False   # 版本过旧手机提醒每次闸机运行只发一次(批次三)


def _gate_update_from_heartbeat(data):
    """接收服务端版本策略；仅在明确携带 gateUpdate 对象时覆盖。"""
    global _gate_update
    if not isinstance(data, dict) or not isinstance(data.get("gateUpdate"), dict):
        return
    cfg = data["gateUpdate"]
    try:
        min_code = int(cfg.get("min_supported_version_code") or 0)
    except (TypeError, ValueError):
        min_code = 0  # 配置损坏时 fail-open，绝不因版本策略把用户锁在门外
    _gate_update = {
        "latest_version_name": str(cfg.get("latest_version_name") or "")[:40],
        "min_supported_version_code": max(0, min_code),
        "download_url": str(cfg.get("download_url") or "")[:1000],
        "force_update_message": str(cfg.get("force_update_message") or "")[:500],
    }
    # 版本过旧三面提示之三(2026-12-21 批次三):首发现低于最低支持线时手机推一条
    # (announce 通道,_push_notify 内部尊重推送总开关);每次闸机运行只提醒一次。
    global _update_deny_pushed
    try:
        if _gate_update_required() and not _update_deny_pushed:
            _update_deny_pushed = True
            _push_notify("announce", "闸机需要更新",
                         str(_gate_update.get("force_update_message") or
                             ("当前电脑闸机版本过低(当前 %s),远控将被服务端锁定,"
                              "请更新电脑上的闸机后重开远程面板。"
                              % (_gate_update.get("latest_version_name") or "最新版")))[:300])
    except Exception:
        pass


def _gate_update_required():
    try:
        return int(_gate_update.get("min_supported_version_code") or 0) > GATE_VERSION_CODE
    except (TypeError, ValueError):
        return False


def _duration_ws_touch(dev):
    """WS 任一方向收到完整帧 → 设备仍在用。只刷新内存，不写盘。"""
    if not dev:
        return
    now = time.time()
    with _gate_lock:
        info = _sessions.get(dev)
        if info is None:
            return
        if now - float(info.get("ws_ts") or 0) < _DURATION_WS_TOUCH_INTERVAL:
            return
        info["ws_ts"] = now
        # 2FA 关闭时会话 600s 无活动即清理；纯 WS 使用也必须让会话保活。
        info["ts"] = now


def _duration_session_active(info, now):
    """HTTP 与 WS 任一连接层活跃即计。"""
    http_ts = float(info.get("ts") or 0)
    ws_ts = float(info.get("ws_ts") or 0)
    return (now - http_ts <= _DURATION_HTTP_ACTIVE_SECONDS
            or now - ws_ts <= _DURATION_WS_ACTIVE_SECONDS)

# 逐请求日志（New API 风格）：fwd 进程缓冲，周期批量上报 /api/gate/requests。
_reqlog_lock = threading.Lock()
_reqlog_buf = deque(maxlen=2000)  # 旧→新；队首含正在上报、尚未确认的行
_reqlog_pending = None  # 仅消费者读写：(批次 ID, 本批行)，重试不混入新行
_reqlog_dropped = 0
_reqlog_failures = 0
_reqlog_next = 0.0
REQLOG_FLUSH_EVERY = 20.0
REQLOG_MAX_BATCH = 300
REQLOG_BURST_BATCHES = 4
REQLOG_RETRY_DELAYS = (2, 4, 8, 16, 32, 60)

_webpair_poll_next = 0.0


def _webpair_poll_tick():
    """webpair 开启时轻量直拉服务端 pending/bindings（独立于 60s 心跳，5s 节流）。

    网页点「请求配对」→ 服务端落 pending；原来闸机要等下一班心跳（≤60s）才知道，
    面板/安全推送全部迟到一分钟 —— 这就是「网页申请不实时」的主根因。现在只要
    总开关开着，每 5s 直拉一次 /api/gate/webpair/state（凭据走 body，不进 URI），
    电脑侧 ≈5s 内冒出申请卡并推安全通知。关着开关时零请求。
    """
    global _webpair_poll_next
    try:
        now = time.time()
        if now < _webpair_poll_next:
            return
        _webpair_poll_next = now + 5.0
        st = read_state()
        if not st.get("webpair_enabled"):
            return
        port = int(st.get("remote_port") or 0)
        secret = st.get("link_secret")
        if port <= 0 or not secret:
            return
        body = json.dumps({"port": port, "secret": secret,
                           "inst": _gate_inst_id()}).encode("utf-8")
        req = urllib.request.Request(
            "https://%s/dsh-remote/api/gate/webpair/state" % public_host(),
            data=body,
            headers={"Content-Type": "application/json", "User-Agent": "browserctl-webpair/1"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=6) as r:
            data = json.loads(r.read().decode("utf-8") or "{}")
        if isinstance(data, dict) and data.get("ok"):
            _webpair_sync_tick({"webpair_bindings": data.get("bindings"),
                                "webpair_pending": data.get("pending")})
    except Exception as e:
        if int(getattr(e, "code", 0) or 0) == 403:
            # 归属校验失败(inst 已被服务端判给另一账号):面板申请/同意会一直失败,
            # 必须在事件环留痕,否则「点了同意没反应」无迹可查(2026-12-19)。
            try:
                _append_event("webpair", "webpair 轮询被拒(403): inst 归属可能已变化"
                                          "(电脑端换过账号),需原账号网页端解绑后重配")
            except Exception:
                pass
        _aux_warn("webpair", "webpair 轮询失败: " + repr(e))


def _apply_lease_command(data):
    """应用服务端 sleep/wake 指令；序号和实例都必须匹配当前闸机。"""
    global _heartbeat_next
    try:
        cmd = data.get("command") if isinstance(data, dict) else None
        if not isinstance(cmd, dict):
            return
        typ = str(cmd.get("type") or "")
        seq = int(cmd.get("generation") or 0)
        if seq <= 0:
            return
        if str(cmd.get("targetInst") or "") != _gate_inst_id():
            return
        st = read_state()
        if str(st.get("inst_id") or "") != _gate_inst_id():
            return
        if seq < int(st.get("lease_seq") or 0):
            # 旧 sleep/wake 响应晚于新指令到达时直接丢弃，禁止状态倒退。
            return
        mode = str(st.get("tunnel_mode") or "active")
        if typ == "sleep":
            if mode in ("stopping", "sleeping") and int(st.get("lease_seq") or 0) == seq:
                return
            update_state(lambda s: {**s, "tunnel_mode": "stopping", "lease_seq": seq})
            _heartbeat_next = 0.0
        elif typ == "wake":
            new_port = int(cmd.get("remotePort") or 0)
            if new_port <= 0:
                return
            if mode == "active" and int(st.get("lease_seq") or 0) == seq and st.get("tunnel_ok"):
                return
            update_state(lambda s: {**s, "tunnel_mode": "waking", "lease_seq": seq,
                                    "remote_port": new_port})
            wake_tunnel_for_lease(new_port, seq)
            _heartbeat_next = 0.0
        elif typ == "active":
            if int(st.get("lease_seq") or 0) == seq and st.get("tunnel_ok"):
                update_state(lambda s: {**s, "tunnel_mode": "active"})
    except Exception as e:
        _aux_warn("lease", "端口租约指令处理失败: " + repr(e))


def _gate_lease_heartbeat_tick(st, now, port, secret, mode):
    """stopping/sleeping/waking 控制心跳；不带设备计量，不触发自动重绑。"""
    global _heartbeat_acc, _heartbeat_next, _heartbeat_last
    if now < _heartbeat_next:
        return
    # 网络失败也至少等待 10 秒，禁止休眠心跳每 2 秒打满服务器。
    _heartbeat_next = now + 10
    seq = int(st.get("lease_seq") or 0)
    if mode == "stopping":
        stop_tunnel_for_sleep(seq)
        st = read_state()
        mode = str(st.get("tunnel_mode") or mode)
    business_at, busy_until = _business_snapshot()
    payload = json.dumps({
        "port": port if mode in ("stopping", "waking") else 0,
        "secret": secret,
        "leaseV1": 1,
        "activeSeconds": 0,
        "devices": [],
        "inst": _gate_inst_id(),
        "hostname": _gate_hostname(),
        "sleeping": True,
        "leaseSeq": seq,
        "sleepStopped": seq if mode == "sleeping" else 0,
        "awakeReady": seq if mode == "waking" and st.get("tunnel_ok") else 0,
        "tunnelOk": bool(st.get("tunnel_ok")),
        "businessAt": business_at,
        "busyUntil": busy_until,
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://%s/dsh-remote/api/gate/heartbeat" % public_host(),
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": "browserctl-heartbeat/1"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=8) as r:
        data = json.loads(r.read().decode("utf-8") or "{}")
    _heartbeat_acc = 0.0
    _heartbeat_last = now
    _heartbeat_next = now + 60
    try:
        hb_every = int(data.get("hbEvery") or 0)
    except Exception:
        hb_every = 0
    if 5 <= hb_every <= 300:
        _heartbeat_next = now + hb_every
    _gate_announce_tick(data.get("announce") if isinstance(data, dict) else None)
    if isinstance(data, dict) and "popupNotice" in data:
        _gate_popup_tick(data.get("popupNotice"))
    _webpair_sync_tick(data if isinstance(data, dict) else {})
    _apply_lease_command(data)


def _gate_heartbeat_tick():
    global _heartbeat_acc, _heartbeat_next, _heartbeat_last, _heartbeat_auth_fail
    pending_acc = 0
    heartbeat_delivered = False
    try:
        st = read_state()
        port = int(st.get("remote_port") or 0)
        secret = st.get("link_secret")
        mode = str(st.get("tunnel_mode") or "active")
        if mode in ("stopping", "sleeping", "waking"):
            if not secret:
                return
            try:
                _gate_lease_heartbeat_tick(st, time.time(), port, secret, mode)
            except Exception as e:
                _aux_warn("lease-heartbeat", "休眠心跳失败(保持原状态): " + repr(e))
            return
        # 未配对 / 自建(selfhost)模式没有服务器签发的端口+密钥 → 跳过
        if port <= 0 or not secret:
            _heartbeat_acc = 0.0
            _heartbeat_next = 0.0
            _heartbeat_last = 0.0
            return
        now = time.time()
        # 按真实流逝时间累计：housekeeping 每 2s 调一次 → dt≈2s；挂起/休眠后钳制 30s
        dt = 0.0
        if _heartbeat_last > 0:
            dt = min(max(now - _heartbeat_last, 0.0), 30.0)
        _heartbeat_last = now
        # 面板/远控页连接活跃才算「在用」：HTTP 60s 或 WS 30s。
        # WS 帧由 _relay_ws 双向泵 touch，纯看 AI 输出/操作间隙不再漏计。
        active = False
        devices = []
        with _gate_lock:
            for dev, info in list(_sessions.items()):
                if _duration_session_active(info, now):
                    active = True
                    devices.append({
                        "name": str(info.get("name") or "")[:80],
                        "ip": str(info.get("ip") or "")[:64],
                        "ua": str(info.get("ua") or "")[:200],
                    })
        if active:
            _heartbeat_acc += dt
        if now < _heartbeat_next:
            return
        _heartbeat_next = now + 60
        # 只取整数秒上报，小数余数留到下一班；失败时 pending_acc 会还回累计器。
        pending_acc = int(_heartbeat_acc)
        _heartbeat_acc = max(0.0, _heartbeat_acc - pending_acc)
        # 插件/宿主版本存档（插件 host 半 POST /<GATE_PFX>/versions 写入；没有则空 dict）
        _cv = st.get("client_versions") if isinstance(st.get("client_versions"), dict) else {}
        # 即使 acc==0 也上报：既是保活，也让服务器 verifyGateSecret 自愈端口租约
        payload = json.dumps({
            "port": port,
            "secret": secret,
            "activeSeconds": pending_acc,
            "devices": devices[:20],
            # webpair（同账号网页一键配对）：稳定实例 id + 主机名。
            # 服务端据此维护「我的电脑」列表并按 inst 下发待同意申请/已同意账号表。
            "inst": _gate_inst_id(),
            "hostname": _gate_hostname(),
            "gateVersion": GATE_VERSION_NAME,
            "gateVersionCode": GATE_VERSION_CODE,
            # webpair 总开关随心跳上报(2026-12-19):服务端存进 gateInstances,
            # 网页「我的电脑」提前显示「未开启网页配对」,不必撞 403 才知道。
            # 老服务端忽略本字段。
            "webpairEnabled": bool(st.get("webpair_enabled")),
            # 插件/宿主版本随心跳上报(2026-12-20 请求日志「版本」列):插件 host 半启动时
            # POST /<GATE_PFX>/versions 写本地 state.client_versions,这里顺手带给服务端,
            # 管理后台按用户记录 → 历史行/旧闸机的「插件版本」也有值可显示。
            "clientVersions": {k: str(_cv.get(k))[:40] for k in
                               ("plugin", "edition", "hostApp", "hostAppVersion", "dsh")
                               if _cv.get(k)},
            "leaseV1": 1,
            "tunnelOk": bool(st.get("tunnel_ok")),
            "businessAt": _business_snapshot()[0],
            "busyUntil": _business_snapshot()[1],
            "awakeReady": int(st.get("lease_seq") or 0) if st.get("tunnel_ok") else 0,
        }).encode("utf-8")
        req = urllib.request.Request(
            "https://%s/dsh-remote/api/gate/heartbeat" % public_host(),
            data=payload,
            headers={"Content-Type": "application/json", "User-Agent": "browserctl-heartbeat/1"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8) as r:
            raw = r.read()
        heartbeat_delivered = True
        # 鉴权恢复(含服务端自动重绑成功):清连败计数;曾标记 lease_lost 的一并清掉,
        # 二维码立即恢复可见(插件侧重建成功后也会清,双保险)。
        _heartbeat_auth_fail = 0
        if st.get("lease_lost"):
            try:
                update_state(lambda s: {**s, "lease_lost": 0})
            except Exception:
                pass
        # 官网公告搭车:心跳响应里带最新一条「弹窗推送」消息(官网消息中心发的),
        # 见到新 id 就本地入队弹窗(手机 App + win_push,尊重推送总开关)。失败全静默。
        try:
            _hb_data = json.loads(raw.decode("utf-8")) if raw else {}
        except Exception:
            _hb_data = {}
        _gate_announce_tick(_hb_data.get("announce") if isinstance(_hb_data, dict) else None)
        if isinstance(_hb_data, dict) and "popupNotice" in _hb_data:
            _gate_popup_tick(_hb_data.get("popupNotice"))
        _webpair_sync_tick(_hb_data if isinstance(_hb_data, dict) else {})
        _gate_update_from_heartbeat(_hb_data)
        # webpair 提速：服务端还有待同意申请时回 hbEvery(秒)，下一班心跳提前到 8s
        # (申请等待期推送/本地表更快收敛)；平时缺省 60s 不变。老响应无此字段=维持 60s。
        try:
            hb_every = int(_hb_data.get("hbEvery") or 0)
        except Exception:
            hb_every = 0
        if 5 <= hb_every <= 300:
            _heartbeat_next = now + hb_every
        _apply_lease_command(_hb_data)
    except Exception as e:
        # 未收到成功响应则还回本批，下一班合并重报；响应成功后本地处理
        # 失败不还原，避免重复扣时长。连败最多暂存 1 小时。
        if pending_acc > 0 and not heartbeat_delivered:
            _heartbeat_acc = min(_DURATION_ACC_CAP, _heartbeat_acc + pending_acc)
        # 401/403 = 服务端明确拒绝(端口被回收/密钥失效),不是网络抖动:
        # 连败达阈值写 lease_lost=1,让插件把二维码拦下来并自动重建。
        # 网络类失败(code=0)不计数也不清零 —— 混合序列最终仍会触达阈值。
        code = 0
        try:
            code = int(getattr(e, "code", 0) or 0)
        except Exception:
            code = 0
        if code in (401, 403):
            _heartbeat_auth_fail += 1
            if _heartbeat_auth_fail >= _HEARTBEAT_AUTH_FAIL_LIMIT:
                try:
                    _st_auth = read_state()
                    if not int(_st_auth.get("lease_lost") or 0):
                        update_state(lambda s: {**s, "lease_lost": 1,
                                                "tunnel_error": "服务端已回收端口或连接密钥失效(心跳连续 %d 次鉴权失败),正在自动重建隧道" % _heartbeat_auth_fail})
                        _aux_warn("heartbeat", "连续 %d 次 401/403:已标记 lease_lost,等待插件重建隧道" % _heartbeat_auth_fail)
                except Exception:
                    pass
        _aux_warn("heartbeat", "服务器心跳失败(连败时服务器侧扣时长会停摆): " + repr(e))


def _gate_inst_id():
    """本机稳定实例 id：首次生成后永久落 state。

    端口会变（claim-port 每次重分配），绑定关系不能按端口存 —— 服务端用这个
    id 索引「这台电脑」。格式对齐服务端 webpair.validInst。
    """
    try:
        st = read_state()
        inst = str(st.get("inst_id") or "").strip()
        if re.match(r"^[A-Za-z0-9_-]{8,64}$", inst):
            return inst
        inst = _secrets.token_hex(16)
        update_state(lambda s: s if s.get("inst_id") else {**s, "inst_id": inst})
        return inst
    except Exception:
        return ""


def _gate_hostname():
    """电脑名（面板/网页「我的电脑」显示用；失败给空串，不影响心跳）。"""
    try:
        return str(socket.gethostname() or "")[:40]
    except Exception:
        return ""


def _webpair_sync_tick(hb):
    """把心跳响应里的「已同意账号表 / 待同意申请」落到 state。

    服务端是绑定表的权威源 —— 远程解绑后下一次心跳本地就同步移除（覆盖写）。
    新出现的待同意申请推一条安全通知，提醒用户回面板「网页配对」点同意。
    """
    try:
        bindings = hb.get("webpair_bindings")
        pending = hb.get("webpair_pending")
        st = read_state()
        new_bindings = []
        if isinstance(bindings, list):
            for b in bindings[:20]:
                if not isinstance(b, dict):
                    continue
                uid = str(b.get("uid") or "")
                if not re.match(r"^u[a-f0-9]{16}$", uid):
                    continue
                new_bindings.append({"uid": uid,
                                     "email": str(b.get("email") or "")[:120],
                                     "approvedAt": int(b.get("approvedAt") or 0)})
        new_pending = []
        if isinstance(pending, list):
            for x in pending[:20]:
                if not isinstance(x, dict):
                    continue
                uid = str(x.get("uid") or "")
                if not re.match(r"^u[a-f0-9]{16}$", uid):
                    continue
                new_pending.append({"uid": uid,
                                    "email": str(x.get("email") or "")[:120],
                                    "createdAt": int(x.get("createdAt") or 0)})
        old_pending = st.get("webpair_pending") if isinstance(st.get("webpair_pending"), list) else []
        old_bindings = st.get("webpair_bindings") if isinstance(st.get("webpair_bindings"), list) else []
        old_pending_keys = {str(x.get("uid") or "") for x in old_pending if isinstance(x, dict)}
        # 只在内容真的变化时写盘（心跳每分钟一次，避免无谓的整份 state 回写）
        key = lambda rows, fields: json.dumps(
            [{k: r.get(k) for k in fields} for r in rows if isinstance(r, dict)], sort_keys=True)
        changed = (key(new_bindings, ("uid", "email", "approvedAt"))
                   != key(old_bindings, ("uid", "email", "approvedAt"))
                   or key(new_pending, ("uid", "email", "createdAt"))
                   != key(old_pending, ("uid", "email", "createdAt")))
        if changed:
            update_state(lambda s: {**s, "webpair_bindings": new_bindings,
                                    "webpair_pending": new_pending})
        for x in new_pending:
            if x["uid"] in old_pending_keys:
                continue
            # 2026-12-19:总开关未开时不推安全通知。原实现通知照发、申请卡照出、
            # 服务端 approve 照写,最后 claim 才被 disabled 拦下——用户被引进死胡同。
            # (申请卡仍会同步进面板,同意时闸机会明确回「请先打开开关」。)
            if not st.get("webpair_enabled"):
                continue
            _push_notify("security", "网页请求配对",
                         "%s 请求通过网页连接本机。打开电脑面板「网页配对」，点同意后网页自动进入。"
                         % (x["email"] or x["uid"][:12]))
    except Exception:
        pass


def _webpair_gate_approve(action, uid):
    """闸机点同意/拒绝 → 回调服务端（port+linkSecret 鉴权，凭据走 body）。

    返回 (ok, err)。服务端是绑定表权威源：这里只是把「电脑侧同意」这一事实送上去，
    同意后服务端写申请者的绑定表，下一次心跳本地同步到新绑定。
    """
    try:
        st = read_state()
        port = int(st.get("remote_port") or 0)
        secret = st.get("link_secret")
        if port <= 0 or not secret:
            return False, "本机尚未建立隧道"
        body = json.dumps({
            "port": port,
            "secret": secret,
            "inst": _gate_inst_id(),
            "uid": uid,
            "action": action if action in ("approve", "deny", "revoke") else "approve",
        }).encode("utf-8")
        req = urllib.request.Request(
            "https://%s/dsh-remote/api/gate/webpair/approve" % public_host(),
            data=body,
            headers={"Content-Type": "application/json", "User-Agent": "browserctl-webpair/1"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as r:
            _raw = r.read()
        try:
            j = json.loads(_raw.decode("utf-8")) if _raw else {}
        except Exception:
            j = {}
        if isinstance(j, dict) and j.get("ok"):
            return True, ""
        return False, str((j or {}).get("error") or "服务端拒绝")
    except Exception as e:
        return False, "回调服务器失败: %s" % str(e)[:120]


def _gate_announce_tick(ann):
    """官网公告随心跳搭车 → 本地入队弹窗(尊重推送总开关,_push_notify 内部把关)。

    水位 announce_last 存 state:
    ① state 里还没有水位(新部署/首次见到)只记不弹——避免上线瞬间把部署前
       就存在的历史公告重放给所有用户;
    ② id 回退(服务器重置过 seq)忽略;
    ③ 出现更大 id 就入队并推进水位;即使因总开关关闭没弹也推进——同一条消息
       用户在官网/App 消息中心能看到,不该等几小时后再弹旧闻。"""
    try:
        if not isinstance(ann, dict):
            return
        m = re.match(r"^m(\d+)$", str(ann.get("id") or ""))
        if not m:
            return
        seq = int(m.group(1))
        last = read_state().get("announce_last")
        if not isinstance(last, int):
            update_state(lambda st: st.update({"announce_last": seq}) or st)
            return
        if seq <= last:
            return
        title = str(ann.get("title") or "")
        body = str(ann.get("body") or "")
        _push_notify("announce", title, body)
        update_state(lambda st: st.update({"announce_last": seq}) or st)
    except Exception:
        pass


def _gate_popup_tick(pn):
    """应用内弹窗公告搭车(2026-12-21 批次三):popup_notice 落 state,供网关页/配对页
    公告条(loginpage.gate_page_html)与 App 状态面板(/sysinfo link.popupNotice)读取。

    服务端只回「该用户可见、开了应用内弹窗且未确认」的最新一条:
    - dict → 收窄落盘(字段全截断,防脏数据撑爆 state);
    - None → 服务端已无未确认公告(已读/过期/下架/改档) → 清除本地条。
    只在心跳响应明确携带 popupNotice 键时才调用(旧官网无此字段→保持现状不清除)。
    fail-open:任何异常静默,绝不影响心跳。"""
    try:
        if isinstance(pn, dict):
            note = {
                "id": str(pn.get("id") or "")[:64],
                "title": str(pn.get("title") or "")[:200],
                "body": str(pn.get("body") or "")[:2000],
                "link": str(pn.get("link") or "")[:1000],
                "popup": str(pn.get("popup") or "normal")[:16],
                "createdAt": int(pn.get("createdAt") or 0),
            }
            if note["id"]:
                update_state(lambda st: st.update({"popup_notice": note}) or st)
        else:
            def _rm(st):
                st.pop("popup_notice", None)
                return st
            update_state(_rm)
    except Exception:
        pass


def _reqlog_record(self, t0, is_ws=False):
    """记录一个反代/WS 请求条目到缓冲（fwd 进程内，失败静默）。"""
    try:
        st = gate_state()
        port = int(st.get("remote_port") or 0)
        if port <= 0:
            return
        dev = self._gate_active_dev() or ""
        info = None
        if dev:
            with _gate_lock:
                info = _sessions.get(dev)
        ms = int((time.time() - t0) * 1000)
        _kind = str((info or {}).get("kind") or "")
        # 客户端 UA（2026-12-20 请求日志「版本」列）：服务端据此解析 App 版本 / 浏览器版本。
        # 2026-12-25：改回「本请求头优先」。会话 UA 原本统一截 120 字，Android WebView UA 的
        # Chrome 令牌在 120 字之后、DshRemote/<版本> 更在 160 字之后 → clientLabel 恒空
        # （线上 24h 有 5087 行看着有 UA，实际解析不出来）。请求头才是本请求的完整 UA；
        # 缺失才退回会话 UA。入库仍截 200（与心跳 devices[].ua 同口径），足够包含版本令牌。
        _ua = str(self.headers.get("User-Agent") or "") or str((info or {}).get("ua") or "")
        # 插件版本（2026-12-20 请求日志「版本」列）：插件 host 半启动时 POST /<GATE_PFX>/versions
        # 写进 state.client_versions（见 handler/push.py _gate_versions），这里逐行带上，
        # 管理后台就能按条看到「当时这台机器跑的插件版本」；老插件没报过则为空，服务端退回版本档案。
        _cv = st.get("client_versions") if isinstance(st.get("client_versions"), dict) else {}
        row = {
            "ts": int(time.time() * 1000),
            "dev": dev[:64],
            "devName": str((info or {}).get("name") or "")[:120],
            "kind": ("ws" if is_ws else (_kind or ""))[:16],
            "ip": (self._client_ip() or "")[:64],
            "method": "WS" if is_ws else (self.command or "").upper()[:12],
            # 脱敏：self.path 带 query，管理端点支持 ?at=<管理令牌>、
            # 引导链接是 ?k=、配对是 ?g=——整串落盘等于把凭据写进用量日志。
            "path": _redact_text(self.path or "")[:512],
            "status": getattr(self, "_resp_status", 0) or 0,
            "ms": ms,
            "bytes": getattr(self, "_resp_bytes", 0) or 0,
            "ua": _ua[:200],
            # 本机闸机版本（逐行记录，避免服务端只能拿「该用户最近一次心跳」的版本兜底）
            "gateVer": GATE_VERSION_NAME[:20],
            # 本机插件版本（state.client_versions.plugin，插件 host 半自报）
            "pluginVer": str(_cv.get("plugin") or "")[:40],
        }
        _reqlog_enqueue(row)
    except Exception:
        pass


def _reqlog_enqueue(row):
    global _reqlog_dropped
    with _reqlog_lock:
        if len(_reqlog_buf) < _reqlog_buf.maxlen:
            _reqlog_buf.append(row)
            return
        # deque 满时直接 append 会挤掉未确认的队首，导致重试或收到确认时错删新行。
        _reqlog_dropped += 1
        dropped = _reqlog_dropped
    _aux_warn("reqlog-full", "请求日志队列已满，累计未入队 %d 条" % dropped)


def _reqlog_worker():
    while True:
        time.sleep(2)
        _reqlog_flush_tick()


def _reqlog_flush_tick():
    """仅由日志线程调用。低流量按 20s 合批；满一批提前发，积压按轮限量排空。"""
    global _reqlog_pending, _reqlog_next, _reqlog_failures
    from itertools import islice

    now = time.monotonic()
    with _reqlog_lock:
        queued = len(_reqlog_buf)
    if not queued or (now < _reqlog_next and (_reqlog_failures or queued < REQLOG_MAX_BATCH)):
        return
    try:
        st = read_state()
        port = int(st.get("remote_port") or 0)
        secret = st.get("link_secret")
        if port <= 0 or not secret:
            _reqlog_next = now + REQLOG_FLUSH_EVERY
            return
        for _ in range(REQLOG_BURST_BATCHES):
            if _reqlog_pending is None:
                with _reqlog_lock:
                    batch = list(islice(_reqlog_buf, REQLOG_MAX_BATCH))
                if not batch:
                    return
                _reqlog_pending = (_secrets.token_hex(16), batch)
            batch_id, batch = _reqlog_pending
            payload = json.dumps({
                "port": port, "secret": secret, "batchId": batch_id, "requests": batch,
            }, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            # 服务端请求体上限 1 MiB。首次发送前拆开长路径/多字节批次，不改变已发批次。
            while len(payload) > 1024 * 1024 and len(batch) > 1:
                batch = batch[:len(batch) // 2]
                _reqlog_pending = (batch_id, batch)
                payload = json.dumps({
                    "port": port, "secret": secret, "batchId": batch_id, "requests": batch,
                }, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            req = urllib.request.Request(
                "https://%s/dsh-remote/api/gate/requests" % public_host(),
                data=payload,
                headers={"Content-Type": "application/json", "User-Agent": "browserctl-reqlog/1"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=8) as r:
                ack = json.loads(r.read())
                if (r.status != 200 or not isinstance(ack, dict) or ack.get("ok") is not True
                        or type(ack.get("accepted")) is not int or ack["accepted"] != len(batch)):
                    raise ValueError("请求日志未获整批确认")
            with _reqlog_lock:
                for _row in batch:
                    _reqlog_buf.popleft()
                _reqlog_pending = None
                _reqlog_failures = 0
                remaining = len(_reqlog_buf)
            _reqlog_next = time.monotonic() + REQLOG_FLUSH_EVERY
            if not remaining:
                return
    except Exception as exc:
        with _reqlog_lock:
            _reqlog_failures += 1
            remaining = len(_reqlog_buf)
        delay = REQLOG_RETRY_DELAYS[min(_reqlog_failures, len(REQLOG_RETRY_DELAYS)) - 1]
        _reqlog_next = time.monotonic() + delay
        _aux_warn("reqlog", "请求日志上报失败 (%s)，待确认 %d 条，%d 秒后重试"
                  % (type(exc).__name__, remaining, delay))


def _gate_balance_allowed():
    """查询服务器余额是否可用(fail-open:任何异常都放行,绝不拖垮闸机)。
    仅在官方模式(有 remote_port+link_secret)下才真正查询;自建模式恒放行。
    2026-12-07 F-09(kb/09):secret 改 POST body——此前 GET query 里的 link_secret
    会落进服务器 access.log(审计附录 8.7 实锤),日志读者可拿它签 bc-gate。"""
    try:
        st = read_state()
        port = int(st.get("remote_port") or 0)
        secret = st.get("link_secret")
        if port <= 0 or not secret:
            return True
        req = urllib.request.Request(
            "https://%s/dsh-remote/api/gate/allow" % public_host(),
            data=json.dumps({"port": port, "secret": secret}).encode("utf-8"),
            headers={"User-Agent": "browserctl-heartbeat/1",
                     "Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=6) as r:
            j = json.loads(r.read().decode("utf-8") or "{}")
        return bool(j.get("allowed", True))
    except Exception:
        return True


def _risk_forward_server(report):
    """风控上报转发服务器(2026-12-14):POST /api/gate/risk-report,凭据同余额探针
    (port+link_secret 走 body,F-09 口径)。仅官方模式可用;自建模式无服务器,直接
    落事件环即可。任何异常静默——上报链路绝不影响闸机本身。"""
    try:
        st = read_state()
        port = int(st.get("remote_port") or 0)
        secret = st.get("link_secret")
        if port <= 0 or not secret:
            return
        report = dict(report or {})
        report.setdefault("inst", port)
        try:
            report.setdefault("hostname", socket.gethostname() or "")
        except Exception:
            pass
        req = urllib.request.Request(
            "https://%s/dsh-remote/api/gate/risk-report" % public_host(),
            data=json.dumps({"port": port, "secret": secret, "report": report}).encode("utf-8"),
            headers={"User-Agent": "browserctl-heartbeat/1",
                     "Content-Type": "application/json"},
            method="POST",
        )
        # 15s(2026-12-14):本机出站 SSL 握手抖动下 6s 常静默失败(实测 E2E 转发丢包),风险邮件宁慢勿丢。
        with urllib.request.urlopen(req, timeout=15) as r:
            r.read()
    except Exception:
        pass
def cmd_watch():
    _bc_apply_fwd_port()
    """看门狗:巡检闸机与 frpc,死了就拉起。由 start 以分离进程常驻。
    指数退避:连续拉起失败时 12s→30s→60s→5min→15min,防止崩溃风暴;
    巡检一轮发现一切正常即复位。
    ⚠️ 心跳计量不在本进程跑——_sessions 只有 fwd(gate_serve)是活的,
    心跳/逐请求日志都在 fwd 的 housekeeping 里(见 _gate_heartbeat_tick/_reqlog_flush_tick)。"""
    # 回环租约防双看门狗(kb/06 #58):state 里已有活着的看门狗租约(端口能答出
    # token)且不是本进程 → 说明另一个看门狗正在跑,本进程直接退出。
    # 旧判据只看 watchdog_pid + tasklist,沙箱/提权环境判不准,会拉出双份。
    try:
        _st0 = read_state()
        _lp0 = int(_st0.get("watchdog_lock_pid") or 0)
        if _watchdog_lease_alive(_st0) is True and _lp0 != os.getpid():
            print("看门狗已在运行(租约 pid=%d),本副本退出" % _lp0, flush=True)
            return
    except Exception:
        pass
    _watchdog_lease_publish()
    backoff = [12, 30, 60, 300, 900]
    failures = 0
    # 启动即自报 pid 到 state,避免 ensure_watchdog 因读到旧(已死)pid 反复拉起副本
    # 字段级写:只动 watchdog_pid(kb/06 第 24 条)
    try:
        update_state(lambda s: {**s, "watchdog_pid": os.getpid()})
    except Exception:
        pass
    while True:
        time.sleep(5)
        try:
            st = read_state()
            need = []
            # 不能只看端口有没有人听:另一份副本/DSH/随便一个程序占着 3080 时,
            # 看门狗会误以为闸机活着,永远不拉起自己的 → 插件全断(审计 P2)。
            # 端口关着或监听者不是本副本,都算 fwd 需要重建。
            if not _port_open(FWD_PORT) or not _gate_is_ours(FWD_PORT):
                need.append("fwd")
            pid = st.get("frpc_pid")
            # kb/06 #58:只有「确认已死」才重拉;None(tasklist 被拒)按活着处理,
            # 下一轮再验——看门狗自己环境里 tasklist 通常可用,None 只是瞬时失败。
            if not pid or _pid_verified_dead(pid):
                need.append("frpc")
            elif not st.get("tunnel_ok"):
                # frpc 活着但状态是「未就绪」(旧版 state 没字段 / 上次判定失败):
                # 回读日志,如果其实已经注册成功(frpc 自己重试成功的情况),立即修正状态,
                # 否则插件会一直显示"隧道未连通"却又不重建。
                txt = _frpc_log_tail(max(0, _frpc_log_size() - 262144))
                want = int(st.get("remote_port") or 0)
                have = _last_success_port(txt)
                if have and want and have != want:
                    # 注册的是旧端口:不算就绪,交给下面的重建(ensure_tunnel 会先杀旧 frpc)
                    need.append("frpc")
                elif _tunnel_log_ready(txt):
                    _mark_tunnel(True, "", want)
                    st = read_state()
            else:
                # tunnel_ok=True 也要校验端口:claim-port 换端口后,残留的旧 frpc 仍注册
                # 旧端口,服务器注册表却是新端口 → 公网 502(state 却显示就绪)。
                want = int(st.get("remote_port") or 0)
                have = _last_success_port(_frpc_log_tail(max(0, _frpc_log_size() - 262144)))
                if have and want and have != want:
                    need.append("frpc")
            if str(st.get("tunnel_mode") or "active") in ("stopping", "sleeping"):
                # 休眠是有意状态，不是 frpc 故障；fwd 仍可正常修复。
                need = [x for x in need if x != "frpc"]
            if not need:
                failures = 0  # 一切正常,复位退避
                # fwd_pid 丢了/过期但端口确实由本副本闸机监听 → 顺手修正记录。
                # 不修的话下一轮巡检仍判「fwd 死了」再拉一份,变成双闸机抢同一端口
                # (2026-12-02 实测:state.fwd_pid 指向已被 stop 杀掉的旧 pid)。
                _fp = int(st.get("fwd_pid") or 0)
                if not _fp or _pid_verified_dead(_fp):
                    _adopt_listener_pid(FWD_PORT)
                continue
            now = time.time()
            # 批次②(借鉴 dsh-bridge-next):退避前乘 ±20% 随机抖动,防多客户端
            # 在同一次故障后同步重试形成雷群(所有副本同一时刻 30s/60s/…脉冲)。
            wait = backoff[min(failures, len(backoff) - 1)] * random.uniform(0.8, 1.2)
            if now - last_respawn_ok(st) < wait:
                continue
            failures += 1
            if "fwd" in need:
                # 与 start 串行化:否则 start 刚拉起、闸机还没监听时,看门狗会再拉一份。
                lock = None
                try:
                    lock = _ctl_lock(timeout=20)
                except SystemExit:
                    lock = None
                if lock:
                    with _ctl_release(lock):
                        fwd_port_before = int(st.get("fwd_port") or 0)
                        # 锁内重选端口:原端口可能被别的副本占着,必须顺延到本副本
                        # 能 bind 的空闲端口,否则新 fwd 启动即退出/占错身份。
                        _select_fwd_port()
                        if not _port_open(FWD_PORT) or not _gate_is_ours(FWD_PORT):
                            p = spawn_detached([sys.executable, str(Path(__file__).resolve()), "fwd"], FWD_LOG)
                            # 只改 fwd_pid:上面读到的 st 可能已是几秒前的快照,直接 write_state(st)
                            # 会把别的进程刚写好的 frpc_pid / tunnel_ok / tunnel_error 覆盖回旧值
                            # → 插件又报「frpc 进程未运行」(这是 state 抖动的另一个来源)。
                            try:
                                update_state(lambda s: {**s, "fwd_pid": p.pid})
                            except Exception as e:
                                # 兜底:update_state 失败(锁异常)时改为"重读最新 state + 字段级写",
                                # 绝不回写旧快照 st(会把 frpc_pid/tunnel_ok 覆盖回过期值);再失败只记日志
                                try:
                                    write_state({**read_state(), "fwd_pid": p.pid})
                                except Exception:
                                    print("看门狗: fwd_pid 写入失败: %r" % (e,), flush=True)
                            print("[%s] 看门狗: 重拉闸机(pid=%d, port=%d)"
                                  % (time.strftime("%H:%M:%S"), p.pid, FWD_PORT), flush=True)
                        else:
                            failures = 0
                        # 闸机换端口后,旧 frpc 的 localPort 仍指向旧端口(可能已被
                        # 别的副本占用)→ 公网流量会送到别人面板。必须按新 FWD_PORT
                        # 重建 frpc 配置并重启,不能只管拉起新闸机。
                        if FWD_PORT != fwd_port_before and str(read_state().get("tunnel_mode") or "active") not in ("stopping", "sleeping"):
                            try:
                                ensure_tunnel(int(read_state().get("remote_port") or REMOTE_PORT))
                            except SystemExit as e:
                                first = (str(e) or "frpc 重建失败").splitlines()[0][:240]
                                print("[%s] 看门狗: 闸机换端口后重建隧道失败: %s"
                                      % (time.strftime("%H:%M:%S"), first), flush=True)
            if "frpc" in need:
                # 与 cmd_start 串行化:start 刚拉起 frpc 的头一两秒里,state 里可能还是
                # 旧(已死)pid;看门狗若同时再拉一份,两份 frpc 抢同一个 proxy,后一份
                # 永久 "proxy ... already exists" 重试,而 state 指向失败那份 →
                # 隧道其实在服务,插件却间歇报「隧道未建立」。
                # (2026-11-07 实测:10:07:15.576 frpc 注册成功 / 10:07:16.376 看门狗又拉一份)
                lock = None
                try:
                    lock = _ctl_lock(timeout=20)
                except SystemExit:
                    lock = None  # 另一个 start/stop 正在跑,让它自己拉,下一轮再巡检
                if lock:
                    with _ctl_release(lock):
                        st_l = read_state()  # 锁内重读:可能已被别的进程拉好
                        _want = int(st_l.get("remote_port") or 0)
                        _have = _last_success_port(_frpc_log_tail(max(0, _frpc_log_size() - 262144)))
                        if not st_l.get("frpc_pid") or _pid_verified_dead(st_l.get("frpc_pid")):
                            _mark_tunnel(False, "frpc 进程不存在,看门狗正在重拉", _want)
                            try:
                                ensure_tunnel(st_l.get("remote_port", REMOTE_PORT))
                            except SystemExit as e:
                                # 失败原因已经写进 state.tunnel_error,这里只打首行,避免日志刷屏
                                first = (str(e) or "隧道重拉失败").splitlines()[0][:240]
                                print("[%s] 看门狗: 隧道重拉失败: %s" % (time.strftime("%H:%M:%S"), first), flush=True)
                            else:
                                print("[%s] 看门狗: 重拉 frpc" % time.strftime("%H:%M:%S"), flush=True)
                        elif _have and _want and _have != _want:
                            # 2026-11-25 实测:frpc 进程活着,但注册的还是旧端口(claim 换端口后
                            # 旧 frpc 没被换掉)。上面的 need 判定已经识别出「端口不一致」,
                            # 可这里原本只有「进程不存在才重拉」一个动作分支 → 端口不一致永远
                            # 不被修:gate 的隧道判定一直报「本机 frpc 注册 18473,服务器分配 16437」,
                            # 面板只能让用户反复点「开始控制」,配对码/网页绑定全部 503。
                            # 现在主动按新端口重建;ensure_tunnel 自己会先杀掉旧 frpc。
                            _mark_tunnel(False, "隧道端口已变更(frpc 注册 %d,期望 %d),看门狗正在按新端口重建"
                                         % (_have, _want), _want)
                            try:
                                _new = ensure_tunnel(_want)
                            except SystemExit as e:
                                first = (str(e) or "隧道重建失败").splitlines()[0][:240]
                                print("[%s] 看门狗: 端口不一致重建失败: %s"
                                      % (time.strftime("%H:%M:%S"), first), flush=True)
                            else:
                                # 打 ensure_tunnel 实际用的端口(official 模式以 secrets 为准,
                                # 可能与 state 里那个 stale 值不同),别把日志写成期望值误导排查。
                                print("[%s] 看门狗: 按新端口重建 frpc → %d"
                                      % (time.strftime("%H:%M:%S"), int(_new or 0)), flush=True)
            try:
                update_state(lambda s: {**s, "watchdog_pid": os.getpid(),
                                        "watchdog_last_respawn": time.time()})
            except Exception:
                pass
        except Exception as e:
            print("看门狗异常: %r" % e, flush=True)


def last_respawn_ok(st):
    return st.get("watchdog_last_respawn", 0.0)


def ensure_watchdog():
    st = read_state()
    # 回环租约优先(kb/06 #58):租约探活成功 = 看门狗一定在跑——沙箱里 tasklist
    # 被拒(红线 #4)也判得准;租约字段不存在(旧版/首启)才退回 pid 口径。
    lease = _watchdog_lease_alive(st)
    if lease is True:
        return
    pid = st.get("watchdog_pid")
    if pid and _pid_alive(pid) is True:
        return
    # pid 无法验证(None)但租约字段存在且探活失败 → 看门狗真死,继续拉;
    # 租约字段不存在且 pid None(两边都判不了)→ 拉一份是安全的(首启/全新环境)。
    p = spawn_detached([sys.executable, str(Path(__file__).resolve()), "watch"], HERE / "browserctl_watch.log")
    # 关键:把新看门狗 pid 立即写回 state。否则 state 里是旧(已死)pid,
    # 下次 ensure_watchdog 又以为没有看门狗 → 反复拉副本。
    # 只改 watchdog_pid,不要整份 write_state(st):上面读到的 st 是旧快照,
    # 整份写回会把 frpc_pid / tunnel_ok / tunnel_error 一起覆盖成过期值。
    try:
        update_state(lambda s: {**s, "watchdog_pid": p.pid})
    except Exception as e:
        # 兜底同上:重读最新 state 后字段级写,不回写旧快照 st
        try:
            write_state({**read_state(), "watchdog_pid": p.pid})
        except Exception:
            print("看门狗 pid 写入失败: %r" % (e,), flush=True)


def totp_set_with_recovery(enabled, reset=False):
    # 字段级写(kb/06 第 24 条):只动 totp_secret/totp_enabled/gate_kick_seq/
    # gate_kicked_devs 四个键;旧的整份快照回写会覆盖并发写者的其它字段。
    # 密钥生成放进 mutator:若并发已生成过 totp_secret 就不重复造。
    generated = []
    def _mut(s):
        s = dict(s)
        changed_secret = bool(enabled and (not s.get("totp_secret") or reset))
        if changed_secret:
            s["totp_secret"] = base64.b32encode(os.urandom(20)).decode().rstrip("=")
        if not enabled and reset:
            s.pop("totp_secret", None)
        if not enabled:
            # 关闭 2FA（不论是否 reset）立即作废全部恢复码：重新启用时必须换新的一组。
            s.pop("totp_recovery", None)
        elif changed_secret or reset or totp_recovery_remaining(s.get("totp_recovery")) <= 0:
            rec, plain = totp_recovery_generate()
            s["totp_recovery"] = rec
            generated[:] = plain
        s["totp_enabled"] = bool(enabled)
        s["gate_kick_seq"] = s.get("gate_kick_seq", 0) + 1  # 踢全部既有会话
        if enabled:
            # 2FA 启用后由动态码把关,清空"2FA 关闭时"的已踢名单,重新开始
            s.pop("gate_kicked_devs", None)
        return s
    st = update_state(_mut)
    _append_event("totp", "2FA %s%s" % ("启用" if enabled else "禁用",
                                        "(重置密钥)" if reset else ""),
                  state_key="totp")
    return st, generated


def totp_set(enabled, reset=False):
    return totp_set_with_recovery(enabled, reset)[0]


def _unblock_downloaded(path):
    """去掉 Windows 下载锁定(MOTW / Zone.Identifier 数据流)。
    从 zip 或浏览器下载得到的 exe 会带这个数据流,部分机器策略下直接拒绝执行
    (表现为 PermissionError [WinError 5]),启动前静默清掉,失败不报错。"""
    if os.name != "nt":
        return
    try:
        os.remove(str(path) + ":Zone.Identifier")
    except OSError:
        pass


def _spawn_error_help(exe, err):
    """把子进程启动失败翻译成可照做的中文提示(不要把 traceback 甩给用户)。"""
    name = os.path.basename(str(exe)).lower()
    winerr = getattr(err, "winerror", None)
    denied = (winerr == 5) or isinstance(err, PermissionError)
    lines = ["无法启动程序: %s" % exe]
    if os.name != "nt":
        if "frpc" in name and denied:
            lines += [
                "POSIX 拒绝了执行请求(PermissionError)。最常见原因:frpc 文件没有执行权限",
                "(zip 解包 / 网页更新后常见 0644)。",
                "先执行 chmod +x %s 再试;仍失败就用 uname -m 确认架构与"
                " frpc-linux-amd64(x86_64) / frpc-linux-arm64(aarch64) 一致。" % exe,
            ]
        elif "frpc" in name and getattr(err, "errno", None) == 8:
            lines += [
                "frpc 的 ELF 架构与本机不匹配(Exec format error)。",
                "用 uname -m 查看架构,x86_64 用 frpc-linux-amd64,aarch64 用 frpc-linux-arm64。",
            ]
        else:
            lines.append("错误详情: %s" % err)
        lines.append("排查时请在插件目录手动运行 python3 browserctl.py start,错误会直接打印在终端。")
        return "\n".join(lines)
    if denied and "frpc" in name:
        lines += [
            "系统拒绝了执行请求(PermissionError / WinError 5 拒绝访问)。",
            "最常见原因:Windows Defender 把 frpc.exe 判为 PUA:Win32/FRProxy(潜在不受欢迎程序)",
            "并阻止它执行;联想电脑管家 / 火绒 / 360 等杀软也会做同样的事。",
            "此时本地闸机已经起来了,但隧道建不起来,所以手机打开链接会是 502。",
            "",
            "最快办法:双击本目录的 fix-antivirus.bat(推荐),",
            "它会自动解除下载锁定、请求管理员权限、加排除项、并验证 frpc.exe 能否执行;",
            "跑完窗口会停住,任何报错都看得见、可截图反馈。",
            "(右键 fix-antivirus.ps1 →「使用 PowerShell 运行」也行,但个别系统会因执行策略直接闪退)",
            "",
            "手动处理(按顺序):",
            "  1) 管理员 PowerShell 在本目录执行: Get-ChildItem -Recurse | Unblock-File",
            "  2) Windows 安全中心 → 病毒和威胁防护 → 管理设置 → 排除项 → 添加文件夹 → 选本目录",
            "     (若提示被「篡改防护」阻止,就用同样的图形界面路径手动加,或临时关掉篡改防护)",
            "  3) 关键一步:Windows 安全中心 → 应用和浏览器控制 → 基于信誉的保护设置",
            "     →「潜在不受欢迎的应用」→ 关闭(注意:PUA 开着 + MOTW 下载标记才会触发拦截;",
             "     Unblock-File 去掉标记后通常就够,还不行才关 PUA)。",
            "  4) 联想电脑管家 / 火绒 / 360 的排除项与 Defender 相互独立,要各自在它的界面里加本目录",
            "  5) Windows 11 若开启「智能应用控制」,它拦未签名程序,需要关闭",
            "  6) 验证: 在本目录运行  .\\frpc.exe -v   应输出 frpc 版本号",
            "  7) 重新运行: python browserctl.py start",
        ]
    elif denied:
        lines += [
            "系统拒绝了执行请求(PermissionError / WinError 5 拒绝访问),",
            "通常是安全软件拦截或权限不足:把本目录加入杀软排除项后重试。",
        ]
    else:
        lines.append("错误详情: %s" % err)
    lines.append("排查时请在 kit 目录手动运行 python browserctl.py start,错误会直接打印在终端。")
    return "\n".join(lines)


def _spawn_diag_source(args):
    """spawn 失败时诊断快照的来源键:frpc / fwd(fwd 经 python -c 拉起,args[0] 是
    python.exe,不能当来源名)/ 兜底用 exe 主名。"""
    a = [str(x).lower() for x in (args or [])]
    if any("frpc" in x for x in a[:2]):
        return "frpc"
    if any(x == "fwd" or x.endswith("fwd") for x in a[:3]):
        return "fwd"
    base = os.path.basename(a[0] if a else "").split(".")[0]
    return base or "proc"


def spawn_detached(args, log_path):
    # 日志 0600:含隧道/错误栈信息,仅当前用户可读
    try:
        if not Path(log_path).exists():
            fd = os.open(str(log_path), os.O_CREAT | os.O_WRONLY | os.O_APPEND, 0o600)
            os.close(fd)
    except OSError:
        pass
    log = open(log_path, "a", encoding="utf-8", buffering=1)
    if os.name == "nt":
        _unblock_downloaded(args[0])
        # DETACHED_PROCESS 无窗口;CREATE_BREAKAWAY_FROM_JOB 跳出宿主作业对象,
        # 否则宿主命令/会话结束时子进程会被连坐杀死(frpc/闸机无故消失的根因)。
        # CREATE_NO_WINDOW 彻底隐藏控制台窗口(仅 Windows)。
        base = (subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
                | subprocess.CREATE_NO_WINDOW)
        # 逐级降级:某些机器(作业对象策略/安全软件/智能应用控制)会拒绝带特定 flag
        # 的 CreateProcess,报 WinError 5。依次退回「不带 breakaway」→「不带任何 flag」,
        # 尽量把进程拉起来,而不是直接抛栈。2026-11-06 同学机器实测踩到过。
        attempts = [base | subprocess.CREATE_BREAKAWAY_FROM_JOB, base, 0]
    else:
        attempts = [0]
    last_err = None
    for idx, creationflags in enumerate(attempts):
        try:
            p = subprocess.Popen(args, stdout=log, stderr=log, creationflags=creationflags,
                                 close_fds=True, cwd=str(HERE))
            if idx > 0:
                print("提示: 已用兼容模式启动(降级 creationflags=%d)" % creationflags)
            # 成功重试即清(批次②):该来源上一次的启动失败诊断不再透出。
            _startup_diag_clear(_spawn_diag_source(args))
            return p
        except OSError as e:
            last_err = e
            continue
    # 批次②:启动诊断快照(人话映射:杀软拦截/权限/磁盘…;异常原文只进日志不进快照)。
    _startup_diag_record(_spawn_diag_source(args), last_err)
    msg = _spawn_error_help(args[0], last_err)
    try:
        log.write(msg + "\n")
    except Exception:
        pass
    raise SystemExit(msg)


# ---------------- frpc 隧道 ----------------

def frpc_toml_path():
    return HERE / "browserctl_frpc.toml"


def _frpc_admin_settings(state):
    """frpc 本地管理 API 的端口/账号密码(用于 frpc stop 优雅停机)。

    端口优先沿用 state.frpc_admin_port(同一份 frpc 的 admin server 必须稳定);
    若旧 state 没有或端口已被别的程序占用,挑一个空闲端口写回 state。账号密码
    同样字段级落 state,只让本机管理 API 使用,不出现在日志/页面。
    """
    port = int(state.get("frpc_admin_port") or 0)
    pid = int(state.get("frpc_pid") or 0)
    usable = 0 < port < 65536 and (not _port_open(port) or (pid and _pid_alive(pid) is True))
    if not usable:
        chosen = 0
        for cand in range(FWD_PORT + 1000, FWD_PORT + 1020):
            if cand > 65535:
                break
            if not _port_open(cand):
                chosen = cand
                break
        if not chosen:
            try:
                s = socket.socket()
                s.bind(("127.0.0.1", 0))
                chosen = s.getsockname()[1]
                s.close()
            except Exception:
                chosen = FWD_PORT + 1000
        port = chosen
    user = str(state.get("frpc_admin_user") or "browserctl")
    password = str(state.get("frpc_admin_password") or "")
    if not password:
        password = _secrets.token_urlsafe(18)
    try:
        update_state(lambda s: {**s, "frpc_admin_port": int(port),
                                "frpc_admin_user": user,
                                "frpc_admin_password": password})
    except Exception:
        pass
    return int(port), user, password


def _frpc_graceful_stop(toml, pid, timeout=8):
    """先让 frpc 自己 CloseProxy 再退出;frps 立即释放同名 proxy。

    返回 True = frpc 已优雅退出;False = 没有 admin server / 停止失败,调用方
    必须退回 taskkill /F(frps 就要等 KCP 心跳超时,故 action 之后仍保留 40s 兜底)。
    """
    try:
        if not toml.exists() or not pid:
            return False
        _ensure_frpc_executable()
        r = _run_hidden([str(FRPC), "stop", "-c", str(toml), "--api-timeout", "5s"],
                        capture_output=True, text=True, errors="replace", timeout=timeout)
        if r.returncode != 0:
            return False
    except Exception:
        return False
    for _ in range(40):
        if _pid_alive(pid) is False:
            return True
        time.sleep(0.15)
    return False


def _frpc_log_tail(offset=0, limit=262144):
    """读 frpc 日志(从 offset 起,最多 limit 字节)。

    只取「本次 frpc 启动之后」写入的内容,用于判断隧道是否真的注册成功。"""
    try:
        with open(FRPC_LOG, "rb") as f:
            f.seek(0, os.SEEK_END)
            end = f.tell()
            start = int(offset or 0)
            if start > end:
                start = end
            if end - start > limit:
                start = end - limit
            f.seek(start)
            return f.read().decode("utf-8", "replace")
    except OSError:
        return ""


def _frpc_log_size():
    try:
        return FRPC_LOG.stat().st_size
    except OSError:
        return 0


# frpc 每次启动都会写这一行;就绪判定/端口判定只能看「本次启动之后」的日志,
# 否则上一次 frpc 的 start proxy success 会冒充本次成功(2026-12-20 独立版实测:
# 14:04:07 的新 frpc 还在 already exists,14:03:42 的旧成功行让闸机在 14:04:22
# 就写了 tunnel_ok=true,比真正成功早 19 秒)。
_FRPC_START_MARK = "start frpc service for config file"


def _log_since_last_start(text):
    """只截取最后一次 frpc 启动之后的日志;没有启动标记时退回原文(兼容旧日志)。"""
    s = text or ""
    i = s.rfind(_FRPC_START_MARK)
    return s[i:] if i >= 0 else s


def _tunnel_log_ready(text):
    """frpc 日志出现 start proxy success = 远端端口已在 frps 上监听成功。"""
    return "start proxy success" in _log_since_last_start(text)


def _last_success_port(text):
    """取日志里最后一条 start proxy success 对应的远端端口;取不到返回 0。

    为什么必须比对端口:claim-port 会换一个新端口并更新服务器注册表,但本机可能还有
    一条用旧端口注册的 frpc 在跑。此时「日志里有 start proxy success」为真、「进程活着」
    也为真,唯独端口对不上 —— 服务器按新端口转发到 frps 上并不存在的 proxy,手机打开
    仍然 502,而 state 却显示隧道就绪(2026-11-06 实际踩到)。"""
    port = 0
    for line in _log_since_last_start(text).splitlines():
        if "start proxy success" not in line:
            continue
        m = re.search(r"dsh_web_(\d+)", line)
        if m:
            port = int(m.group(1))
    return port


def _effective_digest(**parts):
    """生效指纹(kb/06 #68):把「实际生效的配置」规范化后取 sha256 前 16 位。

    借鉴 dsh-bridge-next 的 configDigest——程序真正跑起来后回写"我实际加载了什么",
    消费方(面板/出码)不只看 state 里的声明值,还核对这个指纹。声明与指纹对不上 =
    state 是旧快照/被旧快照盖过,按未就绪处理(kb/06 #52 假就绪的根治补刀)。
    """
    canon = json.dumps(parts, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()[:16]


def _mark_tunnel(ok, error="", remote_port=0):
    """把隧道就绪状态写进 state,插件据此决定「能不能出二维码」。

    写 state 失败(ACL/占用)不能连累隧道本身:这里只告警,不抛。
    批次②:翻转时发一条 state 型事件(隧道断/恢复,typ=tunnel,sk=tunnel)——
    推送侧同键只留最新(kb/06 #63),用户永远只收到「当前状态」而非历史脉冲。
    kb/06 #68:就绪时同时回写 effective_tunnel(实际生效的远端/本地端口+指纹),
    未就绪时清掉——旧指纹绝不能在隧道已断后还充当「曾经就绪」的证据。"""
    ok_b = bool(ok)
    prev = None
    try:
        _p = read_state().get("tunnel_ok")
        prev = None if _p is None else bool(_p)
    except Exception:
        prev = None

    def _mut(st):
        st["tunnel_ok"] = ok_b
        st["tunnel_error"] = "" if ok else str(error or "")[:1500]
        st["tunnel_ts"] = time.time()
        if remote_port:
            st["remote_port"] = int(remote_port)
        if ok_b:
            rp = int(remote_port or st.get("remote_port") or 0)
            eff = {"remote_port": rp, "local_port": int(FWD_PORT), "ts": time.time()}
            eff["digest"] = _effective_digest(**eff)
            st["effective_tunnel"] = eff
        else:
            st.pop("effective_tunnel", None)
        return st
    try:
        update_state(_mut)
    except Exception as e:  # noqa: BLE001
        print("[警告] 隧道状态写入失败(不影响隧道本身): %r" % e, flush=True)
    if prev is not None and prev != ok_b:
        try:
            if ok_b:
                _append_event("tunnel", "隧道已恢复(远端端口 %d)"
                              % (int(remote_port) if remote_port else 0),
                              state_key="tunnel")
            else:
                _append_event("tunnel", "隧道断开: %s"
                              % (str(error or "")[:160] or "原因未知"),
                              state_key="tunnel")
        except Exception:
            pass


def _wait_tunnel_ready(offset, timeout=FRPC_READY_TIMEOUT):
    """等 frpc 真正把端口注册到 frps。返回 (ok, 本次新增日志)。

    为什么必须等:frpc 进程起来 ≠ 隧道可用。serverAddr 为空/端口被旧会话占用/token
    失效时 frpc 会一直重试,但 state 里 remote_port 已经有值,插件就会拿这个端口生成
    二维码 —— 手机扫码配对成功、打开面板却 502。这里等不到 "start proxy success"
    就判定失败,把真实原因写进 state.tunnel_error。"""
    deadline = time.time() + max(3, int(timeout))
    seen = ""
    while time.time() < deadline:
        txt = _frpc_log_tail(offset)
        if txt:
            seen = (seen + txt)[-65536:]
        if _tunnel_log_ready(txt):
            return True, seen
        # already exists = frps 上一条旧 KCP 连接还没被心跳超时释放(约 30 秒),
        # frpc 自己会在约 33 秒后重试成功。这里必须等满 deadline,不能 3 秒判死:
        # 用户看到失败再点一次「开始控制」会杀掉正在重试的 frpc,重新开始 33 秒窗口。
        if "already exists" in txt:
            time.sleep(0.5)
            continue
        # 其它明确错误:再给 3 秒;仍无成功就判失败
        if "login to server failed" in txt or "start error" in txt:
            time.sleep(3.0)
            txt2 = _frpc_log_tail(offset)
            if txt2:
                seen = (seen + txt2)[-65536:]
            if _tunnel_log_ready(txt2):
                return True, seen
            return False, seen
        time.sleep(0.5)
    return False, seen


def _tunnel_failure_text(log_text, server_host, server_port, remote_port):
    """把 frpc 日志里的失败翻译成用户能照做的中文步骤(面板会原样显示)。"""
    t = log_text or ""
    lines = []
    if "already exists" in t:
        lines += [
            "frps 上端口 %d 已经被一条旧会话占用(frpc 日志: proxy ... already exists)。" % remote_port,
            "常见原因:上一次的 frpc 没被真正杀掉,或同一账号在另一台机器/另一个插件副本上开着隧道。",
            "处理:关掉其它机器/副本的「开始控制」,然后在本机重新点一次「开始控制」;",
            "      仍不行就重启 DSH(插件会重新向服务器申请端口)。",
        ]
    elif "login to server failed" in t or "token" in t.lower() or "authentication" in t.lower():
        # 注意顺序:认证失败在 frpc 0.6x 的日志里同样表现为
        # "connect to server error: token in login doesn't match token from configuration",
        # 必须先于下面 network 分支判定,否则会被误报成「连不上服务器/UDP 被拦」,
        # 把用户往防火墙排查上带(实际是凭据失效,官方模式重新登录即可)。
        lines += [
            "frpc 登录 frps 被拒绝(token 不正确或服务端不接受)。",
            "官方模式:在面板退出账号后重新登录,刷新连接凭据;",
            "自建模式:检查 browserctl_secrets.json 里的 FRP token 与 frps.toml 是否一致。",
        ]
    elif "connection write timeout" in t or "connect to server error" in t:
        lines += [
            "frpc 连不上 frps 服务器 %s:%d(走 KCP = UDP,不是 TCP)。" % (server_host, int(server_port)),
            "处理:① 确认本机能访问 %s:%d 的 UDP 出站(公司网/防火墙常拦 UDP);" % (server_host, int(server_port)),
            "      ② 官方模式服务器地址应为 remote.ymzcc.com:17000,自建模式核对 frp_server_host;",
            "      ③ 换手机热点试一次,排除本机网络限制。",
        ]
    elif "start error" in t:
        lines += [
            "frpc 已连上 frps,但端口 %d 注册失败(日志: start error)。" % remote_port,
            "最常见是端口被同账号的旧会话占用;关掉其它副本后重试,或重启 DSH 重新申请端口。",
        ]
    else:
        lines += [
            "frpc 在 %d 秒内没有把端口 %d 注册到 frps(日志里没有 start proxy success)。"
            % (FRPC_READY_TIMEOUT, remote_port),
        ]
    tail = "\n".join((t or "").strip().splitlines()[-8:])
    if tail:
        lines += ["", "frpc 日志尾部:", tail]
    lines += ["", "完整日志: %s" % FRPC_LOG]
    return "\n".join(lines)


def stop_tunnel_for_sleep(seq):
    """只停止 frpc，保留 fwd/watchdog 与全部配对状态；确认不了死亡就不回执。"""
    with _ctl_release(_ctl_lock()):
        st = read_state()
        if int(st.get("lease_seq") or 0) != int(seq):
            return False
        pid = int(st.get("frpc_pid") or 0)
        old_port = int(st.get("remote_port") or 0)
        if pid:
            if not _frpc_is_ours(pid):
                return False
            if _pid_alive(pid) is True:
                _kill_pid(pid)
            for _ in range(40):
                tri = _pid_alive(pid)
                if tri is False:
                    break
                if tri is None:
                    return False
                time.sleep(0.15)
            if _pid_alive(pid) is not False:
                return False
        def _mark_stopped(s):
            if int(s.get("lease_seq") or 0) != int(seq):
                return s
            out = dict(s)
            if int(out.get("frpc_pid") or 0) == pid:
                out.pop("frpc_pid", None)
            out["tunnel_mode"] = "sleeping"
            out["tunnel_ok"] = False
            out["tunnel_error"] = "端口池休眠"
            return out
        update_state(_mark_stopped)
        _mark_tunnel(False, "端口池休眠", old_port)
        # _mark_tunnel 的字段级合并不得把 sleeping 覆盖掉。
        update_state(lambda s: {**s, "tunnel_mode": "sleeping"})
        return True


def wake_tunnel_for_lease(new_port, seq):
    """UID 唤醒：同时更新 state/secrets 的新端口，再重建 frpc。"""
    with _ctl_release(_ctl_lock()):
        st = read_state()
        if int(st.get("lease_seq") or 0) != int(seq):
            return False
        update_state(lambda s: {**s, "tunnel_mode": "waking", "remote_port": int(new_port)})
        sec = load_secrets()
        sec["frp_remote_port"] = int(new_port)
        if not _atomic_json_write(SECRETS_FILE, sec):
            return False
        result = ensure_tunnel(int(new_port), wake_seq=int(seq))
        if not result:
            return False
        update_state(lambda s: {**s, "tunnel_mode": "active", "remote_port": int(result)})
        return int(result)


def ensure_tunnel(remote_port=REMOTE_PORT, wake_seq=None):
    _mode_st = read_state()
    _mode = str(_mode_st.get("tunnel_mode") or "active")
    if _mode in ("stopping", "sleeping") and wake_seq is None:
        print("[提示] 端口租约处于休眠状态，看门狗不重拉 frpc", flush=True)
        return int(remote_port or 0)
    if wake_seq is not None and int(_mode_st.get("lease_seq") or 0) != int(wake_seq):
        return False
    sec = load_secrets()
    if not sec.get("frp_token"):
        if sec.get("server_mode") == "official":
            raise SystemExit("尚未开通官方服务:请在插件「配置」面板注册/登录官方账号,\n"
                             "登录后会自动下发连接凭据与专属端口。")
        raise SystemExit("缺少 FRP 认证 Token:先运行 python browserctl.py secrets init\n"
                         "或设置环境变量 BROWSERCTL_FRP_TOKEN")
    # 远端端口:官方模式必须用服务器登录时分配的专属端口(frp_remote_port),
    # 绝不能回退到种子端口 17901 —— 那会让所有用户挤在作者机器同一端口。
    # 自建模式保持原行为:配置面板填写的 frp_remote_port 优先,否则沿用传入/默认值。
    if sec.get("server_mode") == "official":
        remote_port = int(sec.get("frp_remote_port") or 0)
        if remote_port <= 0:
            raise SystemExit("尚未分配专属端口:请先在插件「配置」面板登录官方账号,\n"
                             "登录后服务器会自动分配专属端口并重建隧道。")
    else:
        remote_port = int(sec.get("frp_remote_port") or remote_port or REMOTE_PORT)
    # 服务器地址/端口/token 由 load_secrets 按 server_mode 决定:
    #   selfhost → frp_server_host(或 ssh_host);其它(官方/未设置)→ frp_server_host
    #   → ssh_host → 官方域名。
    # 关键:绝不能因为「SSH 主机为空」就把 serverAddr 写成空串 —— 开源镜像里 ssh_host
    # 按脱敏约定为空,空 serverAddr 会让 frpc 永远 "connection write timeout",隧道起不来,
    # 手机扫码后打开面板就是 502(这条是 2026-11-06 实际踩到的坑)。
    if sec.get("server_mode") == "selfhost":
        server_host = (sec.get("frp_server_host") or sec.get("ssh_host") or "").strip()
        if not server_host:
            raise SystemExit("自建模式缺少 FRP 服务器地址:先运行 python browserctl.py secrets init\n"
                             "或设置环境变量 BROWSERCTL_FRP_HOST,或在 browserctl_secrets.json 里填 frp_server_host")
    else:
        server_host = (sec.get("frp_server_host") or sec.get("ssh_host") or OFFICIAL_FRP_HOST).strip()
        if not server_host:
            server_host = OFFICIAL_FRP_HOST
    server_port = int(sec.get("frp_server_port") or OFFICIAL_FRP_PORT)
    # 防呆(2026-11-07 实测):服务端端口池曾把 frps 自己的监听端口(17000)当普通端口分配给用户,
    # 于是这里的 remotePort 和 serverPort 相等 → frpc 连上 frps 后必然报 `port unavailable`,
    # 日志里只有一句 start error,插件表现是"一直启动失败/隧道未就绪",极难排查。
    # 与其生成一份注定起不来的配置,不如直接报清楚原因(服务端已修:allocatePort 跳过服务保留段)。
    if remote_port == server_port:
        raise SystemExit(
            "端口配置异常:申请到的远程端口(%d)与 frps 服务端口相同,frpc 无法注册。\n"
            "请到插件「配置」面板重新登录官方账号以重新申请端口;\n"
            "若反复出现,说明服务端端口池把「服务保留段」也发出去了,需要更新服务端。" % remote_port)
    server_token = sec.get("frp_token")
    # TOML 基本字符串只要求转义 反斜杠 和 引号;官方 token 是安全字符集,
    # 自建用户自填 token 若含 " 或 \,不转义会生成非法 toml(frpc 直接解析失败)。
    _toml_token = str(server_token).replace("\\", "\\\\").replace('"', '\\"')
    _admin_port, _admin_user, _admin_password = _frpc_admin_settings(read_state())
    _toml_admin_user = str(_admin_user).replace("\\", "\\\\").replace('"', '\\"')
    _toml_admin_password = str(_admin_password).replace("\\", "\\\\").replace('"', '\\"')
    toml = frpc_toml_path()
    # 升级/端口自愈判据:旧配置里的 localPort 才是「当前 frpc 实际转发到哪」。
    # 必须在覆写配置前读出来,否则闸机换端口后旧 frpc 仍把公网流量送到旧端口
    # (可能落到另一份副本的闸机上);只比 remotePort 的旧逻辑发现不了。
    old_local = 0
    try:
        if toml.exists():
            m = re.search(r"(?m)^\s*localPort\s*=\s*(\d+)\s*$",
                          toml.read_text(encoding="utf-8", errors="replace"))
            if m:
                old_local = int(m.group(1))
    except Exception:
        old_local = 0
    toml.write_text(
        'serverAddr = "%s"\n'
        'serverPort = %d\n'
        'auth.method = "token"\n'
        'auth.token = "%s"\n'
        'user = "browserctl"\n'
        # frpc 本地管理 API:frpc stop -c <toml> 用它向 frps 发 CloseProxy,
        # 优雅停止时 frps 立即释放同名 proxy,不必等 KCP 心跳超时(约 30s)。
        'webServer.addr = "127.0.0.1"\n'
        'webServer.port = %d\n'
        'webServer.user = "%s"\n'
        'webServer.password = "%s"\n'
        # 默认 true:登录失败一次就直接退出,只能等看门狗隔十几秒重拉(日志里
        # "no additional retries will be attempted")。改成 false 让 frpc 自己退避重试,
        # 服务器偶发拒连时隧道能自愈,不会整条消失。
        'loginFailExit = false\n'
        # 走 KCP(UDP)而不是默认的 TCP:本机到服务器这条链路实测丢包 6.7%、RTT 42-55 ms
        # 且偶发 1 s 尖峰,TCP 上 yamux 单条复用连接的吞吐被压到 37-59 KB/s。
        # 同一 2 MB 文件经隧道实测:TCP 203-237 KB/s,KCP 576-601 KB/s(约 2.5 倍)。
        # frps 侧 kcpBindPort 已监听 17000(UDP),无需改服务器。
        'transport.protocol = "kcp"\n'
        'transport.tls.enable = true\n'
        # 默认 tcpMux=true:所有请求(含 SSE 长连接)挤在一条 TCP 上,一个丢包/一次
        # 卡顿会同时掐住整页的请求。实测该复用连接只有 ~56 KB/s,而同机 SSH 单流能到
        # ~205 KB/s。但 frp 要求两端 tcpMux 一致,服务端是默认 true,客户端改成 false
        # 会直接登录失败(EOF);所以改用 poolCount:预先建多条复用连接,把流分散到
        # 不同 TCP 上,效果接近"隔离队头阻塞"而无需动服务器。4→8:冷加载 6+ 并发资源
        # + SSE 长连接 + WS 中继挤 4 条仍有残余排队;KCP 连接很便宜(UDP 无握手),翻倍无副作用。
        'transport.poolCount = 8\n'
        'transport.heartbeatInterval = 10\n'
        'transport.heartbeatTimeout = 30\n'
        'log.to = "console"\n'
        'log.level = "info"\n'
        'log.disablePrintColor = true\n'
        '\n'
        '[[proxies]]\n'
        'name = "browserctl.dsh_web_%d"\n'
        'type = "tcp"\n'
        'localIP = "127.0.0.1"\n'
        'localPort = %d\n'
        'remotePort = %d\n' % (server_host, server_port, _toml_token,
                               int(_admin_port), _toml_admin_user, _toml_admin_password,
                               remote_port, FWD_PORT, remote_port),
        encoding="utf-8",
    )
    harden_file_perms(toml)  # 含认证 token,仅当前用户可读
    state = read_state()
    pid = state.get("frpc_pid")
    if pid and _pid_alive(pid) is True and not _frpc_is_ours(pid):
        # 双副本并存:state 里的 pid 是别人的 frpc(CommandLine 指向别的副本目录)。
        # 竞态自愈曾把正式版 frpc 写进测试副本 state → 本副本隧道假活。按「没在跑」
        # 处理:绝不复用、也绝不动它(stop 除外,stop 本来就只杀自己 state 记的)。
        print("[提示] state 记录的 frpc(pid=%d) 属于其他副本,忽略并重新拉起本副本 frpc"
              % pid, flush=True)
        pid = 0
    # kb/06 #58 托管纪律:看门狗回环租约活着 = frpc 有活着的托管者。沙箱/提权环境
    # tasklist 判不了 frpc(红线 #4:把活 frpc 判成死 → 重复拉起抢同一个 proxy,
    # 后一份永久 "proxy already exists"),此时绝不重复拉起,交给看门狗 5s 巡检接管。
    if wake_seq is None and _watchdog_lease_alive(state) is True and not (pid and _pid_alive(pid) is True):
        print("[提示] 看门狗正在托管 frpc(回环租约验证),本调用不重复拉起", flush=True)
        return
    if pid and _pid_alive(pid) is True:
        # 已在运行:回读日志确认它真的注册成功过(进程活着不代表隧道可用)
        recent = _frpc_log_tail(max(0, _frpc_log_size() - 262144))
        running_port = _last_success_port(recent)
        running_local = int(state.get("frpc_local_port") or old_local or 0)
        local_changed = bool(running_local and running_local != FWD_PORT)
        remote_changed = bool(running_port and int(remote_port) > 0
                              and running_port != int(remote_port))
        if remote_changed or local_changed:
            # 端口对不上比"没起来"更隐蔽:claim-port 换端口 / 闸机自愈换本地端口后,
            # 旧 frpc 仍注册旧端口或仍转发到旧 localPort → 公网 502,甚至落到别的
            # 副本闸机上。唯一正确做法是杀掉旧 frpc,按新配置重新拉起。
            print("[提示] 运行中的 frpc 端口不一致(remote=%s 期望 %s,local=%s 期望 %d),重启 frpc"
                  % (running_port or "?", int(remote_port), running_local or "?", FWD_PORT),
                  flush=True)
            try:
                _kill_pid(pid)
            except Exception as e:  # noqa: BLE001
                print("[警告] 结束旧 frpc(pid=%d)失败: %r" % (pid, e), flush=True)
            for _ in range(40):
                if not _pid_alive(pid):
                    break
                time.sleep(0.15)
            _mark_tunnel(False, "隧道端口已变更(remote %s → %d,local %s → %d),正在重启 frpc"
                         % (running_port or "?", int(remote_port),
                            running_local or "?", FWD_PORT), int(remote_port))
            pid = 0
        elif _tunnel_log_ready(recent):
            _mark_tunnel(True, "", remote_port)
            try:
                update_state(lambda s: {**s, "frpc_local_port": FWD_PORT})
            except Exception:
                pass
            print("frpc 已在运行(pid=%d) → 远端端口 %d" % (pid, remote_port))
            return remote_port
        else:
            # 当前 frpc 还停在 already exists:frps 的上一条 KCP 连接要等心跳超时
            # (~30s)才释放,frpc 自己会在 ~33s 后重试成功。这里等它,不要抛错让
            # 用户再点一次「开始控制」——第二次点击会杀掉正在重试的 frpc,重新计时。
            if "already exists" in _log_since_last_start(recent) and int(remote_port) > 0:
                deadline = time.time() + FRPC_READY_TIMEOUT
                while time.time() < deadline:
                    tail = _frpc_log_tail(max(0, _frpc_log_size() - 262144))
                    if _last_success_port(tail) == int(remote_port):
                        _mark_tunnel(True, "", remote_port)
                        try:
                            update_state(lambda s: {**s, "frpc_local_port": FWD_PORT})
                        except Exception:
                            pass
                        print("frpc 已重试成功(pid=%d) → 远端端口 %d" % (pid, remote_port), flush=True)
                        return remote_port
                    time.sleep(0.5)
            err = ("frpc 进程在运行(pid=%d),但日志里没有 start proxy success,隧道可能没连上;\n"
                   "先执行 python browserctl.py stop 再 start,或查看 %s") % (pid, FRPC_LOG)
            _mark_tunnel(False, err, remote_port)
            raise SystemExit(err)
    # 上一次 frpc 被 taskkill /F 后,frps 侧旧 KCP 连接要等心跳超时(~30s)才释放;
    # 这里给足窗口再 spawn,避免 start 立即撞 "proxy already exists" 的 33 秒重试。
    # 该字段只由 cmd_stop 在真正杀掉 frpc 时写入,普通启动/重启 DSH 不受影响。
    try:
        _stopped_at = float(read_state().get("frpc_stopped_at") or 0)
    except (TypeError, ValueError):
        _stopped_at = 0.0
    if _stopped_at > 0:
        _remain = FRPC_RELEASE_WAIT_SEC - (time.time() - _stopped_at)
        if 0 < _remain <= FRPC_RELEASE_WAIT_SEC:
            print("[提示] 等待 frps 释放旧 frpc 连接 %d 秒…" % int(_remain + 0.999), flush=True)
            time.sleep(_remain)
    if not FRPC.exists():
        raise SystemExit(
            "未找到 frpc 可执行文件: %s\n"
            "(Windows 需要包根 frpc.exe;Linux 需要 frpc-linux-amd64 或 frpc-linux-arm64)" % FRPC)
    _ensure_frpc_executable()
    offset = _frpc_log_size()
    _mark_tunnel(False, "frpc 正在启动,等待端口注册到 frps…", remote_port)
    # spawn 前再查一次，覆盖休眠指令与隧道重建的并发窗口。
    _pre_spawn = read_state()
    if str(_pre_spawn.get("tunnel_mode") or "active") in ("stopping", "sleeping") and wake_seq is None:
        return int(remote_port or 0)
    if wake_seq is not None and int(_pre_spawn.get("lease_seq") or 0) != int(wake_seq):
        return False
    p = spawn_detached([str(FRPC), "-c", str(toml)], FRPC_LOG)
    # 关键:新 frpc 的 pid 必须**立刻**落盘,不能等下面 sleep(1s) 之后再写。
    # 否则这 1 秒里 state 里还是旧(已死)pid,看门狗巡检读到就以为 frpc 死了、又拉一份
    # → 两份 frpc 抢同一个 proxy,后拉的那份永久 "proxy ... already exists" 重试,
    # 而 state 指向失败那份 → 隧道其实在服务,插件却间歇报「隧道未建立」。
    # (2026-11-07 实测时间线:10:07:15.576 frpc 注册成功 / 10:07:16.376 看门狗又拉一份)
    # 用 update_state 而不是 write_state(state):避免把几秒前的旧快照整体写回,覆盖掉
    # 闸机/看门狗/插件刚写进去的字段。
    try:
        update_state(lambda s: {**s, "frpc_pid": p.pid, "remote_port": int(remote_port),
                                "frpc_local_port": FWD_PORT})
    except Exception as e:
        print("[警告] state 写入失败(隧道本身不受影响): %r" % e, flush=True)
    time.sleep(1.0)
    if p.poll() is not None:
        raise SystemExit("frpc 启动失败,详见 %s" % FRPC_LOG)
    ok, log_text = _wait_tunnel_ready(offset)
    if not ok:
        # 自愈:刚拉起的这份 frpc 报 "already exists",且日志里最后的 start proxy success
        # 正是目标端口 → 端口已经被**另一份活着的 frpc** 抢注成功,我们这份是重复进程。
        # 杀掉重复的、把 state 指向真正在服务的那份、判隧道就绪 ——
        # 用户不必再点一次「开始控制」,隧道也不会因为一次竞态就"假死"。
        want = int(remote_port or 0)
        tail_all = _frpc_log_tail(max(0, _frpc_log_size() - 262144))
        if "already exists" in (log_text or "") and want > 0 and _last_success_port(tail_all) == want:
            keep = 0
            try:
                st_now = read_state()
                cand = int(st_now.get("frpc_pid") or 0)
                if cand and cand != p.pid and _pid_alive(cand):
                    keep = cand
            except Exception:
                keep = 0
            if not keep:
                for cand in _live_frpc_pids():
                    # 归属必须核验:读得到 CommandLine 且不是本副本的 frpc → 绝不认领
                    # (2026-11-22 实测:曾把正式版 frpc 认领成测试副本的,双隧道互坑)。
                    if cand != p.pid and _frpc_is_ours(cand):
                        keep = cand
                        break
            if keep:
                # 定位到真正在服务的那一份:杀掉重复的,把 state 的 pid 还给它
                try:
                    _kill_pid(p.pid)
                except Exception:
                    pass
                try:
                    update_state(lambda s: {**s, "frpc_pid": keep, "remote_port": want,
                                            "frpc_local_port": FWD_PORT})
                except Exception:
                    pass
                print("frpc 已在运行(pid=%d) → 远端端口 %d(已清理重复进程 pid=%d)"
                      % (keep, want, p.pid), flush=True)
            else:
                # 定位不到另一份:绝不能动 p。它还活着、state 也指向它,杀掉反而会触发
                # 「看门狗重拉 → 又抢不到 → 再杀」的循环;而目标端口已被注册成功,隧道可用。
                print("frpc 端口 %d 已由另一份进程注册成功(未能定位其 pid),按就绪处理" % want, flush=True)
            _mark_tunnel(True, "", remote_port)
            return remote_port
        err = _tunnel_failure_text(log_text, server_host, server_port, remote_port)
        _mark_tunnel(False, err, remote_port)
        # 不 kill frpc:它会自己退避重试,看门狗也会继续检查,端口恢复后隧道能自愈。
        # 这里只把「未就绪 + 原因」如实抛给调用方(插件据此不出二维码 / 显示原因)。
        raise SystemExit("隧道没有连通:\n" + err)
    _mark_tunnel(True, "", remote_port)
    print("frpc 已启动(pid=%d) → 远端端口 %d 已注册到 frps" % (p.pid, remote_port))
    return remote_port


def _pid_alive(pid):
    """pid 存活三态:True=确认活着 / False=确认死了 / None=无法验证。

    2026-12-07(kb/06 #58,借鉴 Agents Anywhere dsh-bridge-next 的回环令牌锁):
    旧版把「tasklist 跑不了」当「进程死了」——DSH 沙箱会话里 tasklist 被策略拦截
    (rc!=0、stdout 空),_pid_alive 恒 False → start 误判 frpc/watchdog 已死 →
    重复拉起 → 端口冲突(红线 #4 的根因)。现在:
      - tasklist 正常跑完且 PID 在列表 → True;
      - tasklist 正常跑完且 PID 不在 → False(唯一允许据此拉起/接管的取值);
      - tasklist 被拒/超时/异常(rc!=0 或抛错)→ None。
    调用方纪律:**只有 False 才能触发「拉起/接管/清理」动作;None 一律按活着处理**
    (fail-closed,宁可漏拉一轮也不能重复拉),沙箱里判活靠下方回环租约。
    """
    if os.name != "nt":
        # Linux/POSIX: kill(pid, 0) 判存在;命令不存在时阻断的语义与 Windows
        # tasklist 被拒的 None 保持一致。zombie 不算活(容器里常见)。
        try:
            pid = int(pid)
            if pid <= 0:
                return False
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            return True
        except (OSError, ValueError, TypeError):
            return None
        try:
            stat = Path("/proc/%d/stat" % pid).read_text(encoding="utf-8", errors="replace")
            state = stat.rpartition(")")[2].split()[0]
            if state == "Z":
                return False
        except Exception:
            pass
        return True
    try:
        r = _run_hidden(["tasklist", "/FI", "PID eq %d" % pid, "/FO", "CSV", "/NH"],
                        capture_output=True, text=True, errors="replace", timeout=10)
        if r.returncode != 0:
            return None   # 被策略拦截/提权不足/超时:无法验证,绝不当成「已死」
        # 中文 Windows 输出 "信息: 没有运行的任务...";直接看 PID 是否出现在 CSV 行里
        return ('"%d"' % pid) in (r.stdout or "")
    except Exception:
        return None


def _pid_verified_dead(pid):
    """「确认已死」的唯一判定出口(拉起/接管动作只认它)。True/False,绝不抛。"""
    return _pid_alive(pid) is False


# ---- 回环令牌租约（kb/06 #58,借鉴 dsh-bridge-next 的 owner/manager 锁）--------
# 设计:持有者监听 OS 分配的 127.0.0.1:0 端口(port 0 不撞 Windows 保留段),
# 把 {port, pid, token} 写进共享记录;竞争者连上该端口,**答得出 token 才算活着**。
# 为什么不用 pid:沙箱里 tasklist 不可用(红线 #4);为什么不用文件锁:进程被强杀后
# 文件锁由 OS 释放但记录还在,而且回环 TCP 在沙箱里是通的(闸机探活/notify 都走它)。
# 进程死亡 → 监听 socket 随之消失 → 探活必失败 → 记录可被安全接管,永不依赖 pid。
_LOCK_PROBE_TIMEOUT = 0.3


def _probe_lock_alive(port, token, timeout=_LOCK_PROBE_TIMEOUT):
    """回环租约探活:连上 port 并要求对方答出 token。答得出=持有者活着。绝不抛。"""
    if not port or int(port) <= 0 or not token:
        return False
    try:
        with socket.create_connection(("127.0.0.1", int(port)), timeout=timeout) as s:
            s.settimeout(timeout)
            buf = b""
            while b"\n" not in buf and len(buf) < 512:
                chunk = s.recv(256)
                if not chunk:
                    break
                buf += chunk
    except OSError:
        return False
    return buf.split(b"\n", 1)[0].decode("utf-8", "replace") == token


class _LoopbackLease:
    """一个「答 token」的回环监听器;持有者存活期间探活必成功。

    daemon 线程服务,主进程退出(含被杀)时 socket 由 OS 关闭 → 探活自然失败,
    不需要任何清理协议;close() 只用于正常退出时主动收摊。
    """

    def __init__(self):
        self.token = _secrets.token_urlsafe(18)
        self._srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        if os.name == "nt":
            try:
                self._srv.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            except OSError:
                pass
        self._srv.bind(("127.0.0.1", 0))   # port 0:OS 挑空闲端口,永不撞保留段
        self._srv.listen(4)
        self._srv.settimeout(0.25)
        self.port = self._srv.getsockname()[1]
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._serve, name="bc-lease", daemon=True)
        self._thread.start()

    def _serve(self):
        while not self._stop.is_set():
            try:
                conn, _ = self._srv.accept()
            except socket.timeout:
                continue
            except OSError:
                return
            with conn:
                try:
                    conn.sendall((self.token + "\n").encode("utf-8"))
                except OSError:
                    pass

    def fields(self):
        """写进共享记录的租约字段(端口+令牌;pid 仅作展示,不参与判定)。"""
        return {"lock_port": int(self.port), "lock_token": self.token,
                "lock_pid": os.getpid()}

    def close(self):
        self._stop.set()
        try:
            self._srv.close()
        except OSError:
            pass
        self._thread.join(timeout=1)


# ---- 单写者仲裁（owner）-----------------------------------------------------
# 背景（2026-11-24 实测）：工作区副本与镜像副本 frp\dsh-remote-plugin\ 会同时跑，
# 各自拉起 fwd 并写同一份 browserctl_state.json 的 fwd_pid → 后写的覆盖先写的，
# 插件读到「fwd_pid 指向 A，但 3080 实际被 B 监听」，于是间歇报「frpc 未运行」/
# 「隧道异常」；两份闸机还会互相抢端口、抢 frpc 认领（kb/06 条目 1/41）。
#
# 为什么不能只靠 pid：Windows 会复用 pid，重启后同 pid 可能是完全不同的进程。
# 因此 owner 身份用**三个不随进程消失的事实**共同刻画：
#   dir   ：工作目录（哪一份副本）
#   sha   ：browserctl.py 内容哈希前 16 位（哪一版代码）
#   port  ：它实际监听/服务的闸机端口
# 三者任一不同就是不同 owner。存活判定仍用 tasklist（_pid_alive），
# 但 pid 只是「指针」，不是身份。
OWNER_FILE = HERE / "browserctl_owner.json"


def _self_fingerprint():
    """当前进程的 owner 指纹（不含 pid）。"""
    try:
        sha = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:16]
    except Exception:  # noqa: BLE001
        sha = ""
    return {"dir": str(HERE), "sha": sha}


def read_owner():
    """读 owner 记录；损坏/缺失返回 None（调用方按「无 owner」处理）。"""
    try:
        d = json.loads(OWNER_FILE.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else None
    except Exception:  # noqa: BLE001
        return None


def _owner_has_lease(owner):
    """owner 记录是否携带回环租约字段（区分新版租约判定与旧版 pid 口径）。"""
    try:
        return bool(isinstance(owner, dict) and int(owner.get("lock_port") or 0) > 0
                    and owner.get("lock_token"))
    except (TypeError, ValueError):
        return False


def _owner_is_live(owner):
    """owner 进程是否仍然活着。

    判定分两层（kb/06 #58）：
      ① 回环租约优先：owner 记录带 lock_port/lock_token 时，探活答出 token 即活，
        答不出即死——**全程不查进程表**，DSH 沙箱(tasklist 被拒)也能正确判定。
        租约字段由 fwd 进程在 gate_serve 启动时写入/续期。
      ② 无租约字段（旧版 fwd 写的记录）退回 pid 口径：pid 确认死(False)才算死；
        无法验证(None,沙箱)按活处理——fail-closed，宁可多拒一次（有 --force 兜底），
        也不能在沙箱里把「可能活着的 owner」判死然后重复拉起（红线 #4）。

    ⚠️ 这里**刻意不比较目录**：另一份副本（最典型就是镜像目录）活着正是我们要拦的
    冲突场景。早期版本要求「目录相同」才算活，结果把「另一目录的活 owner」判成不活，
    仲裁被直接绕过（单测用例 2 抓到）。目录差异是**冲突的证据**，不是存活的否证。
    """
    if not isinstance(owner, dict):
        return False
    # ① 回环租约（新版记录）
    lp = owner.get("lock_port") or 0
    lt = owner.get("lock_token") or ""
    try:
        lp = int(lp)
    except (TypeError, ValueError):
        lp = 0
    if lp > 0 and lt:
        return _probe_lock_alive(lp, lt)   # 答出 token=活；答不出=租约已失效=死
    # ② 旧版记录：pid + 命令行口径
    try:
        pid = int(owner.get("pid") or 0)
    except Exception:  # noqa: BLE001
        return False
    if pid <= 0:
        return False
    alive = _pid_alive(pid)
    if alive is False:
        return False
    if alive is None:
        # 沙箱/提权环境无法验证：按活处理（fail-closed）。有 --force 显式接管兜底。
        return True
    # pid 复用防护：只有「能读到命令行、且明确不是 python/frpc」时才否证。
    # 为什么这么宽：owner 记录可能是 fwd(python) 也可能是 frpc(frpc.exe)，
    # 而提权进程常读不到命令行（空串）。早期版本要求命令行必须含
    # "browserctl" 才判活，结果把真实 owner 判成死了 → 仲裁被静默绕过
    # （单测用例「另一目录的活 owner」抓到）。宁可多拒一次（有 --force 兜底），
    # 也不能漏判——漏判的后果是双写 state，比误拒严重得多。
    try:
        cmd = _process_commandline(pid)
    except Exception:  # noqa: BLE001
        cmd = ""
    if cmd:
        low = cmd.replace("\\", "/").lower()
        if not ("python" in low or "frpc" in low or "browserctl" in low):
            return False   # 明确是别的程序：pid 已被复用，旧记录作废
    return True


def _process_commandline(pid):
    """尽力取某 pid 的命令行；取不到返回空串（绝不抛）。"""
    if os.name != "nt":
        try:
            return Path("/proc/%d/cmdline" % int(pid)).read_bytes().replace(b"\0", b" ").decode(
                "utf-8", "replace")
        except Exception:  # noqa: BLE001
            return ""
    try:
        ps = ("(Get-CimInstance Win32_Process -Filter 'ProcessId=%d' "
              "-ErrorAction SilentlyContinue).CommandLine" % int(pid))
        out = subprocess.run(["powershell", "-NoProfile", "-Command", ps],
                             capture_output=True, text=True, errors="replace",
                             timeout=10, creationflags=CREATE_NO_WINDOW)
        return (out.stdout or "").strip()
    except Exception:  # noqa: BLE001
        return ""


def write_owner(port, pid=None):
    """登记闸机 owner（cmd_start 持 _ctl_lock 时调用）。

    ⚠️ pid 必须是**长期存活的那个 fwd 进程**，不能是 cmd_start 自己：
    start 是短命的 CLI，写完就退，记录立刻变「已死」，仲裁等于没做（单测抓到）。

    kb/06 #58：合并写——已有记录里的回环租约字段(lock_port/lock_token/lock_pid)
    必须保留，它们是 fwd 进程的存活证据；整条覆盖会把活 owner 写成「无租约记录」，
    沙箱里下次仲裁就退化回 pid 口径（无法验证 → 误判）。身份字段以本次为准。
    """
    fp = _self_fingerprint()
    try:
        prev = read_owner()
        if not isinstance(prev, dict):
            prev = {}
    except Exception:  # noqa: BLE001
        prev = {}
    rec = {
        "pid": int(pid or os.getpid()),
        "dir": fp["dir"],
        "sha": fp["sha"],
        "port": int(port or 0),
        "since": int(time.time()),
        "host": socket.gethostname(),
    }
    # 只保留租约字段,且仅当旧记录与本副本同目录(别副本的租约字段绝不能带过来)
    if prev and os.path.normcase(str(prev.get("dir") or "")) == os.path.normcase(fp["dir"]):
        for k in ("lock_port", "lock_token", "lock_pid"):
            if prev.get(k):
                rec[k] = prev[k]
    try:
        _atomic_json_write(OWNER_FILE, rec)
    except Exception as e:  # noqa: BLE001
        print("[警告] owner 记录写入失败(不影响运行): %s" % _redact_exc(e), flush=True)
    return rec


_fwd_lease = None


def _owner_lease_publish():
    """fwd(gate_serve)启动时把自己的回环租约合并进 owner 记录（kb/06 #58）。

    目的：沙箱里 tasklist 不可用时，仲裁方(cmd_start/stop、另一份副本)依然能通过
    「连 127.0.0.1:lock_port 答 token」判断本 fwd 活着/死了，不再误判。
    规则：
      - owner 记录不存在 → 以本进程身份建一条（fwd 本来就是「谁在服务」的事实主体）；
      - 记录属于别的目录（另一副本）→ 绝不覆盖，只打日志（冲突仲裁另有 owner_conflict 管）；
      - 记录属于本目录 → 合并租约字段（cmd_start 写的身份字段保留）。
    返回是否已发布（幂等，可反复调用；租约对象进程内复用）。
    """
    global _fwd_lease
    try:
        if _fwd_lease is None:
            _fwd_lease = _LoopbackLease()
        cur = read_owner()
        fp = _self_fingerprint()
        if isinstance(cur, dict) and cur.get("lock_port") == _fwd_lease.port \
                and cur.get("lock_token") == _fwd_lease.token:
            return True   # 已是本进程的租约,幂等
        if isinstance(cur, dict) and os.path.normcase(str(cur.get("dir") or "")) \
                not in ("", os.path.normcase(fp["dir"])):
            print("[提示] owner 记录属于另一副本(%s),本 fwd 不覆盖其租约" % (cur.get("dir") or "?"),
                  flush=True)
            return False
        rec = dict(cur) if isinstance(cur, dict) else {}
        # 首次启动或记录损坏时 read_owner() 返回 None。使用本进程的实际端口，
        # 不能在此读 cur.get()，也不能留下端口 0 让后续自检误判。
        rec.update({
            "pid": int(rec.get("pid") or os.getpid()),
            "dir": fp["dir"],
            "sha": fp["sha"],
            "port": int(rec.get("port") or FWD_PORT),
            "since": int(rec.get("since") or time.time()),
            "host": socket.gethostname(),
        })
        rec.update(_fwd_lease.fields())
        return _atomic_json_write(OWNER_FILE, rec)
    except Exception as e:  # noqa: BLE001
        print("[警告] owner 租约发布失败(不影响运行): %s" % _redact_exc(e), flush=True)
        return False


def _owner_lease_release():
    """fwd 正常退出时清掉自己发布的租约字段（进程死了 socket 也会关,这里是锦上添花）。"""
    global _fwd_lease
    lease, _fwd_lease = _fwd_lease, None
    if lease is not None:
        lease.close()
    try:
        cur = read_owner()
        if isinstance(cur, dict) and cur.get("lock_pid") == os.getpid():
            for k in ("lock_port", "lock_token", "lock_pid"):
                cur.pop(k, None)
            _atomic_json_write(OWNER_FILE, cur)
    except Exception:
        pass


_owner_lease_tick_last = [0.0]


def _owner_lease_tick():
    """housekeeping 里低频续期:防 owner 记录被其他写者覆盖掉租约字段。60s 一次。"""
    try:
        now = time.time()
        if now - _owner_lease_tick_last[0] < 60:
            return
        _owner_lease_tick_last[0] = now
        cur = read_owner()
        if isinstance(cur, dict) and cur.get("lock_port") and cur.get("lock_token"):
            return   # 租约字段还在,无需重写
        _owner_lease_publish()
    except Exception:
        pass


# ---- 看门狗回环租约（kb/06 #58）---------------------------------------------
# frpc.exe 是第三方二进制,没法内嵌租约;但 frpc 的「托管者」是看门狗/watchdog 与
# 拉起它的 CLI——托管者是我们的 Python 进程,可以持租约。看门狗启动时把自己的
# 租约写进 state(watchdog_lock_port/token);此后:
#   - ensure_watchdog:租约探活成功 → 看门狗一定在跑 → 不再拉副本(沙箱 tasklist
#     不可用也能判,红线 #4 的「重复拉看门狗」被根治);
#   - ensure_tunnel:租约探活成功 → frpc 由活着的看门狗托管,CLI 不再因「tasklist
#     查不到 frpc」而重复拉 frpc(看门狗 5s 巡检自己会补)。
_watchdog_lease = None


def _watchdog_lease_alive(st=None):
    """state 里记录的看门狗租约是否活着。None=记录无租约字段(旧版/未发布)。"""
    try:
        if st is None:
            st = read_state()
        lp = int(st.get("watchdog_lock_port") or 0)
        lt = str(st.get("watchdog_lock_token") or "")
    except Exception:  # noqa: BLE001
        return None
    if lp <= 0 or not lt:
        return None
    return _probe_lock_alive(lp, lt)


def _watchdog_lease_publish():
    """cmd_watch 启动时把租约写进 state(字段级合并,不动其他键)。"""
    global _watchdog_lease
    if _watchdog_lease is None:
        _watchdog_lease = _LoopbackLease()
    try:
        fields = _watchdog_lease.fields()
        update_state(lambda s: {**s, "watchdog_lock_port": fields["lock_port"],
                                "watchdog_lock_token": fields["lock_token"],
                                "watchdog_lock_pid": fields["lock_pid"]})
        return True
    except Exception as e:  # noqa: BLE001
        print("[警告] 看门狗租约发布失败(不影响运行): %s" % _redact_exc(e), flush=True)
        return False


def clear_owner(only_pid=None):
    """清除 owner 记录。only_pid 给定时只在记录属于该 pid 时才清（防误删接手者的）。"""
    cur = read_owner()
    if not isinstance(cur, dict):
        return False
    if only_pid is not None and int(cur.get("pid") or 0) != int(only_pid):
        return False
    try:
        OWNER_FILE.unlink()
        return True
    except Exception:  # noqa: BLE001
        return False


def owner_conflict(force=False):
    """判定本副本能否接管。返回 (ok, 说明文本)。

    ok=False 时 cmd_start / cmd_stop 应直接拒绝并打印说明——**默认不抢**：
    抢端口会让正在服务的那一份变成僵尸，用户看到的是「莫名其妙 502」。
    --force 留给用户明确要"我就是要把另一份顶掉"的场合。
    """
    cur = read_owner()
    if not isinstance(cur, dict):
        return True, ""
    if _owner_is_live(cur):
        pid = cur.get("pid")
        # 「就是自己」按**目录**判，不能按 pid 判：owner 记的是长期存活的 fwd 进程 pid，
        # 而 cmd_start/cmd_stop 是短命 CLI，两者的 getpid() 永远不同。
        # 早期版本要求「pid == os.getpid() 且目录相同」→ 该分支实际永不成立，
        # 结果是「本副本的闸机还活着」时 start/stop 一律被拒（2026-11-25 实测：
        # 面板点「开始控制」只打印冲突提示，端口不一致永远修不好，配对/网页绑定跟着失败）。
        # 目录相同 = 本副本自己在服务：start 幂等复用/重建自己的隧道、stop 停自己的进程，
        # 都是安全且必须的；只有「另一目录的活 owner」才需要默认拒绝（--force 才顶）。
        # 身份看目录（哪份副本），pid 只是指针（Windows 会复用 pid）。
        # 比较用 normcase：Windows 路径大小写不敏感（盘符/目录大小写可能随启动方式变化），
        # 只是大小写不同不该判成两份副本。
        if (os.path.normcase(str(cur.get("dir") or ""))
                == os.path.normcase(str(_self_fingerprint()["dir"]))):
            return True, ""   # 就是自己（同副本的长期 fwd），放行
        tip = ("已有另一份闸机在运行：\n"
               "  pid  = %s\n  目录 = %s\n  端口 = %s\n"
               "本副本目录：%s\n"
               "同一台机器只允许一份闸机写 state（否则互相覆盖 fwd_pid、抢端口）。\n"
               % (pid, cur.get("dir") or "?", cur.get("port") or "?",
                  _self_fingerprint()["dir"]))
        if force:
            return True, tip + "已按 --force 继续（将顶掉那一份）。"
        return False, tip + ("请在那份目录执行 stop，或用 --force 强制接管"
                             "（会先尝试停掉它）。")
    # 记录在但进程已死：陈旧记录，直接接管
    return True, ""


def reap_stale_owner():
    """进程已死的 owner 记录直接清掉（避免永久阻塞）。返回是否清掉了。"""
    cur = read_owner()
    if isinstance(cur, dict) and not _owner_is_live(cur):
        return clear_owner(only_pid=cur.get("pid"))
    return False


def _linux_exe_basename(pid):
    """Linux: /proc/<pid>/exe 的文件名;读不到退 /proc/<pid>/comm。"""
    try:
        exe = os.readlink("/proc/%d/exe" % int(pid))
        return os.path.basename(exe.replace(" (deleted)", ""))
    except OSError:
        try:
            return Path("/proc/%d/comm" % int(pid)).read_text(
                encoding="utf-8", errors="replace").strip()
        except OSError:
            return ""


def _live_frpc_pids():
    """列出所有存活的 frpc.exe 进程 pid。

    只在「竞态里起了重复 frpc」的自愈路径用:需要找出真正在服务的那一份。
    只按进程名筛(不看命令行)—— 提权进程的 CommandLine 常读不到,但 Name 能看到。
    取不到就返回空列表,调用方必须有兜底(绝不因为这里失败而阻断隧道)。
    ⚠️ 调用方认领前必须再用 _frpc_is_ours() 验归属(2026-11-22 实测:不验会把
    另一副本的 frpc 认领成自己的,本副本隧道假活、还可能误杀别人的隧道)。
    """
    if os.name != "nt":
        out = []
        try:
            for name in os.listdir("/proc"):
                if not name.isdigit():
                    continue
                base = _linux_exe_basename(int(name))
                if base == "frpc" or base.startswith("frpc-") or base == "frpc.exe":
                    out.append(int(name))
        except OSError:
            return []
        return out
    try:
        ps = ("Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'frpc.exe' } "
              "| ForEach-Object { $_.ProcessId }")
        out = _run_hidden(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
                          capture_output=True, text=True, errors="replace", timeout=20).stdout
        return [int(x) for x in (out or "").split() if x.strip().isdigit()]
    except Exception:
        return []


def _frpc_cmdline_of(pid):
    """读指定 pid 的 CommandLine;读不到(提权/已退出)返回 None。"""
    if not pid:
        return None
    if os.name != "nt":
        return _process_commandline(pid) or None
    try:
        ps = ("Get-CimInstance Win32_Process -Filter \"ProcessId=%d\" "
              "| ForEach-Object { $_.CommandLine }" % int(pid))
        out = _run_hidden(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
                          capture_output=True, text=True, errors="replace", timeout=20).stdout
        return (out or "").strip() or None
    except Exception:
        return None


def _frpc_is_ours(pid):
    """frpc 进程是否属于本副本。CommandLine 读得到但不带本副本目录 → 明确是别人的
    (双副本并存绝不能把正式版 frpc 认领成自己的:2026-11-22 实测,测试副本
    ensure_tunnel 竞态自愈把正式版 frpc 写进自己的 state → 16959 假活);
    读不到(提权进程)按旧口径视为未知 → 当本副本处理(与 _live_frpc_pids 注释一致)。"""
    cl = _frpc_cmdline_of(pid)
    if cl is None:
        return True
    return str(HERE).lower() in cl.lower()


def _linux_local_gate_pids():
    """POSIX cmd_stop 兜底清理:命令行带本副本目录的 browserctl/frpc 进程(不含自己)。

    与 Windows 的 Get-CimInstance 兜底同口径:exe 只认 python*/frpc*,
    命令行必须同时含本副本目录,绝不误伤另一份插件副本。"""
    out = []
    try:
        for name in os.listdir("/proc"):
            if not name.isdigit():
                continue
            pid = int(name)
            if pid == os.getpid():
                continue
            try:
                raw = Path("/proc/%d/cmdline" % pid).read_bytes()
            except OSError:
                continue
            argv = [x.decode("utf-8", "replace") for x in raw.split(b"\0") if x]
            if not argv:
                continue
            exe = os.path.basename(argv[0])
            if not (exe.startswith("python") or exe.startswith("frpc")):
                continue
            joined = " ".join(argv)
            if str(HERE) in joined and ("browserctl" in joined or "frpc" in joined):
                out.append(pid)
    except OSError:
        pass
    return out


def _fwd_move_port(reason):
    """本副本闸机换下一个空闲端口,并把 state.fwd_port 字段级写回。

    双副本并存时 3080 可能被正式版闸机(硬编码 3080)占着:本副本必须挪走,
    绝不跟它抢、更不能把它的闸机当成自己的。插件 gatePort()/win_push.py 都读
    state.fwd_port,这里落盘后整条链路自动跟随。"""
    global FWD_PORT
    new_port = _pick_free_port(FWD_PORT)
    print("[提示] %s,本副本闸机改用端口 %d" % (reason, new_port), flush=True)
    FWD_PORT = new_port
    os.environ["BC_FWD_PORT"] = str(new_port)
    # 字段级写:只落 fwd_port(kb/06 第 24 条),不回写旧快照
    try:
        update_state(lambda s: {**s, "fwd_port": new_port})
    except Exception as e:
        print("[警告] fwd_port 写回失败: %r" % e, flush=True)
    return new_port


def _listening_pid(port):
    """谁在监听指定本地端口(Windows: netstat -ano)。取不到返回 0。

    与 `_port_open` 同级但回答的是另一个问题:「这个端口通」不代表「state 里记的
    进程还活着」——后者才是看门狗决定要不要再拉一份 fwd 的判据。"""
    if os.name != "nt":
        try:
            inodes = {i for p, i, _r in _linux_listen_table()
                      if int(p) == int(port)}
            pids = _linux_pids_for_inodes(inodes)
            return min(pids) if pids else 0
        except Exception:
            return 0
    try:
        out = _run_hidden(["netstat", "-ano", "-p", "tcp"],
                          capture_output=True, text=True, errors="replace", timeout=10).stdout
    except Exception:
        return 0
    want = ":%d" % int(port)
    for line in (out or "").splitlines():
        parts = line.split()
        if len(parts) < 5 or parts[3].upper() != "LISTENING":
            continue
        if parts[1].endswith(want) and (parts[2] == "0.0.0.0:0" or parts[2].startswith("127.")):
            try:
                return int(parts[4])
            except ValueError:
                return 0
    return 0


def _adopt_listener_pid(port):
    """把「端口上真实在监听本副本闸机」的 pid 写回 state.fwd_pid。

    为什么必须修(2026-12-02 实测):stop/重建之后端口上跑着的是**新** fwd,而 state
    的 fwd_pid 还指着已被杀掉的旧进程(本次现场:fwd_pid=14220 已死,实际监听者
    是另一个 pid)。看门狗每 5s 巡一轮都判「fwd 死了」→ 再拉一份抢同一端口,两个
    闸机同写一份 state,会话/踢人/端口身份全乱,面板间歇报「隧道未建立」。
    只在该端口已经 `_gate_is_ours` 为真时调用,不会误认领别人的闸机。"""
    lp = _listening_pid(port)
    if not (lp and _pid_alive(lp)):
        return 0
    try:
        update_state(lambda s: {**s, "fwd_pid": lp})
        print("本地闸机 pid 记录已修正: %d" % lp, flush=True)
    except Exception as e:
        print("[警告] fwd_pid 修正失败: %r" % (e,), flush=True)
    return lp


def ensure_forwarder():
    global FWD_PORT
    # 已有转发器(pid 确认存活)则复用;避免仅凭端口误判(旧进程被杀后端口短暂未释放)。
    # kb/06 #58:pid 无法验证(None,沙箱)时不在此复用,交给下面的端口+身份判定
    # (_gate_is_ours 走回环 HTTP,沙箱可用),绝不会因判不了 pid 就重复拉起。
    state = read_state()
    pid = state.get("fwd_pid")
    if pid and _pid_alive(pid) is True and _port_open(FWD_PORT):
        print("本地转发器已在运行(pid=%d)" % pid)
        return
    # kb/06 #58:owner 记录里的 fwd 回环租约活着 = 闸机一定在服务,直接复用
    # (连端口都不用再验——租约持有者就是 fwd 自己;端口校验留给下面无租约的路径)。
    if _owner_is_live(read_owner()) and _owner_has_lease(read_owner()):
        print("本地转发器已在运行(owner 回环租约验证,pid=%s)" % (read_owner() or {}).get("pid", "?"))
        return
    # pid 活着但端口没通 = 那个 pid 已被系统复用成别的进程(指针不是身份,见 owner 仲裁):
    # 继续往下走,靠 _gate_is_ours 验明监听者后接管或重拉,绝不能凭 pid 直接返回。
    # (2026-11-08 双副本并存)pid 没了但端口开着:先验明监听者身份——只有「本副本
    # 的闸机」(管理令牌同一目录)才直接接管(pid 记账丢了但闸机还活着);别人的
    # 监听者走下面的换端口。以前这里只看端口,曾把镜像副本的闸机当成自己的
    # 转发器:pid 50568 早死了、3080 上跑的是别人,配对/踢人全打到别人闸机。
    if _port_open(FWD_PORT) and _gate_is_ours(FWD_PORT):
        print("本地闸机已在运行(端口 %d,pid 记录丢失,复用)" % FWD_PORT, flush=True)
        _adopt_listener_pid(FWD_PORT)
        return
    # 端口被占但 fwd_pid 已死:旧进程刚被杀,等端口释放(最多 ~3s)再接管
    for _ in range(10):
        if not _port_open(FWD_PORT):
            break
        time.sleep(0.3)
    if _port_open(FWD_PORT):
        # 等满 3s 还开着 = 不是我们刚杀的旧进程(另一份插件的闸机/随机程序在听)。
        # 换下一个空闲端口继续,而不是报「稍后重试」——别人不腾端口,重试永远失败。
        _fwd_move_port("端口 %d 被其它程序/另一份插件的闸机占用" % FWD_PORT)
    p = spawn_detached([sys.executable, str(Path(__file__).resolve()), "fwd"], FWD_LOG)
    # 探活:冷启动(首次 import / 杀软扫描 / 端口释放 / 全局 ACL 收紧)可能偏慢,不能只给
    # 一次 10s 窗口。2026-12-02 实测:DSH 刚启动时本副本 fwd 冷启动耗时 31s,旧窗口
    # (16×0.6s≈9.6s)提前判死 → cmd_start 在 ensure_forwarder 直接 SystemExit →
    # ensure_tunnel / ensure_watchdog 全都没跑 → frpc 与看门狗双双缺席,只剩一个
    # 后来才绑上端口的 fwd 和昨天残留的 state.tunnel_ok=true(「假就绪」死锁)。
    # 现在改为按截止时间判(默认 45s,可用 BC_FWD_PROBE_SEC 覆盖),并区分三种情况:
    #   端口通且是本副本 → 成功;
    #   端口通但不是本副本 → 绑定竞态输了,换端口重拉(最多 3 次);
    #   子进程已退出且端口没起来 → 立刻失败(等下去也没人绑),带上 fwd 日志尾部原因。
    # (2026-11-08)「端口通了」不再直接算成功:必须带本副本令牌验明监听者。
    probe_sec = 45.0
    try:
        probe_sec = max(5.0, float(os.environ.get("BC_FWD_PROBE_SEC") or 45))
    except (TypeError, ValueError):
        probe_sec = 45.0
    deadline = time.time() + probe_sec
    ok = False
    moves = 0
    last_reason = ""
    while time.time() < deadline:
        time.sleep(0.6)
        if not _port_open(FWD_PORT):
            # 子进程已经退出且端口始终没起来:再等也不会自愈,立刻给出原因
            if p.poll() is not None:
                last_reason = "fwd 进程已退出(退出码 %s),端口 %d 未监听" % (p.returncode, FWD_PORT)
                break
            continue
        if _gate_is_ours(FWD_PORT):
            ok = True
            break
        # 端口通了但监听者不是本副本:绑定竞态输了,换下一个空闲端口再拉一份
        moves += 1
        if moves > 3:
            last_reason = "连续 4 个候选端口都被其它进程抢先绑定"
            break
        _fwd_move_port("端口 %d 被其它进程抢先绑定(绑定竞态)" % FWD_PORT)
        p = spawn_detached([sys.executable, str(Path(__file__).resolve()), "fwd"], FWD_LOG)
    if not ok:
        # 把 fwd 日志尾部一并给出:常见是端口被抢、ACL 拒写、Python 解释器起不来
        tail = ""
        try:
            tail = (FWD_LOG).read_text(encoding="utf-8", errors="replace")[-1200:].strip()
        except OSError:
            tail = ""
        raise SystemExit("转发器启动失败(error=%s, 等待 %.0fs),详见 %s%s"
                         % (last_reason or "端口 %d 在时限内未就绪" % FWD_PORT, probe_sec, FWD_LOG,
                            ("\n— fwd 日志尾部 —\n" + tail) if tail else ""))
    print("本地转发器已启动(pid=%d)" % p.pid)
    # 字段级写:只落 fwd_pid(kb/06 第 24 条),不回写旧快照
    update_state(lambda s: {**s, "fwd_pid": p.pid})
# ---------------- 服务器端 ----------------

def _ssh(auto_trust=False):
    """SSH 连接:默认拒绝未知主机密钥(防 MITM),首次用 ssh-trust 固定指纹;
    优先密钥认证(secrets.ssh_key),否则密码(secrets.ssh_password / 环境变量)。"""
    import paramiko
    sec = load_secrets()
    if not sec["ssh_host"] or not sec["ssh_user"]:
        raise SystemExit("缺少 SSH 配置;先运行 python browserctl.py secrets init")
    s = paramiko.SSHClient()
    # 工作区 .ssh_known_hosts 是本工具唯一信任源。paramiko 5.0 实测 HostKeys 合并
    # 是「先加载者胜」(与 load() 文档宣称的 new replacing old 相反):若同时叠加
    # ~/.ssh/known_hosts,系统里的旧键会永久遮蔽重新 ssh-trust 写入的新键,
    # 服务器重装后就再也连不上(2026-11-13 重装实测)。因此二者只取其一。
    if KNOWN_HOSTS.exists():
        s.load_system_host_keys(str(KNOWN_HOSTS))
    else:
        s.load_system_host_keys()
    if auto_trust:
        s.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    else:
        s.set_missing_host_key_policy(paramiko.RejectPolicy())
    kwargs = dict(timeout=15, allow_agent=True, look_for_keys=True)
    if sec["ssh_key"]:
        kwargs["key_filename"] = os.path.expanduser(sec["ssh_key"])
        kwargs["look_for_keys"] = False
        kwargs["allow_agent"] = False
    elif sec["ssh_password"]:
        kwargs["password"] = sec["ssh_password"]
    else:
        kwargs["look_for_keys"] = True
    try:
        s.connect(sec["ssh_host"], 22, sec["ssh_user"], **kwargs)
    except paramiko.BadHostKeyException as e:
        raise SystemExit("SSH 主机密钥不匹配(疑似 MITM 或服务器重装):%s\n"
                         "确认服务器身份后删除 %s 并重新执行 ssh-trust" % (e, KNOWN_HOSTS))
    except paramiko.SSHException as e:
        if "not found in known_hosts" in str(e):
            raise SystemExit("服务器主机密钥未固定(防 MITM)。先运行:\n"
                             "  python browserctl.py ssh-trust")
        raise
    if auto_trust:
        try:
            key = s.get_transport().get_remote_server_key()
            KNOWN_HOSTS.write_text("%s %s %s\n" % (sec["ssh_host"], key.get_name(), key.get_base64()),
                                   encoding="utf-8")
            harden_file_perms(KNOWN_HOSTS)
        except Exception:
            pass
    return s


def cmd_ssh_trust():
    """首次信任服务器主机密钥:连接并打印指纹供人工核对,然后写入 .ssh_known_hosts。"""
    import paramiko
    sec = load_secrets()
    t = paramiko.Transport((sec["ssh_host"], 22))
    t.start_client(timeout=15)
    key = t.get_remote_server_key()
    fp = hashlib.sha256(key.asbytes()).hexdigest()
    print("服务器: %s" % sec["ssh_host"])
    print("密钥类型: %s" % key.get_name())
    print("SHA256 指纹: %s" % fp)
    print("→ 请与服务器 `ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub` 输出核对后再继续。")
    if input("指纹一致请输入 yes 继续: ").strip().lower() != "yes":
        raise SystemExit("已取消")
    KNOWN_HOSTS.write_text("%s %s %s\n" % (sec["ssh_host"], key.get_name(), key.get_base64()),
                           encoding="utf-8")
    harden_file_perms(KNOWN_HOSTS)
    print("已固定到 %s" % KNOWN_HOSTS)
    t.close()


def cmd_secrets_init():
    """交互式生成 browserctl_secrets.json(0600, 已 gitignore)。"""
    cur = load_secrets()
    print("配置 SSH 与 FRP 凭据(回车保留当前值;输入 - 清空)。")
    def ask(label, key, secret=False):
        val = input("%s: " % label)
        if not val:
            return cur.get(key, "")
        return "" if val == "-" else val
    ssh_host = ask("SSH 主机 [%s]" % cur["ssh_host"], "ssh_host")
    ssh_user = ask("SSH 用户 [%s]" % cur["ssh_user"], "ssh_user")
    ssh_key = ask("SSH 私钥路径(推荐,留空则用密码)[%s]" % (cur["ssh_key"] or "无"), "ssh_key")
    ssh_password = "" if ssh_key else ask("SSH 密码(建议改用密钥)", "ssh_password", True)
    frp_token = ask("FRP 认证 Token", "frp_token", True)
    data = {
        "ssh_host": ssh_host or "",
        "ssh_user": ssh_user or "root",
        "ssh_password": ssh_password,
        "ssh_key": ssh_key,
        "frp_token": frp_token,
        "frp_server_port": cur.get("frp_server_port", 17000),
    }
    SECRETS_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    harden_file_perms(SECRETS_FILE)
    print("已写入 %s(权限已收紧为仅当前用户)" % SECRETS_FILE)


def _run(s, cmd):
    _, o, e = s.exec_command(cmd)
    out, err = o.read().decode("utf-8", "replace"), e.read().decode("utf-8", "replace")
    code = o.channel.recv_exit_status()
    return code, out, err


# 必须落在容器可见的挂载点里(宿主机挂载目录 => 容器路径)。
# 之前放 /opt/frp,容器内根本看不到 -> Lua 的注册表校验被静默跳过。
DEVICE_REGISTRY_PATH = os.environ.get("BC_DEVICE_REGISTRY_PATH") or "/www/dsh/device_registry.json"
DEVICE_REGISTRY_DIR = os.environ.get("BC_DEVICE_REGISTRY_DIR") or "/www/dsh"
LEGACY_REGISTRY_PATH = "/opt/frp/device_registry.json"


def _server_read_registry():
    """SSH 读取服务端设备注册表。
    官方模式/SSH 不可用时返回空字典,不抛异常(防止配对请求静默死亡→502)。"""
    try:
        s = _ssh()
    except BaseException:
        return {}
    try:
        code, out, _ = _run(s, "cat %s 2>/dev/null || echo '{}'" % DEVICE_REGISTRY_PATH)
        return json.loads(out) if code == 0 else {}
    except BaseException as e:
        print("[gate] 服务端注册表读取失败: %s" % e, flush=True)
        return {}
    finally:
        try:
            s.close()
        except BaseException:
            pass


def _server_write_registry(registry):
    """SSH 写入服务端设备注册表。返回 True=确实写成功,False=静默失败。

    目录先 mkdir -p;权限 644(容器内 worker 需要能读,文件不在站点根目录下)。
    """
    try:
        s = _ssh()
    except BaseException:
        return False
    okay = False
    try:
        data = json.dumps(registry, ensure_ascii=False, indent=2)
        _run(s, "mkdir -p %s" % DEVICE_REGISTRY_DIR)
        sftp = s.open_sftp()
        with sftp.open(DEVICE_REGISTRY_PATH, "w") as f:
            f.write(data)
        _run(s, "chmod 644 %s" % DEVICE_REGISTRY_PATH)
        okay = True
    except BaseException as e:
        print("[gate] 服务端注册表写入失败: %s" % e, flush=True)
    finally:
        try:
            s.close()
        except BaseException:
            pass
    return okay


def _server_migrate_registry():
    """把旧路径(/opt/frp,容器不可见)的注册表搬到挂载点;幂等。"""
    s = _ssh()
    try:
        _run(s, "mkdir -p %s" % DEVICE_REGISTRY_DIR)
        code, _, _ = _run(s, "test -s %s" % DEVICE_REGISTRY_PATH)
        if code == 0:
            return False
        code, _, _ = _run(s, "test -s %s" % LEGACY_REGISTRY_PATH)
        if code != 0:
            _run(s, "printf '{}' > %s" % DEVICE_REGISTRY_PATH)
            _run(s, "chmod 644 %s" % DEVICE_REGISTRY_PATH)
            return False
        _run(s, "cp %s %s" % (LEGACY_REGISTRY_PATH, DEVICE_REGISTRY_PATH))
        _run(s, "chmod 644 %s" % DEVICE_REGISTRY_PATH)
        return True
    finally:
        s.close()


def _srv_registry_enabled():
    """服务端设备注册表只在自建模式有意义(它靠 SSH 直接改服务器上的 registry.json)。

    官方托管模式下用户没有服务器 SSH 凭据,这一步必然失败,而且 _ssh() 在主机密钥
    未固定时会抛 SystemExit(BaseException),曾经穿透 except Exception 把处理线程
    静默杀死 → 公网 502 socket hang up,手机端表现为"配对已失效或未授权"。
    直接跳过既避免这个坑,也省掉每次配对白等 0.5–15 秒的 SSH 超时。"""
    try:
        return load_secrets().get("server_mode") == "selfhost"
    except BaseException:
        return False


def _server_register_device(dev, name, ip, ua):
    """向服务端注册表添加/更新设备。失败静默,不抛异常。
    只有真正写成功才打印成功行——以前无论成败都打"服务端注册设备",
    日志会显示配对成功,而实际上服务器注册表里什么都没有。"""
    if not _srv_registry_enabled():
        return False
    try:
        reg = _server_read_registry()
        reg[dev] = {"name": name, "ip": str(ip)[:39],
                     "ua": (ua or "")[:60], "paired_at": time.time(),
                     "revoked": False}
        if _server_write_registry(reg):
            print("[gate] 服务端注册设备 %s (%s)" % (dev, name), flush=True)
            return True
        return False
    except BaseException as e:
        print("[gate] 服务端注册失败(可能 SSH 未连通): %s" % e, flush=True)
        return False


def _server_unregister_device(dev):
    """从服务端注册表删除设备。失败静默,不抛异常。"""
    if not _srv_registry_enabled():
        return
    try:
        reg = _server_read_registry()
        if dev in reg:
            del reg[dev]
            _server_write_registry(reg)
            print("[gate] 服务端删除设备 %s" % dev, flush=True)
    except BaseException as e:
        print("[gate] 服务端删除失败: %s" % e, flush=True)


def nginx_install(remote_port=REMOTE_PORT):
    s = _ssh()
    try:
        code, conf, _ = _run(s, "cat %s" % SERVER_CONF)
        if code != 0:
            raise SystemExit("读取服务器 Nginx 配置失败")
        marker_begin = "# === [DSH 浏览器控制]"
        marker_end = "# === [/DSH 浏览器控制] ==="
        # 链接密钥嵌进 nginx 块用于验签(服务端必须持有对称密钥;这是 C-05 的暴露面之一,
        # 轮换 link_secret 后要重跑本命令)
        state = read_state()
        secret = state.get("link_secret")
        if not secret:
            secret = os.urandom(16).hex()
            # 字段级写:只落 link_secret,避免整份快照回写覆盖其它字段(kb/06 第 24 条)
            update_state(lambda s: {**s, "link_secret": secret})
        block = build_nginx_block(remote_port, secret)
        # 优先"就地替换":定位旧块的起止标记,在它原来的位置放回新块。
        # 不要依赖通用 /p/ 正则的字面量(服务器上端口范围已被扩写成
        # 17[6-9]xxx|18[0-9]xxx,写死锚点会静默失配)。
        insert_at = None
        pos = conf.find(marker_begin)
        if pos >= 0:
            line_start = conf.rfind("\n", 0, pos) + 1
            epos = conf.find(marker_end, pos)
            if epos < 0:
                raise SystemExit("DSH 块标记不配对(缺结束标记),请人工检查服务器配置")
            eol = conf.find("\n", epos)
            eol = len(conf) if eol < 0 else eol + 1
            insert_at = line_start
            conf = conf[:line_start] + conf[eol:]      # 先删旧块(插入点之前的偏移不变)
        if insert_at is None:
            # 首次安装:插到通用 /p/ 正则之前(排除 ^/p/17901( 这类写死端口的 location)
            m = re.search(r"(?m)^([ \t]*)location ~ \^/p/\((?![0-9]{5}\))[^)]*\)\(/\.\*\)\?[ \t]*\{",
                          conf)
            if not m:
                raise SystemExit("未找到通用 /p/ 正则锚点,服务器配置可能已变化")
            insert_at = m.start()
        conf = conf[:insert_at] + block + conf[insert_at:]
        # 注册表搬到容器可见路径,新 Lua 才能读到吊销名单(失败不阻断部署)
        try:
            if _server_migrate_registry():
                print("已迁移设备注册表到容器可见路径")
        except Exception as e:
            print("设备注册表迁移失败(不影响门禁,签名校验仍生效): %s" % e)
        _run(s, "cp %s %s.bak.browserctl" % (SERVER_CONF, SERVER_CONF))
        sftp = s.open_sftp()
        with sftp.open(SERVER_CONF, "w") as f:
            f.write(conf)
        code, out, err = _run(s, "docker exec %s nginx -t" % OPENRESTY)
        if code != 0:
            _run(s, "cp %s.bak.browserctl %s" % (SERVER_CONF, SERVER_CONF))
            raise SystemExit("nginx -t 失败,已回滚:\n%s%s" % (out, err))
        _run(s, "docker exec %s nginx -s reload" % OPENRESTY)
        print("Nginx 已更新并重载(端口 %d,密钥链接鉴权)" % remote_port)
    finally:
        s.close()


def build_nginx_block(remote_port, secret):
    secret_esc = secret.replace("\\", "\\\\").replace("\"", "\\\"")
    return (
        "    # === [DSH 浏览器控制] 密钥链接块 (browserctl.py 自动生成) ===\n"
        "    # /p/{port}/ 服务端门禁:bc-gate Cookie 的 HMAC-SHA256 签名 + 有效期 + 吊销名单\n"
        "    # 容器内没有 resty.openssl,所以用 resty.sha256 手写 HMAC;缺依赖一律 fail-closed。\n"
        "    location ~ ^/p/%d(/.*)?$ {\n"
        "        set $bc_secret \"%s\";\n"
        "        set $p_port %d;\n"
        "        set $p_path $1;\n"
        "        if ($p_path = \"\") {\n"
        "            set $p_path \"/\";\n"
        "        }\n"
        "        access_by_lua_block {\n"
        "            local uri = ngx.var.uri or \"\"\n"
        "            -- 闸机端点(配对/claim/bootstrap)有自身鉴权,交给它们自己判\n"
        "            if uri:find(\"/browserctl-gate/\", 1, true) then return end\n"
        "            local function deny(why)\n"
        "                ngx.log(ngx.WARN, \"browserctl deny: \", why, \" uri=\", uri)\n"
        "                ngx.exit(403)\n"
        "            end\n"
        "            -- 1) 取 bc-gate Cookie\n"
        "            --    ⚠️ 边界很重要:边缘只拦「签名伪造 / 已被吊销」。\n"
        "            --    无 Cookie、格式不认识、已过期 一律放行给闸机 —— 闸机自己会出\n"
        "            --    2FA 登录页,这是 Cookie 过期后唯一的自助恢复路径;边缘一旦\n"
        "            --    403 掉,用户就只能回电脑前重新生成引导链接才能进门。\n"
        "            local ck = ngx.var.http_cookie or \"\"\n"
        "            -- 同名多值时取「最后一段」:Chromium 同路径 cookie 按创建时间升序发送,\n"
        "            -- 最后出现的值最新;与闸机 _gate_cookie_raw 的 newest-valid-wins 对齐。\n"
        "            -- (kb/06 第 25 条:取首段会在 App WebView 双 bc-gate 场景拿旧值)\n"
        "            local bc = nil\n"
        "            for seg in ck:gmatch(\"bc%%-gate=([^;]+)\") do bc = seg end\n"
        "            if not bc then return end\n"
        "            -- 2) 拆分 v1.{body_b64url}.{sig_b64url}\n"
        "            local dot1 = bc:find(\".\", 1, true)\n"
        "            local dot2 = dot1 and bc:find(\".\", dot1 + 1, true)\n"
        "            if not dot1 or not dot2 then return end\n"
        "            local ver = bc:sub(1, dot1 - 1)\n"
        "            local body_b64 = bc:sub(dot1 + 1, dot2 - 1)\n"
        "            local sig_b64 = bc:sub(dot2 + 1)\n"
        "            if ver ~= \"v1\" or body_b64 == \"\" or sig_b64 == \"\" then return end\n"
        "            -- 3) HMAC-SHA256(secret, body_b64) -> base64url,与 Python 侧 gate_mint_cookie 一致\n"
        "            local ok_sha, sha256 = pcall(require, \"resty.sha256\")\n"
        "            local bit = _G.bit\n"
        "            if not ok_sha or not bit then\n"
        "                ngx.log(ngx.ERR, \"browserctl: resty.sha256/bit 缺失,拒绝请求(fail-closed)\")\n"
        "                ngx.exit(403) return\n"
        "            end\n"
        "            local function sha256_raw(s)\n"
        "                local h = sha256:new()\n"
        "                h:update(s)\n"
        "                return h:final()\n"
        "            end\n"
        "            local function b64url(raw)\n"
        "                local s = ngx.encode_base64(raw)\n"
        "                s = s:gsub(\"+\", \"-\"):gsub(\"/\", \"_\"):gsub(\"=\", \"\")\n"
        "                return s\n"
        "            end\n"
        "            local function hmac_sha256(key, msg)\n"
        "                local bs = 64\n"
        "                if #key > bs then key = sha256_raw(key) end\n"
        "                if #key < bs then key = key .. string.rep(\"\\0\", bs - #key) end\n"
        "                local ipad, opad = {}, {}\n"
        "                for i = 1, bs do\n"
        "                    local b = key:byte(i)\n"
        "                    ipad[i] = string.char(bit.bxor(b, 0x36))\n"
        "                    opad[i] = string.char(bit.bxor(b, 0x5c))\n"
        "                end\n"
        "                local inner = sha256_raw(table.concat(ipad) .. msg)\n"
        "                return sha256_raw(table.concat(opad) .. inner)\n"
        "            end\n"
        "            local secret = ngx.var.bc_secret or \"\"\n"
        "            if secret == \"\" then deny(\"nosecret\") return end\n"
        "            local expect = b64url(hmac_sha256(secret, body_b64))\n"
        "            if #expect ~= #sig_b64 then deny(\"siglen\") return end\n"
        "            local diff = 0\n"
        "            for i = 1, #expect do\n"
        "                if expect:byte(i) ~= sig_b64:byte(i) then diff = diff + 1 end\n"
        "            end\n"
        "            if diff ~= 0 then deny(\"sig\") return end\n"
        "            -- 4) 解码 payload(Python 侧是 urlsafe base64,需先转标准表再补 padding)\n"
        "            local std = body_b64:gsub(\"-\", \"+\"):gsub(\"_\", \"/\")\n"
        "            local pad = (4 - (#std %% 4)) %% 4\n"
        "            std = std .. string.rep(\"=\", pad)\n"
        "            local raw = ngx.decode_base64(std)\n"
        "            if not raw then deny(\"b64\") return end\n"
        "            local cjson = require(\"cjson.safe\")\n"
        "            local ok2, payload = pcall(cjson.decode, raw)\n"
        "            if not ok2 or type(payload) ~= \"table\" or not payload.dev then deny(\"payload\") return end\n"
        "            if tonumber(payload.v) ~= 1 then deny(\"pv\") return end\n"
        "            local exp = tonumber(payload.exp)\n"
        "            if not exp then deny(\"exp\") return end\n"
        "            -- 签名已证明真实,只是过期了 -> 放行,让闸机重新要求验证(不锁死)\n"
        "            if exp <= (ngx.now() * 1000) then return end\n"
        "            -- 5) 吊销名单(deny-list):只有明确 revoked 才拒。文件缺失不阻断,\n"
        "            --    否则注册表丢失会把所有人(含自己手机)锁死;签名已证明真实性。\n"
        "            local reg_f = io.open(\"/www/dsh/device_registry.json\", \"r\")\n"
        "            if reg_f then\n"
        "                local text = reg_f:read(\"*a\")\n"
        "                reg_f:close()\n"
        "                local ok3, reg = pcall(cjson.decode, text or \"\")\n"
        "                if ok3 and type(reg) == \"table\" then\n"
        "                    local rec = reg[payload.dev]\n"
        "                    if type(rec) == \"table\" and rec.revoked then deny(\"revoked\") return end\n"
        "                end\n"
        "            end\n"
        "            ngx.req.set_header(\"X-Device-Id\", payload.dev)\n"
        "        }\n"
        "        proxy_pass http://127.0.0.1:$p_port$p_path$is_args$args;\n"
        "        proxy_http_version 1.1;\n"
        "        proxy_set_header Host \"127.0.0.1\";\n"
        "        proxy_set_header Origin \"https://127.0.0.1\";\n"
        "        proxy_set_header X-Real-IP $remote_addr;\n"
        "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n"
        "        proxy_set_header X-Forwarded-Proto https;\n"
        "        proxy_set_header Upgrade $http_upgrade;\n"
        "        proxy_set_header Connection $http_connection;\n"
        "        proxy_read_timeout 600s;\n"
        "        proxy_buffering off;\n"
        "        proxy_request_buffering off;\n"
        "    }\n"
        "    location = /dsh-auth.html {\n"
        "        proxy_pass http://127.0.0.1:%d/browserctl-gate/bootstrap$is_args$args;\n"
        "        proxy_http_version 1.1;\n"
        "        proxy_set_header Host \"127.0.0.1\";\n"
        "        proxy_set_header X-Real-IP $remote_addr;\n"
        "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n"
        "        proxy_set_header X-Forwarded-Proto https;\n"
        "        proxy_read_timeout 30s;\n"
        "    }\n"
        "    # === [/DSH 浏览器控制] ===\n"
    ) % (remote_port, secret_esc, remote_port, remote_port)


def public_host():
    """对外主机名:自建模式跟随配置面板的 host(引导链接/二维码落在用户自己的域名);
    官方模式保持 remote.ymzcc.com。"""
    try:
        sec = load_secrets()
        if sec.get("server_mode") == "selfhost" and sec.get("ssh_host"):
            return str(sec["ssh_host"]).replace("https://", "").replace("http://", "").strip("/")
    except Exception:
        pass
    return PUBLIC_HOST


def bootstrap_link_url(token):
    """引导链接:带 p=<远端端口>。不再回退写死端口——p=0 表示未就绪,边缘不会路由到 17901。"""
    port = 0
    try:
        st = read_state()
        port = int(st.get("remote_port") or 0)
    except Exception:
        pass
    if not port:
        try:
            port = int(load_secrets().get("frp_remote_port") or 0)
        except Exception:
            port = 0
    return "https://%s/dsh-auth.html?p=%d&k=%s" % (public_host(), port, token)


def bootstrap_url(ttl=86400, uses=1):
    state = read_state()
    secret = state.get("link_secret")
    if not secret:
        raise SystemExit("缺少链接密钥;先执行 python browserctl.py nginx")
    url = bootstrap_link_url(make_bootstrap_token(secret, ttl, uses))
    if "?p=0&" in url or url.endswith("?p=0"):
        raise SystemExit("尚未建立隧道(远端端口未分配),无法生成引导链接;\n"
                         "请先登录官方账号并启动隧道(python browserctl.py start)")
    return url


def log_safe_link(url):
    """写日志/管道时用的引导链接。

    引导 token(?k=)是 24 小时单次有效、可直接换取 30 天会话的凭据；插件把 start
    的输出重定向到 browserctl_start.log，工单诊断还会读这份日志。所以：
      - 交互终端(isatty)照常打完整链接，用户要扫码/点开；
      - 被重定向到文件/管道时只打 p=<port>，token 用 *** 代替。
    """
    try:
        if sys.stdout.isatty():
            return url
    except Exception:
        pass
    return re.sub(r'([?&])k=[^&\s]+', r'\1k=***', url)


def upload_bootstrap(remote_port=REMOTE_PORT):
    """更新引导占位页(不含任何凭据)。

    安全约束(C-04):这个文件落在服务器站点根目录下,同源/其它 vhost/备份/目录
    遍历都可能读到它,所以**绝不能**把 Cookie、密钥、token 写进去。真正的鉴权在
    闸机侧 `/browserctl-gate/bootstrap?k=` 完成(nginx 的 `location = /dsh-auth.html`
    会代理过去),这个静态页只是万一 nginx 块缺失时的友好兜底。
    旧实现把 30 天 DSH Cookie 明文写进这个文件,等于在服务器上留了一把长期钥匙。
    """
    html = (
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        "<title>DSH 远程助手</title><style>"
        "body{font-family:-apple-system,\"Segoe UI\",\"Microsoft YaHei\",sans-serif;"
        "background:#0f172a;color:#e2e8f0;display:flex;align-items:center;"
        "justify-content:center;min-height:100vh;margin:0;padding:24px}"
        ".box{max-width:460px;padding:28px;border:1px solid #334155;border-radius:16px;"
        "background:#1e293b;text-align:center}h1{color:#38bdf8;margin:0 0 12px;font-size:19px}"
        "p{color:#94a3b8;line-height:1.75;margin:8px 0;font-size:14px}"
        "</style></head><body><div class=\"box\">"
        "<h1>请使用引导链接进入</h1>"
        "<p>本页不含任何凭据。</p>"
        "<p>请在电脑端面板的「连接」页生成引导链接或二维码,再用它打开。</p>"
        "</div></body></html>"
    )
    s = _ssh()
    try:
        sftp = s.open_sftp()
        path = SERVER_INDEX + "/dsh-auth.html"
        with sftp.open(path, "w") as f:
            f.write(html)
        # 覆盖即完成对旧版本泄漏 Cookie 的清理(同路径同文件名)
        print("引导占位页已更新(不含任何 Cookie): https://%s/dsh-auth.html" % PUBLIC_HOST)
    finally:
        s.close()


# ---------------- 状态与入口 ----------------

# 最近一次 read_state 是否「文件存在但解析失败」。写入方据此 fail-closed：
# 拿空快照去 update_state/write_state 会把 link_secret/totp_secret/cookie 整份写没，
# 而 totp_secret 不可恢复（kb/06 #40 只修了 mutator 返回非 dict，读侧这一半 2026-12-02 补）。
_state_read_error = False


def read_state():
    # 解析失败多为外部非原子写(如脚本 Set-Content)的瞬时半截文件:
    # 稍等重试,避免看门狗/ensure 读到 {} 后把 state 覆盖成残缺 dict。
    global _state_read_error
    _state_read_error = False
    if STATE.exists():
        for _ in range(5):
            try:
                return json.loads(STATE.read_text(encoding="utf-8"))
            except Exception:
                time.sleep(0.15)
        _state_read_error = True
        print("[错误] state 文件存在但解析失败(已重试 5 次):本次按空状态处理,但拒绝任何写盘",
              flush=True)
    return {}


def _totp_account_hint():
    """CLI 打印扫码 URI 的副标题：绑定账号邮箱；读不到就退回 panel。"""
    try:
        return (load_secrets().get("server_email") or "").strip()
    except Exception:
        return ""


def _write_json_file_atomic(path, payload):
    """原子写(tmp + os.replace),失败时退化为直接覆盖写。

    2026-11-06 实测:Windows 上 os.replace 偶发 PermissionError [WinError 5]
    (杀软/索引器短暂持有目标文件句柄、或 ACL 收紧后瞬间不生效),原来直接抛栈会把
    `browserctl.py start` 从中间打断(frpc 已经起来、state 却没写,后续步骤全废)。
    这里短重试几次,仍失败就退化直写并告警:少一次原子性,远好过启动半途崩。
    """
    tmp = path.with_suffix(".json.tmp")
    last = None
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(payload)
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        for attempt in range(6):
            try:
                os.replace(tmp, path)
                return True
            except PermissionError as e:
                last = e
                time.sleep(0.15 * (attempt + 1))
    except OSError as e:
        last = e
    # 退化直写前先留一份现场：万一写到一半断电/被杀，至少还能人工恢复（2026-12-02）
    try:
        if path.exists() and path.stat().st_size > 0:
            path.with_suffix(".json.badbak").write_bytes(path.read_bytes())
    except OSError:
        pass
    try:
        with open(path, "w", encoding="utf-8") as f:
            f.write(payload)
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        try:
            os.remove(tmp)
        except OSError:
            pass
        print("[警告] state 原子替换失败(%r),已改为直接写入" % (last,), flush=True)
        return True
    except OSError:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise last if last else OSError("write_state failed")


# ---- 配置版本号(kb/06 #67,2026-12-08,借鉴 dsh-bridge-next switch_fence)----
# 病灶(开关"自己变回去"):面板/App/看门狗/CLI 都往 browserctl_state.json 写状态,
# 拿旧快照整份回写会把别人刚改的配置盖掉(kb/06 #24 的 state 覆盖竞态家族)。
# 解法 = 给配置变更发**单调递增的号码牌 config_rev(落盘)**:
#   - update_state 里自动检测配置字段是否变化,变了就 rev+1(调用点零改动);
#   - write_state 整份回写时,若调用方拿的是旧号,**配置字段一律以磁盘最新值为准**,
#     旧快照只能更新运行态(pid/隧道状态等),永远盖不掉新配置;
#   - gate_kick_seq 这类单调动作序号取大,同样禁止回退。
# 配置 = 用户/系统决策(开关/密钥/端口分配);运行态 = 进程事实(pid/隧道快照/锁)。
CONFIG_KEYS = ("settings", "totp_enabled", "totp_secret", "totp_recovery", "link_secret",
               "remote_port", "server_mode",
               "app_verify_enabled", "app_sig_fps")
MONOTONIC_KEYS = ("gate_kick_seq",)
_rev_warn_last = [0.0]


def _rev_guard_write(st):
    """整份回写前的号码牌护栏(在 state_lock 内调用)。

    返回 (st, 是否触发了旧快照拦截)。磁盘无记录/无 rev 时不做任何事(向后兼容)。
    """
    cur = read_state()
    if not isinstance(cur, dict) or not cur:
        return st, False
    cur_rev = int(cur.get("config_rev") or 0)
    new_rev = int((st or {}).get("config_rev") or 0)
    guarded = False
    if cur_rev > new_rev:
        for k in CONFIG_KEYS:
            if k in cur:
                st[k] = cur[k]
            else:
                st.pop(k, None)
        st["config_rev"] = cur_rev
        guarded = True
    for k in MONOTONIC_KEYS:
        try:
            st[k] = max(int(st.get(k) or 0), int(cur.get(k) or 0))
        except (TypeError, ValueError):
            st[k] = cur.get(k) or 0
    return st, guarded


def write_state(st):
    """原子写(tmp + os.replace),每次写盘完成后把 state 文件 ACL 再收紧一次。

    2026-11-08 审计(P1 本地 ACL 回宽复发):非本进程写方(插件 Node 的原子
    rename / win_push / PowerShell)重建 state 文件时会继承根目录宽 ACL
    (CodexSandboxUsers:(I)(M) + 沙箱 SID),原「每进程只收紧一次」的
    _perms_hardened 挡不住——别人重建一次,ACL 就回宽一次。改为 os.replace
    之后每次都调 harden_file_perms(STATE):icacls 幂等且不落盘内容,
    不会回头触发 write_state,无递归/死锁风险;失败经 _perm_warned 只告警一次。

    kb/06 #67:锁内先做号码牌护栏——旧快照整份回写时配置字段以磁盘为准。
    """
    if _state_read_error:
        print("[错误] 检测到 state 读失败:拒绝 write_state 整份写入(fail-closed)", flush=True)
        return False
    with state_lock():
        st, guarded = _rev_guard_write(st)
        if guarded:
            try:
                now = time.time()
                if now - _rev_warn_last[0] > 30:
                    _rev_warn_last[0] = now
                    print("[提示] write_state 拦下旧快照整份回写:配置字段已保留磁盘最新值"
                          "(rev 只增不减,kb/06 #67)", flush=True)
            except Exception:
                pass
        _write_json_file_atomic(STATE, json.dumps(st, ensure_ascii=False, indent=2))
    harden_file_perms(STATE)
    return True


def update_state(mutator, bump_config=False):
    """读-改-写整体持锁,防并发覆盖(看门狗/闸机/CLI 同时写)。
    写盘完成后同样收紧一次 ACL(理由见 write_state)。

    kb/06 #67:配置字段相对磁盘有变化时自动 config_rev+1(调用点零改动);
    无变化保持原号;bump_config=True 可强制取新号(语义性配置变更但值相同的情况)。
    """
    with state_lock():
        st = read_state()
        if _state_read_error:
            print("[错误] state 读失败:拒绝 update_state 写入(fail-closed,保住凭据)", flush=True)
            return st
        out = mutator(st) or st
        # 防呆(2026-11-18):mutator 返回真值但不是 dict(如误写 x.setdefault(...)
        # 返回了字符串)时,整个 state 文件会被一个标量毁掉、全站 500。宁可丢弃
        # 本次改动保住 state,也绝不允许非 dict 落盘。
        if not isinstance(out, dict):
            print("[警告] update_state mutator 返回了 %s 而不是 dict,已丢弃本次改动保住 state"
                  % type(out).__name__, flush=True)
            out = st
        # 号码牌:配置变了就发新号(自动,不需要任何调用点配合)
        try:
            cur_rev = int(st.get("config_rev") or 0)
        except (TypeError, ValueError):
            cur_rev = 0
        try:
            cfg_changed = any(out.get(k) != st.get(k) for k in CONFIG_KEYS)
        except Exception:  # noqa: BLE001
            cfg_changed = True   # 判不了就当变了:多发一个号无害,漏发才有害
        out["config_rev"] = cur_rev + 1 if (bump_config or cfg_changed) else cur_rev
        # 单调动作序号取大,禁止被旧值回退
        for k in MONOTONIC_KEYS:
            try:
                out[k] = max(int(out.get(k) or 0), int(st.get(k) or 0))
            except (TypeError, ValueError):
                out[k] = st.get(k) or 0
        _write_json_file_atomic(STATE, json.dumps(out, ensure_ascii=False, indent=2))
        harden_file_perms(STATE)
    return out


def cmd_pair():
    """生成一次性配对链接(60 秒/仅一次)。grant 存于闸机进程内存,
    通过 loopback 端点向闸机申请——闸机不在就提示先启动。"""
    try:
        _port = _cli_gate_port()
        _tok = admin_token(create=False) or ""
        req = urllib.request.Request(
            "http://127.0.0.1:%d/browserctl-gate/pair" % _port,
            method="POST", data=b"", headers={"X-BC-Admin": _tok})
        r = urllib.request.urlopen(req, timeout=5)
        info = json.loads(r.read())
    except Exception as e:
        raise SystemExit("配对失败:闸机未运行或未更新(先 python browserctl.py start): %r" % e)
    print("一次性配对链接(%d 秒内有效,仅可用一次):" % info.get("ttl", PAIR_GRANT_TTL))
    print("  %s" % info["url"])
    print("手机扫码或打开 → 自动种 Cookie 并跳转面板;过期/已用请重新生成。")


def cmd_status():
    st = read_state()
    print("DSH 端口:", end=" ")
    try:
        print(detect_port())
    except SystemExit as e:
        print("未探测到(%s)" % e)
    fwd_alive = False
    _port = _cli_gate_port()
    try:
        s = socket.create_connection(("127.0.0.1", _port), timeout=1)
        s.close()
        fwd_alive = True
    except OSError:
        pass
    print("本地转发器 %d:" % _port, "运行中" if fwd_alive else "未运行",
          "(pid=%s)" % st.get("fwd_pid"))
    # kb/06 #58:frpc 存活三态化——None(tasklist 被拒,沙箱常见)显示「无法验证」,
    # 不再误报「未运行」;owner 记录带租约字段时在 owner 行标注判定来源。
    _frpc_tri = _pid_alive(st["frpc_pid"]) if st.get("frpc_pid") else False
    frpc_alive = _frpc_tri is True
    _frpc_alive_txt = ("运行中" if frpc_alive else
                       "无法验证(tasklist 不可用)" if _frpc_tri is None else "未运行")
    assigned = st.get("remote_port")
    # 单写者仲裁状态（B5）：一眼看出「谁是当前 owner」，避免再次双副本排查。
    _own = read_owner()
    if isinstance(_own, dict) and _owner_is_live(_own):
        print("闸机 owner: pid=%s 端口=%s 目录=%s%s" % (
            _own.get("pid"), _own.get("port") or "?",
            _own.get("dir") or "?",
            "（回环租约判定,沙箱可用）" if _owner_has_lease(_own) else ""))
        if str(_own.get("dir") or "") != _self_fingerprint()["dir"]:
            print("           ⚠ 当前是被另一目录的副本服务（本目录若 start 会被拒绝，"
                  "需 --force 或先停那份）")
    elif _own:
        print("闸机 owner: 陈旧记录（进程已退出，下次 start 会自动回收）")
    else:
        print("闸机 owner: 未登记")
    # 设备签名就绪度（B1）：开启强制前必须先看这一行。
    _rd = _sig_readiness()
    print("设备签名强制:", "已开启" if _rd["enforced"] else "未开启",
          "｜活跃设备 %d/%d 有密钥（%.0f%%）" % (
              _rd["recent_with_key"], _rd["recent_total"],
              _rd["recent_ratio"] * 100),
          "｜%s" % ("可按需开启" if _rd["ready"] else "还差 %d 台，不建议开启" % _rd["remaining"]))
    print("frpc 隧道:", "%s(pid=%s)" % (_frpc_alive_txt, st.get("frpc_pid") or "?"),
          "→ 远端端口", assigned if assigned else "未分配(隧道未建立)")
    if "tunnel_ok" in st:
        if st.get("tunnel_ok"):
            print("隧道就绪: 是(端口已在 frps 监听,公网可打开)")
        else:
            first = str(st.get("tunnel_error") or "frpc 尚未把端口注册到 frps").strip().splitlines()
            print("隧道就绪: 否 →", first[0][:200] if first else "原因未记录")
            print("           (插件面板不会生成二维码;处理完后再点一次「开始控制」)")
    if assigned:
        try:
            req = urllib.request.Request("https://%s/p/%d/" % (PUBLIC_HOST, int(assigned)))
            r = urllib.request.urlopen(req, timeout=10)
            print("公网入口:", r.status)
        except urllib.error.HTTPError as e:
            print("公网入口: HTTP %d(%s)" % (
                e.code, {401: "Basic Auth / Cookie 未配置"}.get(e.code, e.reason)))
        except Exception as e:
            print("公网入口: 不可达(%s)" % e)
    else:
        print("公网入口: 未检测(端口未分配)")


def cmd_start(force=False):
    # 跨进程互斥:多个并发 start(按钮连点/侧边栏自动 ensure)串行化,防重复进程
    with _ctl_release(_ctl_lock()):
        # 单写者仲裁:先清掉「进程已死」的陈旧记录,再判断是否已有活着的另一份。
        # 注意顺序——陈旧记录必须先回收,否则一次崩溃会永久阻塞本副本启动。
        reap_stale_owner()
        _ok, _why = owner_conflict(force=force)
        if not _ok:
            # 批次②:启动诊断快照(人话;异常原文不进快照,kb/06 #65)
            _startup_diag_record("owner", code="owner_conflict",
                                 message="闸机身份/端口被另一份副本占用",
                                 hint="关闭另一份 DSH 插件副本(或它的「开始控制」),"
                                      "确认没有手动启动过 browserctl.py 后重试")
            raise SystemExit(_why)
        if _why:
            print(_why, flush=True)
        _clean_elevated_leftovers()   # 提权残留先自动用管理员权限清掉,再挑端口/起闸机
        _rotate_logs()   # 日志 14 天滚动(句柄此刻无主才能改名;失败静默,下次 start 再滚)
        _select_fwd_port()   # 3080 被占就顺延,并把结果传给 fwd/watch
        # 防呆排查 2026-12-18(#70 结构遗留):探测失败不再拦截启动。detect_port 原本
        # 在 ensure_forwarder 之前裸 SystemExit,DSH 没开/更新中/再换 401 页特征时
        # fwd/frpc/看门狗一个都不起——#52「看门狗是唯一能自愈的组件」的修复哲学在
        # 这条路径被探测防呆挡住。现在:照常拉起闸机+隧道+看门狗,dsh_port 不写回
        # (保留旧值),反代按请求重新探测,DSH 一就绪自动恢复;出码门禁照旧拦截。
        port = 0
        try:
            port = detect_port()
            print("DSH Web 端口: %d" % port)
        except SystemExit as e:
            _startup_diag_record("detect_port", code="dsh_not_found",
                                 message="未探测到 DSH Web 端口",
                                 hint="确认 DeepSeek 助手已启动;闸机与隧道仍会拉起,"
                                      "DSH 就绪后面板自动恢复,无需再点开始控制")
            print("[警告] 未探测到 DSH Web 端口,闸机照常启动等 DSH 自愈: %s"
                  % (str(e) or "探测失败").splitlines()[0][:240], flush=True)
        fwd_err = None
        try:
            ensure_forwarder()
        except SystemExit as e:
            # 闸机没起来也要继续往下走:看门狗是唯一能在「用户不再点按钮」的情况下
            # 把 fwd/frpc 重新拉起来的组件。2026-12-02 实测:冷启动 fwd 绑端口花了 31s,
            # 旧探活窗口 9.6s 提前判死并在这里直接 SystemExit → ensure_tunnel 与
            # ensure_watchdog 全都没跑,frpc/看门狗双双缺席而 state.tunnel_ok 仍是昨天
            # 的 true → 面板横幅「隧道就绪」、二维码报「端口不一致,请点开始控制」,
            # 而「开始控制」按钮因横幅口径被隐藏,只能手动重启 DSH 才修好。
            # 现在:失败先记下,仍然拉起看门狗(它按退避重拉 fwd/frpc),最后再报错。
            fwd_err = e
            print("[警告] 本地闸机启动失败,继续拉起看门狗自愈: %s"
                  % (str(e) or "转发器启动失败").splitlines()[0][:240], flush=True)
        tunnel_err = None
        if fwd_err is None:
            try:
                ensure_tunnel()
            except SystemExit as e:
                tunnel_err = e
        # 隧道失败也要把看门狗拉起来:它会按退避继续重连,不必等用户再点一次按钮。
        try:
            ensure_watchdog()
        except SystemExit:
            raise
        except Exception as e:  # noqa: BLE001
            print("[警告] 看门狗启动失败: %r" % e, flush=True)
        if fwd_err is not None:
            raise fwd_err
        if tunnel_err is not None:
            raise tunnel_err
        # 字段级写:只更新 dsh_port 与 DSH cookie 四个键(kb/06 第 24 条)。
        # 原整份快照回写会把 start 期间看门狗/插件并发写的 frpc_pid/tunnel_ok
        # 覆盖回旧值,是「隧道间歇未建立」的竞态来源之一。
        if _DSH_REMOTE:
            _start_patch = {"cookie_name": "", "cookie_value": "", "cookie_expires": 0}
        else:
            name, value, payload = mint_cookie()
            _start_patch = {"cookie_name": name, "cookie_value": value,
                            "cookie_expires": payload["expiresAt"]}
        if port:   # 探测失败时保留旧 dsh_port,不写 0(反代按请求重新探测)
            _start_patch["dsh_port"] = port
        st = update_state(lambda s: {**s, **_start_patch})
        # 全部组件拉起后再登记 owner：冒烟失败就不该占住所有权。
        # 端口取实际 fwd 端口（_select_fwd_port 可能顺延），它是「谁在服务」的显式事实。
        # pid 用 state 里的 fwd_pid（长期存活的闸机进程），**不是当前 CLI 进程**。
        _st_now = read_state()
        _fwd_port_now = int(_st_now.get("fwd_port") or FWD_PORT)
        _fwd_pid_now = int(_st_now.get("fwd_pid") or 0) or None
        # kb/06 #58:fwd 已在 gate_serve 里自发布回环租约;这里 pid 确认活着、或
        # owner 租约探活成功(沙箱 tasklist 不可用时的判活通道)都登记 owner。
        if _fwd_pid_now and (_pid_alive(_fwd_pid_now) is True
                             or _owner_is_live(read_owner())):
            write_owner(_fwd_port_now, pid=_fwd_pid_now)
        else:
            # 拿不到 fwd_pid 时不写 owner：宁可少一层仲裁，也不写一条立刻失效的
            # 记录把下一次 start 误判成「陈旧记录」。
            print("[提示] 未能确认 fwd 进程 pid，本次不登记 owner（单写者仲裁未生效）",
                  flush=True)
        # 批次②:成功重试即清——start 全流程走完,历次启动受阻的诊断快照整体作废。
        _startup_diag_clear()
    print()
    print("=" * 62)
    if st.get("link_secret"):
        print("手机/外网浏览器访问(扫码或直接打开,无需密码):")
        print("  %s" % log_safe_link(bootstrap_url()))
        print("    → 自动种 Cookie 并跳转到面板")
    else:
        print("(链接密钥未生成;执行 python browserctl.py nginx 后输出扫码链接)")
    print("面板直链(已有 Cookie):")
    _rp = st.get("remote_port")
    if _rp:
        print("  https://%s/p/%d/" % (PUBLIC_HOST, int(_rp)))
    else:
        print("  (端口未分配,隧道未建立)")
    print("=" * 62)


def cmd_stop(force=False):
    with _ctl_release(_ctl_lock()):
        # stop 同样做仲裁：本副本不是 owner 时，直接 stop 会**杀掉别人的进程**
        # （state 里的 pid 可能是另一份闸机写的），且会把自己的陈旧判断写回去。
        # 默认拒绝；--force 才允许执行（用户明确要清理整台机器）。
        _cur_owner = read_owner()
        _ok, _why = owner_conflict(force=force)
        if not _ok:
            raise SystemExit(_why + "\n（只想停本目录的进程请勿加 --force；"
                                     "要清理整机残留可显式加 --force）")
        if force and isinstance(_cur_owner, dict) and not _owner_is_live(_cur_owner):
            clear_owner(only_pid=_cur_owner.get("pid"))
        st = read_state()
        leftovers = []
        pop_keys = []   # 只 pop 真正清掉的 pid 键;提权残留的键必须留在 state 里
        frpc_hard_killed = False
        for key in ("frpc_pid", "fwd_pid", "watchdog_pid"):
            pid = st.get(key)
            # kb/06 #58:只有「确认活着」才去杀;None(沙箱 tasklist 被拒)不杀也不清
            # 记录——误杀误清都会造成重复拉起,保留记录等有权限的环境再处理。
            _tri = _pid_alive(pid) if pid else False
            if pid and _tri is True:
                graceful = False
                if key == "frpc_pid":
                    graceful = _frpc_graceful_stop(frpc_toml_path(), pid)
                    if graceful:
                        print("已优雅停止 frpc(pid=%d)" % pid)
                if not graceful:
                    if key == "frpc_pid":
                        frpc_hard_killed = True
                    _kill_pid(pid)
                if not graceful and _pid_alive(pid) is True:
                    # 提权(UAC)/受保护进程:普通权限的 taskkill 杀不掉(2026-11-07 实测)。
                    # 保留 pid 记录并记入 elevated_leftovers 标记,让 cmd_start 下次启动时
                    # 自动用管理员权限(UAC)清掉 —— 否则残留闸机/看门狗/frpc 一直占端口,
                    # 两份闸机同时写同一个 state 互相覆盖,插件就间歇报「frpc 进程未运行」。
                    print("[警告] %s(pid=%d) 为提权/受保护进程,普通权限杀不掉,已记录待管理员清理。"
                          % (key, pid))
                    leftovers.append(int(pid))
                    continue
                print("已停止 %s(pid=%d)" % (key, pid))
            elif pid and _tri is None:
                print("[提示] %s(pid=%d) 存活状态无法验证(tasklist 不可用),保留记录不动。"
                      % (key, pid))
                continue
            pop_keys.append(key)
        if leftovers:
            # 字段级写:只动 elevated_leftovers 一个键。整份快照回写会把 stop 期间
            # 其它进程(插件 ensure/看门狗)刚写的 frpc_pid/tunnel_ok 等覆盖回旧值
            # (kb/06 第 24 条的 state 覆盖竞态)。
            update_state(lambda s: {**s, "elevated_leftovers": sorted(set(leftovers))})
            print("下次点「开始控制」会自动请求管理员权限(UAC)清理残留,弹窗请点「是」。")
        else:
            pop_keys.append("elevated_leftovers")
        # 兜底:清掉任何残留副本(watchdog / frpc / 竞态重复 fwd)。
        # 排除当前进程(自己杀自己会中断清理循环)。
        # wmic 在新版 Windows 已弃用且 where 子句常失效,改用 PowerShell CIM。
        if os.name == "nt":
            _own_pid = os.getpid()
            # 关键:必须按「本副本自己的目录」限定范围。
            # 以前只匹配 '*browserctl*',会把同一台机器上另一份插件的进程一起杀掉 ——
            # 同一台机器可以并存「正式版(mirror 目录)」和「测试副本(工作区目录)」,
            # 两者各有 browserctl.py / browserctl_frpc.toml / win_push.py,命令行里都含
            # 'browserctl'。结果就是「停测试版 → 正式版隧道也被打断」或反之(2026-11-07 实测:
            # 面板一直报隧道未就绪,而被杀的那份日志里连异常都没有)。
            try:
                _here_pat = str(HERE).replace("'", "''").replace("[", "[[]")
                ps = (
                    "$pids = Get-CimInstance Win32_Process | Where-Object { "
                    "($_.Name -eq 'python.exe' -and $_.CommandLine -like '*browserctl*' "
                    "-and $_.CommandLine -like '*%s*') -or "
                    "($_.Name -eq 'frpc.exe' -and $_.CommandLine -like '*browserctl*' "
                    "-and $_.CommandLine -like '*%s*') } "
                    "| ForEach-Object { $_.ProcessId }; "
                    "$pids | Where-Object { $_ -ne %d }" % (_here_pat, _here_pat, _own_pid))
                out = subprocess.run(["powershell", "-NoProfile", "-Command", ps],
                                     capture_output=True, text=True, errors="replace", timeout=30,
                                     creationflags=CREATE_NO_WINDOW)
                for line in out.stdout.splitlines():
                    tok = line.strip()
                    if tok.isdigit():
                        _run_hidden(["taskkill", "/PID", tok, "/T", "/F"],
                                    capture_output=True, timeout=10)
            except Exception:
                pass
        else:
            # POSIX 同口径兜底:只清理命令行里带本副本目录的 browserctl / frpc 进程。
            # (Windows 用上面的 PowerShell CIM;Linux 用 /proc,绝不跨副本误杀。)
            try:
                for _cand in _live_frpc_pids():
                    if _cand != os.getpid() and _frpc_is_ours(_cand):
                        _kill_pid(_cand)
                for _cand in _linux_local_gate_pids():
                    _kill_pid(_cand)
            except Exception:
                pass
        # 收尾写盘同样字段级:只 pop 本次真正清掉的 pid 键(提权残留键保留),
        # 其它字段(remote_port/cookie/tunnel 状态)一律以磁盘当前值为准,不回写旧快照。
        if pop_keys:
            update_state(lambda s: {k: v for k, v in s.items() if k not in pop_keys})
        # 防呆(2026-12-19):stop 后显式清掉隧道就绪快照。state 里的 tunnel_ok 是
        # 上次成功的残留,不清理的话插件无法区分「用户主动停」和「上次在跑只是 DSH
        # 重启了」,开机自动恢复隧道会违背用户的停止意愿。字段级写,不碰其它键。
        try:
            # frpc_stopped_at 让下一次 ensure_tunnel 先等 frps 释放旧 KCP 连接
            # (约 30s),避免瞬间 stop→start 撞 "proxy already exists"。
            _stopped_at = time.time() if frpc_hard_killed else 0.0
            update_state(lambda s: {**s, "tunnel_ok": False,
                                    "tunnel_error": "已手动停止,点「开始控制」重新建立隧道",
                                    "frpc_stopped_at": _stopped_at})
        except Exception:
            pass
        # 停干净后释放 owner；只在记录属于「本目录」时才清（--force 跨副本清理时
        # 不能把别家刚登记的 owner 抹掉，那会让下一次 start 失去仲裁依据）。
        _own = read_owner()
        if isinstance(_own, dict) and str(_own.get("dir") or "") == _self_fingerprint()["dir"]:
            clear_owner(only_pid=_own.get("pid"))


def cmd_link(ttl=86400, uses=1):
    """打印带过期时间与使用次数的引导链接(默认 24h / 1 次)。"""
    uses = max(0, min(int(uses), 99))
    try:
        _tok = admin_token(create=False) or ""
        req = urllib.request.Request(
            "http://127.0.0.1:%d/browserctl-gate/link?ttl=%d&uses=%d"
            % (_cli_gate_port(), int(ttl), uses),
            headers={"X-BC-Admin": _tok})
        r = urllib.request.urlopen(req, timeout=5)
        info = json.loads(r.read())
    except Exception:
        # 闸机未运行:本地直接签名(效果相同,过期时间以本机时钟为准)。
        # ⚠️ 与闸机在线时不同,这条路径拿不到隧道状态,只校验"端口有没有分配",
        # 不校验 frpc 是否真的把端口注册到了 frps —— 隧道未连通时这里给出的链接
        # 打开就是 502。所以本地签发必须把这一点讲清楚,别让用户以为闸机已经把关。
        state = read_state()
        secret = state.get("link_secret")
        if not secret:
            raise SystemExit("缺少链接密钥;先运行 python browserctl.py nginx")
        token = make_bootstrap_token(secret, ttl, uses)
        url = bootstrap_link_url(token)
        if "?p=0&" in url or url.endswith("?p=0"):
            raise SystemExit("尚未建立隧道(远端端口未分配),无法生成引导链接;\n"
                             "请先登录官方账号并启动隧道(python browserctl.py start)")
        print("⚠️ 闸机未运行,链接由 CLI 本地签发,未校验隧道是否真正连通;")
        print("   打开若 502,请先 python browserctl.py start 再重新生成。", file=sys.stderr)
        info = {"url": url,
                "ttl": int(ttl), "exp": int(time.time()) + int(ttl), "uses": uses}
    print("引导链接(有效期至 %s,可用 %s):" % (
        time.strftime("%Y-%m-%d %H:%M", time.localtime(info["exp"])),
        "不限次数" if not info.get("uses") else ("%d 次" % info["uses"])))
    print("  %s" % info["url"])
    print("过期后重新执行本命令即可;想立即作废旧链接:python browserctl.py rotate")


def cmd_rotate():
    """轮换 link_secret:作废所有旧引导链接与闸机会话(踢下线),并把新密钥同步到
    服务器 nginx。

    同步这步是**必须的**:服务端 nginx 块里嵌着旧密钥,不同步的话新签发的 Cookie
    会被服务端门禁一律 403 —— 等于把自己锁在门外。以前这步要人工记得跑,现在自动做。
    """
    # 官方多用户模式:link_secret 由服务器签发且登记在注册表(按端口查),
    # 本地轮换会与注册表失配 → 边缘 403 所有新 Cookie(自锁)。先退出登录再轮换。
    if load_secrets().get("server_link_secret"):
        raise SystemExit(
            "当前为官方多用户模式:link_secret 由服务器签发,本地轮换会与注册表失配导致自锁。\n"
            "如需重置:在配置面板「退出登录」后重新登录(服务器会重新下发),或联系管理员。")
    def _mut(st):
        st["link_secret"] = os.urandom(16).hex()
        st["gate_kick_seq"] = (st.get("gate_kick_seq") or 0) + 1
        return st
    update_state(_mut)
    # 旧 token 的签名已失效,使用计数一并清掉(避免残留记录堆积)
    with _bootstrap_lock:
        _bootstrap.clear()
    _dump_bootstrap()
    # 一次性/长期配对 grant 也必须一起作废:它们不依赖 link_secret 签名,
    # 只靠本地随机串;rotate 后旧长期码仍能 claim(审计 P1)。会话同时清空。
    with _gate_lock:
        _grants.clear()
        _sessions.clear()
    try:
        _dump_grants()
        _dump_sessions()
    except Exception:
        pass
    print("已轮换链接密钥:旧引导链接全部失效,闸机会话全部踢下线。")
    print("正在把新密钥同步到服务器 nginx …")
    try:
        nginx_install()
    except SystemExit as e:
        print("⚠️ 同步服务器 nginx 失败:%s" % e)
        print("   现在新旧密钥不一致,面板会进不去。请在正常终端重跑:python browserctl.py nginx")
    except Exception as e:
        print("⚠️ 同步服务器 nginx 出错:%s" % e)
        print("   请重跑:python browserctl.py nginx")
    print("新的引导链接(用它重新配对手机):")
    try:
        print("  %s" % log_safe_link(bootstrap_url()))
    except SystemExit as e:
        print("  (%s)" % e)


def cmd_push(action=None, system=None):
    """手机推送开关与测试。
    用法:
      python browserctl.py push                 # 查看状态
      python browserctl.py push on|off          # 推送总开关
      python browserctl.py push --system on|off # 系统安全事件推送开关
      python browserctl.py push test            # 发一条测试推送(需先 on)
    """
    st = read_state()
    changed = []

    def _mut(s):
        if action in ("on", "1", "true"):
            s["push_enabled"] = True
            changed.append("推送总开关=开")
        elif action in ("off", "0", "false"):
            s["push_enabled"] = False
            changed.append("推送总开关=关")
        if system in ("on", "1", "true"):
            s["push_system"] = True
            changed.append("系统事件推送=开")
        elif system in ("off", "0", "false"):
            s["push_system"] = False
            changed.append("系统事件推送=关")

    if changed:
        st = update_state(_mut)
        for c in changed:
            print("已设置:" + c)

    if action == "test":
        if not st.get("push_enabled"):
            print("推送未开启,先执行:python browserctl.py push on")
            return
        nid = _push_notify("test", "测试推送", "这是一条来自 browserctl 的测试推送")
        print("已发送测试推送 id=%s(手机 App 轮询到后会弹通知)" % nid if nid else "推送发送失败")

    print("推送状态:%s  |  系统事件推送:%s  |  已排队通知:%d 条"
          % ("开启" if st.get("push_enabled") else "关闭",
             "开启" if st.get("push_system") else "关闭",
             len(_notifs)))


def main():
    ap = argparse.ArgumentParser(description="DSH 远程助手 - DeepSeek 助手 Web 穿透")
    ap.add_argument("command", choices=["detect", "mint", "fwd", "start", "status",
                                        "stop", "nginx", "upload", "totp", "watch", "pair",
                                        "link", "rotate", "secrets", "ssh-trust", "push"])
    ap.add_argument("--remote-port", type=int, default=REMOTE_PORT)
    ap.add_argument("--ttl", type=int, default=86400, help="引导链接有效期(秒),默认 86400")
    ap.add_argument("--uses", type=int, default=1,
                    help="引导链接可用次数,默认 1(一次性);0 = 不限次数")
    ap.add_argument("--system", default=None,
                    help="push: 系统事件推送 on|off")
    ap.add_argument("--force", action="store_true",
                    help="start/stop: 忽略单写者仲裁，强制接管/清理（会顶掉另一份副本）")
    ap.add_argument("action", nargs="?", default=None,
                    help="totp: enable|disable|reset|uri ; secrets: init|show ; push: on|off|status|test")
    args = ap.parse_args()
    args.totp_action = args.action
    # H-05:每条 CLI 命令都顺手收紧一次凭据文件 ACL(幂等,失败只告警一次)
    try:
        harden_credential_files()
    except Exception:
        pass
    if args.command == "detect":
        print(detect_port())
    elif args.command == "mint":
        name, value, payload = mint_cookie()
        print("Cookie 名:", name)
        print("Cookie 值:", value)
        print("有效期至:", time.strftime("%Y-%m-%d %H:%M", time.localtime(payload["expiresAt"] / 1000)))
        print()
        print("浏览器控制台导入片段(在面板页 F12 粘贴):")
        print("document.cookie=%r;location.reload()" % ("%s=%s; path=/; Secure; SameSite=Lax; max-age=%d"
                                                       % (name, value, COOKIE_LIFETIME_DAYS * 86400)))
    elif args.command == "fwd":
        gate_serve()
    elif args.command == "watch":
        cmd_watch()
    elif args.command == "start":
        cmd_start(force=args.force)
    elif args.command == "status":
        cmd_status()
    elif args.command == "stop":
        cmd_stop(force=args.force)
    elif args.command == "pair":
        cmd_pair()
    elif args.command == "link":
        cmd_link(args.ttl, args.uses)
    elif args.command == "rotate":
        cmd_rotate()
    elif args.command == "ssh-trust":
        cmd_ssh_trust()
    elif args.command == "secrets":
        if args.action == "show":
            sec = load_secrets()
            # 2026-11-08 审计 P2 修复:原来只掩 ssh_password/frp_token,文件里其它键
            # (如历史遗留的 server_link_secret/totp_secret/cookie)会整串明文打出。
            # 改为默认全掩码,只有 SECRETS_PLAINTEXT_KEYS 白名单里的非机密键明文。
            shown = {k: (v if k in SECRETS_PLAINTEXT_KEYS else _mask_secret(v))
                     for k, v in sec.items()}
            print(json.dumps(shown, ensure_ascii=False, indent=2))
        else:
            cmd_secrets_init()
    elif args.command == "nginx":
        nginx_install(args.remote_port)
        upload_bootstrap(args.remote_port)
    elif args.command == "upload":
        upload_bootstrap(args.remote_port)
    elif args.command == "push":
        cmd_push(args.action, args.system)
    elif args.command == "totp":
        st = read_state()
        recovery_codes = []
        if args.totp_action == "enable":
            st, recovery_codes = totp_set_with_recovery(True)
            print("2FA 已启用")
        elif args.totp_action == "disable":
            st = totp_set(False)
            print("2FA 已禁用(所有会话已踢下线)")
        elif args.totp_action == "reset":
            st, recovery_codes = totp_set_with_recovery(True, reset=True)
            print("2FA 密钥已重置(旧密钥与全部会话失效)")
        elif args.totp_action == "uri":
            if not st.get("totp_secret"):
                raise SystemExit("尚无 2FA 密钥;先 enable")
            print(totp_uri(st["totp_secret"], _totp_account_hint()))
            print("base32 密钥: %s" % st["totp_secret"])
        else:
            print("2FA 状态:", "已启用" if st.get("totp_enabled") else "未启用")
            if st.get("totp_secret"):
                print(totp_uri(st["totp_secret"], _totp_account_hint()))
        if recovery_codes:
            print("一次性恢复码（仅显示这一次，请离线保存；每个只能使用一次）：")
            for _code in recovery_codes:
                print("  %s" % _code)
            print("当前剩余恢复码: %d 个" % totp_recovery_remaining_in_state(st))


if __name__ == "__main__":
    main()
