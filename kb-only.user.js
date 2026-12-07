// ==UserScript==
// @name         ChatGPT Keyboard Fix (for Pull Tab Fullscreen)
// @name:zh-CN   ChatGPT 键盘遮挡修复（配合 Pull Tab 全屏）
// @namespace    local.cgpt.kbonly
// @version      1.2.4
// @description  Lifts the ChatGPT composer above the soft keyboard; includes a floating button to toggle fullscreen (Edge/Android, no extension needed)
// @description:zh-CN 软键盘遮挡输入框的修复；自带悬浮全屏按钮（Edge/安卓不用装扩展），火狐仍可用 Pull Tab
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  if (window.__cgpt_kbfix) return;   // 防重复注入
  window.__cgpt_kbfix = true;

  const CFG = {
    kbRatio: 0.44,   // 回退估算：键盘高/布局视口高（实测 200/454）
    kbFixed: 0,      // 已知精确键盘高度则填 px，0=自动
    minKB: 60,
    gap: 8,
    fsButton: true   // 自带悬浮全屏按钮（Edge/安卓用；火狐用 Pull Tab 的可改成 false）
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
    .cgpt-kb-animate { transition: transform 120ms ease-out !important; }
    @media (prefers-reduced-motion: reduce) {
      .cgpt-kb-animate { transition: none !important; }
    }
  `;
  (document.head || document.documentElement).appendChild(st);
  const rect = el => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    try { return el.getBoundingClientRect(); } catch (e) { return null; }
  };
  /* ---- 定位输入框容器（兼容 textarea 与 contenteditable） ---- */
  function findComposer() {
    const ta = (isInput(document.activeElement) && document.activeElement)
      || document.querySelector('#prompt-textarea')
      || [...document.querySelectorAll('main textarea, main [contenteditable="true"], textarea, [contenteditable="true"]')]
        .filter(el => rect(el)?.width).at(-1);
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
    const canScroll = el => !!el && el.clientHeight > 0
      && el.scrollHeight > el.clientHeight + 2
      && /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY);
    const logs = [...document.querySelectorAll('[role="log"]')].filter(canScroll);
    const chatLog = logs.filter(el => !composer || !composer.contains(el))
      .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    if (chatLog) return chatLog;
    const messages = document.querySelectorAll('[data-message-author-role], main article');
    for (let el = messages[messages.length - 1]?.parentElement; el; el = el.parentElement) {
      if (canScroll(el)) return el;
    }
    // Dot 的消息列表不一定使用 article，也可能是输入栏的兄弟节点。
    const inputRect = rect(composer);
    if (inputRect) {
      for (let scope = composer.parentElement; scope; scope = scope.parentElement) {
        let best = null, score = -Infinity;
        for (const el of scope.querySelectorAll('div, section, main, [role="log"]')) {
          if (el.contains(composer) || composer.contains(el) || !canScroll(el)) continue;
          const r = rect(el);
          const overlap = Math.min(r.right,inputRect.right) - Math.max(r.left,inputRect.left);
          if (overlap < inputRect.width * .55 || r.height < 120 || r.top >= inputRect.top) continue;
          const value = overlap * r.height - Math.abs(r.bottom - inputRect.top) * 40;
          if (value > score) { best = el; score = value; }
        }
        if (best) return best;
        // 有些布局把固定输入栏也放进同一个滚动容器。
        if (canScroll(scope) && scope.clientHeight >= 120
            && rect(scope)?.top < inputRect.top) return scope;
        if (scope === document.body) break;
      }
    }
    const root = document.scrollingElement;
    return root && root.scrollHeight > root.clientHeight + 2 ? root : null;
  }
  const atBottom = el => !el || el.scrollHeight - el.clientHeight - el.scrollTop < 72;
  let bottomUntil = 0, originalPadding = new WeakMap();
  function pad(el, px) {
    if (!el) return;
    if (px) {
      if (!originalPadding.has(el)) originalPadding.set(el, [
        el.style.getPropertyValue('padding-bottom'), el.style.getPropertyPriority('padding-bottom'),
        parseFloat(getComputedStyle(el).paddingBottom) || 0
      ]);
      el.style.setProperty('padding-bottom', (originalPadding.get(el)[2] + px) + 'px', 'important');
    } else if (originalPadding.has(el)) {
      const [value, priority] = originalPadding.get(el);
      if (value) el.style.setProperty('padding-bottom', value, priority);
      else el.style.removeProperty('padding-bottom');
      originalPadding.delete(el);
    }
  }
  function settleBottom() {
    if (!scroller || performance.now() > bottomUntil) return;
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });
  }
  let previousKeyboardSource = 'none', readingHistory = false;
  let savedScroll = null, pendingScroll = null;
  function scrollSnapshot(el) {
    return el ? { el, top: el.scrollTop, wasAtBottom: el.scrollHeight - el.clientHeight - el.scrollTop < 8 } : null;
  }
  function cancelBottom(event) {
    if (scroller && !scroller.contains(event.target)) return;
    if (composer && composer.contains(event.target)) return;
    bottomUntil = 0;
    if (previousKeyboardSource !== 'none') readingHistory = true;
  }
  function liftInProgress(el) {
    try {
      const value = getComputedStyle(el).transform;
      return value === 'none' ? 0 : -new DOMMatrixReadOnly(value).m42;
    } catch { return parseFloat(el.style.getPropertyValue('--cgpt-kb')) || 0; }
  }
  function startBottomPin() {
    bottomUntil = performance.now() + 1250;
    [40, 120, 300, 600, 1000].forEach(t => setTimeout(schedule, t));
  }
  /* ---- VirtualKeyboard API：唯一能拿真实键盘高度的方式 ---- */
  let vkHeight = 0, vkSupported = false, vkHasReported = false, sizeConfirmed = false;
  try {
    if ('virtualKeyboard' in navigator) {
      navigator.virtualKeyboard.overlaysContent = true;
      navigator.virtualKeyboard.addEventListener('geometrychange', () => {
        vkHasReported = true;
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
    // 三路检测：vk(真实) > size(尺寸收缩，需焦点) > ratio(焦点+估算)
    // size 路径必须 keyboardUp：非全屏下地址栏显隐只改高度，无键盘时也会
    // 让 bySize > 60，不加这道门会误抬。
    const bySize = Math.max(0,
      vvH > 0 ? baseH - vvH - vvTop : 0,
      baseH - docH,
      baseH - innerH
    );
    const layoutH = docH || innerH || baseH;
    const byRatio = CFG.kbFixed > 0 ? CFG.kbFixed : Math.round(layoutH * CFG.kbRatio);
    let kb = 0, src = 'none';
    const keyboardRect = vkSupported ? navigator.virtualKeyboard.boundingRect : null;
    vkHeight = keyboardRect?.height || 0;
    if (vkSupported && vkHeight > 0) { kb = vkHeight; src = 'vk'; }
    else if (keyboardUp && bySize > CFG.minKB) { sizeConfirmed = true; kb = bySize; src = 'size'; }
    else if (keyboardUp && !vkHasReported && !sizeConfirmed) { kb = byRatio; src = 'ratio'; }

    const target = src === 'vk' && keyboardRect.top > 0 ? keyboardRect.top
      : src === 'size' && vvH > 0
        ? Math.min(baseH - kb, vvH + vvTop)
        : baseH - kb;
    return { kb, target, src };
  }

  function apply() {
    raf = null;
    const m = measure();
    const on = m.kb >= CFG.minKB;
    const fullscreen = !!document.fullscreenElement;
    const justOpened = on && previousKeyboardSource === 'none';
    const justClosed = !on && previousKeyboardSource !== 'none';
    const gotGeometry = on && m.src !== 'ratio' && previousKeyboardSource === 'ratio';
    previousKeyboardSource = on ? m.src : 'none';
    if (!composer || !document.contains(composer)) composer = findComposer();
    // 键盘真正打开时独立定位，不依赖用户是否刚进入全屏、或列表是否已在底部。
    if (fullscreen && (justOpened || (gotGeometry && !readingHistory))) {
      if (justOpened) readingHistory = false;
      const next = findScroller();
      if (next && next !== scroller) { pad(scroller, 0); scroller = next; }
      if (justOpened) {
        savedScroll = pendingScroll?.el === scroller ? pendingScroll : scrollSnapshot(scroller);
        pendingScroll = null;
      }
      startBottomPin();
    }
    if (!scroller || !document.contains(scroller)) scroller = findScroller();
    if (composer) {
      composer.classList.toggle('cgpt-kb-animate', fullscreen);
      composer.classList.toggle('cgpt-kb-snap', !fullscreen);
    }
    if (on && composer) {
      // 关键：rect 量到的是「已被 transform 过」的位置。
      // 必须把当前已抬的量加回去，才是未抬时的原始位置，
      // 否则每次重算都会把已抬高度再减一次，来回震荡。
      const applied = fullscreen ? liftInProgress(composer)
        : parseFloat(composer.style.getPropertyValue('--cgpt-kb')) || 0;
      const r = rect(composer);
      let lift = m.kb;
      if (r) {
        const rawBottom = r.bottom + applied;          // 还原成未抬位置
        // 键盘顶必须从满高 baseH 量，不能用当前 layoutH：非全屏时浏览器收到
        // 键盘会自己把布局收小，输入框本已贴在键盘顶上；再用 layoutH - kb 算，
        // 等于把键盘高度算了两次，输入框会被多抬一个键盘高、悬在半空。
        // 全屏时 layoutH 就是 baseH，两种情况用 baseH 都对。
        const target = m.target - CFG.gap;
        const need = rawBottom - target;
        if (need <= 0) {
          lift = 0;                                     // 根本不挡，不抬
        } else if (need <= m.kb + 40) {
          lift = Math.round(need);                      // 只抬到刚好让开
        }
      }
      // 留白量按输入框的上缘算，避免列表确实到底、最后一条却埋在输入框后面。
      const pane = rect(scroller);
      const cover = fullscreen && r && pane
        ? Math.max(0, Math.ceil(Math.min(pane.bottom, m.target) - (r.top + applied - lift) + CFG.gap))
          + Math.max(0, Math.ceil(pane.bottom - m.target))
        : (lift > 0 ? m.kb : 0);
      pad(scroller, cover);
      settleBottom();
      if (lift <= 0) {
        composer.style.setProperty('--cgpt-kb', '0px');
        composer.classList.remove('cgpt-kb-lift');
        setFsBtnVisible(true);
        return;
      }
      composer.style.setProperty('--cgpt-kb', lift + 'px');
      composer.classList.add('cgpt-kb-lift');
      setFsBtnVisible(false);   // 抬起来时会撞上按钮，先藏起来
    } else {
      if (composer) {
        composer.style.setProperty('--cgpt-kb', '0px');
        composer.classList.remove('cgpt-kb-lift');
      }
      const idleComposer = rect(composer), idlePane = rect(scroller);
      const idleOverlap = fullscreen && idleComposer && idlePane
        ? Math.max(0, Math.round(idlePane.bottom - idleComposer.top - liftInProgress(composer))) : 0;
      if (fullscreen && justClosed) {
        const restore = !readingHistory && savedScroll?.el === scroller ? savedScroll : null;
        const current = scroller?.scrollTop || 0;
        pad(scroller, idleOverlap);
        if (scroller) {
          const top = restore ? (restore.wasAtBottom ? scroller.scrollHeight : restore.top) : current;
          scroller.scrollTo({ top, behavior: 'instant' });
        }
        savedScroll = pendingScroll = null;
        bottomUntil = 0;
      } else {
        pad(scroller, idleOverlap);
        settleBottom();
      }
      setFsBtnVisible(true);
    }
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(apply); };

  function isInput(t) {
    return !!(t && t.closest?.('#prompt-textarea, textarea, [contenteditable="true"]'));
  }
  function bind() {
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', schedule, { passive: true });
      vv.addEventListener('scroll', schedule, { passive: true });
    }
    window.addEventListener('resize', schedule, { passive: true });
    // 旋转后视口尺寸整体变化，旧 baseH 会把「高度差」误判成键盘。
    // 必须先清零再重测，否则横屏会误抬、竖屏顶出屏幕。
    const onOrient = () => {
      baseH = 0;
      sizeConfirmed = false;
      composer = null;
      keyboardUp = false;
      vkHeight = 0;
      schedule();
      [80, 200, 450, 800].forEach(t => setTimeout(schedule, t));
    };
    window.addEventListener('orientationchange', onOrient, { passive: true });
    // 部分安卓不触发 orientationchange，用 resize 宽度突变兜底
    let lastW = window.innerWidth;
    window.addEventListener('resize', () => {
      if (Math.abs(window.innerWidth - lastW) > 80) {
        lastW = window.innerWidth;
        onOrient();
      }
    }, { passive: true });
    document.addEventListener('focusin', e => {
      if (isInput(e.target)) {
        keyboardUp = true;
        composer = findComposer();
        if (!scroller) scroller = findScroller();
        if (document.fullscreenElement && previousKeyboardSource === 'none') {
          pendingScroll = scrollSnapshot(scroller);
        } else if (!document.fullscreenElement && atBottom(scroller)) {
          bottomUntil = performance.now() + 1100;
        }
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
        // 允许 240ms 后重算：若键盘实际还开着（尺寸仍收缩），
        // measure() 会走 size 路径继续给出高度，不会误落
        setTimeout(schedule, 240);
        setTimeout(schedule, 600);
      }
    }, { passive: true });
    window.addEventListener('wheel', cancelBottom, { passive:true, capture:true });
    window.addEventListener('touchmove', cancelBottom, { passive:true, capture:true });
    document.addEventListener('fullscreenchange', () => {
      pad(scroller, 0);
      composer?.classList.remove('cgpt-kb-animate');
      savedScroll = pendingScroll = null;
      composer = null;
      scroller = null;
      sizeConfirmed = false;
      keyboardUp = isInput(document.activeElement);
      if (!keyboardUp) baseH = 0;
      // 仅进入全屏时定位到底部；退出不把用户正在阅读的历史强拉回去。
      readingHistory = false;
      if (document.fullscreenElement) startBottomPin();
      else bottomUntil = 0;
      schedule();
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
  /* ---- 自带全屏按钮（v1.2.0：合并了 chatgpt-fs-btn.user.js）---- */
  // Edge/安卓没有 PullTab 扩展，点这个按钮进/出全屏；火狐继续用 PullTab 也行。
  // 按钮只是个开关，和抬升逻辑互不干扰：抬升只认 fullscreenchange 事件，
  // 不管全屏是谁触发的。CFG.fsButton 改成 false 可关掉它。
  let fsBtn = null;
  // 输入框抬起时按钮必须藏起来：按钮定在 top:42%，键盘占比约 44%，
  // 抬起的输入框（尤其是右端的发送按钮）正好撞到按钮上，⛶ 会盖住发送键。
  // 不打字时按钮照常显示，进/出全屏不受影响。
  function setFsBtnVisible(v) {
    if (fsBtn) fsBtn.style.display = v ? '' : 'none';
  }
  function addFsButton() {
    if (!CFG.fsButton || fsBtn || !document.body) return;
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
    // 按钮不抢正在输入的焦点；不主动 focus，以免无键盘时误弹出。
    btn.addEventListener('mousedown', e => {
      if (isInput(document.activeElement)) e.preventDefault();
    });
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

    document.body.appendChild(btn);
    fsBtn = btn;
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { bind(); addFsButton(); }, { once: true });
  } else {
    bind();
    addFsButton();
  }
})();
