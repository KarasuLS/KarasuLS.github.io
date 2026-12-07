import * as THREE from '../vendor/three/three.module.min.js?v=20261207';
import { RoomEnvironment } from '../vendor/three/addons/RoomEnvironment.js?v=20261207';
import { RoundedBoxGeometry } from '../vendor/three/addons/RoundedBoxGeometry.js?v=20261207';
import { CONFIG } from './config.js?v=20261207';

/**
 * 创建现代清新的海底插画背板贴图（置于后玻璃后方，致敬经典掌上套圈玩具）
 */
function createBackdropTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');

  // 柔和渐变海蓝底色
  const bg = ctx.createLinearGradient(0, 0, 0, 640);
  bg.addColorStop(0, '#bfefff');
  bg.addColorStop(0.55, '#7dd3fc');
  bg.addColorStop(1, '#38bdf8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 640);

  // 顶部柔和光柱
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const x = 140 + i * 190;
    const grad = ctx.createLinearGradient(x, 0, x + 70, 520);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x - 35, 0);
    ctx.lineTo(x + 60, 0);
    ctx.lineTo(x + 170, 540);
    ctx.lineTo(x - 10, 540);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 远景柔和海床山丘
  ctx.fillStyle = 'rgba(14, 116, 144, 0.16)';
  ctx.beginPath();
  ctx.moveTo(0, 640);
  ctx.lineTo(0, 510);
  ctx.bezierCurveTo(220, 440, 380, 560, 560, 490);
  ctx.bezierCurveTo(760, 420, 900, 530, 1024, 470);
  ctx.lineTo(1024, 640);
  ctx.closePath();
  ctx.fill();

  // 极简现代海草与珊瑚剪影（低对比度，不抢圆环视觉）
  const drawSeaweed = (x, h, w, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.5, 640);
    ctx.quadraticCurveTo(x - w * 1.4, 640 - h * 0.5, x, 640 - h);
    ctx.quadraticCurveTo(x + w * 1.1, 640 - h * 0.55, x + w * 0.5, 640);
    ctx.closePath();
    ctx.fill();
  };
  drawSeaweed(110, 210, 26, 'rgba(16, 185, 129, 0.25)');
  drawSeaweed(155, 155, 22, 'rgba(20, 184, 166, 0.22)');
  drawSeaweed(890, 220, 28, 'rgba(16, 185, 129, 0.25)');
  drawSeaweed(845, 150, 20, 'rgba(20, 184, 166, 0.20)');

  // 散落装饰小泡泡
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  const bubbles = [
    [180, 220, 12], [205, 180, 7], [512, 160, 10],
    [820, 240, 14], [790, 195, 8], [360, 310, 6], [670, 290, 9],
  ];
  for (const [bx, by, br] of bubbles) {
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 构建完整 3D 掌上水中套圈场景
 */
export function createGameScene(canvas) {
  const isCompactDevice =
    window.matchMedia('(pointer: coarse)').matches ||
    Math.min(window.innerWidth, window.innerHeight) < 768;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCompactDevice ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  scene.background = null; // 透明以融合页面柔和渐变背景，保留清透感

  // 环境反射贴图（部分低端移动 WebView 不支持浮点 PMREM 时自动降级，避免白屏卡死）
  let pmrem = null;
  let envTex = null;
  try {
    pmrem = new THREE.PMREMGenerator(renderer);
    envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.65;
  } catch (err) {
    console.warn('PMREM 环境贴图降级为纯灯光渲染:', err);
  }

  const { tank, shell, pegs, nozzles, rings } = CONFIG;
  const centerY = tank.height * 0.5;

  // 正面透视摄像机：保持正面观察为主，同时略微带出箱体厚度与立体空间
  const camera = new THREE.PerspectiveCamera(
    36,
    window.innerWidth / window.innerHeight,
    0.1,
    120
  );

  function updateCameraFraming() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.aspect = aspect;
    const isPortrait = aspect < 1.0;
    // 竖屏手机收紧外边距，尽量放大掌机显示比例
    const totalWidth = tank.width + shell.bezelMarginX * 2 + (isPortrait ? 0.15 : 0.8);
    const totalHeight = tank.height + shell.bezelMarginY * 2 + (isPortrait ? 0.8 : 1.4);
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const distH = (totalHeight * 0.5) / Math.tan(vFov * 0.5);
    const distW = (totalWidth * 0.5) / (Math.tan(vFov * 0.5) * aspect);
    const dist = Math.max(distH, distW, 8.6) * (isPortrait ? 1.02 : 1.06);
    camera.position.set(0, centerY + 0.28, dist);
    camera.lookAt(0, centerY - 0.05, 0);
    camera.updateProjectionMatrix();
  }
  updateCameraFraming();

  // 灯光系统：柔和环境光 + 主方向光阴影 + 补光 + 底部水体透光
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x93c5fd, 0.85);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.85);
  keyLight.position.set(3.8, 7.6, 7.5);
  keyLight.castShadow = true;
  const shadowSize = isCompactDevice ? 1024 : 2048;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 22;
  keyLight.shadow.camera.left = -5.5;
  keyLight.shadow.camera.right = 5.5;
  keyLight.shadow.camera.top = 5.0;
  keyLight.shadow.camera.bottom = -2.0;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.75);
  fillLight.position.set(-5.0, 3.0, 5.0);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffffff, 0.55);
  rimLight.position.set(0, 6.0, -4.5);
  scene.add(rimLight);

  // 整个掌机根组
  const toyGroup = new THREE.Group();
  scene.add(toyGroup);

  // =========================================================================
  // 1. 掌上玩具外壳（四周包围镂空水箱窗口）
  // =========================================================================
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: shell.primaryColor,
    roughness: 0.24,
    metalness: 0.02,
    clearcoat: 0.75,
    clearcoatRoughness: 0.16,
  });

  const trimMat = new THREE.MeshPhysicalMaterial({
    color: shell.trimColor,
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.45,
  });

  const outerW = tank.width + shell.bezelMarginX * 2;
  const outerH = tank.height + shell.bezelMarginY * 2;
  const halfTankW = tank.width * 0.5 + tank.wallThickness;
  const sideW = shell.bezelMarginX - tank.wallThickness;
  const topBotH = shell.bezelMarginY - tank.wallThickness;

  // 左右握把侧边（带圆角）
  const sideGeo = new RoundedBoxGeometry(sideW + 0.16, outerH, shell.depth, 5, 0.42);
  const leftGrip = new THREE.Mesh(sideGeo, shellMat);
  leftGrip.position.set(-(halfTankW + sideW * 0.5 - 0.08), centerY, 0);
  leftGrip.castShadow = true;
  leftGrip.receiveShadow = true;
  toyGroup.add(leftGrip);

  const rightGrip = new THREE.Mesh(sideGeo, shellMat);
  rightGrip.position.set(halfTankW + sideW * 0.5 - 0.08, centerY, 0);
  rightGrip.castShadow = true;
  rightGrip.receiveShadow = true;
  toyGroup.add(rightGrip);

  // 顶部与底部边框横梁
  const barGeo = new RoundedBoxGeometry(tank.width + tank.wallThickness * 2 + 0.3, topBotH + 0.12, shell.depth * 0.96, 4, 0.22);
  const topBar = new THREE.Mesh(barGeo, shellMat);
  topBar.position.set(0, tank.height + tank.wallThickness + topBotH * 0.5 - 0.04, 0);
  topBar.castShadow = true;
  topBar.receiveShadow = true;
  toyGroup.add(topBar);

  const bottomBar = new THREE.Mesh(barGeo, shellMat);
  bottomBar.position.set(0, -tank.wallThickness - topBotH * 0.5 + 0.04, 0);
  bottomBar.castShadow = true;
  bottomBar.receiveShadow = true;
  toyGroup.add(bottomBar);

  // 窗口内衬奶白装饰框（四条精细边框，凸显立体窗框厚度）
  const innerRimDepth = shell.depth * 0.99;
  const rimThick = 0.07;
  const hRimGeo = new THREE.BoxGeometry(tank.width + tank.wallThickness * 2 + rimThick * 2, rimThick, innerRimDepth);
  const vRimGeo = new THREE.BoxGeometry(rimThick, tank.height + tank.wallThickness * 2, innerRimDepth);

  const topRim = new THREE.Mesh(hRimGeo, trimMat);
  topRim.position.set(0, tank.height + tank.wallThickness + rimThick * 0.5, 0);
  const botRim = new THREE.Mesh(hRimGeo, trimMat);
  botRim.position.set(0, -tank.wallThickness - rimThick * 0.5, 0);
  const leftRim = new THREE.Mesh(vRimGeo, trimMat);
  leftRim.position.set(-halfTankW - rimThick * 0.5, centerY, 0);
  const rightRim = new THREE.Mesh(vRimGeo, trimMat);
  rightRim.position.set(halfTankW + rimThick * 0.5, centerY, 0);
  toyGroup.add(topRim, botRim, leftRim, rightRim);

  // 掌机左右实体喷水按键（位于两侧握把正面下方，与 ← / → 联动按压）
  const buttonBezelMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.1 });
  const buttonCapMat = new THREE.MeshPhysicalMaterial({
    color: shell.accentColor,
    roughness: 0.18,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
  });

  function createConsoleButton(x, y) {
    const group = new THREE.Group();
    group.position.set(x, y, shell.depth * 0.5);

    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.50, 0.08, 32), buttonBezelMat);
    bezel.rotation.x = Math.PI * 0.5;
    group.add(bezel);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.39, 0.20, 32), buttonCapMat);
    cap.rotation.x = Math.PI * 0.5;
    cap.position.z = 0.09;
    cap.castShadow = true;
    group.add(cap);

    // 装饰性中心圆点凹槽（继承 cap 的局部 Y 轴朝向正前方）
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 24), trimMat);
    dot.position.set(0, 0.105, 0);
    cap.add(dot);

    toyGroup.add(group);
    return { cap, baseZ: 0.09, pressOffset: 0 };
  }

  const leftButtonMesh = createConsoleButton(-(halfTankW + sideW * 0.5), centerY - 0.55);
  const rightButtonMesh = createConsoleButton(halfTankW + sideW * 0.5, centerY - 0.55);

  // 装饰性扬声器孔与上方功能装饰键（致敬实物掌机）
  const decoDotGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.04, 14);
  const decoDarkMat = new THREE.MeshStandardMaterial({ color: 0x9d174d, roughness: 0.5 });
  for (const sideSign of [-1, 1]) {
    const gx = sideSign * (halfTankW + sideW * 0.5);
    const gy = centerY + 0.72;
    const ringPad = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.40, 0.06, 28), trimMat);
    ringPad.rotation.x = Math.PI * 0.5;
    ringPad.position.set(gx, gy, shell.depth * 0.5 + 0.01);
    toyGroup.add(ringPad);

    for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * Math.PI * 2;
      const hole = new THREE.Mesh(decoDotGeo, decoDarkMat);
      hole.rotation.x = Math.PI * 0.5;
      hole.position.set(gx + Math.cos(ang) * 0.18, gy + Math.sin(ang) * 0.18, shell.depth * 0.5 + 0.03);
      toyGroup.add(hole);
    }
  }

  // =========================================================================
  // 2. 透明玻璃水箱、海底背板与淡蓝色水体
  // =========================================================================
  const backdropTex = createBackdropTexture();
  const backdropMat = new THREE.MeshStandardMaterial({
    map: backdropTex,
    emissiveMap: backdropTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.62,
    roughness: 0.6,
    metalness: 0.0,
  });
  const backdropPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(tank.width + 0.06, tank.height + 0.06),
    backdropMat
  );
  backdropPlane.position.set(0, centerY, -(tank.depth * 0.5 + tank.wallThickness + 0.02));
  backdropPlane.receiveShadow = true;
  toyGroup.add(backdropPlane);

  // 水箱内底床（浅水蓝塑料底板，接收清晰投影）
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    roughness: 0.30,
    metalness: 0.04,
  });
  const tankFloor = new THREE.Mesh(
    new THREE.BoxGeometry(tank.width, tank.wallThickness, tank.depth),
    floorMat
  );
  tankFloor.position.set(0, -tank.wallThickness * 0.5, 0);
  tankFloor.receiveShadow = true;
  toyGroup.add(tankFloor);

  // 玻璃侧壁 / 顶盖 / 前后透视玻璃（真实厚度感，同时正面不过度反光遮挡圆环）
  const sideGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.24,
    roughness: 0.08,
    metalness: 0.02,
    ior: 1.49,
    clearcoat: 1.0,
    depthWrite: false,
  });

  const backGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0f9ff,
    transparent: true,
    opacity: 0.08,
    roughness: 0.1,
    depthWrite: false,
  });

  const frontGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0f9ff,
    transparent: true,
    opacity: 0.09,
    roughness: 0.06,
    metalness: 0.0,
    reflectivity: 0.28,
    clearcoat: 0.65,
    clearcoatRoughness: 0.08,
    depthWrite: false,
  });

  // 左右透明玻璃内壁（保留厚度的立体折射边缘）
  const sideWallGeo = new THREE.BoxGeometry(tank.wallThickness, tank.height, tank.depth);
  const leftGlass = new THREE.Mesh(sideWallGeo, sideGlassMat);
  leftGlass.position.set(-(tank.width * 0.5 + tank.wallThickness * 0.5), centerY, 0);
  const rightGlass = new THREE.Mesh(sideWallGeo, sideGlassMat);
  rightGlass.position.set(tank.width * 0.5 + tank.wallThickness * 0.5, centerY, 0);

  const topGlass = new THREE.Mesh(
    new THREE.BoxGeometry(tank.width + tank.wallThickness * 2, tank.wallThickness, tank.depth),
    sideGlassMat
  );
  topGlass.position.set(0, tank.height + tank.wallThickness * 0.5, 0);

  // 前玻璃板（带物理厚度）
  const frontGlass = new THREE.Mesh(
    new THREE.BoxGeometry(tank.width + tank.wallThickness * 2, tank.height + tank.wallThickness * 2, tank.wallThickness),
    frontGlassMat
  );
  frontGlass.position.set(0, centerY, tank.depth * 0.5 + tank.wallThickness * 0.5);
  frontGlass.renderOrder = 8;

  // 后玻璃板
  const backGlass = new THREE.Mesh(
    new THREE.BoxGeometry(tank.width + tank.wallThickness * 2, tank.height + tank.wallThickness * 2, tank.wallThickness),
    backGlassMat
  );
  backGlass.position.set(0, centerY, -(tank.depth * 0.5 + tank.wallThickness * 0.5));

  // 玻璃轮廓线（轻描边强化正面视角下的水箱深度与厚度感）
  const tankOutlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(tank.width, tank.height, tank.depth));
  const tankOutlineMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.35,
  });
  const tankOutline = new THREE.LineSegments(tankOutlineGeo, tankOutlineMat);
  tankOutline.position.set(0, centerY, 0);

  toyGroup.add(leftGlass, rightGlass, topGlass, backGlass, frontGlass, tankOutline);

  // 淡蓝色透明水体（y: 0 -> waterLevel）
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.16,
    roughness: 0.12,
    metalness: 0.0,
    depthWrite: false,
  });
  const waterBody = new THREE.Mesh(
    new THREE.BoxGeometry(tank.width - 0.02, tank.waterLevel, tank.depth - 0.02),
    waterMat
  );
  waterBody.position.set(0, tank.waterLevel * 0.5, 0);
  waterBody.renderOrder = 5;
  toyGroup.add(waterBody);

  // 水面波纹网格（当喷水发生时产生动态水体扰动）
  const waterSurfaceGeo = new THREE.PlaneGeometry(tank.width - 0.02, tank.depth - 0.02, 48, 12);
  waterSurfaceGeo.rotateX(-Math.PI * 0.5);
  const waterSurfaceMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.42,
    roughness: 0.08,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const waterSurface = new THREE.Mesh(waterSurfaceGeo, waterSurfaceMat);
  waterSurface.position.set(0, tank.waterLevel, 0);
  waterSurface.renderOrder = 6;
  toyGroup.add(waterSurface);

  // =========================================================================
  // 3. 左右喷水口与两根竖直目标柱
  // =========================================================================
  const nozzleMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.25,
    metalness: 0.45,
  });
  const nozzleRingMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    roughness: 0.2,
    metalness: 0.3,
  });

  for (const sign of [-1, 1]) {
    const nx = sign * nozzles.xOffset;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(nozzles.radius * 1.15, nozzles.radius * 1.35, 0.09, 24), nozzleMat);
    base.position.set(nx, 0.045, nozzles.zOffset);
    base.receiveShadow = true;

    const rim = new THREE.Mesh(new THREE.TorusGeometry(nozzles.radius * 0.72, 0.032, 12, 24), nozzleRingMat);
    rim.rotation.x = Math.PI * 0.5;
    rim.position.set(nx, 0.095, nozzles.zOffset);

    toyGroup.add(base, rim);
  }

  // 两根目标柱（置于水箱中部，经后方支撑臂固定于后壁，与物理碰撞体完全一致）
  const pegShaftMat = new THREE.MeshPhysicalMaterial({
    color: pegs.color,
    roughness: 0.22,
    clearcoat: 0.8,
    clearcoatRoughness: 0.14,
  });
  const pegTipMat = new THREE.MeshPhysicalMaterial({
    color: pegs.tipColor,
    roughness: 0.18,
    clearcoat: 0.9,
  });
  const pegCollarMat = new THREE.MeshPhysicalMaterial({
    color: 0xf43f5e,
    roughness: 0.26,
    clearcoat: 0.65,
  });

  const pegPositions = [-pegs.xOffset, pegs.xOffset];
  const shaftCylH = pegs.height - pegs.shaftRadius;
  const strutLen = pegs.zOffset + tank.depth * 0.5;

  for (const px of pegPositions) {
    const pegGroup = new THREE.Group();
    pegGroup.position.set(px, pegs.baseY, pegs.zOffset);

    // 底部平顶倒锥形托盘（顶面宽 0.33 稳稳接住圆环，底端收窄防下方圆环刮蹭）
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(pegs.baseCollarRadius, pegs.baseCollarRadius * 0.48, pegs.baseCollarHeight, 28),
      pegCollarMat
    );
    collar.position.y = -pegs.baseCollarHeight * 0.5;
    collar.castShadow = true;
    collar.receiveShadow = true;
    pegGroup.add(collar);

    // 托盘底端防卡半球（引导从下方漂过的圆环顺畅滑开）
    const underCap = new THREE.Mesh(
      new THREE.SphereGeometry(pegs.baseCollarRadius * 0.48, 20, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
      pegCollarMat
    );
    underCap.position.y = -pegs.baseCollarHeight;
    pegGroup.add(underCap);

    // 后壁水平支撑臂（连接托盘与后玻璃内壁）
    const strut = new THREE.Mesh(
      new THREE.CylinderGeometry(pegs.supportRadius, pegs.supportRadius * 1.15, strutLen, 16),
      pegCollarMat
    );
    strut.rotation.x = Math.PI * 0.5;
    strut.position.set(0, -pegs.baseCollarHeight * 0.5, -strutLen * 0.5);
    strut.castShadow = true;
    pegGroup.add(strut);

    // 竖直主柱体
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(pegs.shaftRadius, pegs.shaftRadius, shaftCylH, 24),
      pegShaftMat
    );
    shaft.position.y = shaftCylH * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pegGroup.add(shaft);

    // 圆润柱尖
    const tip = new THREE.Mesh(new THREE.SphereGeometry(pegs.shaftRadius, 20, 16), pegTipMat);
    tip.position.y = pegs.height - pegs.shaftRadius;
    tip.castShadow = true;
    pegGroup.add(tip);

    toyGroup.add(pegGroup);
  }

  // =========================================================================
  // 4. 彩色中空 3D 圆环（复用几何体与调色板材质）
  // =========================================================================
  const sharedRingGeo = new THREE.TorusGeometry(rings.majorRadius, rings.tubeRadius, 24, 48);
  // 旋转几何体，使圆环孔洞默认朝向局部 +Y 轴，与物理复合碰撞体一致
  sharedRingGeo.rotateX(Math.PI * 0.5);

  const ringMaterials = rings.palette.map((p) =>
    new THREE.MeshPhysicalMaterial({
      color: p.hex,
      roughness: 0.18,
      metalness: 0.02,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
    })
  );

  const ringMeshes = [];
  for (let i = 0; i < rings.count; i++) {
    const paletteIdx = i % ringMaterials.length;
    const mesh = new THREE.Mesh(sharedRingGeo, ringMaterials[paletteIdx]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    toyGroup.add(mesh);
    ringMeshes.push({
      mesh,
      colorIndex: paletteIdx,
      colorName: rings.palette[paletteIdx].name,
      colorHex: rings.palette[paletteIdx].hex,
    });
  }

  // 同步更新水面波动与按钮按压动画
  const surfacePosAttr = waterSurfaceGeo.attributes.position;
  const surfaceBaseX = new Float32Array(surfacePosAttr.count);
  const surfaceBaseZ = new Float32Array(surfacePosAttr.count);
  for (let i = 0; i < surfacePosAttr.count; i++) {
    surfaceBaseX[i] = surfacePosAttr.getX(i);
    surfaceBaseZ[i] = surfacePosAttr.getZ(i);
  }

  function updateVisualAccessories(elapsed, dt, leftEnergy, rightEnergy, leftPressed, rightPressed) {
    // 物理按键按压动画
    const lerpSpeed = Math.min(1, dt * 24);
    const targetL = leftPressed ? -0.10 : 0;
    const targetR = rightPressed ? -0.10 : 0;
    leftButtonMesh.pressOffset += (targetL - leftButtonMesh.pressOffset) * lerpSpeed;
    rightButtonMesh.pressOffset += (targetR - rightButtonMesh.pressOffset) * lerpSpeed;
    leftButtonMesh.cap.position.z = leftButtonMesh.baseZ + leftButtonMesh.pressOffset;
    rightButtonMesh.cap.position.z = rightButtonMesh.baseZ + rightButtonMesh.pressOffset;

    // 顶部水体扰动：随左右喷水脉冲在水面产生局部涟漪
    const lx = -nozzles.xOffset;
    const rx = nozzles.xOffset;
    for (let i = 0; i < surfacePosAttr.count; i++) {
      const x = surfaceBaseX[i];
      const z = surfaceBaseZ[i];
      const dL = Math.abs(x - lx);
      const dR = Math.abs(x - rx);
      const rippleL = leftEnergy * 0.055 * Math.exp(-dL * 0.9) * Math.sin(dL * 5.2 - elapsed * 12.0);
      const rippleR = rightEnergy * 0.055 * Math.exp(-dR * 0.9) * Math.sin(dR * 5.2 - elapsed * 12.0);
      const ambient = 0.008 * Math.sin(x * 1.8 + elapsed * 2.1) * Math.cos(z * 2.4 + elapsed * 1.7);
      surfacePosAttr.setY(i, rippleL + rippleR + ambient);
    }
    surfacePosAttr.needsUpdate = true;
    waterSurfaceGeo.computeVertexNormals();
  }

  function handleResize() {
    const compact =
      window.matchMedia('(pointer: coarse)').matches ||
      Math.min(window.innerWidth, window.innerHeight) < 768;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    updateCameraFraming();
  }

  function dispose() {
    sharedRingGeo.dispose();
    ringMaterials.forEach((m) => m.dispose());
    backdropTex.dispose();
    if (envTex) envTex.dispose();
    if (pmrem) pmrem.dispose();
    renderer.dispose();
  }

  return {
    renderer,
    scene,
    camera,
    toyGroup,
    ringMeshes,
    updateVisualAccessories,
    handleResize,
    dispose,
  };
}
