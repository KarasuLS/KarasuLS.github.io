import { CONFIG } from './config.js?v=20261207';
import { createGameScene } from './scene.js?v=20261207';
import { WaterJetSystem } from './waterJet.js?v=20261207';
import { PhysicsEngine } from './physics.js?v=20261207';
import { RingScoringSystem } from './ringScoring.js?v=20261207';
import { WaterEffectsSystem } from './effects.js?v=20261207';
import { DebugVisualizer } from './debug.js?v=20261207';
import { InputAndUIController } from './ui.js?v=20261207';

async function bootstrap() {
  const canvas = document.getElementById('game-canvas');
  const gameScene = createGameScene(canvas);
  const waterJets = new WaterJetSystem();
  const physics = new PhysicsEngine(waterJets);
  const scoring = new RingScoringSystem(CONFIG.rings.count);
  const effects = new WaterEffectsSystem(gameScene.scene, waterJets);
  const debugVis = new DebugVisualizer(gameScene.scene, physics, waterJets);

  let isPaused = false;
  let isDebug = false;
  let isWon = false;
  let elapsedGameTime = 0;
  let lastScoreResult = { totalScored: 0, pegCounts: [0, 0] };

  const ui = new InputAndUIController({
    onJetPulse(side) {
      if (isPaused || isWon) return;
      waterJets.triggerPulse(side);
      effects.spawnJetBurst(side);
    },
    onTogglePause() {
      if (isWon) return;
      isPaused = !isPaused;
      ui.setPaused(isPaused);
    },
    onRestart() {
      isPaused = false;
      isWon = false;
      elapsedGameTime = 0;
      waterJets.reset();
      physics.reset();
      scoring.reset(CONFIG.rings.count);
      effects.reset();
      lastScoreResult = { totalScored: 0, pegCounts: [0, 0] };
      ui.setPaused(false);
      ui.hideWin();
      ui.updateHud(0, 0, 0);
      physics.syncMeshes(gameScene.ringMeshes);
    },
    onToggleDebug() {
      isDebug = !isDebug;
      debugVis.setEnabled(isDebug);
      ui.setDebugVisible(isDebug);
    },
  });

  await physics.init();
  physics.syncMeshes(gameScene.ringMeshes);
  ui.hideLoading();

  window.addEventListener('resize', () => gameScene.handleResize());

  let lastTime = performance.now();
  let fpsAvg = 60;

  function animate(now) {
    requestAnimationFrame(animate);
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    fpsAvg = fpsAvg * 0.9 + (1 / rawDt) * 0.1;

    if (!isPaused) {
      if (!isWon) {
        elapsedGameTime += rawDt;
      }

      // 1. 固定时间步长推进刚体与水流物理
      physics.step(rawDt);

      // 2. 同步刚体位姿到 Three.js 圆环网格
      physics.syncMeshes(gameScene.ringMeshes);

      // 3. 真实空间穿柱套圈判定
      const scoreRes = scoring.update(rawDt, physics.rings, physics.pegs);
      lastScoreResult = scoreRes;

      if (scoreRes.newlyScoredIndices.length > 0) {
        for (const ringIdx of scoreRes.newlyScoredIndices) {
          const pegIdx = scoring.states[ringIdx].threadedPeg;
          const peg = physics.pegs[pegIdx];
          if (peg) {
            effects.spawnScoreSparkle(peg.x, peg.baseY, peg.z);
          }
        }
      }

      if (!isWon && scoreRes.totalScored >= CONFIG.rings.count) {
        isWon = true;
        ui.showWin(waterJets.totalPulseCount, elapsedGameTime);
      }

      // 4. 同步水流粒子、水面扰动与掌机物理按钮动画
      effects.update(rawDt, elapsedGameTime);
      const summary = waterJets.getSideSummary();
      gameScene.updateVisualAccessories(
        elapsedGameTime,
        rawDt,
        summary.leftEnergy,
        summary.rightEnergy,
        ui.isPressed('left'),
        ui.isPressed('right')
      );

      ui.updateHud(scoreRes.totalScored, waterJets.totalPulseCount, elapsedGameTime);
      if (isDebug) {
        ui.updateDebugMetrics(summary, scoreRes.pegCounts, fpsAvg);
      }
    } else {
      // 暂停时依然响应按钮按压回弹并渲染静止画面
      const summary = waterJets.getSideSummary();
      gameScene.updateVisualAccessories(
        elapsedGameTime,
        rawDt,
        0,
        0,
        ui.isPressed('left'),
        ui.isPressed('right')
      );
      if (isDebug) {
        ui.updateDebugMetrics(summary, lastScoreResult.pegCounts, fpsAvg);
      }
    }

    if (isDebug) {
      debugVis.update();
    }

    gameScene.renderer.render(gameScene.scene, gameScene.camera);
  }

  requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error('初始化失败:', err);
  const card = document.querySelector('#overlay-loading .modal-card');
  if (card) {
    card.innerHTML = `<h2>初始化失败</h2><p>请使用本地 HTTP 服务器或现代浏览器打开本页面。<br><small>${String(err)}</small></p>`;
  }
});
