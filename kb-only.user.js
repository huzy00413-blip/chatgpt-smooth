// ==UserScript==
// @name         ChatGPT Keyboard Fix (for Pull Tab Fullscreen)
// @name:zh-CN   ChatGPT 键盘遮挡修复（配合 Pull Tab 全屏）
// @namespace    local.cgpt.kbonly
// @version      1.0.0
// @description  Lifts the ChatGPT composer above the soft keyboard when fullscreen freezes viewport sizes
// @description:zh-CN 全屏时软键盘遮挡输入框的修复，配合 Pull Tab 全屏使用
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  if (window.__cgpt_kbfix) return;   // 防重复注入
  window.__cgpt_kbfix = true;

  const CFG = {
    kbRatio: 0.44,   // 回退估算：键盘高/布局视口高（实测 200/454）
    kbFixed: 0,      // 已知精确键盘高度则填 px，0=自动
    minKB: 60,
    gap: 8
  };

  /* ---- 样式：只做位移，不接管定位 ---- */
  const st = document.createElement('style');
  st.textContent = `
    .cgpt-kb-lift {
      transform: translate3d(0, calc(-1 * var(--cgpt-kb, 0px)), 0) !important;
      transition: transform .14s cubic-bezier(.2,.8,.2,1) !important;
      will-change: transform;
    }
    .cgpt-kb-lift.cgpt-kb-snap { transition: none !important; }
  `;
  (document.head || document.documentElement).appendChild(st);

  const rect = el => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    try { return el.getBoundingClientRect(); } catch (e) { return null; }
  };

  /* ---- 定位输入框容器（兼容 textarea 与 contenteditable） ---- */
  function findComposer() {
    const ta = document.querySelector(
      '#prompt-textarea, div[contenteditable="true"], textarea[data-id], form textarea, textarea'
    );
    if (!ta) return null;
    let el = ta;
    for (let i = 0; i < 8 && el.parentElement; i++) {
      el = el.parentElement;
      if (el === document.documentElement || el === document.body) break;
      const r = rect(el);
      if (!r || !r.width) continue;
      if (r.width > innerWidth * 0.5 && el.querySelector('button')) return el;
    }
    return ta.closest('form') || ta.parentElement || ta;
  }

  function findScroller() {
    const arts = document.querySelectorAll('[data-message-author-role], article');
    if (!arts.length) return null;
    let el = arts[0].parentElement;
    for (let i = 0; i < 30 && el; i++) {
      const cs = getComputedStyle(el);
      if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') return el;
      el = el.parentElement;
    }
    return null;
  }

  /* ---- VirtualKeyboard API：唯一能拿真实键盘高度的方式 ---- */
  let vkHeight = 0, vkSupported = false;
  try {
    if ('virtualKeyboard' in navigator) {
      navigator.virtualKeyboard.overlaysContent = true;
      navigator.virtualKeyboard.addEventListener('geometrychange', () => {
        const b = navigator.virtualKeyboard.boundingRect;
        vkHeight = b && b.height ? b.height : 0;
        schedule();
      });
      vkSupported = true;
    }
  } catch (e) { /* ignore */ }

  /* ---- 状态 ---- */
  let baseH = 0, keyboardUp = false;
  let composer = null, scroller = null, raf = null;

  function measure() {
    const vv = window.visualViewport;
    const innerH = window.innerHeight || 0;
    const docH = document.documentElement.clientHeight || 0;
    const vvH = vv ? vv.height : 0;
    const vvTop = vv ? (vv.offsetTop || 0) : 0;
    const full = Math.max(innerH, docH, vvH);
    if (full > baseH) baseH = full;
    if (!baseH) baseH = full;

    // 三路检测：vk(真实) > size(尺寸收缩) > ratio(焦点+估算)
    const bySize = Math.max(0,
      vvH > 0 ? baseH - vvH - vvTop : 0,
      baseH - docH,
      baseH - innerH
    );
    const layoutH = docH || innerH || baseH;
    const byRatio = CFG.kbFixed > 0 ? CFG.kbFixed : Math.round(layoutH * CFG.kbRatio);

    let kb = 0, src = 'none';
    if (vkSupported && vkHeight > 0) { kb = vkHeight; src = 'vk'; }
    else if (bySize > CFG.minKB) { kb = bySize; src = 'size'; }
    else if (keyboardUp) { kb = byRatio; src = 'ratio'; }

    return { kb, src, bySize, byRatio, layoutH, vvH };
  }

  function apply() {
    raf = null;
    const m = measure();
    const on = m.kb >= CFG.minKB;

    if (!composer || !document.contains(composer)) composer = findComposer();
    if (!scroller || !document.contains(scroller)) scroller = findScroller();

    if (on && composer) {
      const r = rect(composer);
      let lift = m.kb;
      if (r) {
        const target = m.layoutH - m.kb - CFG.gap;
        const need = r.bottom - target;
        if (need > 0 && need <= m.kb + 40) lift = Math.round(need);
      }
      composer.style.setProperty('--cgpt-kb', lift + 'px');
      composer.classList.remove('cgpt-kb-snap');
      composer.classList.add('cgpt-kb-lift');
      if (scroller) scroller.style.setProperty('padding-bottom', m.kb + 'px', 'important');
    } else {
      if (composer) {
        composer.classList.add('cgpt-kb-snap');
        composer.style.setProperty('--cgpt-kb', '0px');
        requestAnimationFrame(() => composer && composer.classList.remove('cgpt-kb-lift'));
      }
      if (scroller) scroller.style.removeProperty('padding-bottom');
    }
  }

  const schedule = () => { if (!raf) raf = requestAnimationFrame(apply); };

  function isInput(t) {
    return !!t && (
      t.tagName === 'TEXTAREA' ||
      t.id === 'prompt-textarea' ||
      t.isContentEditable ||
      (t.closest && !!t.closest('#prompt-textarea, form'))
    );
  }

  function bind() {
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', schedule, { passive: true });
      vv.addEventListener('scroll', schedule, { passive: true });
    }
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('orientationchange', schedule, { passive: true });

    document.addEventListener('focusin', e => {
      if (isInput(e.target)) {
        keyboardUp = true;
        composer = findComposer();
        schedule();
        [30, 100, 200, 350, 550, 800, 1100, 1500].forEach(d => setTimeout(schedule, d));
      }
    }, { passive: true });

    document.addEventListener('focusout', e => {
      if (isInput(e.target)) {
        keyboardUp = false;
        vkHeight = 0;
        [50, 160, 320].forEach(d => setTimeout(schedule, d));
      }
    }, { passive: true });

    document.addEventListener('pointerdown', e => {
      if (keyboardUp && (!composer || !composer.contains(e.target))) {
        keyboardUp = false;
        setTimeout(schedule, 240);
      }
    }, { passive: true });

    // Pull Tab 进出全屏时重算基准
    document.addEventListener('fullscreenchange', () => {
      baseH = 0; composer = null; scroller = null; keyboardUp = false;
      [0, 120, 300, 600].forEach(t => setTimeout(schedule, t));
    }, { passive: true });

    setInterval(() => {
      if (!composer || !document.contains(composer)) {
        composer = findComposer();
        schedule();
      }
      if (keyboardUp) {
        const ae = document.activeElement;
        const inComposer = !!(ae && composer && composer.contains(ae));
        const isField = !!(ae && (ae.tagName === 'TEXTAREA' || ae.isContentEditable));
        if (!inComposer && !isField) { keyboardUp = false; schedule(); }
      }
    }, 1000);

    schedule();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind, { once: true });
  } else {
    bind();
  }
})();
