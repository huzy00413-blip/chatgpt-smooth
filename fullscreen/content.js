// Load the pulltab.html file
const pullTabUrl = browser.runtime.getURL("pulltab.html");
// IMPORTANT: Also get the absolute URL for your CSS file
const pullTabCssUrl = browser.runtime.getURL("pulltab.css");
// loadUserSettings();
document.addEventListener("fullscreenchange", handleFullscreenChange);

// --- outsourced functions (for readability) ---

//function to set current webpage in fullscreen
function toggleFullscreen() {
  if (document.fullscreenElement)//returns true if Page is in fullscreen
  {
    document.exitFullscreen();
  }
  else {
    document.documentElement.requestFullscreen();
  }
}

// function to hide the pulltab in fullscreen and make it reapear when leaving fullscreen
function handleFullscreenChange() {
  const pullTab = document.getElementById('pull-tab');
  if (document.fullscreenElement) {
    // Entering fullscreen
    pullTab.style.display = "none";
    pullTab.style.pointerEvents = "none";

    // Reset drag state and explicitly disable dragging
    isDragging = false;
    wasDragging = false;
    clearTimeout(longPressTimer);
    document.removeEventListener('pointermove', handlePullTabPointerMove);
    document.removeEventListener('pointerup', handlePullTabPointerUp);
    canDrag = false;
    // When entering fullscreen, ensure any previous "ignore" state is cleared
    // ignorePullTabInputAfterFullscreen = false;
  } else {
    // Exiting fullscreen
    pullTab.style.display = "flex"; // or "flex", depending on your layout
    canDrag = false;
    // Set the flag to ignore pull tab input for a brief period
    ignorePullTabInputAfterFullscreen = true;
    setTimeout(() => {
      ignorePullTabInputAfterFullscreen = false;
      pullTab.style.pointerEvents = "auto";
      hideContextButtons(); 
      canDrag = true;
    }, 550);
  }
}

// function that opens the settings page
function openSettings() {
  window.location.href = 'settings.html';
}

function showContextButtons() {
  // document.getElementById('save-button').style.display='flex';
  document.getElementById('fullscreen-icon').style.display = 'none';
  document.getElementById('back-button').style.display = 'flex';
  document.getElementById('swap-button').style.display = 'flex';
  // document.getElementById('brightness-button').style.display='flex';
}

function hideContextButtons() {
  // document.getElementById('save-button').style.display='none';
  document.getElementById('fullscreen-icon').style.display = 'flex';
  document.getElementById('back-button').style.display = 'none';
  document.getElementById('swap-button').style.display = 'none';
  // document.getElementById('brightness-button').style.display='none';
}

function swapSide() {
  const pullTab = document.getElementById('pull-tab')

  if (pullTab.classList.contains("pull-tab-right")) {
    pullTab.className = "pull-tab-left";
  }
  else if (pullTab.classList.contains("pull-tab-left")) {
    pullTab.className = "pull-tab-right";
  }
}
function changeTheme() {

}

function saveCurrentSettings() {
  const pullTab = document.getElementById('pull-tab')
  let settingsData = {};
  settingsData.height = pullTab.style.top;
  settingsData.pinRight = (pullTab.className == 'pull-tab-right');
  settingsData.darkTheme = true;

  browser.storage.local.set(settingsData).then(() => {
    console.log("Height:", settingsData.height);
    console.log("Pin Right:", settingsData.pinRight);
    console.log("Dark Theme:", settingsData.darkTheme);
    console.log("Settings saved");
  }).catch((error) => {
    console.error("Error saving settings:", error);
  });
}

function loadUserSettings() {
  const pullTab = document.getElementById('pull-tab');
  browser.storage.local.get(settingsData).then((result) => {
    console.log("apply Height:", result.height);
    console.log("apply Pin Right:", result.pinRight);
    console.log("apply Dark Theme:", result.darkTheme);
  }).catch((error) => {
    console.error("Error retrieving settings:", error);
  });
  //apply right/left pinning
  if (result.pinRight) {
    pullTab.classList.remove('pull-tab-left')
    pullTab.classList.add('pull-tab-right');
  }
  else {
    pullTab.classList.remove('pull-tab-right');
    pullTab.classList.add('pull-tab-left')
  }
  //apply vertical positioning
  pullTab.style.top = result.height;
  //apply theme

  // browser.storage.sync.get(data).then(data => {
  //     Object.keys(data).forEach(key => {
  //         const element = document.getElementById(key);
  //         if (element) {
  //             element.value = data[key];
  //         }
  //     });
  // });
}
//main code starts here

let isDragging = false;
let wasDragging = false;

let ignoreNextFullscreenClick = false; // necessary to prevent fullscreen being pressed after user exits contextmode/move-mode
let ignorePullTabInputAfterFullscreen = false;
let canDrag = true;

let longPressTimer;
let startX, startY;
let pinLeft = false;

// --- eventlistener functions ---
function handlePointerDown(e) {//fires when pulltab is pressed.
//will not do anything when we return from fullscreen via back-gesture
  if (!canDrag) {
    clearTimeout(longPressTimer); // Ensure any pending timer from a rapid tap is cleared
    return;
  }
  const pullTab = document.getElementById('pull-tab');
  startX = e.clientX - pullTab.offsetLeft;
  startY = e.clientY - pullTab.offsetTop;

  wasDragging = false; // Reset wasDragging at the start of interaction

  longPressTimer = setTimeout(() => {

    isDragging = true;
    wasDragging = true;
    pullTab.style.cursor = "grabbing";

    //show additional context buttons here, hide again in handlePointerUp()
    showContextButtons();

    document.addEventListener('pointermove', handlePointerMove, { passive: false });
    document.addEventListener('pointerup', handlePointerUp, { passive: false });
    // vibrate to let the user know of longpress interaction, also animation for same reason
    // navigator.vibrate(200);
  }, 500); // 500ms for long press
}

function handlePointerMove(e) {//fires when pulltab is longpressed, then moved
  const pullTab = document.getElementById('pull-tab');
  if (isDragging) {
    e.preventDefault();

    let newY = e.clientY - startY;
    pullTab.style.top = `${newY}px`;

    // //put the pulltab on left edge
    // if (e.clientX < (screen.availWidth / 2)) {
    //   pullTab.className = "pull-tab-left";
    // }
    // //put the pulltab on right edge (Standard Case)
    // if (e.clientX > (screen.availWidth / 2)) {
    //   pullTab.className = "pull-tab-right";
    // }

  }
}

function handlePointerUp(e) {//fires once pulltab is released
  const pullTab = document.getElementById('pull-tab');
  clearTimeout(longPressTimer);
  isDragging = false;
  wasDragging = false;
  pullTab.style.cursor = "default";
  document.removeEventListener('pointermove', handlePointerMove);
  document.removeEventListener('pointerup', handlePointerUp);
}
// function handlePointerLeave(e) {
//   if (!isDragging) {
//     clearTimeout(longPressTimer);
//   }
// }
// function handlePointerEnter(e) {
//   if (isDragging) {
//     const pullTab = document.getElementById('pull-tab');
//     pullTab.style.cursor = "grabbing";
//   }
// }


// VOID MAIN - not necessary in js, just for some order
function main() {

  browser.runtime.onMessage.addListener((message) => {
    if (message.action === "formData") {
      console.log("Settings Form data, received in content script:", message.data);
      console.log(message.data.setting_autoHide === 'true' ? true : false);

      settingsData.autohide = message.data.setting_autoHide === 'true' ? true : false;
      console.log("value of autohide:", settingsData.autohide);
      // Process the form data here as needed
    }
    if (message.action === "showPullTab") {
      document.getElementById('pull-tab').style.display = "";
    }
  });
  fetch(pullTabUrl).then(response => response.text()).then(html => {   //this line allows us to append our own js after the visited webpage
    // IMPORTANT CHANGE: Replace the placeholder with the actual, absolute CSS URL
    const modifiedHtml = html.replace('__PULLTAB_CSS_URL__', pullTabCssUrl);

    // Create a container for the pull tab
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);

    // Add event listener for the pull tab click
    const pullTab = document.getElementById('pull-tab');
    const fullscreenTab = document.getElementById('fullscreen-icon');

    const contextButtonBack = document.getElementById('back-button');
    const contextButtonBrightness = document.getElementById('brightness-button');
    const contextButtonSave = document.getElementById('save-button');
    const contextButtonSwap = document.getElementById('swap-button');

    fullscreenTab.addEventListener('click', () => {
      if (wasDragging || ignoreNextFullscreenClick) {
        e.preventDefault(); // Prevent the default click action (e.g., if there's an href)
        e.stopImmediatePropagation(); // Stop any other click handlers on this element

        // Reset the flag immediately after consuming the unwanted click
        ignoreNextFullscreenClick = false;
        return; // Exit the function, do not toggle fullscreen
      }
      toggleFullscreen();
      wasDragging = false;
    });

    pullTab.addEventListener('pointerdown', handlePointerDown);
    // pullTab.addEventListener('pointerleave', handlePointerLeave);
    // pullTab.addEventListener('pointerenter', handlePointerEnter);
    pullTab.addEventListener('pointerup', () => {
      setTimeout(() => {
        wasDragging = false;
      }, 0);
    });

    contextButtonBack.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      hideContextButtons();

      ignoreNextFullscreenClick = true; // Set flag to ignore the next click on fullscreen-icon
      setTimeout(() => {
        ignoreNextFullscreenClick = false;
      }, 100);
    })
    contextButtonSave.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      saveCurrentSettings();
    })

    contextButtonSwap.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); // Stop propagation to pullTab
      clearTimeout(longPressTimer); // Clear the timer immediat
    });
    contextButtonSwap.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      swapSide();
    })


  })
    .catch(error => {
      console.error('Error loading pull tab:', error);
    });
}

main();


/* ================= KEYBOARD OVERLAY FIX (added) =================
   全屏时软键盘会盖住页面底部，且 Firefox Android 在全屏下
   visualViewport 尺寸可能被冻结。此模块用三路信号检测键盘高度，
   把输入框(composer)顶到键盘上方。
   检测优先级: VirtualKeyboard API > 视口尺寸收缩 > 焦点+比例估算
   ============================================================== */
(function keyboardFix() {
  'use strict';
  if (window.__pulltab_kbfix) return;   // 防重复注入
  window.__pulltab_kbfix = true;

  var CFG = {
    kbRatio: 0.44,   // 回退估算：键盘高/布局视口高（实测 200/454）
    kbFixed: 0,      // 已知精确高度则填 px，0=自动
    minKB: 60,
    gap: 8,
    dbg: false
  };
  var log = function () { if (CFG.dbg) console.log('[kbfix]', arguments); };

  /* ---- 样式 ---- */
  var st = document.createElement('style');
  st.textContent =
    '.cgpt-kb-lift{transform:translate3d(0,calc(-1 * var(--cgpt-kb,0px)),0)!important;' +
    'transition:transform .14s cubic-bezier(.2,.8,.2,1)!important;will-change:transform}' +
    '.cgpt-kb-lift.cgpt-kb-snap{transition:none!important}';
  (document.head || document.documentElement).appendChild(st);

  var rect = function (el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    try { return el.getBoundingClientRect(); } catch (e) { return null; }
  };

  /* ---- 定位 ChatGPT 的输入框容器（其他网站同样适用通用回退） ---- */
  function findComposer() {
    var ta = document.querySelector(
      '#prompt-textarea, div[contenteditable="true"], textarea[data-id], form textarea, textarea'
    );
    if (!ta) return null;
    var el = ta;
    for (var i = 0; i < 8 && el.parentElement; i++) {
      el = el.parentElement;
      if (el === document.documentElement || el === document.body) break;
      var r = rect(el);
      if (!r || !r.width) continue;
      if (r.width > window.innerWidth * 0.5 && el.querySelector('button')) return el;
    }
    return ta.closest('form') || ta.parentElement || ta;
  }

  function findScroller() {
    var arts = document.querySelectorAll('[data-message-author-role], article');
    if (!arts.length) return null;
    var el = arts[0].parentElement;
    for (var i = 0; i < 30 && el; i++) {
      var cs = getComputedStyle(el);
      if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') return el;
      el = el.parentElement;
    }
    return null;
  }

  /* ---- VirtualKeyboard API（唯一能拿真实键盘高度的方式） ---- */
  var vkHeight = 0, vkSupported = false;
  try {
    if ('virtualKeyboard' in navigator) {
      navigator.virtualKeyboard.overlaysContent = true;
      navigator.virtualKeyboard.addEventListener('geometrychange', function () {
        var b = navigator.virtualKeyboard.boundingRect;
        vkHeight = b && b.height ? b.height : 0;
        log('vk', vkHeight);
        schedule();
      });
      vkSupported = true;
    }
  } catch (e) { /* ignore */ }

  /* ---- 状态 ---- */
  var baseH = 0, keyboardUp = false;
  var composer = null, scroller = null, raf = null;

  function measure() {
    var vv = window.visualViewport;
    var innerH = window.innerHeight || 0;
    var docH = document.documentElement.clientHeight || 0;
    var vvH = vv ? vv.height : 0;
    var vvTop = vv ? (vv.offsetTop || 0) : 0;
    var full = Math.max(innerH, docH, vvH);
    if (full > baseH) baseH = full;
    if (!baseH) baseH = full;

    var bySize = Math.max(0,
      vvH > 0 ? baseH - vvH - vvTop : 0,
      baseH - docH,
      baseH - innerH
    );
    var layoutH = docH || innerH || baseH;
    var byRatio = CFG.kbFixed > 0 ? CFG.kbFixed : Math.round(layoutH * CFG.kbRatio);

    var kb = 0, src = 'none';
    if (vkSupported && vkHeight > 0) { kb = vkHeight; src = 'vk'; }
    else if (bySize > CFG.minKB) { kb = bySize; src = 'size'; }
    else if (keyboardUp) { kb = byRatio; src = 'ratio'; }

    return { kb: kb, src: src, bySize: bySize, byRatio: byRatio,
             layoutH: layoutH, vvH: vvH };
  }

  function apply() {
    raf = null;
    var m = measure();
    var on = m.kb >= CFG.minKB;

    if (!composer || !document.contains(composer)) composer = findComposer();
    if (!scroller || !document.contains(scroller)) scroller = findScroller();

    if (on && composer) {
      var r = rect(composer);
      var lift = m.kb;
      if (r) {
        var target = m.layoutH - m.kb - CFG.gap;
        var need = r.bottom - target;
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
        requestAnimationFrame(function () {
          if (composer) composer.classList.remove('cgpt-kb-lift');
        });
      }
      if (scroller) scroller.style.removeProperty('padding-bottom');
    }
    log(m, on);
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(apply);
  }

  function isInput(t) {
    return !!t && (
      t.tagName === 'TEXTAREA' ||
      t.id === 'prompt-textarea' ||
      t.isContentEditable ||
      (t.closest && !!t.closest('#prompt-textarea, form'))
    );
  }

  /* ---- 绑定（content script 重载时只跑一次） ---- */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind, { once: true });
  } else {
    bind();
  }

  function bind() {
    var vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', schedule, { passive: true });
      vv.addEventListener('scroll', schedule, { passive: true });
    }
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('orientationchange', schedule, { passive: true });

    document.addEventListener('focusin', function (e) {
      if (isInput(e.target)) {
        keyboardUp = true;
        composer = findComposer();
        schedule();
        [30, 100, 200, 350, 550, 800, 1100, 1500].forEach(function (d) {
          setTimeout(schedule, d);
        });
      }
    }, { passive: true });

    document.addEventListener('focusout', function (e) {
      if (isInput(e.target)) {
        keyboardUp = false;
        vkHeight = 0;
        [50, 160, 320].forEach(function (d) { setTimeout(schedule, d); });
      }
    }, { passive: true });

    document.addEventListener('pointerdown', function (e) {
      if (keyboardUp && (!composer || !composer.contains(e.target))) {
        keyboardUp = false;
        setTimeout(schedule, 240);
      }
    }, { passive: true });

    document.addEventListener('fullscreenchange', function () {
      baseH = 0; composer = null; scroller = null; keyboardUp = false;
      [0, 120, 300, 600].forEach(function (t) { setTimeout(schedule, t); });
    }, { passive: true });

    setInterval(function () {
      if (!composer || !document.contains(composer)) {
        composer = findComposer();
        schedule();
      }
      if (keyboardUp) {
        var ae = document.activeElement;
        var inComposer = !!(ae && composer && composer.contains(ae));
        var isField = !!(ae && (ae.tagName === 'TEXTAREA' || ae.isContentEditable));
        if (!inComposer && !isField) { keyboardUp = false; schedule(); }
      }
    }, 1000);

    schedule();
  }
})();
