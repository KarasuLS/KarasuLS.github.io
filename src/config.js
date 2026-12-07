/**
 * 全局配置与物理参数集中管理
 * 所有尺寸单位按 Rapier 物理引擎推荐的米制尺度设计（水箱内腔约 6.0 x 3.8 x 1.4）
 */
export const CONFIG = {
  // 水箱内腔尺寸（内底面位于 y = 0）
  // 随缩小后的圆环尺寸等比收窄前后深度，保留立体倾斜空间同时保证与杆柱 Z 向对准
  tank: {
    width: 6.0,
    height: 3.8,
    depth: 0.88,
    wallThickness: 0.14,
    waterLevel: 3.62, // 略低于顶盖，保留真实小气泡/空气层
  },

  // 掌上玩具外壳外观尺寸
  shell: {
    bezelMarginX: 1.85,
    bezelMarginY: 0.72,
    depth: 1.32,
    cornerRadius: 0.65,
    primaryColor: 0xff6b8b,   // 现代珊瑚粉
    accentColor: 0x38bdf8,    // 晴空蓝按键
    trimColor: 0xfff5f7,      // 奶白内框
  },

  // 两根竖直目标柱（位于水箱中部悬空支架上，Z 轴居中与喷口同面）
  pegs: {
    xOffset: 1.35,
    baseY: 1.05,              // 杆子底部位于水箱中下部，下方留出圆环流通空间
    zOffset: 0.0,
    height: 1.65,             // 杆顶位于 y = 2.70，上方留足穿环与回旋高度
    shaftRadius: 0.056,       // 配合缩小后的内孔 (0.206)，保持流畅穿杆间隙
    baseCollarRadius: 0.26,   // 托盘顶面半径大于内孔 (0.206)，确保圆环稳稳托住不滑套到底座下方
    baseCollarHeight: 0.10,
    supportRadius: 0.045,     // 连接后壁的水平固定支撑杆半径
    color: 0xf8fafc,
    tipColor: 0xfbbf24,
  },

  // 彩色中空塑料圆环（12 个更精致小巧的圆环，红黄绿蓝各 3 个）
  rings: {
    count: 12,
    majorRadius: 0.27,   // 圆环中心线半径 R（外径 0.668）
    tubeRadius: 0.064,   // 管体半径 r（内孔半径 = R - r = 0.206，直径 0.412）
    colliderSegments: 20, // 加密切向胶囊分段，提升孔洞圆度防止与杆子卡顿
    mass: 0.09,
    palette: [
      { name: '红', hex: 0xff3355 },
      { name: '黄', hex: 0xffcb1f },
      { name: '绿', hex: 0x18d67a },
      { name: '蓝', hex: 0x2b8cff },
    ],
  },

  // 左右喷水口位置（水箱底部左右两侧）
  nozzles: {
    xOffset: 2.32,
    zOffset: 0.0,
    yBase: 0.06,
    radius: 0.20,
  },

  // 刚体与流体物理参数（可通过调试面板实时调整）
  // 浮力比 0.70 + 适中各向异性水阻 -> 迎水下落终末速度约 1.15 m/s，侧切滑落更快，符合真实水中塑料环沉降感
  physics: {
    fixedTimeStep: 1 / 120,
    maxSubSteps: 6,
    solverIterations: 8,      // 提高求解迭代次数，防止圆环堆叠或贴杆卡死
    gravity: -9.81,
    buoyancyRatio: 0.70,      // 满浸没时浮力 / 重力比（近似高密度硬塑料环在水中沉降）
    linearDragTangent: 0.45,  // 沿环平面切向（切水方向）线性阻尼
    linearDragNormal: 1.45,   // 垂直环平面法向（迎水方向）线性阻尼
    quadraticDragTangent: 0.22,
    quadraticDragNormal: 0.95,
    angularDrag: 1.85,        // 流体旋转阻尼
    angularQuadDrag: 0.55,
    ringFriction: 0.12,       // 水润湿塑料低摩擦，避免环间或环杆互锁
    ringRestitution: 0.26,
    pegFriction: 0.14,
    wallFriction: 0.06,
    wallRestitution: 0.28,
  },

  // 单次喷水脉冲参数（三阶段模型：喷射 -> 衰减 -> 结束）
  jetPulse: {
    rampDuration: 0.10,       // 阶段 A：喷射上升时间 (s)
    totalDuration: 0.72,      // 阶段 A+B 总持续时间 (s)
    peakSpeed: 6.2,           // 喷口核心水柱峰值流速 (m/s)：单次抬升约 1.8m，连点两次稳稳越过 2.7m 柱顶
    forceCoupling: 1.18,      // 流体对圆环的推力耦合强度
    baseRadius: 0.54,         // 喷口处聚焦作用半径（减少对旁侧目标柱的误吹）
    spreadSlope: 0.19,        // 随高度扩散斜率
    plumeRiseSpeed: 10.5,     // 喷射波前向上传播速度
    inwardCirculation: 0.54,  // 顶部受水箱顶盖阻挡后向目标柱上方回流系数
    bottomSweepStrength: 2.05,// 全水箱底部向喷口回扫流速系数（消除中央/角落静止区）
    floorLiftStrength: 1.10,  // 脉冲激发的底部微弱抬升扰动，助平躺圆环脱困
  },

  // 空间套圈判定参数
  scoring: {
    maxHoleOffset: 0.165,     // 圆环平面内，柱轴交点距圆环中心的最大允许距离（内孔 0.206 - 柱半径 0.056 = 0.150，留 0.015 倾斜容差）
    minAlignmentCos: 0.50,    // 圆环法线与柱轴线的最小夹角余弦（允许叠放倾斜）
    minHeightOnPeg: 0.04,     // 相对柱底的最小高度
    maxHeightRatio: 0.86,     // 必须低于柱顶一定距离（真正穿入而非悬在柱尖）
    settleLinearSpeed: 0.28,  // 稳定判定线速度阈值
    settleAngularSpeed: 0.70, // 稳定判定角速度阈值
    settleHoldSeconds: 0.35,  // 连续稳定停留时长阈值
  },

  // 粒子与视觉特效参数
  effects: {
    maxBubbles: 420,
    bubblesPerPulse: 34,
  },
};
