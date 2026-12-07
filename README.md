# ChatGPT Smooth Lite

ChatGPT 网页版体验增强工具集。三个独立部件，按需选用。

## 一、流畅度脚本（用户脚本）

`cgpt-smooth-lite.user.js`

长对话虚拟化、流式期间硬暂停、锚点补偿、代码块折叠复制、页内搜索、Markdown/纯文本导出、生成保活。

**安装**：浏览器装 Tampermonkey（篡改猴），打开下面的链接，自动弹出安装页：

```
https://raw.githubusercontent.com/huzy00413-blip/chatgpt-smooth/main/cgpt-smooth-lite.user.js
```

**运行时调参**（浏览器控制台）：

```js
__cgpt.show()                    // 查看当前配置
__cgpt.set({ keepTurns: 30 })    // 修改保留轮数
__cgpt.stats()                   // 查看折叠统计
__cgpt.expandAll()               // 临时全部展开
__cgpt.collapse()                // 恢复折叠
```

**关键参数**

| 参数 | 默认 | 说明 |
|---|---|---|
| keepTurns | 20 | 保留最近 N 轮不折叠 |
| keepViewports | 3 | 总高超过视口 N 倍才启用 |
| mode | 'cv' | cv = content-visibility / hide / detach |
| hardPause | true | 流式期间冻结 DOM 操作 |
| codeFoldHeight | 420 | 代码块折叠阈值 (px) |

## 二、键盘修复脚本（用户脚本）

`kb-only.user.js`

修复全屏模式下软键盘遮挡 ChatGPT 输入框的问题。配合 Pull Tab Fullscreen 使用效果最佳。

**原理**：浏览器全屏后软键盘不再收缩布局视口，页面底部被键盘覆盖。脚本用三路信号检测键盘高度（VirtualKeyboard API → 视口尺寸收缩 → 焦点+比例估算），给输入框容器加 `transform: translate3d` 上浮。

**v1.1.0 修复**

- 旋转屏幕时误把高度差当键盘（原来 `baseH` 只增不减）→ `orientationchange` 及宽度突变时重置基准
- 抬升量越算越偏：`rect` 量到的是已 transform 后的位置 → 计算前把已抬量加回去还原原始位置
- 输入框本来就不挡时仍抬满 → `need <= 0` 时不抬
- 补 `@noframes`，避免 iframe 内重复执行

**已知限制**：火狐安卓没有 VirtualKeyboard API，真实高度靠视口收缩检测；若检测不到，用 `CFG.kbFixed` 填实测值最稳。`transform` 可能影响输入框内弹出菜单的绝对定位。

**安装**：

```
https://raw.githubusercontent.com/huzy00413-blip/chatgpt-smooth/main/kb-only.user.js
```

页面无任何多余 UI，装上即生效。

## 三、全屏扩展（Pull Tab Fullscreen 改造版）

`fullscreen/`

基于 [Justnotthisway/firefox-pulltab-fullscreen](https://github.com/Justnotthisway/firefox-pulltab-fullscreen) v1.1，在 `content.js` 末尾追加了键盘修复模块，原逻辑一行未动。

**原版安装**（推荐日常使用，持久生效）：

```
https://addons.mozilla.org/zh-CN/android/addon/pulltab-fullscreen/
```

**改造版安装**（需临时载入，重启失效）：

1. 下载 `fullscreen/pulltab-kbfix.zip` 解压
2. 地址栏输入 `about:debugging`
3. 「临时扩展」→「载入临时扩展」→ 选 `manifest.json`

长期使用建议提交 [addons.mozilla.org](https://addons.mozilla.org/developers/) 自签名。

**Edge / 安卓替代方案（用户脚本）**：

PullTab 是火狐扩展，装不到 Edge 上。`chatgpt-fs-btn.user.js` 是等价的全屏按钮（点一下进全屏、再点退出），Edge 安卓装 Tampermonkey 就能用，配 `kb-only.user.js` 同一套键盘抬升。

**安装**：
```
https://raw.githubusercontent.com/huzy00413-blip/chatgpt-smooth/main/chatgpt-fs-btn.user.js
```

## 组合建议

- **只要流畅度** → 装 `cgpt-smooth-lite.user.js`
- **要全屏 + 键盘不挡** → 装 AMO 原版 Pull Tab + `kb-only.user.js`
- **要全屏 + 键盘不挡（Edge）** → 装 `chatgpt-fs-btn.user.js` + `kb-only.user.js`
- 两个用户脚本可以同时装，互不冲突

## 许可

MIT（`fullscreen/` 目录遵循上游许可）
