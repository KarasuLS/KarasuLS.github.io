import * as THREE from '../vendor/three/three.module.min.js?v=20261207';
import { CONFIG } from './config.js?v=20261207';

/**
 * 真实空间穿柱套圈判定系统
 * 仅当圆环中心孔洞对齐目标柱、柱体实际穿过孔洞、
 * 且圆环沿柱身落至根部/堆叠区稳定停留后才计分。
 * 绝不修改刚体坐标或使用任何自动吸附。
 */
export class RingScoringSystem {
  constructor(ringCount) {
    this.states = [];
    this._normal = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this.reset(ringCount);
  }

  reset(ringCount = this.states.length) {
    this.states = Array.from({ length: ringCount }, () => ({
      threadedPeg: -1,
      settleTimer: 0,
      isScored: false,
      newlyScoredThisFrame: false,
    }));
  }

  /**
   * 每帧基于刚体真实空间位姿更新套圈状态
   */
  update(dt, physicsRings, pegs) {
    const { scoring } = CONFIG;
    let totalScored = 0;
    const pegCounts = [0, 0];
    const newlyScoredIndices = [];

    for (let i = 0; i < physicsRings.length; i++) {
      const ring = physicsRings[i];
      const state = this.states[i];
      state.newlyScoredThisFrame = false;

      const rb = ring.body;
      const t = rb.translation();
      const r = rb.rotation();

      this._quat.set(r.x, r.y, r.z, r.w);
      this._normal.set(0, 1, 0).applyQuaternion(this._quat);
      // 保证法线方向向上，计算圆环孔洞轴线与竖直柱轴线 (0,1,0) 的夹角余弦
      if (this._normal.y < 0) this._normal.negate();
      const cosAlpha = this._normal.y;

      let matchedPeg = -1;
      let matchedH = 0;

      if (cosAlpha >= scoring.minAlignmentCos) {
        for (let pIdx = 0; pIdx < pegs.length; pIdx++) {
          const peg = pegs[pIdx];
          // 精确求解竖直柱轴线 (peg.x, y, peg.z) 与圆环中平面的交点高度 yHit
          const dx = peg.x - t.x;
          const dz = peg.z - t.z;
          const yHit = t.y - (this._normal.x * dx + this._normal.z * dz) / this._normal.y;
          const dy = yHit - t.y;
          // 在圆环平面内，柱轴交点距圆环中心的真实三维距离
          const planeDist = Math.hypot(dx, dy, dz);
          const h = yHit - peg.baseY;

          const maxDist = state.threadedPeg === pIdx
            ? scoring.maxHoleOffset + 0.025
            : scoring.maxHoleOffset;

          // 几何关系检验：柱轴真实穿过圆环孔洞、且交点位于柱身有效高度范围内
          if (
            planeDist <= maxDist &&
            h >= scoring.minHeightOnPeg &&
            h <= peg.height - 0.08
          ) {
            matchedPeg = pIdx;
            matchedH = h;
            break;
          }
        }
      }

      if (matchedPeg === -1) {
        // 未套在柱子上（或在空中、弹开、脱落）
        state.threadedPeg = -1;
        state.settleTimer = 0;
        state.isScored = false;
        continue;
      }

      if (state.threadedPeg !== matchedPeg) {
        // 刚刚从柱顶穿入另一根柱子
        state.threadedPeg = matchedPeg;
        state.settleTimer = 0;
        state.isScored = false;
      }

      const peg = pegs[matchedPeg];
      const inLowerZone = matchedH <= peg.height * scoring.maxHeightRatio;
      const isCalm =
        ring.lastSpeed <= scoring.settleLinearSpeed &&
        ring.lastAngSpeed <= scoring.settleAngularSpeed;

      if (!state.isScored) {
        if (inLowerZone && isCalm) {
          state.settleTimer += dt;
          if (state.settleTimer >= scoring.settleHoldSeconds) {
            state.isScored = true;
            state.newlyScoredThisFrame = true;
            newlyScoredIndices.push(i);
          }
        } else {
          // 仍在剧烈晃动或尚在柱尖附近，重置稳定计时
          state.settleTimer = Math.max(0, state.settleTimer - dt * 1.5);
        }
      }

      if (state.isScored) {
        totalScored++;
        pegCounts[matchedPeg]++;
      }
    }

    return {
      totalScored,
      pegCounts,
      newlyScoredIndices,
    };
  }
}
