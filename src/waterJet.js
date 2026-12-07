import * as THREE from '../vendor/three/three.module.min.js?v=20261207';
import { CONFIG } from './config.js?v=20261207';

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 喷水脉冲物理场管理器
 * 支持三阶段脉冲（喷射 -> 衰减 -> 结束）及多脉冲线性叠加
 */
export class WaterJetSystem {
  constructor() {
    this.pulses = [];
    this.nextId = 1;
    this.totalPulseCount = 0;
    this.simTime = 0;
  }

  reset() {
    this.pulses.length = 0;
    this.totalPulseCount = 0;
    this.simTime = 0;
  }

  /**
   * 触发单次喷水脉冲
   * @param {'left' | 'right'} side
   */
  triggerPulse(side) {
    const { nozzles, jetPulse } = CONFIG;
    const sign = side === 'left' ? -1 : 1;
    const pulse = {
      id: this.nextId++,
      side,
      sign,
      originX: sign * nozzles.xOffset,
      originY: nozzles.yBase,
      originZ: nozzles.zOffset,
      age: 0,
      rampDuration: jetPulse.rampDuration,
      duration: jetPulse.totalDuration,
      peakSpeed: jetPulse.peakSpeed,
      phase: 'A', // 'A' 喷射 | 'B' 衰减 | 'C' 结束
      intensity: 0,
      frontY: nozzles.yBase,
    };
    this.pulses.push(pulse);
    this.totalPulseCount += 1;
    return pulse;
  }

  /**
   * 推进所有活跃脉冲的时间状态
   */
  step(dt) {
    this.simTime += dt;
    const { jetPulse } = CONFIG;
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.age += dt;
      // 允许实时通过调试滑块更新当前参数
      p.duration = jetPulse.totalDuration;
      p.peakSpeed = jetPulse.peakSpeed;

      if (p.age >= p.duration) {
        p.phase = 'C';
        p.intensity = 0;
        this.pulses.splice(i, 1);
        continue;
      }

      if (p.age < p.rampDuration) {
        // 阶段 A：喷射上升期
        p.phase = 'A';
        p.intensity = smoothstep(0, p.rampDuration, p.age);
      } else {
        // 阶段 B：衰减与向上扩散期
        p.phase = 'B';
        const decayT = (p.age - p.rampDuration) / Math.max(0.01, p.duration - p.rampDuration);
        p.intensity = Math.pow(1 - decayT, 1.55);
      }

      p.frontY = p.originY + p.age * jetPulse.plumeRiseSpeed;
    }
  }

  /**
   * 计算某世界坐标点处由所有叠加脉冲产生的合成水流速度矢量
   * @param {THREE.Vector3} pos
   * @param {THREE.Vector3} out
   */
  evaluateVelocityAt(pos, out) {
    out.set(0, 0, 0);
    if (this.pulses.length === 0) return out;

    const { jetPulse, tank, pegs } = CONFIG;

    // 实体托盘对上方已套入圆环的物理绕流屏蔽系数（托盘实体阻挡下方上升水流直吹已落定圆环）
    let pegWakeShield = 1.0;
    if (pos.y >= pegs.baseY - 0.12 && pos.y <= pegs.baseY + pegs.height * 0.72) {
      for (const sx of [-pegs.xOffset, pegs.xOffset]) {
        const dPegXZ = Math.hypot(pos.x - sx, pos.z - pegs.zOffset);
        if (dPegXZ < 0.48) {
          const radialMask = 1 - smoothstep(0.24, 0.48, dPegXZ);
          const heightMask = 1 - smoothstep(pegs.baseY + 0.35, pegs.baseY + pegs.height * 0.72, pos.y);
          pegWakeShield = Math.min(pegWakeShield, 1 - 0.84 * radialMask * heightMask);
        }
      }
    }

    for (let i = 0; i < this.pulses.length; i++) {
      const p = this.pulses[i];
      if (p.intensity <= 0.001) continue;

      const dy = pos.y - p.originY;
      if (dy < -0.15 || dy > p.frontY + 0.4) continue;

      // 波前平滑到达包络
      const waveEnv = dy <= p.frontY
        ? 1.0
        : Math.max(0, 1 - (dy - p.frontY) / 0.4);

      const clampedDy = Math.max(0, dy);
      // 喷流中心线随高度略微向内偏移，贴合掌机闭式水箱的回流特征
      const plumeCenterX = p.originX - p.sign * clampedDy * 0.12;
      const dx = pos.x - plumeCenterX;
      const dz = pos.z - p.originZ;

      // 喷流半径随高度增加而扩散，Z 轴适当放宽以覆盖贴近前后玻璃的区域
      const jetRadius = jetPulse.baseRadius + jetPulse.spreadSlope * clampedDy;
      const rSq = dx * dx + (dz * 0.72) * (dz * 0.72);
      const radialFactor = Math.exp(-rSq / (jetRadius * jetRadius));

      // 轴向强度随距离减弱
      const heightDecay = Math.exp(-clampedDy * 0.18);

      const coreSpeed = p.peakSpeed * p.intensity * waveEnv * radialFactor * heightDecay * pegWakeShield;

      // 向上主推力 + 轻微内偏 + Z 向归中流线（贴合窄水箱中心面流动）
      let vx = -p.sign * coreSpeed * 0.15;
      let vy = coreSpeed;
      const vz = -dz * (coreSpeed * 0.30 + p.intensity * 0.68);

      // 顶部区域封闭水箱折射回流（引导圆环越过柱顶后在目标柱上方减速降落，提高自然套圈命中率）
      if (pos.y > tank.waterLevel * 0.62) {
        const topRatio = smoothstep(tank.waterLevel * 0.62, tank.waterLevel * 0.94, pos.y);
        vx += -p.sign * (coreSpeed * jetPulse.inwardCirculation * 1.45 + p.peakSpeed * p.intensity * 0.16) * topRatio;
      }

      // 全水箱底部回扫环流 + 贴底抬升扰动（彻底消除底部中央与角落静止死区）
      if (pos.y < 1.02) {
        const bottomBand = 1 - smoothstep(0.05, 1.02, pos.y);
        const dirToNozzle = p.originX - pos.x;
        const distX = Math.abs(dirToNozzle);
        if (distX > 0.18) {
          // 无论距离喷口多远，底部均存在明显的回流扫动，将搁浅圆环送回喷水区
          const sweepFalloff = 0.45 + 0.55 * Math.exp(-distX * 0.35);
          const sweepSpeed = p.peakSpeed * p.intensity * 0.22 * jetPulse.bottomSweepStrength * bottomBand * sweepFalloff;
          vx += Math.sign(dirToNozzle) * sweepSpeed;
        }
        // 贴底微弱上浮脉冲扰动，使平躺贴底的圆环能够抬起并随水流脱困
        if (pos.y < 0.56) {
          const floorBand = 1 - smoothstep(0.04, 0.56, pos.y);
          vy += p.intensity * jetPulse.floorLiftStrength * floorBand;
        }
      }

      out.x += vx;
      out.y += vy;
      out.z += vz;
    }

    // 双侧同时喷水时的对冲涡旋脱落与中央下洗回流（避免对称抵消在中央形成大片静水死区）
    const { leftEnergy, rightEnergy } = this.getSideSummary();
    const dualOverlap = Math.min(leftEnergy, rightEnergy);
    if (dualOverlap > 0.02) {
      const absX = Math.abs(pos.x);
      if (absX < 1.45) {
        const centerMask = 1 - smoothstep(0.15, 1.45, absX);
        // 1) 上部中央两股顶部回流对撞后产生下洗与周期性摆动脱落（卡门涡街式失稳）
        if (pos.y > 1.70) {
          const upperMask = smoothstep(1.70, 2.75, pos.y);
          const sway = Math.sin(this.simTime * 4.6 + pos.y * 1.35 + pos.z * 1.8);
          out.x += dualOverlap * 1.15 * centerMask * upperMask * sway;
          out.y -= dualOverlap * 1.05 * centerMask * upperMask;
        }
        // 2) 底部中央滞止区被对冲回流冲击产生翻滚抬升与左右散流，防止圆环停死在底心
        if (pos.y < 1.10) {
          const floorMask = 1 - smoothstep(0.05, 1.10, pos.y);
          const churnSway = Math.cos(this.simTime * 5.8 + pos.x * 1.6 + pos.z * 2.2);
          out.x += dualOverlap * 1.65 * centerMask * floorMask * churnSway;
          out.y += dualOverlap * 1.35 * centerMask * floorMask * (0.55 + 0.45 * Math.abs(churnSway));
        }
      }
    }

    return out;
  }

  /**
   * 获取左右喷口当前的合成活跃能量 (0 ~ 2+) 用于视觉波纹与调试显示
   */
  getSideSummary() {
    let leftCount = 0;
    let rightCount = 0;
    let leftEnergy = 0;
    let rightEnergy = 0;
    for (const p of this.pulses) {
      if (p.side === 'left') {
        leftCount++;
        leftEnergy += p.intensity;
      } else {
        rightCount++;
        rightEnergy += p.intensity;
      }
    }
    return { leftCount, rightCount, leftEnergy, rightEnergy };
  }
}
