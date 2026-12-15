// @ts-check
// The room in 32-bit style 3D. The eye looks straight at the middle of the room from where
// one room pixel on the plane z = 0 (the blocks' front) is exactly one picture pixel, so
// the 3D picture lines up with the 2D ones along the rift.
import {
  Camera,
  Group,
  PolyRenderer,
  PolyScreen,
  Scene,
  rgb15,
  sphereGeometry,
  Mesh,
} from '@rosie-engine/poly';
import { H, W } from '../content/room.mjs';
import { PARTS } from '../content/cast.mjs';
import { POSE } from '../content/art.mjs';
import { UNIT, foeModel, landscape, playerModel, roomModel, worldX, worldY } from './models.mjs';

const FOCAL = 256;
const PLAYER_Z = 6 * UNIT; // just behind the blocks' front edge

class PolyView {
  screen = new PolyScreen(W, H);
  output = this.screen;
  key = 0xffff00ff;
  renderer = new PolyRenderer();
  camera = new Camera({ focal: FOCAL });
  scene = new Scene();
  player = playerModel();
  foe = foeModel();
  room = new Group();

  constructor() {
    this.camera.position.set(0, 0, -FOCAL * UNIT);
    this.camera.lookAt(0, 0, 0);
    this.scene.background = null; // the sky is drawn first
    this.scene.ambient = [64, 60, 80];
    this.scene.lights = [{ direction: [-1, -3, -4], color: [88, 80, 68] }];
    const moon = new Mesh(sphereGeometry(170, 12, 8), { color: [248, 232, 192], lit: false });
    moon.position.set(300, -1150, 2700);
    this.room.add(moon, landscape(), roomModel());
    this.scene.add(this.room, this.player.figure, this.foe.ball, ...this.foe.studs);
  }

  // Draws the parts asked for. Without the room, what is left empty has the color `key`.
  present(
    /** @type {import('./look.mjs').Look} */ l,
    /** @type {readonly import('../content/cast.mjs').Part[]} */ parts = PARTS,
  ) {
    const { figure, legs, arms } = this.player;
    figure.visible = l.visible && parts.includes('player');
    figure.position.set(worldX(l.x), worldY(l.y), PLAYER_Z);
    figure.rotation.y = -l.face * 420;
    const swing = l.pose === POSE.jump ? 400 : l.stride >> 7;
    legs[0].rotation.x = arms[1].rotation.x = swing;
    legs[1].rotation.x = arms[0].rotation.x = -swing;

    const { ball, studs } = this.foe;
    for (const m of [ball, ...studs]) m.visible = parts.includes('foe');
    ball.position.set(worldX(l.foe.x), worldY(l.foe.y), 0);
    // It watches the player; a 2D foe could only do this with more drawings.
    ball.rotation.y = Math.max(-800, Math.min(800, (l.foe.x - l.x) * 8));
    ball.rotation.x = 200;
    l.studs.forEach((s, k) => studs[k].position.set(worldX(s.x), worldY(s.y), s.z * UNIT));

    const { fb } = this.screen;
    this.room.visible = parts.includes('room');
    if (!this.room.visible) fb.clear(rgb15(255, 0, 255));
    else this.drawSky(fb);
    this.renderer.render(this.scene, this.camera, fb);
  }

  drawSky(/** @type {import('@rosie-engine/poly').Framebuffer15} */ fb) {
    for (let y = 0; y < H; y += 2)
      fb.rect(0, y, W, 2, rgb15(16 + y, 16 + ((y * 5) >> 3), 64 + ((y * 3) >> 4)));
  }
}

export { PolyView };
