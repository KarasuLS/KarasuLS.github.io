import * as THREE from '../vendor/three/three.module.min.js?v=20261207';
import { CONFIG } from './config.js?v=20261207';

/**
 * 开发者调试可视化层：
 * 1. Rapier 碰撞体实时线框（圆环胶囊组、目标柱、水箱壁）
 * 2. 每个圆环的速度矢量、角速度矢量与流体合力方向
 * 3. 水箱内部三维水流速度场采样网格（实时呈现影响范围与衰减）
 */
export class DebugVisualizer {
  constructor(scene, physicsEngine, waterJets) {
    this.scene = scene;
    this.physics = physicsEngine;
    this.waterJets = waterJets;
    this.enabled = false;

    this.group = new THREE.Group();
    this.group.visible = false;
    this.scene.add(this.group);

    // 1. Rapier debugRender 线框容器
    this.colliderGeo = new THREE.BufferGeometry();
    this.colliderMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
    });
    this.colliderLines = new THREE.LineSegments(this.colliderGeo, this.colliderMat);
    this.colliderLines.frustumCulled = false;
    this.colliderLines.renderOrder = 20;
    this.group.add(this.colliderLines);

    // 2. 圆环速度 & 受力 & 角速度矢量线段池
    const ringCount = CONFIG.rings.count;
    this.ringVecGeo = new THREE.BufferGeometry();
    // 每个圆环 3 条线（速度、流体力、角速度），每条线 2 个顶点 * 3 float
    this.ringVecPositions = new Float32Array(ringCount * 3 * 2 * 3);
    this.ringVecColors = new Float32Array(ringCount * 3 * 2 * 3);
    this.ringVecGeo.setAttribute('position', new THREE.BufferAttribute(this.ringVecPositions, 3));
    this.ringVecGeo.setAttribute('color', new THREE.BufferAttribute(this.ringVecColors, 3));
    this.ringVecLines = new THREE.LineSegments(
      this.ringVecGeo,
      new THREE.LineBasicMaterial({ vertexColors: true })
    );
    this.ringVecLines.frustumCulled = false;
    this.ringVecLines.renderOrder = 21;
    this.group.add(this.ringVecLines);

    // 3. 水流速度场采样网格（Z = 0 平面 13 x 7 采样点）
    this.fieldSamples = [];
    const nx = 13;
    const ny = 7;
    for (let ix = 0; ix < nx; ix++) {
      for (let iy = 0; iy < ny; iy++) {
        const x = -2.6 + (ix / (nx - 1)) * 5.2;
        const y = 0.25 + (iy / (ny - 1)) * 3.15;
        this.fieldSamples.push(new THREE.Vector3(x, y, 0));
      }
    }
    this.fieldGeo = new THREE.BufferGeometry();
    this.fieldPositions = new Float32Array(this.fieldSamples.length * 2 * 3);
    this.fieldGeo.setAttribute('position', new THREE.BufferAttribute(this.fieldPositions, 3));
    this.fieldLines = new THREE.LineSegments(
      this.fieldGeo,
      new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.9 })
    );
    this.fieldLines.frustumCulled = false;
    this.fieldLines.renderOrder = 22;
    this.group.add(this.fieldLines);

    this._tmpVel = new THREE.Vector3();
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  update() {
    if (!this.enabled) return;

    // 1. 更新 Rapier 碰撞体线框
    const buffers = this.physics.getDebugBuffers();
    if (buffers && buffers.vertices && buffers.colors) {
      this.colliderGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(buffers.vertices, 3)
      );
      this.colliderGeo.setAttribute(
        'color',
        new THREE.BufferAttribute(buffers.colors, 4)
      );
      this.colliderGeo.computeBoundingSphere();
    }

    // 2. 更新圆环速度（青蓝）、流体合力（橙红）、角速度（紫）
    const rings = this.physics.rings;
    let pIdx = 0;
    let cIdx = 0;
    const pushSegment = (x0, y0, z0, x1, y1, z1, r, g, b) => {
      this.ringVecPositions[pIdx++] = x0;
      this.ringVecPositions[pIdx++] = y0;
      this.ringVecPositions[pIdx++] = z0;
      this.ringVecPositions[pIdx++] = x1;
      this.ringVecPositions[pIdx++] = y1;
      this.ringVecPositions[pIdx++] = z1;

      this.ringVecColors[cIdx++] = r;
      this.ringVecColors[cIdx++] = g;
      this.ringVecColors[cIdx++] = b;
      this.ringVecColors[cIdx++] = r;
      this.ringVecColors[cIdx++] = g;
      this.ringVecColors[cIdx++] = b;
    };

    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i];
      const pos = ring.body.translation();
      const vel = ring.body.linvel();
      const ang = ring.body.angvel();
      const f = ring.lastNetFluidForce;

      // 线速度 (Cyan)
      pushSegment(
        pos.x, pos.y, pos.z,
        pos.x + vel.x * 0.25, pos.y + vel.y * 0.25, pos.z + vel.z * 0.25,
        0.22, 0.74, 0.97
      );
      // 流体合力 (Orange)
      pushSegment(
        pos.x, pos.y, pos.z,
        pos.x + f.x * 0.32, pos.y + f.y * 0.32, pos.z + f.z * 0.32,
        0.98, 0.45, 0.09
      );
      // 角速度 (Violet)
      pushSegment(
        pos.x, pos.y, pos.z,
        pos.x + ang.x * 0.08, pos.y + ang.y * 0.08, pos.z + ang.z * 0.08,
        0.75, 0.52, 0.99
      );
    }

    this.ringVecGeo.attributes.position.needsUpdate = true;
    this.ringVecGeo.attributes.color.needsUpdate = true;

    // 3. 更新水流速度场矢量网格
    let fIdx = 0;
    for (let i = 0; i < this.fieldSamples.length; i++) {
      const sp = this.fieldSamples[i];
      this.waterJets.evaluateVelocityAt(sp, this._tmpVel);
      this.fieldPositions[fIdx++] = sp.x;
      this.fieldPositions[fIdx++] = sp.y;
      this.fieldPositions[fIdx++] = sp.z;
      this.fieldPositions[fIdx++] = sp.x + this._tmpVel.x * 0.09;
      this.fieldPositions[fIdx++] = sp.y + this._tmpVel.y * 0.09;
      this.fieldPositions[fIdx++] = sp.z + this._tmpVel.z * 0.09;
    }
    this.fieldGeo.attributes.position.needsUpdate = true;
  }

  dispose() {
    this.colliderGeo.dispose();
    this.colliderMat.dispose();
    this.ringVecGeo.dispose();
    this.ringVecLines.material.dispose();
    this.fieldGeo.dispose();
    this.fieldLines.material.dispose();
  }
}
