// ==UserScript==
// @name         ChatGPT Fullscreen Button (Edge/Android, replaces PullTab)
// @name:zh-CN   ChatGPT 全屏按钮（Edge/安卓，替代 PullTab）
// @namespace    local.cgpt.fsbtn
// @version      1.0.0
// @description  Floating button to toggle fullscreen on ChatGPT. Pairs with kb-only.user.js (keyboard lift), which only listens for fullscreenchange.
// @description:zh-CN  ChatGPT 全屏悬浮按钮，替代火狐的 PullTab 扩展；配合 kb-only.user.js 的键盘抬升使用。
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  'use strict';
  if (window.__cgpt_fsbtn) return;   // 防重复注入
  window.__cgpt_fsbtn = true;

  const btn = document.createElement('button');
  btn.id = 'cgpt-fs-btn';
  btn.textContent = '⛶';
  btn.title = '全屏 / 退出全屏';
  btn.setAttribute('aria-label', '切换全屏');
  btn.style.cssText = [
    'position:fixed',
    'right:0',
    'top:42%',
    'z-index:2147483647',
    'width:34px',
    'height:64px',
    'border:1px solid rgba(127,127,127,.4)',
    'border-right:0',
    'border-radius:8px 0 0 8px',
    'background:rgba(127,127,127,.18)',
    'color:inherit',
    'font-size:18px',
    'cursor:pointer',
    'opacity:.7',
    'padding:0',
  ].join(';');

  btn.addEventListener('click', () => {
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch (e) { /* ignore */ }
  });

  // 全屏时淡一点，别挡内容；退出恢复
  document.addEventListener('fullscreenchange', () => {
    btn.style.opacity = document.fullscreenElement ? '.3' : '.7';
  });

  (document.body || document.documentElement).appendChild(btn);
})();
