# dsh-resize-hotzones

DSH Web GUI 的两个拖拽热区（拉侧边栏、拉对话内容宽度）都是不可见的窄条，鼠标很难划到：

| 热区 | 宿主实现 | 原宽 | 本插件改为 |
|---|---|---|---|
| 侧边栏 / 右栏分隔条 | `ui-layout` AppFrame `.handle`（`div[data-side=sidebar|rightbar]`） | 8px | 22px（保持骑在边界上）+ 悬停胶囊提示 |
| 对话内容宽度把手 | `ui-conversation` ConversationRoot `.widthHandle`（`div[data-width-handle]`） | 10px，与内容列边缘隔 24px 空隙 | 24px，**位置宿主自管（24px 间隙 + 会话面板 inset 跟随，v1.2.0）** |

实现：纯客户端 decoration，`apply()` 往 `document.head` 插一条 `<style id="dsh-resize-hotzones">`，全部用 `data-*` 属性选择器（不依赖 CSS Modules 哈希类名），`!important` 覆盖宿主样式。不改宿主 JS、不碰任何布局求解逻辑，拖拽行为（pointer capture、rAF、localStorage 偏好）全部保持宿主原样。

**⚠️ 宽度把手的 24px 间隙不能取消（2026-11-23 用户实测反馈）**：那段空隙是用户「从文本外侧起手框选多行」的选区起手区。v1.0.0 曾把把手改成贴住内容列边缘，结果选区起手全部误触成拖拽缩放。正确做法 = 位置保持宿主原样，只把条加宽；选区起手区 `[列边缘, 列边缘+24px]` 必须无把手元素（已用 elementFromPoint + 真实拖拽验证：框选成功选中文本、无缩放发生）。

悬停胶囊用主题的滚动条色（`--dsw-alias-scrollbar-bg-l1`，带灰度回退），只在指针进入热区或拖拽中显示 3px 竖条。

## v1.1.0（2026-12-06）：贴边滚动条冲突修复

**用户反馈**：加宽后的分隔把手把贴边滚动条全盖住了——按滚动条变成拖侧边栏宽度。

**机制（probe 实锤）**：两根分隔条的滚动条侧各贴着一条竖向滚动条（左侧栏列表的自绘 `quietBars` 滚动条贴左 divider 左侧；会话区滚动条贴右 divider 左侧，右栏打开时主区滚动条 rect.right==divider x）。原生/自绘滚动条只有当该点最顶层命中目标是滚动容器本身（或其自绘条元素）时才接管指针；把手是 z-index 11 的覆盖层，v1.0.0 的骑跨式 22px（margin-left -11px）把边界两侧各 11px 全盖住 → 滚动条一个事件都收不到（连 hover 拇指高亮都没有）。

**修法**：`margin-left: 0`（22px 整体锚到无滚动条一侧——左把手进会话区、右把手进面板）+ `clip-path: inset(64px 0 44px 0)`（把顶栏按钮行和面板底部横向滚动条左端从热区抠掉，divider 边缘家具保持可点）+ 悬停胶囊改 `left:-1.5px; top:72px; bottom:52px` 继续骑在边界上做视觉提示（pointer-events:none 纯装饰）。

**验证（playwright 探针 + 自签 cookie，2026-12-06 实测）**：
- 修复前 elementFromPoint 在滚动条区 [divider-8, divider-2] 全命中把手；修复后 [-8,-3] 命中 listArea、[-2] 命中 quietBars 本体、[0,+6] 命中把手（热区健在）；
- 顶栏区 (divider+10, y=30/45) 命中 HEADER/scrollBody 而非把手（clip 生效）；
- 真实 mouse 拖拽：+40px 侧栏变宽、拖回还原（ml=0 下拖拽行为不变，宿主内联 left 随动）。

## v1.2.0（2026-12-16）：宽度把手不随「会话面板」偏移

**用户反馈**：更新后右上角多了「显示和隐藏会话面板」（环境 / 子智能体 / 后台任务）。面板一打开，聊天界面往左挪，但宽度拖拽把手不挪——左把手嵌进文字里了。

**机制（asar 源码 + 探针实锤，1600×900）**：新版宿主 ConversationRoot 有了端部留位轴：面板停靠时请求 `--dsh-chat-end-reserve`，body 换算出 `--dsh-chat-end-inset`（实测 227.8px）给 scrollport 加 `padding-inline-end`，正文列左移 inset/2；宿主自己的 `.widthHandle` 定位公式带 `± inset/2` 跟随项。插件 v1.0.x 却用 `!important` 把 left/right 钉在无 inset 的老公式上 → 正文动了、把手不动：左把手陷进正文 69px，右把手 [1386,1410] 整个浮在面板 [1285,1585] 上。

**修法**：删掉 left/right 两条钉死规则——位置交还宿主（24px 间隙、面板/窗口跟随全部免费获得，v1.0.0 的选区起手区教训也因此天然保住）；插件只保留 width 10→24px 的加宽，钳制公式补上 inset 项（左 `(100%-inset-w)/2-24-8`，右 `(100%+inset-w)/2-24-8`），面板收起时 inset=0 退化为原行为。

**验证（矩阵全过，playwright + 自签 cookie 实测）**：
- 面板开：左把手右缘 379.7（正文左缘 402.7，间隙恢复；修复前 [469.6,493.6] 陷文 69px）、右把手 [1272.5,1296.5]（修复前 [1386.4,1410.4]）；面板关：与修复前逐位一致（无回归）；
- 两态 elementFromPoint 把手中心均命中把手本体；
- 面板左缘 8px 是 padding、可交互内容自 x=1299 起，行按钮叠在把手上方（点击不受影响），把手外缘压面板留白 11.5px 属可接受残留；
- 空隙起手（x=390，即把手右缘与正文左缘之间）真实 mouse 拖拽选中 72 字符；
- 拖把手 −40px：`data-dragging` 生效、偏好提交 844.8→884.8（面板开时 scale=1，数值精确）。

## 安装 / 生效

- 安装进 profile 后：client 半需要页面重建一次（点一次 DSH 的刷新按钮，或刷新浏览器页面）。
- 卸载：移除插件后再刷新页面即可，无残留（style 节点随 ctx.effect 清理）。
