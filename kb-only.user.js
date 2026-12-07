// ==UserScript==
// @name         ChatGPT Keyboard Fix (for Pull Tab Fullscreen)
// @name:zh-CN   ChatGPT 键盘遮挡修复（配合 Pull Tab 全屏）
// @namespace    local.cgpt.kbonly
// @version      1.2.2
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
    if (vkSupported && vkHeight > 0) { kb = vkHeight; src = 'vk'; }
    else if (keyboardUp && bySize > CFG.minKB) { kb = bySize; src = 'size'; }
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
      // 关键：rect 量到的是「已被 transform 过」的位置。
      // 必须把当前已抬的量加回去，才是未抬时的原始位置，
      // 否则每次重算都会把已抬高度再减一次，来回震荡。
      const applied = parseFloat(composer.style.getPropertyValue('--cgpt-kb')) || 0;
      const r = rect(composer);
      let lift = m.kb;
      if (r) {
        const rawBottom = r.bottom + applied;          // 还原成未抬位置
        // 键盘顶必须从满高 baseH 量，不能用当前 layoutH：非全屏时浏览器收到
        // 键盘会自己把布局收小，输入框本已贴在键盘顶上；再用 layoutH - kb 算，
        // 等于把键盘高度算了两次，输入框会被多抬一个键盘高、悬在半空。
        // 全屏时 layoutH 就是 baseH，两种情况用 baseH 都对。
        const target = baseH - m.kb - CFG.gap;
        const need = rawBottom - target;
        if (need <= 0) {
          lift = 0;                                     // 根本不挡，不抬
        } else if (need <= m.kb + 40) {
          lift = Math.round(need);                      // 只抬到刚好让开
        }
      }
      if (lift <= 0) {
        composer.style.setProperty('--cgpt-kb', '0px');
        composer.classList.add('cgpt-kb-snap');
        composer.classList.remove('cgpt-kb-lift');
        if (scroller) scroller.style.removeProperty('padding-bottom');
        setFsBtnVisible(true);
        return;
      }
      composer.style.setProperty('--cgpt-kb', lift + 'px');
      composer.classList.remove('cgpt-kb-snap');
      composer.classList.add('cgpt-kb-lift');
      if (scroller) scroller.style.setProperty('padding-bottom', m.kb + 'px', 'important');
      setFsBtnVisible(false);   // 抬起来时会撞上按钮，先藏起来
    } else {
      if (composer) {
        composer.classList.add('cgpt-kb-snap');
        composer.style.setProperty('--cgpt-kb', '0px');
        requestAnimationFrame(() => composer && composer.classList.remove('cgpt-kb-lift'));
      }
      if (scroller) scroller.style.removeProperty('padding-bottom');
      setFsBtnVisible(true);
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
    // 旋转后视口尺寸整体变化，旧 baseH 会把「高度差」误判成键盘。
    // 必须先清零再重测，否则横屏会误抬、竖屏顶出屏幕。
    const onOrient = () => {
      baseH = 0;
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
