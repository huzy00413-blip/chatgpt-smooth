# Pull Tab Fullscreen + 键盘修复

基于 [Justnotthisway/firefox-pulltab-fullscreen](https://github.com/Justnotthisway/firefox-pulltab-fullscreen) v1.1 的改造版。

## 原版功能

屏幕右侧边缘的拉条，点一下把任意网站切到全屏（隐藏地址栏和任务栏），给移动设备腾出屏幕空间。

- 长按拉条可拖动位置、唤出菜单
- 菜单里 `<->` 切换左右侧
- 菜单里 `<-` 关闭菜单

## 本版改动

**新增：全屏下的软键盘适配。**

原版只调用 `document.documentElement.requestFullscreen()`，不做任何视口干预。而浏览器全屏后软键盘不再收缩布局视口，页面底部被键盘覆盖，ChatGPT 这类底部有输入框的站点，输入框会被整个挡住看不见。

改动只在 `content.js` 末尾追加了一个独立模块（`KEYBOARD OVERLAY FIX`），原逻辑一行未动：

- **三路检测键盘高度**：VirtualKeyboard API（真实值）→ 视口尺寸收缩 → 焦点 + 比例估算
- **只做位移**：给输入框容器加 `transform: translate3d`，不接管定位，不会被 React 重渲染冲掉
- **滚动容器补 padding**：最后一条消息不会被顶到键盘下面看不见
- **全屏切换时重置基准**：进出全屏重新测量

检测优先级在代码里是 `vk` > `size` > `ratio`，可通过 `CFG` 调整比例和固定值。

## 文件

| 文件 | 说明 |
|---|---|
| `manifest.json` | 扩展清单（MV2） |
| `content.js` | 主逻辑 + 键盘修复模块 |
| `pulltab.html/css` | 拉条浮层 |
| `default_popup.*` | 工具栏弹窗 |
| `settings.*` | 设置页 |
| `icon-48.png` | 图标（占位） |
| `pulltab-kbfix.zip` | 打包好的可安装版本 |

## 安装

Firefox 正式渠道只收 AMO 签名的扩展，本地扩展需走临时载入：

1. 地址栏输入 `about:debugging`
2. 选「此 Firefox」
3. 「临时扩展」→「载入临时扩展」
4. 选中本目录的 `manifest.json`

**注意**：临时载入的扩展重启浏览器后失效，需重新载入。长期使用建议提交到 [addons.mozilla.org](https://addons.mozilla.org/developers/) 自签名，或用 Firefox Developer Edition。

## 许可

原项目许可遵循上游仓库。
