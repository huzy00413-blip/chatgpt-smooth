// ==UserScript==
// @name         ChatGPT Smooth Lite
// @name:zh-CN   ChatGPT 流畅度增强（纯净版）
// @namespace    local.cgpt.smooth.lite
// @version      2.9.8-lite
// @description  Long-chat virtualization via content-visibility, hard-pause during streaming, anchor compensation, code fold/copy, in-page search, markdown export.
// @description:zh-CN 基于 content-visibility 的长对话虚拟化、流式期间硬暂停、锚点补偿、代码块折叠复制、页内搜索、Markdown 导出。
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  /* ==================================================================
   * 配置
   * ================================================================== */
  const CFG = {
    // 虚拟化
    enabled: true,
    keepTurns: 20,          // 保留多少轮
    keepViewports: 3,       // 总高超过视口几倍就开始折叠
    splitLong: true,        // 超长单条消息内部切分
    smoothMotion: true,     // 过渡动画（关掉更省性能，但会生硬）

    // 'cv' = content-visibility（推荐，不破坏 React 结构）
    // 'hide' = display:none（更快，但会影响 offset 计算）
    // 'detach' 未实现，传进来会按 'cv' 处理并在控制台警告
    mode: 'cv',
    intrinsicSize: '1px 900px',   // 默认占位（角色未知时）
    intrinsicUser: '140px',       // 用户消息通常短
    intrinsicAssistant: '800px',  // 助手回复通常长

    // 流式
    hardPause: true,        // 流式期间完全不操作DOM
    stopPollMs: 400,        // stop-button 轮询间隔
    settleMs: 500,          // 流式结束后等待多久才恢复操作

    // 接口层裁剪：未实现，保留占位。
    // 真要做得拦 window.fetch 改写 /backend-api/conversation 的响应，
    // 风险是被检测且容易和官方分页冲突，暂不做。

    // UI
    wideLayout: true,
    hideUpsell: true,
    codeFoldHeight: 420,
    showFab: true,

    debug: false
  };
  const LOG = (...a) => CFG.debug && console.log('%c[cgpt]', 'color:#4a9eff', ...a);
  const WARN = (...a) => console.warn('[cgpt]', ...a);

  /* ==================================================================
   * 0. 运行时配置接口（真机上调参用）
   * ================================================================== */
  window.__cgpt = {
    cfg: CFG,
    set(patch) {
      const prevMode = CFG.mode;
      Object.assign(CFG, patch);
      applyCSS();
      V.heightCache.clear();
      // 模式变了：先清掉所有旧标记，再全量重算，
      // 否则旧的 cgpt-cv 不会变成 cgpt-hide
      if (patch && patch.mode && patch.mode !== prevMode) {
        for (const t of V.turns) {
          t.classList.remove('cgpt-cv', 'cgpt-hide');
        }
        V.lastMetrics = null;
      }
      scheduleApply({ force: true });
      return CFG;
    },
    show() { return { ...CFG }; },
    stats() { return { total: V.turns.length, hidden: V.turns.filter(t => isHidden(t)).length }; },
    expandAll() { V.expanded = true; scheduleApply({ force: true }); },
    collapse() { V.expanded = false; scheduleApply({ force: true }); }
  };

  /* ==================================================================
   * 1. 样式
   * ================================================================== */
  let styleEl = null;
  function applyCSS() {
    const css = `
      ${CFG.wideLayout ? `main [class*="thread"]{max-width:min(1100px,100%)!important}` : ''}
      ${CFG.hideUpsell ? `div[class*="upsell"],div[class*="promo"],a[href="/pricing"],button[data-testid*="upgrade"]{display:none!important}` : ''}
      pre{overflow-x:auto!important;-webkit-overflow-scrolling:touch!important}
      /* cv 模式：浏览器自行跳过离屏渲染 */
      .cgpt-cv{content-visibility:auto!important;contain-intrinsic-size:${CFG.intrinsicSize}!important}
      /* 分角色估算占位高度，滚动条长度更准 */
      .cgpt-cv[data-message-author-role="user"]{contain-intrinsic-size:1px ${CFG.intrinsicUser}!important}
      .cgpt-cv[data-message-author-role="assistant"]{contain-intrinsic-size:1px ${CFG.intrinsicAssistant}!important}
      /* hide 模式 */
      .cgpt-hide{display:none!important}
      /* 键盘弹出时收紧过渡，避免抖动 */
      .cgpt-kb-open .thread-scroll-container{overflow-anchor:none}

      /* ===== 丝滑过渡 ===== */
      ${CFG.smoothMotion ? '' : '*{animation:none!important;transition:none!important;scroll-behavior:auto!important}'}
      /* 消息出现：淡入 + 轻微上移 */
      @keyframes cgptMsgIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
      article,.cgpt-turn{animation:cgptMsgIn .22s ease-out both}
      /* 折叠/展开：高度过渡 */
      .cgpt-cv,.cgpt-hide{transition:opacity .18s ease}
      /* 状态条淡入淡出 */
      #cgpt-status{transition:opacity .25s ease}
      /* 键盘引起的布局变化：高度平滑 */
      .thread-scroll-container{transition:max-height .18s ease-out}
      /* 滚动容器本身：滚动行为更顺 */
      .thread-scroll-container{scroll-behavior:smooth;overscroll-behavior:contain}
      /* 切换对话时整页淡入（由 JS 加类触发） */
      .cgpt-fade-in{animation:cgptFadeIn .18s ease-out}
      @keyframes cgptFadeIn{from{opacity:.55}to{opacity:1}}
      /* 减少动画偏好：全部关掉 */
      @media (prefers-reduced-motion: reduce){
        *{animation-duration:.01ms!important;transition-duration:.01ms!important}
        .thread-scroll-container{scroll-behavior:auto}
      }
      /* 超长消息内部切分：让段落级元素也按需渲染 */
      .cgpt-long > *{content-visibility:auto!important;contain-intrinsic-size:1px 400px!important}
      /* 代码块折叠 */
      .cgpt-folded{max-height:${CFG.codeFoldHeight}px!important;overflow:hidden!important;position:relative}
      .cgpt-folded::after{content:'';position:absolute;left:0;right:0;bottom:0;height:80px;
        background:linear-gradient(transparent,rgba(0,0,0,.55));pointer-events:none}
      .cgpt-codebar{display:flex;gap:6px;justify-content:flex-end;padding:2px 6px;font-size:11px;opacity:.75}
      .cgpt-codebar button{background:rgba(127,127,127,.16);border:0;border-radius:6px;padding:3px 8px;
        color:inherit;font:inherit;cursor:pointer}
      .cgpt-codebar button:active{transform:scale(.96)}
      /* FAB */
      /* 悬浮框：可拖动、可收起 */
      #cgpt-float{position:fixed;z-index:2147483000;display:flex;flex-direction:column;
        gap:6px;padding:8px;border-radius:14px;background:rgba(30,30,33,.92);
        box-shadow:0 4px 20px rgba(0,0,0,.45);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);
        border:1px solid rgba(255,255,255,.1);touch-action:none;cursor:grab;
        transition:opacity .18s,transform .18s;user-select:none}
      #cgpt-float.cgpt-drag{cursor:grabbing;transition:none}
      #cgpt-float button{width:40px;height:40px;border-radius:10px;border:0;cursor:pointer;
        background:rgba(255,255,255,.08);color:#e8e8ea;font-size:16px;line-height:1;
        display:flex;align-items:center;justify-content:center;padding:0;
        transition:background .15s,transform .1s}
      #cgpt-float button:hover{background:rgba(255,255,255,.18)}
      #cgpt-float button:active{transform:scale(.9)}
      /* 收起态：只剩一个把手 */
      #cgpt-float.collapsed{padding:6px;border-radius:50%}
      #cgpt-float.collapsed .cgpt-f-body{display:none}
      #cgpt-float.collapsed .cgpt-f-handle{width:32px;height:32px;font-size:14px}
      .cgpt-f-body{display:flex;flex-direction:column;gap:6px}
      .cgpt-f-handle{width:40px;height:24px;border-radius:8px;border:0;
        background:rgba(255,255,255,.12);color:#b9b9bd;font-size:12px;cursor:pointer;
        display:flex;align-items:center;justify-content:center;padding:0}
      .cgpt-f-handle:active{transform:scale(.94)}
      /* 搜索面板 */
      #cgpt-search{position:fixed;right:10px;top:64px;z-index:2147483001;
        width:min(320px,calc(100vw - 20px));background:rgba(30,30,30,.96);color:#eee;
        border-radius:10px;padding:8px;box-shadow:0 6px 24px rgba(0,0,0,.5);
        font:13px/1.5 system-ui,sans-serif;display:none}
      #cgpt-search input{width:100%;box-sizing:border-box;padding:6px 8px;border-radius:6px;
        border:1px solid #555;background:#1b1b1b;color:#eee}
      #cgpt-search .hits{max-height:40vh;overflow:auto;margin-top:6px}
      #cgpt-search .hit{padding:5px 6px;border-radius:6px;cursor:pointer;
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #cgpt-search .hit:hover{background:rgba(255,255,255,.1)}
      .cgpt-flash{animation:cgptFlash 1.2s ease}
      @keyframes cgptFlash{0%,100%{background:transparent}30%{background:rgba(255,200,0,.28)}}
      /* 状态条 */
      #cgpt-status{position:fixed;left:10px;bottom:8px;z-index:2147482999;font:11px/1.4 system-ui,sans-serif;
        padding:3px 8px;border-radius:10px;background:rgba(0,0,0,.55);color:#ddd;pointer-events:none;display:none}
    `;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'cgpt-style';
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = css;
  }

  /* ==================================================================
   * 2. 流式状态机（硬暂停核心）
   *
   * 思路来源：流式期间任何 DOM 操作都会与 React 的重渲染打架。
   * 检测 stop-button 是否存在来判断是否在生成，在生成期间完全不动 DOM。
   * ================================================================== */
  const STOP_BTN_SEL = [
    '#composer-submit-button[data-testid="stop-button"]',
    '[data-testid="stop-button"]',
    'button[aria-label*="stop streaming" i]',
    'button[aria-label*="停止生成"]'
  ].join(',');

  const Stream = {
    isStreaming: false,
    pollTimer: null,
    settleTimer: null,
    onChange: null        // 状态翻转时回调
  };

  /* ==================================================================
   * 键盘适配（安卓软键盘）
   *
   * 问题：安卓键盘弹出时 visualViewport 缩小，但 100vh/fixed 不跟着变，
   *      导致输入框被挡、页面错位、收起后留白。
   * 做法：监听 visualViewport，用 CSS 变量把真实可视高度写进去，
   *      并修正滚动容器和输入区的位置。
   * ================================================================== */
  const KB = {
    vv: null,
    lastH: 0,
    lastOffset: 0,
    timer: null
  };

  function setupKeyboard() {
    if (!window.visualViewport) return;
    KB.vv = window.visualViewport;

    const apply = () => {
      const vv = KB.vv;
      if (!vv) return;
      const h = Math.round(vv.height);
      const top = Math.round(vv.offsetTop);
      if (h === KB.lastH && top === KB.lastOffset) return;
      KB.lastH = h;
      KB.lastOffset = top;

      const root = document.documentElement;
      // 真实可视高度
      root.style.setProperty('--cgpt-vvh', h + 'px');
      root.style.setProperty('--cgpt-vvtop', top + 'px');

      // 判断键盘是否弹出
      const kbOpen = h < window.innerHeight - 150;
      root.classList.toggle('cgpt-kb-open', kbOpen);

      // 只写 CSS 变量，不改任何元素的布局
      // ChatGPT 自己有键盘处理，强行改高度会打架，导致顶过头
      LOG('keyboard', { h, top, kbOpen });
    };

    // visualViewport 事件最可靠
    KB.vv.addEventListener('resize', () => {
      if (KB.timer) clearTimeout(KB.timer);
      KB.timer = setTimeout(apply, 50);
    });
    KB.vv.addEventListener('scroll', () => {
      if (KB.timer) clearTimeout(KB.timer);
      KB.timer = setTimeout(apply, 50);
    });

    // 输入框获得焦点时：等键盘动画结束，确保输入框在可视区
    document.addEventListener('focusin', e => {
      const t = e.target;
      if (!t) return;
      if (t.tagName !== 'TEXTAREA' && !t.isContentEditable && t.getAttribute('role') !== 'textbox') return;

      setTimeout(apply, 300);
      // 400ms 后（键盘动画基本结束）检查输入框是否被挡
      setTimeout(() => {
        try {
          const r = t.getBoundingClientRect();
          const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
          // 输入框底部超过可视区，或者顶部为负，就滚一下
          if (r.bottom > vh - 10 || r.top < 0) {
            const sc = t.closest('.thread-scroll-container');
            if (sc) {
              // 有滚动容器：滚容器，别动页面
              sc.scrollTop += (r.bottom - vh + 40);
            } else {
              window.scrollBy({ top: r.bottom - vh + 40, behavior: 'smooth' });
            }
          }
        } catch {}
      }, 400);
    }, true);

    document.addEventListener('focusout', () => {
      setTimeout(apply, 300);
    }, true);

    apply();
  }

  /* ==================================================================
   * 流式保活（防中断）
   *
   * 针对脚本层面能解决的两类中断：
   *   A. 页面切后台/息屏 → SSE 连接被浏览器回收
   *   B. 会话 token 过期 → 请求 401
   *
   * 做法：
   *   1. 生成期间保持页面活跃（防后台节流）
   *   2. 定期静默刷新 session，避免 token 过期
   *   3. 检测到中断自动续接
   * ================================================================== */
  const KEEP = {
    wakeLock: null,
    wakeAudio: null,
    audioCtx: null,
    warmTimer: null,
    lastWarm: 0,
    interrupted: false,
    streamStartAt: 0
  };

  /* 静音音频保活
   * 原理：浏览器不会冻结「正在播放媒体」的标签页。
   * 播放一段 1Hz 的极低音量音频，让页面被判定为活跃，
   * 切后台时 SSE 连接和定时器都不会被回收。
   */
  function startAudioKeepalive() {
    if (KEEP.audioCtx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      // 需要用户交互后才能 resume
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;          // 几乎静音，听不见
      osc.frequency.value = 40;           // 低频，更不容易被察觉
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      KEEP.audioCtx = ctx;
      // 若被挂起，尝试恢复
      if (ctx.state === 'suspended') {
        const resume = () => {
          ctx.resume().catch(() => {});
          document.removeEventListener('click', resume);
          document.removeEventListener('touchstart', resume);
        };
        document.addEventListener('click', resume, { once: true });
        document.addEventListener('touchstart', resume, { once: true });
      }
      LOG('audio keepalive on', ctx.state);
    } catch (e) { LOG('audio keepalive fail', e.message); }
  }

  function stopAudioKeepalive() {
    try {
      if (KEEP.audioCtx) {
        KEEP.audioCtx.close();
        KEEP.audioCtx = null;
      }
    } catch {}
  }

  /* 生成中快照：每秒把已收到的最后一条消息文本存起来
   * 万一被后台切断，回来能知道断在哪里
   */
  let snapTimer = null, lastSnapLen = 0;
  function startSnapshot() {
    if (snapTimer) return;
    snapTimer = setInterval(() => {
      if (!Stream.isStreaming) { clearInterval(snapTimer); snapTimer = null; return; }
      try {
        const turns = V.turns;
        if (!turns.length) return;
        const last = turns[turns.length - 1];
        const txt = (last.innerText || '').trim();
        if (txt.length > lastSnapLen) {
          lastSnapLen = txt.length;
          sessionStorage.setItem('cgpt-last-partial', JSON.stringify({
            at: Date.now(), len: txt.length, tail: txt.slice(-200)
          }));
        }
      } catch {}
    }, 2000);
  }
  function stopSnapshot() {
    if (snapTimer) { clearInterval(snapTimer); snapTimer = null; }
    lastSnapLen = 0;
  }

  // 生成期间申请屏幕常亮，防止息屏断流
  async function acquireWakeLock() {
    try {
      if ('wakeLock' in navigator && !KEEP.wakeLock) {
        KEEP.wakeLock = await navigator.wakeLock.request('screen');
        LOG('wake lock acquired');
      }
    } catch (e) { LOG('wake lock fail', e.message); }
  }
  function releaseWakeLock() {
    try {
      if (KEEP.wakeLock) { KEEP.wakeLock.release(); KEEP.wakeLock = null; }
    } catch {}
  }

  // 静默刷新 session，避免 token 过期
  async function warmSession() {
    const now = Date.now();
    if (now - KEEP.lastWarm < 240000) return;   // 4 分钟内不重复
    KEEP.lastWarm = now;
    try {
      await fetch('/api/auth/session', {
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      LOG('session warmed');
    } catch (e) { LOG('warm fail', e.message); }
  }

  // 页面隐藏时：记录状态，回来后检查是否中断
  let hiddenAt = 0;
  function onVisibilityChange() {
    if (document.hidden) {
      hiddenAt = Date.now();
      LOG('hidden, streaming=' + Stream.isStreaming);
      return;
    }

    const away = Date.now() - hiddenAt;
    LOG('visible again, away=' + Math.round(away / 1000) + 's');

    // 关键判断：离开前在生成，回来后流已停 → 中断了
    const stillStreaming = detectStreaming();
    if (Stream.isStreaming && !stillStreaming) {
      KEEP.interrupted = true;
      LOG('中断确认：生成中被切走 ' + Math.round(away/1000) + '秒');
    }

    // 立刻同步真实状态
    setTimeout(() => setStreaming(detectStreaming()), 150);

    // 若音频上下文被挂起，尝试恢复
    if (KEEP.audioCtx && KEEP.audioCtx.state === 'suspended') {
      KEEP.audioCtx.resume().catch(() => {});
    }
  }

  function startKeepalive() {
    if (KEEP.warmTimer) return;
    // 每 5 分钟温一次 session
    KEEP.warmTimer = setInterval(() => {
      if (document.hidden) return;
      warmSession();
    }, 300000);
    document.addEventListener('visibilitychange', onVisibilityChange);
    // 首次温一下
    warmSession();
  }

  function detectStreaming() {
    try { return !!document.querySelector(STOP_BTN_SEL); } catch { return false; }
  }

  function setStreaming(next) {
    if (Stream.isStreaming === next) return;
    Stream.isStreaming = next;
    LOG('streaming ->', next);
    if (next) {
      // 进入流式：撤销所有 cv/hide 标记，让 React 独占渲染
      if (CFG.hardPause) freezeMode(true);
      if (Stream.settleTimer) { clearTimeout(Stream.settleTimer); Stream.settleTimer = null; }
      // 生成期间保持活跃：屏幕常亮 + 音频保活，防切后台断流
      acquireWakeLock();
      startAudioKeepalive();
      KEEP.streamStartAt = Date.now();
      startSnapshot();
    } else {
      releaseWakeLock();
      stopSnapshot();
      // 生成结束后 30 秒再关音频，避免紧接着又生成
      setTimeout(() => {
        if (!Stream.isStreaming) stopAudioKeepalive();
      }, 30000);
      // 退出流式：等 settle 再恢复
      if (Stream.settleTimer) clearTimeout(Stream.settleTimer);
      Stream.settleTimer = setTimeout(() => {
        Stream.settleTimer = null;
        freezeMode(false);
        V.heightCache.clear();
        scheduleApply({ force: true });
        updateStatus();
      }, CFG.settleMs);
    }
    updateStatus();
  }

  function startStreamPoll() {
    if (Stream.pollTimer) return;
    Stream.pollTimer = setInterval(() => {
      setStreaming(detectStreaming());
    }, CFG.stopPollMs);
  }

  // 冻结期间：清掉我们加的类，把 DOM 交还给 React
  let frozen = false;
  function freezeMode(on) {
    if (frozen === on) return;
    frozen = on;
    if (on) {
      for (const t of V.turns) {
        t.classList.remove('cgpt-cv', 'cgpt-hide');
      }
      LOG('frozen: markers removed');
    }
  }

  /* ==================================================================
   * 3. 锚点补偿
   *
   * 思路来源：改 DOM 前后保持「参考元素相对视口的位置」不变。
   * 做法：记录锚点元素，记下它相对滚动容器顶部的偏移，改完再补 scrollTop。
   * ================================================================== */
  function withAnchor(fn) {
    const sc = V.scroller;
    if (!sc) { fn(); return; }

    // 用 scrollTop 推算锚点索引，避免遍历所有节点调用 rect（每次 rect = 一次强制布局）
    const scrollTop = sc.scrollTop || 0;
    const turns = V.turns;
    let acc = 0, anchorIdx = -1;
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (isHidden(t)) continue;
      const h = V.heightCache.get(t) ||
        (t.getAttribute('data-message-author-role') === 'user' ? 140 : 800);
      if (acc + h >= scrollTop) { anchorIdx = i; break; }
      acc += h;
    }

    // 只对选中的单个锚点做 rect：2 次调用，而不是 2N 次
    const anchor = anchorIdx >= 0 ? turns[anchorIdx] : null;
    let anchorOffset = 0, beforeScrollTop = scrollTop;
    if (anchor) {
      const scRect = sc.getBoundingClientRect();
      anchorOffset = anchor.getBoundingClientRect().top - scRect.top;
    }

    fn();

    if (anchor && anchor.isConnected) {
      const afterRect = sc.getBoundingClientRect();
      const afterOffset = anchor.getBoundingClientRect().top - afterRect.top;
      const delta = afterOffset - anchorOffset;
      if (Math.abs(delta) > 1) {
        sc.scrollTop = beforeScrollTop + delta;
        LOG('anchor corrected', { delta });
      }
    }
  }

  /* ==================================================================
   * 4. 虚拟化引擎
   * ================================================================== */
  const V = {
    scroller: null,
    list: null,
    turns: [],
    heightCache: new Map(),
    expanded: false,
    scheduled: false,
    lastMetrics: null
  };

  // 覆盖多种页面结构：
  // 普通对话页 -> article[data-message-author-role]
  // GPT 项目页 -> [class*="user-message"] / [class*="assistant-message"]
  // 只认最外层消息节点。内层的 user-message / assistant-message div
  // 是 article 的子元素，收进来会导致同一条消息被算两次（60 -> 120）。
  const TURN_SEL = [
    'article[data-message-author-role]',
    '[data-message-author-role]'
  ].join(',');

  // 兜底用于老/异常结构：仅在没有 article 时启用，且必须排除嵌套在
  // 其它候选内部的节点
  const TURN_SEL_FALLBACK = 'div[class*="user-message"],div[class*="assistant-message"]';

  function dedupeOutermost(nodes) {
    const arr = [...nodes];
    const set = new Set(arr);
    return arr.filter(el => {
      let p = el.parentElement;
      while (p) {
        if (set.has(p)) return false;   // 有祖先已经在列表里，丢弃
        p = p.parentElement;
      }
      return true;
    });
  }

  function findScroller() {
    // 已知容器类名，最可靠
    const known = document.querySelector('.thread-scroll-container');
    if (known && known.scrollHeight > known.clientHeight + 100) return known;

    const arts = [...document.querySelectorAll(TURN_SEL)];
    if (!arts.length) return null;
    const isScrollable = el => {
      try {
        const cs = getComputedStyle(el);
        return cs.overflowY === 'auto' || cs.overflowY === 'scroll' ||
               cs.overflow === 'auto' || cs.overflow === 'scroll';
      } catch { return false; }
    };
    // 从第一条消息往上找第一个可滚动祖先
    let el = arts[0].parentElement, guard = 0;
    while (el && guard++ < 30) {
      if (isScrollable(el)) return el;
      el = el.parentElement;
    }
    // 回退：找包含最多消息的可滚动容器
    const cands = [...document.querySelectorAll('main,main div,div')].filter(e => {
      try { return isScrollable(e) && e.querySelector(TURN_SEL); } catch { return false; }
    });
    if (cands.length) {
      return cands.sort((a, b) =>
        b.querySelectorAll(TURN_SEL).length - a.querySelectorAll(TURN_SEL).length)[0];
    }
    return null;
  }

  const isHidden = t => t.classList.contains('cgpt-cv') || t.classList.contains('cgpt-hide');

  // 角色：优先 data 属性，其次从类名推断
  function roleOf(el) {
    const r = el.getAttribute('data-message-author-role');
    if (r) return r;
    const c = String(el.className || '');
    if (c.includes('user-message')) return 'user';
    if (c.includes('assistant-message')) return 'assistant';
    return 'other';
  }

  // 找消息列表容器：滚动容器内「子元素多、总高最大」的那一层
  function findListContainer() {
    if (!V.scroller) return null;
    let best = null, bestH = 0;
    const divs = V.scroller.querySelectorAll('div');
    for (const e of divs) {
      const n = e.children.length;
      if (n < 2) continue;
      const h = e.getBoundingClientRect().height;
      if (h <= bestH || h < 500) continue;
      const fh = e.children[0].getBoundingClientRect().height;
      if (fh < 30) continue;
      best = e; bestH = h;
    }
    return best;
  }

  function collectTurns() {
    if (!V.scroller) return [];
    // 优先：消息列表容器的直接子元素（不依赖类名）
    const list = findListContainer();
    if (list && list.children.length >= 2) {
      const kids = [...list.children].filter(e => {
        const h = e.getBoundingClientRect().height;
        return h > 20;
      });
      if (kids.length >= 2) return kids;
    }
    // 兜底：按选择器，先取最外层，再排除嵌套
    let found = [...V.scroller.querySelectorAll(TURN_SEL)];
    if (!found.length) {
      found = [...V.scroller.querySelectorAll(TURN_SEL_FALLBACK)];
      found = dedupeOutermost(found);
    }
    return found;
  }

  // 按「角色切换」计轮，和 ChatGPT 实际渲染一致（一条气泡可能由多个 node 组成）
  const turnCountCache = { key: null, value: 0 };
  function countTurns(turns) {
    // 用「长度 + 首尾角色」做 key，命中就免去 O(n) 遍历
    const key = turns.length + '|' +
      (turns[0]?.getAttribute('data-message-author-role') || '') + '|' +
      (turns[turns.length - 1]?.getAttribute('data-message-author-role') || '');
    if (turnCountCache.key === key) return turnCountCache.value;
    let n = 0, lastRole = null;
    for (const t of turns) {
      const role = roleOf(t);
      if (role !== lastRole) { n++; lastRole = role; }
    }
    turnCountCache.key = key;
    turnCountCache.value = n;
    return n;
  }

  // 分帧处理：单帧最多处理 BATCH 个节点，剩下的排到下一帧
  const BATCH = 40;
  let frameQueue = null;   // { turns, keepFrom, idx, key, totalTurns }

  // 统一的模式 -> 类名映射。detach 未实现，降级为 cv 并提示一次
  let _warnedDetach = false;
  function modeClass() {
    const m = CFG.mode;
    if (m === 'hide') return 'cgpt-hide';
    if (m === 'detach' && !_warnedDetach) {
      _warnedDetach = true;
      WARN('mode "detach" 未实现，已按 "cv" 处理');
    }
    return 'cgpt-cv';
  }

  function apply(opts = {}) {
    V.scheduled = false;
    if (!CFG.enabled) return;
    if (Stream.isStreaming && CFG.hardPause) { LOG('apply skipped (streaming)'); return; }
    if (frozen) return;

    const turns = V.turns;
    if (!turns.length) return;

    const totalTurns = countTurns(turns);

    // 双重判据：轮数超阈值 或 总高超过视口倍数
    const _sc = V.scroller;
    const _vh = _sc ? _sc.clientHeight : 800;
    let _th = 0;
    for (const t of turns) _th += V.heightCache.get(t) || t.getBoundingClientRect().height || 0;
    const _byH = _th > _vh * CFG.keepViewports;
    const _byN = totalTurns > CFG.keepTurns;

    if (!_byH && !_byN) {
      if (V.lastMetrics && V.lastMetrics.hidden > 0) {
        withAnchor(() => turns.forEach(t => t.classList.remove('cgpt-cv', 'cgpt-hide')));
        V.lastMetrics = { key: 'small:' + turns.length, total: totalTurns, hidden: 0, expanded: false };
      }
      updateStatus();
      return;
    }

    // 展开态
    if (V.expanded) {
      withAnchor(() => turns.forEach(t => t.classList.remove('cgpt-cv', 'cgpt-hide')));
      V.lastMetrics = { total: totalTurns, hidden: 0, expanded: true };
      updateStatus();
      return;
    }

    // 计算保留边界
    let keepFrom = 0, cnt = 0, lastRole = null;
    for (let i = turns.length - 1; i >= 0; i--) {
      const role = roleOf(turns[i]);
      if (role !== lastRole) { cnt++; lastRole = role; }
      if (cnt > CFG.keepTurns) { keepFrom = i + 1; break; }
    }

    const key = `${turns.length}:${keepFrom}:${CFG.mode}`;
    if (!opts.force && V.lastMetrics && V.lastMetrics.key === key) {
      updateStatus();
      return;
    }

    // 高度缓存：只测未缓存的，且分批进行
    const uncached = turns.filter(t => !isHidden(t) && !V.heightCache.has(t));

    // 建立分帧队列
    frameQueue = { turns, keepFrom, idx: 0, key, totalTurns, uncached, uncachedDone: 0 };
    // 先做锚点快照，之后每帧都依赖它
    frameQueue.anchorInfo = snapshotAnchor();

    runFrame();
  }

  function snapshotAnchor() {
    const sc = V.scroller;
    if (!sc) return null;
    const scrollTop = sc.scrollTop || 0;
    const turns = V.turns;
    let acc = 0, anchorIdx = -1;
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (isHidden(t)) continue;
      const h = V.heightCache.get(t) ||
        (t.getAttribute('data-message-author-role') === 'user' ? 140 : 800);
      if (acc + h >= scrollTop) { anchorIdx = i; break; }
      acc += h;
    }
    const anchor = anchorIdx >= 0 ? turns[anchorIdx] : null;
    if (!anchor) return null;
    const scRect = sc.getBoundingClientRect();
    return {
      anchor,
      offset: anchor.getBoundingClientRect().top - scRect.top,
      scrollTop
    };
  }

  function restoreAnchor(info) {
    if (!info || !info.anchor || !info.anchor.isConnected || !V.scroller) return;
    const sc = V.scroller;
    const afterRect = sc.getBoundingClientRect();
    const afterOffset = info.anchor.getBoundingClientRect().top - afterRect.top;
    const delta = afterOffset - info.offset;
    if (Math.abs(delta) > 1) {
      sc.scrollTop = info.scrollTop + delta;
    }
  }

  function runFrame() {
    const q = frameQueue;
    if (!q) return;
    if (Stream.isStreaming && CFG.hardPause) { frameQueue = null; return; }
    if (frozen) { frameQueue = null; return; }

    // 本帧补测高度（纯读，不夹写）
    const measureSlice = q.uncached.slice(q.uncachedDone, q.uncachedDone + BATCH);
    if (measureSlice.length) {
      const hs = measureSlice.map(t => t.getBoundingClientRect().height);
      measureSlice.forEach((t, i) => { if (hs[i] > 0) V.heightCache.set(t, hs[i]); });
      q.uncachedDone += measureSlice.length;
    }

    // 本帧改类名（纯写）
    const sliceStart = q.idx;
    const sliceEnd = Math.min(sliceStart + BATCH, q.turns.length);
    for (let i = sliceStart; i < sliceEnd; i++) {
      const t = q.turns[i];
      const shouldHide = i < q.keepFrom;
      const already = isHidden(t);
      if (shouldHide && !already) {
        t.classList.add(modeClass());
      } else if (!shouldHide && already) {
        t.classList.remove('cgpt-cv', 'cgpt-hide');
      }
    }
    q.idx = sliceEnd;

    const done = q.idx >= q.turns.length && q.uncachedDone >= q.uncached.length;

    if (!done) {
      requestAnimationFrame(runFrame);
      return;
    }

    // 全部完成：恢复锚点，收尾
    restoreAnchor(q.anchorInfo);

    let hiddenTurns = 0, hLastRole = null;
    for (let i = 0; i < q.keepFrom; i++) {
      const r = roleOf(q.turns[i]);
      if (r !== hLastRole) { hiddenTurns++; hLastRole = r; }
    }
    // 超长消息内部切分：单条超过 2 个视口就标记
    if (CFG.splitLong) {
      const vh = V.scroller ? V.scroller.clientHeight : 800;
      q.turns.forEach(t => {
        if (isHidden(t)) { t.classList.remove('cgpt-long'); return; }
        const h = V.heightCache.get(t) || t.getBoundingClientRect().height || 0;
        t.classList.toggle('cgpt-long', h > vh * 2);
      });
    }

    V.lastMetrics = { key: q.key, total: q.totalTurns, hidden: q.keepFrom, hiddenTurns, expanded: false };
    frameQueue = null;
    LOG('apply done', { total: q.totalTurns, keepFrom: q.keepFrom, mode: CFG.mode });
    updateStatus();
  }

  function scheduleApply(opts = {}) {
    if (Stream.isStreaming && CFG.hardPause) return;
    if (frozen) return;
    if (V.scheduled) return;
    V.scheduled = true;
    if ('requestIdleCallback' in window) {
      requestIdleCallback(() => apply(opts), { timeout: 120 });
    } else {
      setTimeout(() => apply(opts), 48);
    }
  }

  // 全量重查（仅在初始化/路由切换时用）
  function refresh() {
    V.scroller = findScroller();
    if (!V.scroller) return false;
    const next = collectTurns();
    if (next.length !== V.turns.length) {
      const set = new Set(next);
      for (const k of [...V.heightCache.keys()]) if (!set.has(k)) V.heightCache.delete(k);
    }
    V.turns = next;
    V.list = V.turns[0] ? V.turns[0].parentElement : null;
    return true;
  }

  // 增量维护：只处理 observer 报上来的增删节点，避免全量 querySelectorAll
  function isTurnNode(n) {
    return n.nodeType === 1 && n.matches && n.matches(TURN_SEL);
  }

  function gatherTurns(node, out) {
    if (node.nodeType !== 1) return;
    if (isTurnNode(node)) out.add(node);
    if (node.querySelectorAll) node.querySelectorAll(TURN_SEL).forEach(t => out.add(t));
  }

  function incrementalUpdate(mutations) {
    if (!V.scroller) return false;
    let changed = false;
    const added = new Set();
    const removed = new Set();

    for (const m of mutations) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (!V.scroller.contains(n)) continue;
        gatherTurns(n, added);
      }
      for (const n of m.removedNodes) {
        if (n.nodeType !== 1) continue;
        if (isTurnNode(n)) { removed.add(n); }
        else if (n.querySelectorAll) n.querySelectorAll(TURN_SEL).forEach(t => removed.add(t));
      }
    }

    if (removed.size) {
      const before = V.turns.length;
      V.turns = V.turns.filter(t => !removed.has(t));
      for (const r of removed) V.heightCache.delete(r);
      if (V.turns.length !== before) changed = true;
    }

    if (added.size) {
      const existing = new Set(V.turns);
      const fresh = [...added].filter(t => !existing.has(t) && t.isConnected);
      if (fresh.length) {
        V.turns = V.turns.concat(fresh);
        V.turns.sort((a, b) => {
          if (a === b) return 0;
          const pos = a.compareDocumentPosition(b);
          if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
          if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
          return 0;
        });
        changed = true;
      }
    }

    if (changed) V.list = V.turns[0] ? V.turns[0].parentElement : V.list;
    return changed;
  }

  /* ==================================================================
   * 4.5 滚动后高度校准
   *
   * cv 模式的占位高度是估算值，滚动时浏览器用它排版。
   * 用户滚动停止后，可见消息的真实高度可以量到，写回缓存，
   * 下次 withAnchor 的累积计算和占位值都会更准。
   * ================================================================== */
  let calibTimer = null;
  function onScrollCalibrate() {
    if (Stream.isStreaming && CFG.hardPause) return;
    if (calibTimer) clearTimeout(calibTimer);
    calibTimer = setTimeout(() => {
      calibTimer = null;
      if (Stream.isStreaming && CFG.hardPause) return;
      const sc = V.scroller;
      if (!sc) return;
      const scRect = sc.getBoundingClientRect();
      const top = scRect.top, bottom = scRect.bottom;
      // 只量视口内可见的（它们的 rect 是真实的）
      let updated = 0;
      for (const t of V.turns) {
        if (isHidden(t)) continue;
        const r = t.getBoundingClientRect();
        if (r.height <= 0) continue;
        if (r.bottom < top || r.top > bottom) continue;   // 不在视口
        const old = V.heightCache.get(t);
        if (old === undefined || Math.abs(old - r.height) > 2) {
          V.heightCache.set(t, r.height);
          updated++;
        }
      }
      if (updated) LOG('height calibrated', updated);
    }, 180);
  }

  /* ==================================================================
   * 5. MutationObserver —— 只在非流式状态做重活
   * ================================================================== */
  let obsTimer = null;
  let pendingMutations = [];
  const observer = new MutationObserver((muts) => {
    if (Stream.isStreaming && CFG.hardPause) return;
    for (const m of muts) pendingMutations.push(m);
    if (obsTimer) return;
    obsTimer = setTimeout(() => {
      obsTimer = null;
      if (Stream.isStreaming && CFG.hardPause) { pendingMutations = []; return; }
      const batch = pendingMutations;
      pendingMutations = [];
      const changed = incrementalUpdate(batch);
      if (changed || !V.lastMetrics) scheduleApply();
    }, 120);
  });

  /* ==================================================================
   * 6. 代码块增强
   * ================================================================== */
  function enhanceCode() {
    if (Stream.isStreaming && CFG.hardPause) return;
    document.querySelectorAll('pre').forEach(pre => {
      // React 重渲染可能把我们的 bar 连带删掉，但 dataset 标记还在。
      // 所以不能只看 dataset，要确认 bar 真的还在树上。
      const wrap0 = pre.parentElement;
      const barAlive = wrap0 && wrap0.querySelector(':scope > .cgpt-codebar');
      if (pre.dataset.cgptDone && barAlive) return;
      pre.dataset.cgptDone = '1';

      const h = pre.getBoundingClientRect().height;
      if (h > CFG.codeFoldHeight) pre.classList.add('cgpt-folded');

      const wrap = pre.parentElement;
      if (!wrap) return;
      if (wrap.querySelector(':scope > .cgpt-codebar')) return;

      const bar = document.createElement('div');
      bar.className = 'cgpt-codebar';
      const codeEl = pre.querySelector('code') || pre;

      const copyBtn = document.createElement('button');
      copyBtn.textContent = '复制';
      copyBtn.onclick = async () => {
        const text = codeEl.innerText;
        try { await navigator.clipboard.writeText(text); }
        catch {
          const ta = document.createElement('textarea');
          ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); } catch {}
          ta.remove();
        }
        copyBtn.textContent = '已复制';
        setTimeout(() => copyBtn.textContent = '复制', 1200);
      };
      bar.appendChild(copyBtn);

      if (h > CFG.codeFoldHeight) {
        const foldBtn = document.createElement('button');
        foldBtn.textContent = '展开';
        foldBtn.onclick = () => {
          const folded = pre.classList.toggle('cgpt-folded');
          foldBtn.textContent = folded ? '展开' : '收起';
        };
        bar.appendChild(foldBtn);
      }
      wrap.insertBefore(bar, pre);
    });
  }

  /* ==================================================================
   * 7. 搜索与跳转
   * ================================================================== */
  function jumpTo(el) {
    if (!el) return;
    el.classList.remove('cgpt-cv', 'cgpt-hide');   // 被折叠的先还原
    V.heightCache.delete(el);
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('cgpt-flash');
    setTimeout(() => el.classList.remove('cgpt-flash'), 1300);
  }

  function buildSearch() {
    if (document.getElementById('cgpt-search')) return;
    const p = document.createElement('div');
    p.id = 'cgpt-search';
    p.innerHTML = '<input id="cgpt-q" placeholder="搜索本对话…"><div class="hits" id="cgpt-hits"></div>';
    document.body.appendChild(p);

    const q = p.querySelector('#cgpt-q');
    const hits = p.querySelector('#cgpt-hits');

    const run = () => {
      const kw = q.value.trim().toLowerCase();
      hits.innerHTML = '';
      if (!kw) return;
      const all = collectTurns();
      let n = 0;
      all.forEach((a, i) => {
        if (n >= 60) return;
        const t = (a.innerText || '').toLowerCase();
        const idx = t.indexOf(kw);
        if (idx < 0) return;
        n++;
        const d = document.createElement('div');
        d.className = 'hit';
        const s = Math.max(0, idx - 18);
        d.textContent = `#${i + 1}  ${(a.innerText || '').slice(s, s + 46).replace(/\s+/g, ' ')}`;
        d.onclick = () => jumpTo(a);
        hits.appendChild(d);
      });
      if (!n) hits.textContent = '无匹配';
    };
    q.addEventListener('input', run);
    q.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });

    p._toggle = () => {
      const open = p.style.display === 'block';
      p.style.display = open ? 'none' : 'block';
      if (!open) q.focus();
    };
  }

  /* ==================================================================
   * 8. FAB + 状态条
   * ================================================================== */
  /* ==================================================================
   * 对话导出
   * ================================================================== */
  function getConvTitle() {
    let t = document.title.replace(/^ChatGPT\s*[-–—]\s*/, '').trim();
    if (t && !/^ChatGPT$/i.test(t)) return t;
    const h = document.querySelector('main h1');
    if (h && h.textContent.trim()) return h.textContent.trim();
    return '对话';
  }

  function collectMessages() {
    const turns = collectTurns();
    const out = [];
    for (const t of turns) {
      const role = roleOf(t);
      // 克隆后剔除自己插的元素，避免污染正文
      const clone = t.cloneNode(true);
      clone.querySelectorAll('.cgpt-codebar, #cgpt-u, #cgpt-status, #cgpt-fab, #cgpt-toast, #cgpt-diag-btn').forEach(e => e.remove());

      const codes = [...clone.querySelectorAll('pre')].map(p => {
        const c = p.querySelector('code');
        const v = (c && c.innerText) || (c && c.textContent) || p.innerText || p.textContent || '';
        return String(v).trim();
      }).filter(Boolean);
      // 去掉代码块后的正文
      clone.querySelectorAll('pre').forEach(p => p.remove());
      const raw = clone.innerText || clone.textContent || '';
      const text = String(raw).trim().replace(/\n{3,}/g, '\n\n');

      if (text || codes.length) out.push({ role, text, codes });
    }
    return out;
  }

  function toMarkdown(msgs) {
    const now = new Date(), pad = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    let md = `# ${getConvTitle()}\n\n`;
    md += `> 导出于 ${stamp}  \n> 来源 ${location.href.split('?')[0]}  \n> 共 ${msgs.length} 条\n\n---\n\n`;
    msgs.forEach((m, i) => {
      const who = m.role === 'user' ? '你' : m.role === 'assistant' ? 'ChatGPT' : m.role;
      md += `## ${i+1}. ${who}\n\n`;
      if (m.text) md += m.text + '\n\n';
      m.codes.forEach(c => { md += '```\n' + c + '\n```\n\n'; });
    });
    return md;
  }

  function toText(msgs) {
    let out = getConvTitle() + '\n\n';
    msgs.forEach((m, i) => {
      const who = m.role === 'user' ? '你' : 'ChatGPT';
      out += `[${i+1}] ${who}:\n${m.text}\n`;
      m.codes.forEach(c => { out += `\n--- 代码 ---\n${c}\n`; });
      out += '\n';
    });
    return out;
  }

  function doExport(fmt) {
    const msgs = collectMessages();
    if (!msgs.length) { toast('没有可导出内容'); return; }
    const content = fmt === 'md' ? toMarkdown(msgs) : toText(msgs);
    const safe = getConvTitle().replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
    const name = `${safe}_${Date.now()}.${fmt === 'md' ? 'md' : 'txt'}`;
    try {
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast(`已导出 ${msgs.length} 条`);
    } catch (e) {
      navigator.clipboard.writeText(content)
        .then(() => toast('已复制到剪贴板'))
        .catch(() => toast('导出失败'));
    }
  }

  let toastTimer = null;
  function toast(msg) {
    let el = document.getElementById('cgpt-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cgpt-toast';
      el.style.cssText = 'position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:2147483000;' +
        'background:rgba(28,28,30,.95);color:#fff;padding:9px 16px;border-radius:20px;font:13px system-ui;' +
        'box-shadow:0 4px 16px rgba(0,0,0,.4);opacity:0;transition:opacity .2s;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.opacity = '0'; }, 2000);
  }

  /* ==================================================================
   * 悬浮框：可拖动、可收起
   * 收起时只剩一个小把手，不遮挡内容
   * ================================================================== */
  const FAB = { el: null, collapsed: false, dragging: false };

  function buildFab() {
    if (!CFG.showFab || document.getElementById('cgpt-float')) return;

    const el = document.createElement('div');
    el.id = 'cgpt-float';
    el.innerHTML = `
      <button class="cgpt-f-handle" title="收起">▾</button>
      <div class="cgpt-f-body">
        <button data-act="search" title="搜索本对话">⌕</button>
        <button data-act="md" title="导出 Markdown">⤓</button>
        <button data-act="txt" title="导出纯文本">≡</button>
      </div>`;
    document.body.appendChild(el);
    FAB.el = el;

    // 恢复位置
    let pos = null;
    try { pos = JSON.parse(localStorage.getItem('cgpt-float-pos') || 'null'); } catch {}
    if (pos && typeof pos.x === 'number' &&
        pos.x >= 0 && pos.y >= 0 &&
        pos.x < innerWidth - 20 && pos.y < innerHeight - 20) {
      el.style.left = pos.x + 'px';
      el.style.top = pos.y + 'px';
    } else {
      // 默认：左侧边缘中间，不挡右侧原生按钮
      el.style.left = '8px';
      el.style.top = Math.round(innerHeight * 0.42) + 'px';
    }

    // 恢复收起状态
    try {
      if (localStorage.getItem('cgpt-float-collapsed') === '1') {
        el.classList.add('collapsed');
        FAB.collapsed = true;
        el.querySelector('.cgpt-f-handle').textContent = '▸';
      }
    } catch {}

    // ---- 拖动 ----
    let sx = 0, sy = 0, ox = 0, oy = 0, moved = false;

    const onDown = (e) => {
      if (e.target.closest('[data-act]')) return;   // 按钮不触发拖动
      FAB.dragging = true;
      moved = false;
      sx = e.clientX; sy = e.clientY;
      const r = el.getBoundingClientRect();
      ox = r.left; oy = r.top;
      el.classList.add('cgpt-drag');
      try { el.setPointerCapture(e.pointerId); } catch {}
    };

    const onMove = (e) => {
      if (!FAB.dragging) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      const nx = Math.max(0, Math.min(innerWidth - el.offsetWidth, ox + dx));
      const ny = Math.max(0, Math.min(innerHeight - el.offsetHeight, oy + dy));
      el.style.left = nx + 'px';
      el.style.top = ny + 'px';
    };

    const onUp = () => {
      if (!FAB.dragging) return;
      FAB.dragging = false;
      el.classList.remove('cgpt-drag');
      if (moved) {
        try {
          localStorage.setItem('cgpt-float-pos',
            JSON.stringify({ x: parseInt(el.style.left), y: parseInt(el.style.top) }));
        } catch {}
        // 吸附到左右边缘
        const curX = parseInt(el.style.left);
        const snap = curX < innerWidth / 2 ? 8 : innerWidth - el.offsetWidth - 8;
        el.style.left = snap + 'px';
        try {
          localStorage.setItem('cgpt-float-pos',
            JSON.stringify({ x: snap, y: parseInt(el.style.top) }));
        } catch {}
      }
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);

    // ---- 收起 / 展开 ----
    el.querySelector('.cgpt-f-handle').addEventListener('click', (e) => {
      e.stopPropagation();
      if (moved) return;
      FAB.collapsed = !FAB.collapsed;
      el.classList.toggle('collapsed', FAB.collapsed);
      el.querySelector('.cgpt-f-handle').textContent = FAB.collapsed ? '▸' : '▾';
      el.querySelector('.cgpt-f-handle').title = FAB.collapsed ? '展开' : '收起';
      try { localStorage.setItem('cgpt-float-collapsed', FAB.collapsed ? '1' : '0'); } catch {}
    });

    // ---- 导出按钮 ----
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || moved) return;
      const act = b.dataset.act;
      if (act === 'search') {
        const panel = document.getElementById('cgpt-search');
        if (panel && panel._toggle) panel._toggle();
        else toast('搜索面板未就绪');
        return;
      }
      doExport(act);
    });

    LOG('float built');
  }

  function buildStatus() {
    if (document.getElementById('cgpt-status')) return;
    const s = document.createElement('div');
    s.id = 'cgpt-status';
    document.body.appendChild(s);
  }

  function updateStatus() {
    const el = document.getElementById('cgpt-status');
    if (!el) return;
    if (KEEP.interrupted) {
      el.textContent = '检测到中断 · 请重新生成';
      el.style.display = 'block';
      el.style.background = 'rgba(255,69,58,.75)';
      el.style.color = '#fff';
      setTimeout(() => { KEEP.interrupted = false; el.style.background = ''; el.style.color = ''; updateStatus(); }, 8000);
      return;
    }
    el.style.background = '';
    el.style.color = '';
    if (Stream.isStreaming) {
      el.textContent = '生成中';
      el.style.display = 'block';
      return;
    }
    const m = V.lastMetrics;
    if (!m || !m.hidden) { el.style.display = 'none'; return; }
    el.textContent = `已折叠 ${m.hiddenTurns ?? m.hidden} 轮 / 共 ${m.total} 轮`;
    el.style.display = 'block';
  }

  function boot() {
    applyCSS();
    setupKeyboard();
    startKeepalive();

    // 尽早装 fetch 代理（必须在 ChatGPT 用 fetch 之前）
    let attempts = 0;
    const wait = () => {
      if (!refresh()) {
        if (attempts++ < 50) return setTimeout(wait, 300);
        return;
      }
      if (V.scroller._cgptBound) return;
      V.scroller._cgptBound = true;

      window.addEventListener('resize', () => {
        V.heightCache.clear();
        scheduleApply({ force: true });
      }, { passive: true });

      // 滚动停止后校准：反算可见消息的真实高度写回缓存，让占位值收敛
      V.scroller.addEventListener('scroll', onScrollCalibrate, { passive: true });

      observer.observe(V.scroller, { childList: true, subtree: true });
      startStreamPoll();
      setStreaming(detectStreaming());

      buildFab();
      buildSearch();
      buildStatus();
      enhanceCode();
      // 建完立刻同步一次状态，避免"流式中途加载"时状态条不显示
      updateStatus();
      // 兜底扫描：只在页面可见且非流式时跑，间隔拉长到 4s
      // 主动路径是 MutationObserver，这里只是防御性兜底
      setInterval(() => {
        if (document.hidden) return;
        if (Stream.isStreaming && CFG.hardPause) return;
        enhanceCode();
        if (refresh()) scheduleApply();
      }, 4000);

      scheduleApply({ force: true });
      LOG('bound', V.scroller);
    };
    wait();

    // SPA 路由切换
    let lastUrl = location.href;
    new MutationObserver(() => {
      if (location.href === lastUrl) return;
      lastUrl = location.href;
      V.turns = []; V.heightCache.clear(); V.lastMetrics = null;
      V.scroller = null; V.expanded = false; frozen = false;
      setTimeout(() => {
        if (refresh()) {
          V.scroller._cgptBound = true;
          observer.observe(V.scroller, { childList: true, subtree: true });
          scheduleApply({ force: true });
          // 切换对话后整页淡入，遮住重渲染白闪
          const m = document.querySelector('main') || document.body;
          if (m) {
            m.classList.add('cgpt-fade-in');
            setTimeout(() => m.classList.remove('cgpt-fade-in'), 220);
          }
        }
      }, 700);
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
