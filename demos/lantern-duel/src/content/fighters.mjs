// The two fighters, both original: build (body sizes in world units), colors ([r, g, b],
// 128 being a color as it is), walking speed scale and the color of their shot.
// - KESH, a broad lamplighter: amber sleeveless vest, red sash, wrapped forearms, dark
//   trousers, short black hair. Throws an ember.
// - VORA, a slim ferry pilot: teal long coat, grey gloves and boots, a white braid.
//   Throws a frost shard.

const FIGHTERS = [
  {
    name: 'KESH',
    speed: 100, // percent of the base walking speed
    build: { chest: 15, waist: 13, torso: 34, arm: 6, leg: 7, head: 10, hip: 46, coat: 0 },
    colors: {
      vest: [196, 120, 44],
      sash: [176, 40, 36],
      skin: [204, 150, 112],
      wrap: [214, 204, 176],
      trousers: [52, 50, 64],
      boots: [40, 30, 26],
      hair: [24, 20, 22],
    },
    shot: 'ember',
  },
  {
    name: 'VORA',
    speed: 108,
    build: { chest: 12, waist: 11, torso: 36, arm: 5, leg: 6, head: 9, hip: 48, coat: 1 },
    colors: {
      vest: [40, 132, 136],
      sash: [26, 70, 84],
      skin: [222, 180, 150],
      wrap: [120, 126, 136],
      trousers: [44, 56, 70],
      boots: [70, 74, 84],
      hair: [226, 228, 236],
    },
    shot: 'frost',
  },
];

export { FIGHTERS };
