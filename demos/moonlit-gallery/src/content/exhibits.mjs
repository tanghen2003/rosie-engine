// @ts-check
// The nine exhibits, west to east: what each is called, its modes with two lines of
// explanation each, and where the camera stands to show it best (bay-local world units:
// lx east and lz north of the bay's center; yaw 0 looks north, a quarter turn (1024)
// east; pitch above 0 looks down). Text uses the HUD font: upper case, digits, . : - ! /
// + ( ) , = only.

/** @typedef {{ name: string, text: [string, string] }} Mode */
/** @typedef {{ title: string, room: string, modes: Mode[], pose: { lx: number, lz: number, yaw: number, pitch: number } }} Exhibit */

/** @type {Exhibit[]} */
const EXHIBITS = [
  {
    title: 'AFFINE TEXTURES',
    room: 'MOSAIC FLOOR',
    modes: [
      {
        name: 'AFFINE',
        text: [
          'TEXTURES ARE STRETCHED ACROSS THE SCREEN, NOT IN DEPTH.',
          'BIG SLANTED FACES BEND ALONG THEIR DIAGONAL AND SWIM.',
        ],
      },
      {
        name: 'SUBDIVIDED',
        text: [
          'NEAR: SUBDIVIDE CUTS BIG FACES INTO PIECES OF 16 PIXELS.',
          'EACH PIECE IS STILL AFFINE, BUT THE BEND IS SMALL.',
        ],
      },
    ],
    pose: { lx: -150, lz: -226, yaw: 420, pitch: 260 },
  },
  {
    title: 'VERTEX SNAPPING',
    room: 'WOBBLE ROOM',
    modes: [
      {
        name: 'WHOLE PIXELS',
        text: [
          'EVERY CORNER IS ROUNDED TO A WHOLE PIXEL ON SCREEN.',
          'SLOW TURNS MAKE EDGES JUMP AND THIN SHAPES WOBBLE.',
        ],
      },
      {
        name: 'HALF PIXELS',
        text: [
          'DRAWN AT 2X AND SAMPLED BACK: CORNERS LAND ON HALF PIXELS.',
          'MOTION IS STEADIER. THE CONSOLES COULD NOT DO THIS.',
        ],
      },
    ],
    pose: { lx: 0, lz: -230, yaw: 0, pitch: 0 },
  },
  {
    title: 'NO DEPTH BUFFER',
    room: 'CROSSED SLABS',
    modes: [
      {
        name: 'OT 1024 X 4',
        text: [
          'NO DEPTH BUFFER: FACES ARE SORTED BY THEIR AVERAGE DEPTH.',
          'CROSSING FACES CANNOT BOTH BE RIGHT: ONE WINS WHOLE.',
        ],
      },
      {
        name: 'OT 16 X 256',
        text: [
          'FEW BUCKETS: FACES IN ONE BUCKET DRAW IN THE ORDER GIVEN.',
          'THE BLOCKS ARE GIVEN NEAR FIRST, SO FAR ONES PAINT OVER.',
        ],
      },
      {
        name: 'OT 4096 X 1',
        text: [
          'MORE BUCKETS SORT FINER (AND COST MORE MEMORY),',
          'BUT FACES THAT CROSS ARE STILL WRONG.',
        ],
      },
    ],
    pose: { lx: 0, lz: -200, yaw: 0, pitch: 0 },
  },
  {
    title: 'NEAR PLANE',
    room: 'THE LONG WALL',
    modes: [
      {
        name: 'DROP',
        text: [
          'A FACE WITH A CORNER CLOSER THAN THE NEAR PLANE IS DROPPED.',
          'THE LONG WALL AND THE FLOOR UNDER YOU VANISH.',
        ],
      },
      {
        name: 'CLIP',
        text: [
          'CLIP CUTS FACES ALONG THE NEAR PLANE. EXACT, BUT IT COSTS',
          'DIVISIONS PER EDGE: FEW GAMES OF THE ERA DID IT.',
        ],
      },
      {
        name: 'SUBDIVIDE',
        text: [
          'SUBDIVIDE SPLITS FACES THAT REACH THE NEAR PLANE AND DROPS',
          'ONLY THE SMALL PIECES IN FRONT: THE HOLES SHRINK.',
        ],
      },
    ],
    pose: { lx: -100, lz: -200, yaw: 128, pitch: 110 },
  },
  {
    title: '15-BIT COLOR',
    room: 'DUSK BANNER',
    modes: [
      {
        name: 'DITHER ON',
        text: [
          'THE PICTURE HAS 5 BITS PER CHANNEL: 32 LEVELS EACH.',
          'A 4X4 DITHER HIDES THE STEPS IN SMOOTH SHADING.',
        ],
      },
      {
        name: 'DITHER OFF',
        text: [
          'WITHOUT DITHER THE SAME GRADIENT FALLS INTO BANDS.',
          'LOOK AT THE SKY ON THE BANNER AND THE BALL.',
        ],
      },
    ],
    pose: { lx: -30, lz: -90, yaw: 0, pitch: -40 },
  },
  {
    title: 'SEMI-TRANSPARENCY',
    room: 'GLASS CASES',
    modes: [
      {
        name: 'RED DRAWN LAST',
        text: [
          'TOP, LEFT TO RIGHT: B/2+F/2, B+F, B-F, B+F/4.',
          'BELOW: BLEND DEPENDS ON WHICH IS LAST. ADD DOES NOT.',
        ],
      },
      {
        name: 'BLUE DRAWN LAST',
        text: [
          'TOP, LEFT TO RIGHT: B/2+F/2, B+F, B-F, B+F/4.',
          'NOW BLUE IS NEARER AND DRAWN LAST: THE BLEND OVERLAP CHANGES.',
        ],
      },
    ],
    pose: { lx: 0, lz: -50, yaw: 0, pitch: -40 },
  },
  {
    title: 'TEXTURE COLOR DEPTH',
    room: 'THREE PAINTINGS',
    modes: [
      {
        name: '16 COLORS',
        text: [
          '4 BITS A TEXEL: 16 COLORS FROM A TABLE (A CLUT).',
          'SMALL IN VIDEO MEMORY, BUT GRADIENTS TURN TO BLOTCHES.',
        ],
      },
      {
        name: '256 COLORS',
        text: [
          '8 BITS A TEXEL: 256 COLORS FROM A TABLE.',
          'TWICE THE MEMORY OF 16 COLORS. SKIES BAND LESS.',
        ],
      },
      {
        name: 'DIRECT 15-BIT',
        text: [
          '16 BITS A TEXEL: EVERY TEXEL HAS ITS OWN COLOR.',
          'FOUR TIMES THE MEMORY OF 16 COLORS. SIDES: 16 AND DIRECT.',
        ],
      },
      {
        name: 'TEXTURE WINDOW',
        text: [
          'A TEXTURE WINDOW REPEATS ONE 32X32 CORNER OF AN ATLAS',
          'ACROSS A BIG FACE: ONE PAGE OF VRAM, MANY SURFACES.',
        ],
      },
    ],
    pose: { lx: 0, lz: -30, yaw: 0, pitch: -70 },
  },
  {
    title: 'LIGHTING AND FOG',
    room: 'STATUE ROW',
    modes: [
      {
        name: 'FLAT, 1 LIGHT',
        text: [
          'FACE NORMALS: ONE LIGHT VALUE PER FACE, FLAT FACETS.',
          'ONE WARM LIGHT FROM THE LEFT.',
        ],
      },
      {
        name: 'GOURAUD, 1 LIGHT',
        text: [
          'CORNER NORMALS: LIGHT PER CORNER, BLENDED ACROSS THE FACE.',
          'THE SAME FACES LOOK ROUND. HIGHLIGHTS SMEAR.',
        ],
      },
      {
        name: 'GOURAUD, 3 LIGHTS',
        text: [
          'THREE COLORED LIGHTS, THE MOST THE LIGHT MATRIX HOLDS:',
          'RED FROM THE LEFT, GREEN FROM ABOVE, BLUE FROM THE RIGHT.',
        ],
      },
      {
        name: 'FOG: DARKEN',
        text: [
          'A TEXTURE CAN ONLY BE SCALED, SO FAR TEXTURED FACES',
          'FADE TO BLACK, NOT TO THE FOG COLOR BEHIND THEM.',
        ],
      },
      {
        name: 'FOG: MIX',
        text: [
          'FOG MIX ADDS THE FOG COLOR AFTER TEXTURING: FAR THINGS',
          'MELT INTO THE MIST. THAT TOOK A SECOND PASS BACK THEN.',
        ],
      },
    ],
    pose: { lx: 0, lz: -240, yaw: 0, pitch: 30 },
  },
  {
    title: 'RENDER TARGETS',
    room: 'MONITOR AND MIRROR',
    modes: [
      {
        name: '128X64 TARGETS',
        text: [
          'A SECOND CAMERA DRAWS INTO A SMALL PICTURE, WHICH THEN',
          'IS A TEXTURE: THE MONITOR WATCHES THE WOBBLE ROOM.',
        ],
      },
      {
        name: '32X16 TARGETS',
        text: [
          'SMALLER TARGETS COST LESS TO DRAW AND LESS MEMORY,',
          'BUT THE MONITOR AND THE MIRROR TURN INTO BLOCKS.',
        ],
      },
    ],
    pose: { lx: -20, lz: -150, yaw: 0, pitch: -20 },
  },
];

export { EXHIBITS };
