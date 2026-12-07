import * as THREE from '../vendor/three/three.module.min.js?v=20261207';
import RAPIER from '../vendor/rapier.es.js?v=20261207';
import { CONFIG } from './config.js?v=20261207';

const UP = new THREE.Vector3(0, 1, 0);
const LOCAL_SAMPLE_OFFSETS = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * 封装 Rapier 3D 刚体世界与自定义水流体近似物理（浮力、各向异性水阻、喷水耦合）
 */
export class PhysicsEngine {
  constructor(waterJets) {
    this.waterJets = waterJets;
    this.world = null;
    this.rings = [];
    this.pegs = [];
    this.accumulator = 0;

    // 复用临时向量，避免物理步内产生 GC 抖动
    this._pos = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._invQuat = new THREE.Quaternion();
    this._vel = new THREE.Vector3();
    this._angVel = new THREE.Vector3();
    this._sampleWorld = new THREE.Vector3();
    this._offsetWorld = new THREE.Vector3();
    this._vPoint = new THREE.Vector3();
    this._vWater = new THREE.Vector3();
    this._vRel = new THREE.Vector3();
    this._vRelLocal = new THREE.Vector3();
    this._forceLocal = new THREE.Vector3();
    this._forceWorld = new THREE.Vector3();
    this._cross = new THREE.Vector3();
    this._netFluidForce = new THREE.Vector3();
  }

  async init() {
    await RAPIER.init();
    this._buildWorld();
  }

  _buildWorld() {
    if (this.world) {
      this.world.free();
    }

    const { tank, pegs, rings, physics } = CONFIG;
    this.world = new RAPIER.World({ x: 0.0, y: physics.gravity, z: 0.0 });
    this.world.timestep = physics.fixedTimeStep;
    this.world.integrationParameters.numSolverIterations = physics.solverIterations;
    this.rings = [];
    this.pegs = [];

    // 1. 构建水箱内腔六面刚体墙（厚 0.6，彻底杜绝穿模）
    const wt = 0.6;
    const hw = tank.width * 0.5;
    const hh = tank.height * 0.5;
    const hd = tank.depth * 0.5;

    const wallBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const walls = [
      { size: [hw + wt, wt * 0.5, hd + wt], pos: [0, -wt * 0.5, 0] },                // 底面 y = 0
      { size: [hw + wt, wt * 0.5, hd + wt], pos: [0, tank.height + wt * 0.5, 0] },  // 顶盖 y = height
      { size: [wt * 0.5, hh + wt, hd + wt], pos: [-hw - wt * 0.5, hh, 0] },         // 左壁
      { size: [wt * 0.5, hh + wt, hd + wt], pos: [hw + wt * 0.5, hh, 0] },          // 右壁
      { size: [hw + wt, hh + wt, wt * 0.5], pos: [0, hh, hd + wt * 0.5] },          // 前壁
      { size: [hw + wt, hh + wt, wt * 0.5], pos: [0, hh, -hd - wt * 0.5] },         // 后壁
    ];

    for (const w of walls) {
      const col = RAPIER.ColliderDesc.cuboid(w.size[0], w.size[1], w.size[2])
        .setTranslation(w.pos[0], w.pos[1], w.pos[2])
        .setFriction(physics.wallFriction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(physics.wallRestitution);
      this.world.createCollider(col, wallBody);
    }

    // 2. 构建两根位于水箱中部的目标柱碰撞体（含平顶托盘与后壁支撑臂）
    const pegPositions = [-pegs.xOffset, pegs.xOffset];
    const strutLen = pegs.zOffset + tank.depth * 0.5;
    const armQuat = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(0, 0, 1));

    for (let i = 0; i < pegPositions.length; i++) {
      const px = pegPositions[i];
      const pegBody = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(px, pegs.baseY, pegs.zOffset)
      );

      // 主柱体使用单一光滑胶囊（y: 0 -> pegs.height，精确对应网格）
      const shaftHalfH = pegs.height * 0.5 - pegs.shaftRadius;
      const shaftCol = RAPIER.ColliderDesc.capsule(shaftHalfH, pegs.shaftRadius)
        .setTranslation(0, pegs.height * 0.5, 0)
        .setFriction(physics.pegFriction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0.22);
      this.world.createCollider(shaftCol, pegBody);

      // 平顶倒锥托盘（顶面 0.33 稳稳接住圆环，下端收窄并接防卡半球）
      const collarCol = RAPIER.ColliderDesc.cone(pegs.baseCollarHeight * 0.5, pegs.baseCollarRadius)
        .setTranslation(0, -pegs.baseCollarHeight * 0.5, 0)
        .setRotation({ x: 1, y: 0, z: 0, w: 0 }) // 倒置圆锥：平底朝上接环，尖端朝下防阻挡
        .setFriction(physics.pegFriction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
      this.world.createCollider(collarCol, pegBody);

      // 托盘底端防卡半球（引导下方经过的圆环滑开）
      const underCapCol = RAPIER.ColliderDesc.ball(pegs.baseCollarRadius * 0.42)
        .setTranslation(0, -pegs.baseCollarHeight * 0.78, 0)
        .setFriction(physics.pegFriction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
      this.world.createCollider(underCapCol, pegBody);

      // 后壁水平支撑臂胶囊
      const strutCol = RAPIER.ColliderDesc.capsule(strutLen * 0.5, pegs.supportRadius)
        .setTranslation(0, -pegs.baseCollarHeight * 0.5, -strutLen * 0.5)
        .setRotation({ x: armQuat.x, y: armQuat.y, z: armQuat.z, w: armQuat.w })
        .setFriction(physics.pegFriction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
      this.world.createCollider(strutCol, pegBody);

      this.pegs.push({
        index: i,
        x: px,
        baseY: pegs.baseY,
        z: pegs.zOffset,
        height: pegs.height,
        shaftRadius: pegs.shaftRadius,
      });
    }

    // 3. 构建彩色中空圆环刚体（20 段切向胶囊复合碰撞体 + 湿滑低摩擦）
    const spawnPositions = this._generateInitialRingTransforms(rings.count);
    const segCount = rings.colliderSegments;
    const R = rings.majorRadius;
    const r = rings.tubeRadius;
    const halfSegLen = R * Math.sin(Math.PI / segCount);
    const segMass = rings.mass / segCount;

    const tangentVec = new THREE.Vector3();
    const segQuat = new THREE.Quaternion();

    for (let i = 0; i < rings.count; i++) {
      const sp = spawnPositions[i];
      const rbDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(sp.pos.x, sp.pos.y, sp.pos.z)
        .setRotation({ x: sp.quat.x, y: sp.quat.y, z: sp.quat.z, w: sp.quat.w })
        .setCcdEnabled(true)
        .setCanSleep(false);

      const body = this.world.createRigidBody(rbDesc);

      for (let k = 0; k < segCount; k++) {
        const theta = ((k + 0.5) / segCount) * Math.PI * 2;
        const cx = R * Math.cos(theta);
        const cz = R * Math.sin(theta);

        tangentVec.set(-Math.sin(theta), 0, Math.cos(theta)).normalize();
        segQuat.setFromUnitVectors(UP, tangentVec);

        const segCol = RAPIER.ColliderDesc.capsule(halfSegLen, r)
          .setTranslation(cx, 0, cz)
          .setRotation({ x: segQuat.x, y: segQuat.y, z: segQuat.z, w: segQuat.w })
          .setMass(segMass)
          .setFriction(physics.ringFriction)
          .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
          .setRestitution(physics.ringRestitution);
        this.world.createCollider(segCol, body);
      }

      this.rings.push({
        index: i,
        body,
        mass: body.mass(),
        lastNetFluidForce: new THREE.Vector3(),
        lastSpeed: 0,
        lastAngSpeed: 0,
        submersion: 1,
      });
    }
  }

  /**
   * 在水箱底部随机均匀分布圆环，严格保证任意两环外接包围体互不相交，
   * 彻底杜绝开局生成时两环拓扑互套成链的漏洞
   */
  _generateInitialRingTransforms(count) {
    const { tank, pegs, rings } = CONFIG;
    const outerR = rings.majorRadius + rings.tubeRadius;
    const minX = -tank.width * 0.5 + outerR + 0.14;
    const maxX = tank.width * 0.5 - outerR - 0.14;
    const minZ = Math.min(0, -tank.depth * 0.5 + outerR + 0.05);
    const maxZ = Math.max(0, tank.depth * 0.5 - outerR - 0.05);

    const results = [];
    const minCenterDist3D = outerR * 2.0 + 0.04; // 两环完全分离的最小中心距

    const isSafeCandidate = (x, y, z, tiltX, tiltZ) => {
      // 避开水箱中部目标柱与托盘所在区域
      if (y + outerR > pegs.baseY - pegs.baseCollarHeight - 0.08) {
        for (const px of [-pegs.xOffset, pegs.xOffset]) {
          if (Math.hypot(x - px, z - pegs.zOffset) < outerR + pegs.baseCollarRadius + 0.06) {
            return false;
          }
        }
      }

      const halfY = outerR * (Math.abs(Math.sin(tiltX)) + Math.abs(Math.sin(tiltZ))) + rings.tubeRadius;
      for (const prev of results) {
        const dx = x - prev.pos.x;
        const dy = y - prev.pos.y;
        const dz = z - prev.pos.z;
        const d3d = Math.hypot(dx, dy, dz);
        // 要么三维包围球完全分离，要么水平/垂直投影明确分层无交叉
        if (d3d >= minCenterDist3D) continue;
        const dXZ = Math.hypot(dx, dz);
        if (dXZ >= minCenterDist3D) continue;
        if (Math.abs(dy) >= halfY + prev.halfY + 0.04) continue;
        return false;
      }
      return true;
    };

    for (let i = 0; i < count; i++) {
      let chosen = null;
      const layer = Math.floor(i / 6);
      for (let attempt = 0; attempt < 180; attempt++) {
        const x = minX + Math.random() * (maxX - minX);
        const z = minZ + Math.random() * (maxZ - minZ);
        const y = 0.18 + layer * 0.30 + Math.random() * 0.10;
        const tiltX = (Math.random() - 0.5) * 0.28;
        const tiltZ = (Math.random() - 0.5) * 0.28;

        if (isSafeCandidate(x, y, z, tiltX, tiltZ)) {
          chosen = { x, y, z, tiltX, tiltZ };
          break;
        }
      }

      // 确定性安全槽位扫描：遍历分层网格并经 isSafeCandidate 校验，100% 保证互不重叠互套
      if (!chosen) {
        outerScan: for (let row = 0; row < 8; row++) {
          const y = 0.16 + row * 0.28;
          for (let col = 0; col < 15; col++) {
            const x = minX + (col / 14) * (maxX - minX);
            if (isSafeCandidate(x, y, 0, 0, 0)) {
              chosen = { x, y, z: 0, tiltX: 0, tiltZ: 0 };
              break outerScan;
            }
          }
        }
      }

      const halfY =
        outerR * (Math.abs(Math.sin(chosen.tiltX)) + Math.abs(Math.sin(chosen.tiltZ))) +
        rings.tubeRadius;
      const euler = new THREE.Euler(chosen.tiltX, Math.random() * Math.PI * 2, chosen.tiltZ);
      const quat = new THREE.Quaternion().setFromEuler(euler);
      results.push({
        pos: new THREE.Vector3(chosen.x, chosen.y, chosen.z),
        quat,
        halfY,
      });
    }

    return results;
  }

  reset() {
    this.accumulator = 0;
    this._buildWorld();
  }

  /**
   * 固定时间步长推进物理世界与水流体受力
   */
  step(frameDt) {
    if (!this.world) return;
    const { fixedTimeStep, maxSubSteps, gravity } = CONFIG.physics;
    this.world.gravity = { x: 0, y: gravity, z: 0 };
    this.world.timestep = fixedTimeStep;

    this.accumulator += Math.min(frameDt, fixedTimeStep * maxSubSteps);
    let steps = 0;

    while (this.accumulator >= fixedTimeStep && steps < maxSubSteps) {
      this.waterJets.step(fixedTimeStep);
      this._applyHydrodynamicForces();
      this.world.step();
      this.accumulator -= fixedTimeStep;
      steps++;
    }
  }

  /**
   * 对每个圆环施加：
   * 1. 按浸水程度计算的浮力（4 个圆周采样点产生真实倾覆/扶正力矩）
   * 2. 基于局部相对水流速度的各向异性水阻 + 喷水冲击推力
   * 3. 流体旋转阻尼
   */
  _applyHydrodynamicForces() {
    const { tank, rings: ringCfg, physics, jetPulse } = CONFIG;
    const R = ringCfg.majorRadius;
    const tubeR = ringCfg.tubeRadius;
    const gravityAbs = Math.abs(physics.gravity);

    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      const rb = ring.body;
      const mass = ring.mass;
      const massQuarter = mass * 0.25;

      rb.resetForces(false);
      rb.resetTorques(false);

      const t = rb.translation();
      const rot = rb.rotation();
      const lv = rb.linvel();
      const av = rb.angvel();

      this._pos.set(t.x, t.y, t.z);
      this._quat.set(rot.x, rot.y, rot.z, rot.w);
      this._invQuat.copy(this._quat).invert();
      this._vel.set(lv.x, lv.y, lv.z);
      this._angVel.set(av.x, av.y, av.z);

      ring.lastSpeed = this._vel.length();
      ring.lastAngSpeed = this._angVel.length();
      this._netFluidForce.set(0, 0, 0);

      let submersionSum = 0;

      for (let s = 0; s < 4; s++) {
        // 世界空间中的圆周采样偏移 r_i
        this._offsetWorld.copy(LOCAL_SAMPLE_OFFSETS[s]).multiplyScalar(R).applyQuaternion(this._quat);
        this._sampleWorld.copy(this._pos).add(this._offsetWorld);

        // 根据浸入水面以下的深度计算局部浮力比例 [0, 1]
        const sub = clamp((tank.waterLevel - (this._sampleWorld.y - tubeR)) / (2 * tubeR), 0, 1);
        submersionSum += sub;
        if (sub <= 0.001) continue;

        // 1) 浮力
        const buoyY = massQuarter * gravityAbs * physics.buoyancyRatio * sub;

        // 2) 采样点线速度 v_point = v + ω × r_i
        this._cross.crossVectors(this._angVel, this._offsetWorld);
        this._vPoint.copy(this._vel).add(this._cross);

        // 3) 采样点所在处的合成水流速度（多喷水脉冲叠加）
        this.waterJets.evaluateVelocityAt(this._sampleWorld, this._vWater);
        this._vWater.multiplyScalar(jetPulse.forceCoupling);

        // 4) 相对水流速度转换至圆环局部坐标系，施加各向异性水阻与喷水推力
        this._vRel.copy(this._vPoint).sub(this._vWater);
        this._vRelLocal.copy(this._vRel).applyQuaternion(this._invQuat);

        const relSpeed = this._vRel.length();
        const kT = (physics.linearDragTangent + physics.quadraticDragTangent * relSpeed) * massQuarter * sub;
        const kN = (physics.linearDragNormal + physics.quadraticDragNormal * relSpeed) * massQuarter * sub;

        this._forceLocal.set(
          -this._vRelLocal.x * kT,
          -this._vRelLocal.y * kN,
          -this._vRelLocal.z * kT
        );
        this._forceWorld.copy(this._forceLocal).applyQuaternion(this._quat);
        this._forceWorld.y += buoyY;

        rb.addForceAtPoint(
          { x: this._forceWorld.x, y: this._forceWorld.y, z: this._forceWorld.z },
          { x: this._sampleWorld.x, y: this._sampleWorld.y, z: this._sampleWorld.z },
          true
        );

        this._netFluidForce.add(this._forceWorld);
      }

      const avgSub = submersionSum * 0.25;
      ring.submersion = avgSub;
      ring.lastNetFluidForce.copy(this._netFluidForce);

      // 5) 流体角速度阻尼（与浸水比例相关）
      if (avgSub > 0.001) {
        const effInertia = mass * R * R * 0.8;
        const angDamp = (physics.angularDrag + physics.angularQuadDrag * ring.lastAngSpeed) * effInertia * avgSub;
        rb.addTorque(
          {
            x: -this._angVel.x * angDamp,
            y: -this._angVel.y * angDamp,
            z: -this._angVel.z * angDamp,
          },
          true
        );
      }
    }
  }

  /**
   * 同步将刚体位姿写入 Three.js 圆环网格
   */
  syncMeshes(ringMeshes) {
    for (let i = 0; i < this.rings.length; i++) {
      const rb = this.rings[i].body;
      const t = rb.translation();
      const r = rb.rotation();
      const mesh = ringMeshes[i].mesh;
      mesh.position.set(t.x, t.y, t.z);
      mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }

  getDebugBuffers() {
    if (!this.world) return null;
    return this.world.debugRender();
  }
}
