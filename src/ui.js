import { CONFIG } from './config.js?v=20261207';

/**
 * 格式化秒数为 MM:SS
 */
export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(s / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

/**
 * 键盘状态机、指针按键与 HUD 交互管理
 * 严格实现“每次按下方向键仅产生一次喷水，长按不连发，支持快速连点与双侧同时触发”
 */
export class InputAndUIController {
  constructor(callbacks) {
    this.callbacks = callbacks;

    // 按键状态表（防止长按 keydown 自动重复）
    this.keysDown = {
      ArrowLeft: false,
      ArrowRight: false,
    };
    this.pointerDown = {
      left: false,
      right: false,
    };
    this.activePointers = new Map(); // pointerId -> 'left' | 'right'，支持手机双拇指同时按压

    // DOM 元素引用
    this.canvas = document.getElementById('game-canvas');
    this.elScore = document.getElementById('score-count');
    this.elTotal = document.getElementById('total-count');
    this.elPulseCount = document.getElementById('pulse-count');
    this.elElapsed = document.getElementById('elapsed-time');

    this.btnLeft = document.getElementById('btn-jet-left');
    this.btnRight = document.getElementById('btn-jet-right');
    this.btnPause = document.getElementById('btn-pause');
    this.btnRestart = document.getElementById('btn-restart');
    this.btnDebug = document.getElementById('btn-debug');

    this.overlayLoading = document.getElementById('overlay-loading');
    this.overlayPause = document.getElementById('overlay-pause');
    this.overlayWin = document.getElementById('overlay-win');
    this.elWinSummary = document.getElementById('win-summary');

    this.debugPanel = document.getElementById('debug-panel');
    this.dbgLeftPulse = document.getElementById('dbg-left-pulse');
    this.dbgRightPulse = document.getElementById('dbg-right-pulse');
    this.dbgFps = document.getElementById('dbg-fps');
    this.dbgPegs = document.getElementById('dbg-pegs');

    this.elTotal.textContent = String(CONFIG.rings.count);
    this._bindEvents();
  }

  _bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        // 关键防连发逻辑：忽略操作系统 keydown repeat，且检查自身按下状态
        if (e.repeat || this.keysDown[e.code]) return;
        this.keysDown[e.code] = true;
        const side = e.code === 'ArrowLeft' ? 'left' : 'right';
        this._syncJetButtonVisual(side, true);
        this.callbacks.onJetPulse(side);
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        this.callbacks.onTogglePause();
        return;
      }

      if (e.code === 'KeyR') {
        if (e.repeat) return;
        this.callbacks.onRestart();
        return;
      }

      if (e.code === 'KeyD') {
        if (e.repeat) return;
        this.callbacks.onToggleDebug();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        this.keysDown[e.code] = false;
        const side = e.code === 'ArrowLeft' ? 'left' : 'right';
        this._syncJetButtonVisual(side, false);
      }
    });

    // 窗口失焦或切换标签页时清理按键状态，防止键位卡死
    const clearAllKeys = () => {
      this.keysDown.ArrowLeft = false;
      this.keysDown.ArrowRight = false;
      this.activePointers.clear();
      this.pointerDown.left = false;
      this.pointerDown.right = false;
      this._syncJetButtonVisual('left', false);
      this._syncJetButtonVisual('right', false);
    };
    window.addEventListener('blur', clearAllKeys);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearAllKeys();
    });

    const syncPointerState = () => {
      let left = false;
      let right = false;
      for (const side of this.activePointers.values()) {
        if (side === 'left') left = true;
        if (side === 'right') right = true;
      }
      this.pointerDown.left = left;
      this.pointerDown.right = right;
      this._syncJetButtonVisual('left', left);
      this._syncJetButtonVisual('right', right);
    };

    // 底部视觉按钮指针交互（支持多指同时点击、按住不连发）
    const bindJetButton = (btn, side) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.activePointers.has(e.pointerId)) return;
        this.activePointers.set(e.pointerId, side);
        syncPointerState();
        this.callbacks.onJetPulse(side);
      });
    };

    // 手机端可直接点击画面左/右半区或 3D 掌机蓝色实体按键进行喷水
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      if (this.activePointers.has(e.pointerId)) return;
      const side = e.clientX < window.innerWidth * 0.5 ? 'left' : 'right';
      this.activePointers.set(e.pointerId, side);
      syncPointerState();
      this.callbacks.onJetPulse(side);
    });

    const releasePointer = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.delete(e.pointerId);
      syncPointerState();
    };
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);

    bindJetButton(this.btnLeft, 'left');
    bindJetButton(this.btnRight, 'right');

    this.btnPause.addEventListener('click', () => this.callbacks.onTogglePause());
    this.btnRestart.addEventListener('click', () => this.callbacks.onRestart());
    this.btnDebug.addEventListener('click', () => this.callbacks.onToggleDebug());

    document.getElementById('btn-resume').addEventListener('click', () => this.callbacks.onTogglePause());
    document.getElementById('btn-pause-restart').addEventListener('click', () => this.callbacks.onRestart());
    document.getElementById('btn-win-restart').addEventListener('click', () => this.callbacks.onRestart());
    document.getElementById('btn-debug-close').addEventListener('click', () => this.callbacks.onToggleDebug());

    // 调试面板实时参数滑块
    const bindSlider = (id, valId, suffix, setter) => {
      const input = document.getElementById(id);
      const valEl = document.getElementById(valId);
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        valEl.textContent = v.toFixed(id === 'rng-buoyancy' ? 3 : 2).replace(/\.?0+$/, (m) => (m === '.00' ? '.0' : m)) + suffix;
        setter(v);
      });
    };

    bindSlider('rng-peak-speed', 'val-peak-speed', '', (v) => { CONFIG.jetPulse.peakSpeed = v; });
    bindSlider('rng-buoyancy', 'val-buoyancy', '', (v) => { CONFIG.physics.buoyancyRatio = v; });
    bindSlider('rng-duration', 'val-duration', '', (v) => { CONFIG.jetPulse.totalDuration = v; });
    bindSlider('rng-drag', 'val-drag', '', (v) => { CONFIG.physics.linearDragNormal = v; });
  }

  _syncJetButtonVisual(side, active) {
    const btn = side === 'left' ? this.btnLeft : this.btnRight;
    btn.classList.toggle('pressed', active);
  }

  isPressed(side) {
    return side === 'left'
      ? (this.keysDown.ArrowLeft || this.pointerDown.left)
      : (this.keysDown.ArrowRight || this.pointerDown.right);
  }

  hideLoading() {
    this.overlayLoading.classList.add('hidden');
  }

  setPaused(paused) {
    this.btnPause.textContent = paused ? '继续' : '暂停';
    this.overlayPause.classList.toggle('hidden', !paused);
  }

  setDebugVisible(visible) {
    this.btnDebug.classList.toggle('active', visible);
    this.debugPanel.classList.toggle('hidden', !visible);
  }

  showWin(pulseCount, elapsedSeconds) {
    this.elWinSummary.textContent = `你用 ${pulseCount} 次喷水、耗时 ${formatTime(elapsedSeconds)} 将全部 ${CONFIG.rings.count} 个圆环套入目标柱！`;
    this.overlayWin.classList.remove('hidden');
  }

  hideWin() {
    this.overlayWin.classList.add('hidden');
  }

  updateHud(score, totalPulses, elapsedSeconds) {
    this.elScore.textContent = String(score);
    this.elPulseCount.textContent = String(totalPulses);
    this.elElapsed.textContent = formatTime(elapsedSeconds);
  }

  updateDebugMetrics(summary, pegCounts, renderFps) {
    this.dbgLeftPulse.textContent = `${summary.leftCount} / ${summary.leftEnergy.toFixed(2)}`;
    this.dbgRightPulse.textContent = `${summary.rightCount} / ${summary.rightEnergy.toFixed(2)}`;
    this.dbgFps.textContent = `${Math.round(renderFps)} FPS (120 Hz phy)`;
    this.dbgPegs.textContent = `L:${pegCounts[0]} | R:${pegCounts[1]}`;
  }
}
