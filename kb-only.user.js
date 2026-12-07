// ==UserScript==
// @name         ChatGPT Keyboard Fix (for Pull Tab Fullscreen)
// @name:zh-CN   ChatGPT 键盘遮挡修复（配合 Pull Tab 全屏）
// @namespace    local.cgpt.kbonly
// @version      1.3.0-beta.1
// @description  Optional fullscreen control and measured keyboard adaptation for ChatGPT.
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
(() => {
  'use strict';
  if (window.__cgpt_kbfix) return;
  window.__cgpt_kbfix = true;

  const INPUT = '#prompt-textarea, [data-testid="composer-text-input"], textarea, [contenteditable="true"]';
  const LOG = '[data-app-action-timeline-scroll], [role="log"]';
  const MESSAGE = '[data-message-author-role], [data-message-id], [data-testid^="conversation-turn-"]';
  const vv = window.visualViewport;
  const vk = navigator.virtualKeyboard;

  // Fullscreen is only a user-initiated toggle. Never intercept the file picker.
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'cgpt-fs-btn';
  button.style.cssText = 'position:fixed;z-index:2147483000;right:4px;top:42%;width:32px;height:36px;border:0;border-radius:8px;background:#333;color:white;font:18px sans-serif;opacity:.65';
  button.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (error) { console.debug('[ChatGPT fullscreen]', error.name); }
  });
  function label() {
    const fullscreen = Boolean(document.fullscreenElement);
    button.textContent = fullscreen ? '×' : '⛶';
    button.setAttribute('aria-label', fullscreen ? '退出全屏' : '进入全屏');
  }
  if (document.fullscreenEnabled) { document.body.append(button); label(); }

  const max = el => Math.max(0, el.scrollHeight - el.clientHeight);
  const reverse = el => getComputedStyle(el).flexDirection === 'column-reverse' &&
    ['flex', 'inline-flex'].includes(getComputedStyle(el).display);
  const distance = el => reverse(el) ? Math.max(0, -el.scrollTop) : Math.max(0, max(el) - el.scrollTop);
  const go = (el, top) => {
    if (Math.abs(el.scrollTop - top) > 1) el.scrollTo({ top, behavior: 'instant' });
  };
  const tail = el => go(el, reverse(el) ? 0 : max(el));
  const visible = el => !!el?.isConnected && el.getBoundingClientRect().width > 0;
  const canScroll = el => visible(el) && el.clientHeight > 100 &&
    /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY);

  function locate(input) {
    if (!visible(input)) return null;
    const form = input.closest('form, [data-testid="composer"]');
    if (visible(form) && form.getBoundingClientRect().height <= 260) return form;
    // Some chats use a contenteditable inside a toolbar rather than a form.
    for (let p = input.parentElement, n = 0; p && n < 5; p = p.parentElement, n++) {
      const box = p.getBoundingClientRect();
      if (box.height > 260) break;
      if (box.width > innerWidth * .55 && p.querySelector('button')) return p;
    }
    return input.matches('#prompt-textarea, [data-testid="composer-text-input"]') ? input : null;
  }

  function locatePane(form) {
    const cb = form.getBoundingClientRect();
    const overlap = el => {
      if (!canScroll(el) || form.contains(el)) return 0;
      const b = el.getBoundingClientRect();
      const width = Math.min(b.right, cb.right) - Math.max(b.left, cb.left);
      return b.top < cb.top && width >= cb.width * .55 ? width * b.height : 0;
    };
    const ranked = [...document.querySelectorAll(LOG)].map(el => [el, overlap(el)])
      .filter(([, score]) => score).sort((a, b) => b[1] - a[1]);
    if (ranked.length) return ranked[0][0];
    for (const msg of [...document.querySelectorAll(MESSAGE)].reverse().slice(0, 12)) {
      for (let p = msg.parentElement; p && p !== document.body; p = p.parentElement) {
        if (overlap(p) && max(p) > 1) return p;
      }
    }
    // Dot fallback: a wide, internal scroller beside the composer, not body or sidebar.
    for (let p = form.parentElement; p && p !== document.body; p = p.parentElement) {
      const ranked = [...p.children].filter(el => !el.contains(form) && max(el) > 2)
        .map(el => [el, overlap(el)]).filter(([, score]) => score).sort((a, b) => b[1] - a[1]);
      if (ranked.length) return ranked[0][0];
    }
    return null;
  }

  function rows(pane, form) {
    const marked = [...pane.querySelectorAll(MESSAGE)]
      .filter(el => !el.parentElement?.closest(MESSAGE) || !pane.contains(el.parentElement.closest(MESSAGE)));
    return (marked.length ? marked : [...pane.children]).filter(el =>
      !el.contains(form) && !form.contains(el) && visible(el) && el.getBoundingClientRect().height > 1);
  }
  function snapshot(pane, form) {
    if (!pane) return null;
    const box = pane.getBoundingClientRect();
    const candidates = rows(pane, form).map(el => [el, el.getBoundingClientRect().top, el.getBoundingClientRect().bottom])
      .filter(([, top, bottom]) => bottom > box.top + 1 && top < box.bottom)
      .sort((a, b) => a[1] - b[1]);
    return { pane, edge: distance(pane) <= 8, raw: pane.scrollTop, row: candidates[0]?.[0], y: candidates[0]?.[1] };
  }
  function restorePosition(saved, pane, form) {
    if (!saved || saved.pane !== pane) return;
    if (saved.edge) return tail(pane);
    if (saved.row && pane.contains(saved.row) && !form.contains(saved.row)) {
      go(pane, pane.scrollTop + saved.row.getBoundingClientRect().top - saved.y);
    } else go(pane, saved.raw);
  }

  // Do not opt the host site into overlaysContent. If neither viewport nor
  // VirtualKeyboard reports a change, there is no measured adjustment to make.
  function screen() {
    const layout = document.documentElement.clientHeight || innerHeight;
    const visibleBottom = vv ? Math.min(layout, vv.offsetTop + vv.height) : layout;
    const keyboard = vk?.boundingRect;
    const known = keyboard?.height > 0 && keyboard.top > 0 && keyboard.top < layout;
    return { b: known ? Math.min(visibleBottom, keyboard.top) : visibleBottom, known };
  }

  function saveStyle(el, name) {
    return [el.style.getPropertyValue(name), el.style.getPropertyPriority(name)];
  }
  function restoreStyle(el, name, saved) {
    if (!el || !saved) return;
    if (saved[0]) el.style.setProperty(name, saved[0], saved[1]);
    else el.style.removeProperty(name);
  }
  let frame = 0, form = null, pane = null, lift = 0, pad = 0, padBase = 0;
  let translateStyle, padStyle, baseline = 0, opened = false, intent = false;
  let beforeFocus = null, beforeKeyboard = null, follow = false, initialTail = false;
  let paneWidth = 0, lastGeometry = "";

  function setLift(px) {
    if (!form || px === lift) return;
    if (px) {
      if (!translateStyle) {
        if (getComputedStyle(form).translate !== 'none') return; // don't replace host positioning
        translateStyle = saveStyle(form, 'translate');
      }
      form.style.setProperty('translate', `0 -${px}px`, 'important');
    } else {
      restoreStyle(form, 'translate', translateStyle);
      translateStyle = null;
    }
    lift = px;
  }
  function setPad(px) {
    if (!pane || px === pad) return;
    if (px) {
      if (!padStyle) {
        padStyle = saveStyle(pane, 'padding-bottom');
        padBase = Number.parseFloat(getComputedStyle(pane).paddingBottom) || 0;
      }
      pane.style.setProperty('padding-bottom', `${padBase + px}px`, 'important');
    } else {
      restoreStyle(pane, 'padding-bottom', padStyle);
      padStyle = null;
    }
    pad = px;
  }

  function activeForm() {
    const exact = locate(document.querySelector('#prompt-textarea, [data-testid="composer-text-input"]'));
    if (exact) return exact;
    const focused = document.activeElement?.closest?.(INPUT);
    const candidate = focused?.closest('main, [role="main"]') && locate(focused);
    return candidate || locate(document.querySelector('main [contenteditable="true"], main textarea'));
  }
  function schedule() {
    if (document.fullscreenElement && !frame) frame = requestAnimationFrame(adapt);
  }
  function onGeometry() {
    if (!document.fullscreenElement) return;
    const {b, known} = screen();
    const key = [Math.round(b), known, innerWidth, vv?.scale ?? 1].join(':');
    if (key === lastGeometry) return;
    lastGeometry = key;
    schedule();
  }
  const composerResize = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => { if (opened) schedule(); }) : null;
  function adapt() {
    frame = 0;
    if (!document.fullscreenElement) return;
    const nextForm = activeForm();
    if (nextForm !== form || (pane && !pane.isConnected)) {
      setLift(0);
      setPad(0);
      composerResize?.disconnect();
      form = nextForm;
      if (form) composerResize?.observe(form, {box: 'border-box'});
      pane = form ? locatePane(form) : null;
      beforeFocus = beforeKeyboard = null;
      opened = follow = false;
    } else if (!pane && form && (initialTail || intent)) pane = locatePane(form);

    const {b, known} = screen();
    const focused = !!form?.contains(document.activeElement) && document.activeElement.matches(INPUT);
    if (!form || vv?.scale > 1.05) { setLift(0); setPad(0); return; }
    if (!baseline || Math.abs(paneWidth - innerWidth) > 72) { baseline = b; paneWidth = innerWidth; }
    if (!opened && !focused && !known) baseline = b;
    const now = (known && (focused || opened)) || (focused && baseline - b > 76);
    if (initialTail && pane) { alignTail(b); initialTail = false; }
    if (!opened && !now) return;
    if (!opened) {
      beforeKeyboard = beforeFocus?.pane === pane ? beforeFocus : snapshot(pane, form);
      beforeFocus = null;
      follow = true;
      if (pane) tail(pane);
    } else if (!now) {
      const saved = follow ? beforeKeyboard : snapshot(pane, form);
      setLift(0);
      setPad(0);
      if (pane && saved?.edge) alignTail(b);
      else if (pane) restorePosition(saved, pane, form);
      beforeFocus = beforeKeyboard = null;
      opened = follow = false;
      button.style.visibility = '';
      return;
    }
    opened = true;
    if (button.style.visibility !== 'hidden') button.style.visibility = 'hidden';
    const box = form.getBoundingClientRect();
    const covered = Math.max(0, Math.ceil(box.bottom + lift - b));
    setLift(covered > 2 ? covered + 4 : 0);
    if (!pane || !follow) return;

    alignTail(b);
  }

  function alignTail(b) {
    tail(pane);
    // Account for existing space by measuring the last visible message at the
    // correct native tail. One correction per viewport frame, no retry timers.
    const paneBox = pane.getBoundingClientRect();
    const edge = Math.min(paneBox.bottom, b, form.getBoundingClientRect().top);
    const bottomRaw = reverse(pane) ? 0 : max(pane);
    const scrollDelta = pane.scrollTop - bottomRaw;
    const items = rows(pane, form);
    const edgeItems = reverse(pane) ? items.slice(0, 3) : items.slice(-3);
    const last = edgeItems.reduce((end, el) => Math.max(end, el.getBoundingClientRect().bottom), -Infinity);
    if (Number.isFinite(last) && Math.abs(scrollDelta) <= Math.max(4, pad)) {
      const gap = last + scrollDelta - edge + 6;
      const extra = Math.min(Math.max(0, Math.round(pad + gap)), Math.max(0, paneBox.height - 80));
      if (Math.abs(extra - pad) > 2) setPad(extra);
    }
    tail(pane);
  }

  document.addEventListener('fullscreenchange', () => {
    label();
    button.style.visibility = '';
    lastGeometry = '';
    if (!document.fullscreenElement) {
      const saved = pane && form ? snapshot(pane, form) : null;
      setLift(0); setPad(0);
      if (saved) restorePosition(saved, pane, form);
      composerResize?.disconnect();
      form = pane = beforeFocus = beforeKeyboard = null;
      opened = follow = intent = initialTail = false;
      baseline = 0;
    } else {
      baseline = screen().b;
      paneWidth = innerWidth;
      initialTail = true;
      schedule();
    }
  });
  document.addEventListener('focusin', event => {
    if (!document.fullscreenElement || !event.target.matches?.(INPUT)) return;
    intent = true;
    if (!opened && pane && form?.contains(event.target)) beforeFocus = snapshot(pane, form);
    schedule();
  }, { passive: true });
  document.addEventListener('focusout', () => { intent = false; schedule(); }, { passive: true });
  for (const evt of ['touchmove', 'wheel']) {
    document.addEventListener(evt, event => {
      if (pane?.contains(event.target) && !form?.contains(event.target)) {
        follow = initialTail = false;
      }
    }, { passive: true, capture: true });
  }
  vv?.addEventListener('resize', onGeometry, { passive: true });
  vv?.addEventListener('scroll', onGeometry, { passive: true });
  vk?.addEventListener('geometrychange', onGeometry);
  window.addEventListener('resize', onGeometry, { passive: true });
  if (document.fullscreenElement) { initialTail = true; schedule(); }
})();
