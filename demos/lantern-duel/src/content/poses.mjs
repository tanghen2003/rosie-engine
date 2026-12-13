// The fighters' poses and the clips made from them. A pose sets every joint; a clip is a
// list of frame and pose keys, played from a fighter's move frame (looping or held at the
// end). Angles are in 4096ths of a turn. Joints (the figure faces +z):
//   hips   drop (y, down is positive) and tip (x: positive tips the top back)
//   torso  lean (x, negative leans forward) and twist (y)
//   head   nod (x)
//   armA / armB   swing forward (x) and spread (z); A is the arm nearer the camera
//   foreA / foreB elbow bend (x)
//   legA / legB   swing forward (x) and spread (z); shinA / shinB knee bend (x, negative)

/**
 * @typedef {{ hy?: number, hx?: number, tx?: number, ty?: number, nod?: number,
 *   aA?: number[], fA?: number, aB?: number[], fB?: number, lA?: number[], sA?: number,
 *   lB?: number[], sB?: number }} PoseSpec
 */

/** Track values for a pose: target.path -> value. @param {PoseSpec} p */
const pose = (p) => ({
  'hips.position.y': p.hy ?? 0,
  'hips.rotation.x': p.hx ?? 0,
  'torso.rotation.x': p.tx ?? 0,
  'torso.rotation.y': p.ty ?? 0,
  'head.rotation.x': p.nod ?? 0,
  'armA.rotation.x': p.aA?.[0] ?? 0,
  'armA.rotation.z': p.aA?.[1] ?? 0,
  'foreA.rotation.x': p.fA ?? 0,
  'armB.rotation.x': p.aB?.[0] ?? 0,
  'armB.rotation.z': p.aB?.[1] ?? 0,
  'foreB.rotation.x': p.fB ?? 0,
  'legA.rotation.x': p.lA?.[0] ?? 0,
  'legA.rotation.z': p.lA?.[1] ?? 0,
  'shinA.rotation.x': p.sA ?? 0,
  'legB.rotation.x': p.lB?.[0] ?? 0,
  'legB.rotation.z': p.lB?.[1] ?? 0,
  'shinB.rotation.x': p.sB ?? 0,
});

/** @type {PoseSpec} */
const GUARD = {
  hy: 3,
  tx: -60,
  ty: 120,
  aA: [700, -120],
  fA: 1300,
  aB: [520, 140],
  fB: 1400,
  lA: [250, -60],
  sA: -200,
  lB: [-250, 60],
  sB: -60,
};
/** @type {PoseSpec} */
const CROUCH = {
  ...GUARD,
  hy: 21,
  tx: -160,
  lA: [900, -150],
  sA: -900,
  lB: [700, 150],
  sB: -1000,
};
/** @type {PoseSpec} */
const TUCK = { ...GUARD, hy: 0, lA: [900, -60], sA: -1400, lB: [700, 60], sB: -1300 };
/** @type {PoseSpec} */
const HURT = {
  ...GUARD,
  hy: 6,
  tx: 300,
  nod: 250,
  aA: [200, -200],
  fA: 300,
  aB: [150, 200],
  fB: 300,
};

const POSES = {
  guard: pose(GUARD),
  breathe: pose({ ...GUARD, hy: 5, tx: -80, aA: [680, -120], fA: 1360 }),
  stepA: pose({ ...GUARD, lA: [420, -60], sA: -320, lB: [-330, 60], sB: -120, aB: [600, 140] }),
  stepB: pose({ ...GUARD, lA: [-200, -60], sA: -80, lB: [380, 60], sB: -360, aA: [600, -120] }),
  crouch: pose(CROUCH),
  tuck: pose(TUCK),
  punch: pose({ ...GUARD, tx: -140, ty: 320, aA: [1000, -40], fA: 0, aB: [380, 160], fB: 1500 }),
  chamber: pose({ ...GUARD, tx: 60, lA: [880, -60], sA: -1300 }),
  kick: pose({ ...GUARD, hy: 1, tx: 180, ty: 60, lA: [1080, -40], sA: 0, lB: [-120, 60], sB: 0 }),
  lowPunch: pose({ ...CROUCH, ty: 300, aA: [930, -40], fA: 80 }),
  sweep: pose({
    ...CROUCH,
    hy: 25,
    tx: 160,
    lA: [720, -40],
    sA: 0,
    lB: [620, 160],
    sB: -1600,
  }),
  airKick: pose({ ...TUCK, tx: 120, lA: [620, -40], sA: 0 }),
  windup: pose({
    ...GUARD,
    tx: 100,
    ty: -320,
    aA: [-480, -160],
    fA: 600,
    aB: [-380, 160],
    fB: 500,
  }),
  thrust: pose({
    ...GUARD,
    tx: -160,
    ty: 160,
    aA: [1024, -60],
    fA: 0,
    aB: [960, 120],
    fB: 100,
    lA: [400, -60],
    sA: -300,
  }),
  block: pose({
    ...GUARD,
    hy: 4,
    tx: 60,
    ty: 0,
    aA: [900, -60],
    fA: 1700,
    aB: [820, 60],
    fB: 1700,
  }),
  crouchBlock: pose({
    ...CROUCH,
    tx: -60,
    ty: 0,
    aA: [900, -60],
    fA: 1700,
    aB: [820, 60],
    fB: 1700,
  }),
  hurt: pose(HURT),
  falling: pose({ ...HURT, hy: 14, hx: 320, lA: [300, -60], sA: -300 }),
  down: pose({
    ...HURT,
    hy: 39,
    hx: 1024,
    nod: 0,
    aA: [1500, -500],
    fA: 200,
    aB: [1400, 500],
    lA: [80, -100],
    sA: -200,
    lB: [40, 100],
    sB: -100,
  }),
  cheerA: pose({
    ...GUARD,
    hy: 1,
    tx: 60,
    ty: 0,
    aA: [1900, -200],
    fA: 300,
    aB: [300, 300],
    fB: 1600,
  }),
  cheerB: pose({
    ...GUARD,
    hy: 5,
    tx: 100,
    ty: 0,
    aA: [2000, -260],
    fA: 500,
    aB: [300, 300],
    fB: 1700,
  }),
};

// Each clip: 'loop' or 'hold' (stay on the last pose), then frame and pose pairs.
const CLIPS = {
  idle: 'loop 0 guard 32 breathe 64 guard',
  walk: 'loop 0 stepA 12 stepB 24 stepA',
  crouch: 'hold 0 guard 4 crouch',
  jump: 'hold 0 guard 6 tuck',
  punch: 'hold 0 guard 3 punch 7 punch 16 guard',
  kick: 'hold 0 guard 5 chamber 8 kick 11 kick 25 guard',
  lowPunch: 'hold 0 crouch 3 lowPunch 7 lowPunch 15 crouch',
  sweep: 'hold 0 crouch 6 sweep 11 sweep 27 crouch',
  airKick: 'hold 0 tuck 4 airKick',
  special: 'hold 0 guard 16 windup 26 thrust 36 thrust 46 guard',
  block: 'hold 0 guard 3 block',
  crouchBlock: 'hold 0 crouch 3 crouchBlock',
  hit: 'hold 0 guard 3 hurt 12 hurt 20 guard',
  ko: 'hold 0 hurt 10 falling 28 down',
  win: 'loop 0 cheerA 20 cheerB 40 cheerA',
};

export { POSES, CLIPS };
