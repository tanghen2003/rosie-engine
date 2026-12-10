// The three areas as text grids of metatiles, plus who and what stands in them. No logic.
// One character per 16x16 metatile; LEGEND names the metatile (content/tiles.ts).

const LEGEND: Record<string, string> = {
  '.': 'grass',
  ',': 'grassFlowers',
  '"': 'tallGrass',
  ':': 'path',
  s: 'sand',
  '~': 'waterA',
  n: 'shoreN',
  T: 'tree',
  o: 'rock',
  b: 'bush',
  '=': 'bridgeH',
  f: 'fence',
  '?': 'signpost',
  p: 'plaza',
  w: 'woodFloor',
  W: 'wall',
  O: 'wallWindow',
  R: 'roof',
  r: 'roofEdge',
  D: 'door',
  U: 'well',
  c: 'counter',
  B: 'barrel',
  z: 'bed',
  F: 'flowerbed',
  N: 'net',
  k: 'dock',
  _: 'caveFloor',
  '#': 'caveWall',
  M: 'caveMouth',
  P: 'pool',
  I: 'pillar',
  '^': 'altarStep',
  A: 'bellAltar',
  C: 'chestClosed',
  S: 'stairs',
};

type MapId = 'village' | 'field' | 'shrine';
type Npc = { x: number; y: number; sprite: 'elder' | 'villager'; talk: string; wander?: boolean };
type Chest = {
  x: number;
  y: number;
  id: number;
  item: 'tonic' | 'ether' | 'salve' | 'gold';
  count: number;
};
type Exit = { x: number; y: number; to: MapId; tx: number; ty: number; facing: number };
// Tiles you can read or knock on (facing them and pressing A).
type Sign = { x: number; y: number; talk: string };
type MapDef = {
  name: string;
  rows: readonly string[];
  music: 'village' | 'field' | 'shrine';
  encounters: 'field' | 'shrine' | null;
  // Metatiles where encounters can happen.
  encounterTiles: string;
  npcs: readonly Npc[];
  chests: readonly Chest[];
  exits: readonly Exit[];
  signs: readonly Sign[];
  // Stepping here starts the boss scene (until the boss is beaten).
  bossTrigger?: { x: number; y: number };
};

// Facing: 0 down, 1 up, 2 left, 3 right.
const MAPS: Record<MapId, MapDef> = {
  village: {
    name: 'Brinehollow',
    music: 'village',
    encounters: null,
    encounterTiles: '',
    rows: [
      '~~~~~~~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~kk~~~~~~~~~~~',
      'nnnnnnnnnnnkknnnnnnnnnnn',
      'sssNNsssssskksssssBBssss',
      'TssssssssssppssssssssssT',
      'T..RRRRR...pp....RRRRR.T',
      'T..RRRRR...pp....RRRRR.T',
      'T..rrrrr...pp....rrrrr.T',
      'T..WODOW...pp....WODOW.T',
      'T,...:.....pU.....:...,T',
      'T..F.:Fpppppppppp.:F...T',
      'T....:pppppppppppp:....T',
      'T.cccc:ppppppppp:::....T',
      'T.....:::::pp:::.....b.T',
      'T.ff..b...?pp.....ff...T',
      'TTTTTTTTTT.::.TTTTTTTTTT',
      'TTTTTTTTTT.::.TTTTTTTTTT',
      'TTTTTTTTTT.::.TTTTTTTTTT',
    ],
    npcs: [
      { x: 14, y: 9, sprite: 'elder', talk: 'elder' },
      { x: 6, y: 3, sprite: 'villager', talk: 'fisher' },
      { x: 3, y: 11, sprite: 'villager', talk: 'inn' },
      { x: 19, y: 12, sprite: 'villager', talk: 'child', wander: true },
    ],
    chests: [],
    exits: [
      { x: 11, y: 17, to: 'field', tx: 20, ty: 1, facing: 0 },
      { x: 12, y: 17, to: 'field', tx: 20, ty: 1, facing: 0 },
    ],
    signs: [
      { x: 10, y: 14, talk: 'signVillage' },
      { x: 5, y: 8, talk: 'door' },
      { x: 19, y: 8, talk: 'locked' },
    ],
  },
  field: {
    name: 'Saltwind Coast',
    music: 'field',
    encounters: 'field',
    encounterTiles: 'tallGrass',
    rows: [
      'TTTTTTTTTTTTTTTTTTT:::TTTTTTTTTTTTTTTTTT',
      'TT...C,.....TTTTTT.:::...TTTTT.....,..TT',
      'TT.."""""...TT.....:::.......T..""""..TT',
      'T..""""""".........:::.........""""""..T',
      'T..""""""....,.....:::....,....""""""..T',
      'T...""""...........::::::::::::..""....T',
      'T........ob...................:........T',
      'T.,.........""""".............:.....,..T',
      'T..........""""""""...........:........T',
      'T....T.....""""""""".........:::...TT..T',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~=~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~=~~~~~~~~~',
      'nnnnnnnnnnnnnnnnnnnnnnnnnnnnnn=nnnnnnnnn',
      'sssssssssssssssssssssssssssss:::ssssssss',
      'T....."""""".......,.......T..:.......TT',
      'T....""""""""...........TT....:.......TT',
      'T...."""""""""....T...........:.......TT',
      'T.....""""""".........,.......:.......TT',
      'T..,..............o...........:..""""..T',
      'TT.........b..................:."""""".T',
      'TT....""""""..................:."""""".T',
      'T....""""""""..T..............:..""""..T',
      'T.....""""""..................::.......T',
      'T..........,........,..........::......T',
      'T....T....................?.....:......T',
      'T..C................TT..........::.....T',
      'TT...............TTTTTT..........:...TTT',
      'TTT..........TTTTTTTTTTT....#####M#####T',
      'TTTTTTTTTTTTTTTTTTTTTTTTT###########TTTT',
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
    ],
    npcs: [],
    chests: [
      { x: 5, y: 1, id: 0, item: 'tonic', count: 2 },
      { x: 3, y: 25, id: 1, item: 'ether', count: 2 },
    ],
    exits: [
      { x: 19, y: 0, to: 'village', tx: 11, ty: 16, facing: 1 },
      { x: 20, y: 0, to: 'village', tx: 12, ty: 16, facing: 1 },
      { x: 21, y: 0, to: 'village', tx: 12, ty: 16, facing: 1 },
      { x: 33, y: 27, to: 'shrine', tx: 9, ty: 19, facing: 1 },
    ],
    signs: [{ x: 26, y: 24, talk: 'signCave' }],
  },
  shrine: {
    name: 'Sunken Belfry',
    music: 'shrine',
    encounters: 'shrine',
    encounterTiles: 'caveFloor',
    rows: [
      '####################',
      '######^^^^^^^^######',
      '######^^^A^^^^######',
      '#####I^^^^^^^^I#####',
      '#####__________#####',
      '####P__________P####',
      '####PP__I__I__PP####',
      '###______________###',
      '###_PP________PP_###',
      '###_PP__#__#__PP_###',
      '###______________###',
      '####__I______I__####',
      '#C____________P__###',
      '##____PPP___PPPP__##',
      '##____PPP______P__##',
      '###_______I_______##',
      '####____________####',
      '#####__PP__PP__#####',
      '######________######',
      '#######______#######',
      '########_SS_########',
      '####################',
    ],
    npcs: [],
    chests: [{ x: 1, y: 12, id: 2, item: 'salve', count: 2 }],
    exits: [
      { x: 9, y: 20, to: 'field', tx: 33, ty: 26, facing: 0 },
      { x: 10, y: 20, to: 'field', tx: 33, ty: 26, facing: 0 },
    ],
    signs: [],
    bossTrigger: { x: 9, y: 4 },
  },
};

// Where a new game starts.
const START_POS = { map: 'village' as MapId, x: 12, y: 13, facing: 1 };

export { LEGEND, MapId, Npc, Chest, Exit, Sign, MapDef, MAPS, START_POS };
