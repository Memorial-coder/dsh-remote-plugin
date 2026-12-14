# npm 申诉模板：dsh-plugin-browserctl@1.0.59

用于向 npm（GitHub Support）申诉 2026-11-14 那次发布期扫描拦截，以及被挂起的 GitHub Actions 可信发布连接。

提交前先把这篇看完，按顺序填，别改事实。

## 一、入口

邮件里给的地址：

```
https://support.github.com/support/contact/product-selection/reinstatement-requests/npm-reinstatement-request
```

实测它会 302 到 `help.github.com`，最后落在 GitHub Support 的通用提交页，而且**必须登录 GitHub**。如果 github.com 在你当前网络下解析到 127.0.0.1（学校的 DNS 就会这样），这个页面永远打不开。换手机热点或可用代理再点。

备用入口：`https://support.github.com/contact`，主题选 npm 相关的表单。

主题（Subject）建议直接用：

```
Appeal: dsh-plugin-browserctl@1.0.59 blocked by publish-time scan - dual-use declaration added
```

## 二、英文正文（推荐用这份，直接贴）

```text
Hello npm Support / Trust & Safety,

I am the maintainer (npm account: memorial-coder) of the package
dsh-plugin-browserctl. I would like to appeal the publish-time scan block
on version 1.0.59 and the suspension of the GitHub Actions trusted publisher
connection used to submit it.

Identifiers from the notification:
  Package:                          dsh-plugin-browserctl
  Version:                          1.0.59
  SHA-512:                          Dxz5uI/5d2KynEcvQPBvWhuLuHWnTqdBBHAjytA/9kUGHspwfJxzXO2PZiRS+UJ0HGXoWxF39G+ccpsV7liJLA==
  Reference ID:                     bc056b72-2783-48ca-9f4a-08b4fd0dd360
  Trusted publisher reference ID:    c3815fc7-6d07-4f95-b716-b908898ea18a
  Notification time:                2026-11-14T17:00:21.363Z

Project and provenance
  Source repository: https://github.com/Memorial-coder/dsh-remote-plugin
  Source commit for 1.0.59: 2fb2281968a47922685eee5167209bebf945bfc5 (tag v1.0.59)
  Published by: GitHub Actions, workflow .github/workflows/release.yml, using
  trusted publishing (OIDC). No npm token exists in the repository or in CI
  secrets.

What the package is
  dsh-plugin-browserctl ("DshRemote") is an optional plugin for DeepSeek
  Harness (DSH), a local AI assistant desktop app. It lets the owner of a
  machine open their own DSH web panel from their own phone, through a tunnel
  the user starts explicitly from the DSH sidebar. The product category is
  remote access to one's own machine - the same as ngrok, Tailscale Funnel or
  Cloudflare Tunnel. Nothing is installed, started or registered as a service
  at npm install time; the package has no install hooks at all, and the tunnel
  only starts after a human clicks "start" in the settings panel.

Why I believe it was flagged
  The published tarball intentionally bundles security-adjacent material:
  1. frpc.exe - an unmodified prebuilt FRP client (fast reverse proxy),
     upstream https://github.com/fatedier/frp, version 0.61.1, Windows amd64,
     15627776 bytes,
     sha256 d9a8cf8bc61bd5c8d57a2a4801316a18291f76d45dc5fd8aaf425bd91b57159d.
     Microsoft Defender classifies this upstream binary as PUA:Win32/FRProxy;
     that classification belongs to the FRP project, not to this package.
  2. browserctl.py - a single-file Python gate (standard library only) that
     opens the outbound tunnel, reverse-proxies to the local DSH port on
     127.0.0.1, and enforces TOTP 2FA, device pairing, signed session cookies,
     an IP blacklist and brute-force lockout.
  3. fix-antivirus.ps1 - a user-run helper that adds a Defender exclusion for
     the plugin's own folder so frpc.exe is not blocked. It never runs
     automatically, requires UAC, and never disables real-time protection.

  Taken together, this looks like a remote-access tool that weakens antivirus
  settings. That is a fair heuristic. The intent and the boundaries are
  different, and I have now declared that explicitly.

What I have changed
  The repository now declares dual-use content, per
  https://docs.npmjs.com/policies/dual-use:
  - package.json contains "contentPolicy": { "class": "dual-use" };
  - a plain-text DISCLOSURE file is added to the package root and to the
    published "files" list, describing the dual-use functionality, the
    intended legitimate use, the network behaviour (outbound only, local gate
    bound to 127.0.0.1), what the package explicitly does not do, and how a
    reviewer can verify the bundled binary against upstream;
  - publishing remains 2FA-enforced: OIDC trusted publishing only, no bypass
    tokens.
  The DISCLOSURE text is also attached to this request.

Requests
  1. Please review the finding and, if you agree the package is legitimate
     dual-use content rather than malware, lift the suspension on trusted
     publisher connection c3815fc7-6d07-4f95-b716-b908898ea18a.
  2. If 1.0.59 can be released after review, please release it. If not, I am
     fine with allowing the blocked version to be discarded: the next version
     (1.0.101) will carry the same declaration, and I would like to be able to
     publish that instead.
  3. If any specific file or behaviour is the actual trigger, please tell me
     which one. I am willing to remove or rework it - for example by dropping
     the bundled binary in favour of a user-supplied path, or by removing the
     helper script that adds the antivirus exclusion.

I am not disputing the scan itself. I understand the policy and I am asking
for a review of the classification, with the disclosure now in place.

Thank you,
memorial-coder
https://github.com/Memorial-coder/dsh-remote-plugin
```

## 三、中文版（如果表单里想用母语，或先在群里说明情况）

```text
你好，

我是 dsh-plugin-browserctl 的维护者（npm 账号 memorial-coder）。现就
2026-11-14 发布期扫描拦截 1.0.59、以及随之被挂起的 GitHub Actions 可信发布
连接提出申诉。

标识信息：
  包名              dsh-plugin-browserctl
  版本              1.0.59
  SHA-512           Dxz5uI/5d2KynEcvQPBvWhuLuHWnTqdBBHAjytA/9kUGHspwfJxzXO2PZiRS+UJ0HGXoWxF39G+ccpsV7liJLA==
  Reference ID      bc056b72-2783-48ca-9f4a-08b4fd0dd360
  可信发布参考 ID    c3815fc7-6d07-4f95-b716-b908898ea18a

包是什么：DSH（DeepSeek Harness）的可选插件，作用是让用户通过自己主动开启的
隧道，从自己的手机访问自己电脑上的 DSH 面板。同类产品是 ngrok、Tailscale
Funnel、Cloudflare Tunnel。npm install 不执行任何代码，隧道只能由用户在面板里
手动开启，只从本机向外连。

为什么被判：包里带了未改动的 FRP 客户端 frpc.exe 0.61.1（Defender 归类
PUA:Win32/FRProxy）、做隧道转发与 2FA/设备管理的 Python 网关，以及一个帮用户
给 frpc.exe 加杀软排除项的脚本。合在一起看确实像远程控制工具加关杀软，这点我
理解。

已经做的整改：按 npm 双用途政策声明 contentPolicy（class: dual-use），并在包根
加入纯文本 DISCLOSURE 说明双用途能力、合法用途、网络行为和不做的事情；发布保持
OIDC 可信发布，只用强制 2FA 的通道。

请求：复核这次判定；如确认是合法的双用途内容，请解除可信发布连接的挂起。1.0.59
能放行就放行，不能放行也可以作废，我改发 1.0.101。如果真正的触发点是某个具体
文件或行为，请告诉我，我愿意删掉或改写。

谢谢。
memorial-coder
```

## 四、附件清单（一起提交，缺一个都会来回问）

| 附件 | 从哪来 |
| --- | --- |
| `DISCLOSURE` | 仓库根目录，本次新增 |
| `package.json` | 仓库根目录，含 `contentPolicy` |
| 发布日志 | 该次 Release 运行里「发布到 npm（同步）」那一步的输出 |
| `frpc.exe` 的 sha256 | `Get-FileHash frpc.exe -Algorithm SHA256`，值为 `d9a8cf8b...b57159d` |

## 五、提交前自查

1. 确认申诉里的版本号、SHA-512、两个 Reference ID 与邮件完全一致，抄错会直接被退回。
2. 不要在表单里贴 npm token、CI secret、私钥或用户数据。
3. 说明里不要写“这是误报所以请直接放行”，写“这是双用途内容，已按要求声明，请复核分类”。前者基本会被模板回复打回。
4. 提交后会拿到一个工单号，记下来；后续所有往来都引用它，不要另开新单。
5. 解封不会自动发生，也不会有到期时间；在收到明确回复前，npm 上会一直停在 1.0.51。
