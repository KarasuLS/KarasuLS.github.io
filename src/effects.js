import * as THREE from '../vendor/three/three.module.min.js?v=20261207';
import { CONFIG } from './config.js?v=20261207';

/**
 * 气泡与动态水流柱特效系统
 * 严格与 WaterJetSystem 的真实物理脉冲及速度场同步，避免视觉与物理脱节
 */
export class WaterEffectsSystem {
  constructor(scene, waterJets) {
    this.scene = scene;
    this.waterJets = waterJets;
    this._tmpVel = new THREE.Vector3();
    this._dummy = new THREE.Object3D();

    // 1. 气泡粒子池（InstancedMesh 复用单一球体几何与高光材质）
    const maxBubbles = CONFIG.effects.maxBubbles;
    this.bubbleGeo = new THREE.SphereGeometry(0.036, 10, 8);
    this.bubbleMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      depthWrite: false,
    });

    this.bubbleMesh = new THREE.InstancedMesh(this.bubbleGeo, this.bubbleMat, maxBubbles);
    this.bubbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bubbleMesh.frustumCulled = false;
    this.bubbleMesh.renderOrder = 7;
    this.scene.add(this.bubbleMesh);

    this.bubbles = Array.from({ length: maxBubbles }, () => ({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      age: 0,
      life: 1,
      scale: 1,
      wobblePhase: Math.random() * Math.PI * 2,
    }));
    this._cursor = 0;

    // 隐藏未激活气泡
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < maxBubbles; i++) {
      this.bubbleMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.bubbleMesh.instanceMatrix.needsUpdate = true;

    // 2. 喷口动态水柱光束池（复用几何与材质，反映活跃脉冲阶段 A/B）
    this.plumePoolSize = 12;
    this.plumeGeo = new THREE.CylinderGeometry(0.32, 0.14, 1.0, 20, 1, true);
    this.plumeGeo.translate(0, 0.5, 0); // 底部锚点在 y = 0
    this.plumes = [];
    for (let i = 0; i < this.plumePoolSize; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.plumeGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 6;
      this.scene.add(mesh);
      this.plumes.push(mesh);
    }
  }

  /**
   * 由一次物理喷水脉冲触发对应的喷口气泡
   */
  spawnJetBurst(side) {
    const { nozzles, effects } = CONFIG;
    const sign = side === 'left' ? -1 : 1;
    const originX = sign * nozzles.xOffset;
    const originY = nozzles.yBase + 0.04;
    const originZ = nozzles.zOffset;

    for (let i = 0; i < effects.bubblesPerPulse; i++) {
      const b = this.bubbles[this._cursor];
      this._cursor = (this._cursor + 1) % this.bubbles.length;

      const angle = Math.random() * Math.PI * 2;
      const rad = Math.random() * nozzles.radius * 0.85;
      b.active = true;
      b.pos.set(
        originX + Math.cos(angle) * rad,
        originY + Math.random() * 0.12,
        originZ + Math.sin(angle) * rad
      );
      b.vel.set(
        (Math.random() - 0.5) * 0.45 - sign * 0.2,
        1.1 + Math.random() * 1.4,
        (Math.random() - 0.5) * 0.45
      );
      b.age = 0;
      b.life = 0.85 + Math.random() * 0.95;
      b.scale = 0.55 + Math.random() * 1.15;
      b.wobblePhase = Math.random() * Math.PI * 2;
    }
  }

  /**
   * 套入成功时在对应目标柱周围产生一小簇庆祝气泡
   */
  spawnScoreSparkle(pegX, pegBaseY, pegZ) {
    for (let i = 0; i < 24; i++) {
      const b = this.bubbles[this._cursor];
      this._cursor = (this._cursor + 1) % this.bubbles.length;

      const ang = (i / 24) * Math.PI * 2 + Math.random() * 0.3;
      const rad = 0.18 + Math.random() * 0.22;
      b.active = true;
      b.pos.set(pegX + Math.cos(ang) * rad, pegBaseY + 0.12 + Math.random() * 0.55, pegZ + Math.sin(ang) * rad);
      b.vel.set(Math.cos(ang) * 0.45, 0.9 + Math.random() * 1.1, Math.sin(ang) * 0.45);
      b.age = 0;
      b.life = 0.9 + Math.random() * 0.6;
      b.scale = 0.7 + Math.random() * 0.9;
      b.wobblePhase = Math.random() * Math.PI * 2;
    }
  }

  reset() {
    for (let i = 0; i < this.bubbles.length; i++) {
      this.bubbles[i].active = false;
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.bubbleMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.bubbleMesh.instanceMatrix.needsUpdate = true;
    for (const p of this.plumes) {
      p.visible = false;
    }
  }

  update(dt, elapsed) {
    const { tank } = CONFIG;
    const hw = tank.width * 0.5 - 0.08;
    const hd = tank.depth * 0.5 - 0.08;

    // 1. 气泡按真实物理水流场 + 浮力上升运动
    for (let i = 0; i < this.bubbles.length; i++) {
      const b = this.bubbles[i];
      if (!b.active) continue;

      b.age += dt;
      if (b.age >= b.life || b.pos.y >= tank.waterLevel - 0.04) {
        b.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.bubbleMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      // 采样当前点真实水速
      this.waterJets.evaluateVelocityAt(b.pos, this._tmpVel);

      // 水流速度拖曳 + 气泡自然上浮 + 轻微左右螺旋摆动
      const dragBlend = Math.min(1, dt * 6.5);
      b.vel.x += (this._tmpVel.x * 0.62 - b.vel.x) * dragBlend;
      b.vel.y += (this._tmpVel.y * 0.55 + 0.85 - b.vel.y) * dragBlend;
      b.vel.z += (this._tmpVel.z * 0.62 - b.vel.z) * dragBlend;

      b.pos.x += b.vel.x * dt + Math.sin(elapsed * 8 + b.wobblePhase) * 0.14 * dt;
      b.pos.y += b.vel.y * dt;
      b.pos.z += b.vel.z * dt + Math.cos(elapsed * 7 + b.wobblePhase) * 0.14 * dt;

      b.pos.x = Math.max(-hw, Math.min(hw, b.pos.x));
      b.pos.z = Math.max(-hd, Math.min(hd, b.pos.z));

      const lifeRatio = b.age / b.life;
      const fadeScale = lifeRatio < 0.15
        ? lifeRatio / 0.15
        : 1 - Math.pow((lifeRatio - 0.15) / 0.85, 2.0);
      const s = Math.max(0.001, b.scale * fadeScale);

      this._dummy.position.copy(b.pos);
      this._dummy.scale.set(s, s, s);
      this._dummy.updateMatrix();
      this.bubbleMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.bubbleMesh.instanceMatrix.needsUpdate = true;

    // 2. 动态水柱视觉波束，直接绑定 waterJets.pulses 的真实年龄与强度
    const pulses = this.waterJets.pulses;
    for (let i = 0; i < this.plumePoolSize; i++) {
      const mesh = this.plumes[i];
      if (i >= pulses.length) {
        mesh.visible = false;
        continue;
      }
      const p = pulses[i];
      const height = Math.min(tank.waterLevel - p.originY, Math.max(0.2, p.frontY - p.originY));
      const spreadScale = 1 + p.age * 1.1;
      mesh.visible = true;
      mesh.position.set(p.originX, p.originY, p.originZ);
      mesh.rotation.z = p.sign * 0.12; // 略微向水箱内侧倾斜，与水流场偏转角一致
      mesh.scale.set(spreadScale, height, spreadScale);
      mesh.material.opacity = p.intensity * 0.24;
    }
  }

  dispose() {
    this.bubbleGeo.dispose();
    this.bubbleMat.dispose();
    this.plumeGeo.dispose();
    this.plumes.forEach((p) => p.material.dispose());
  }
}
