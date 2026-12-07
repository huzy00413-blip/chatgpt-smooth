# ChatGPT Smooth Lite

ChatGPT 网页版流畅度增强用户脚本（纯净版）。

## 功能

- **长对话虚拟化** — 基于 `content-visibility`，离屏消息跳过渲染，长会话不再卡顿
- **流式期间硬暂停** — 检测到正在生成时冻结所有 DOM 操作，避免与 React 重渲染冲突
- **锚点补偿** — 折叠/展开前后保持滚动位置不跳
- **代码块折叠与复制** — 超长代码块自动折叠，一键复制
- **页内搜索** — 搜索当前对话，点击结果跳转
- **导出 Markdown / 纯文本** — 可拖动、可收起的悬浮按钮
- **生成保活** — 生成期间屏幕常亮 + 静音音频防后台节流，减少切后台断流

## 安装

1. 浏览器安装 [Tampermonkey](https://www.tampermonkey.net/)（篡改猴）
2. 新建脚本，粘贴 `cgpt-smooth-lite.user.js` 全部内容
3. 保存后刷新 chatgpt.com

## 运行时调参

浏览器控制台：

```js
__cgpt.show()                    // 查看当前配置
__cgpt.set({ keepTurns: 30 })    // 修改保留轮数
__cgpt.stats()                   // 查看折叠统计
__cgpt.expandAll()               // 临时全部展开
__cgpt.collapse()                // 恢复折叠
```

## 关键参数

| 参数 | 默认 | 说明 |
|---|---|---|
| keepTurns | 20 | 保留最近 N 轮不折叠 |
| keepViewports | 3 | 总高超过视口 N 倍才启用 |
| mode | 'cv' | cv = content-visibility / hide / detach |
| hardPause | true | 流式期间冻结 DOM 操作 |
| codeFoldHeight | 420 | 代码块折叠阈值 (px) |

## 许可

MIT
