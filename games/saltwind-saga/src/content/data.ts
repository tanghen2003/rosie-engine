// Rules as data: the party, monsters, skills, items and every line of text. No logic.
// All names, stats and words are original to Saltwind Saga.

type MemberId = 'kael' | 'lyra' | 'bram';
type Stats = { hp: number; mp: number; atk: number; def: number; mag: number; spd: number };

const PARTY: Record<MemberId, { name: string; base: Stats; growth: Stats; skillMenu: string }> = {
  kael: {
    name: 'Kael',
    base: { hp: 52, mp: 10, atk: 14, def: 10, mag: 5, spd: 10 },
    growth: { hp: 10, mp: 2, atk: 3, def: 2, mag: 1, spd: 1 },
    skillMenu: 'Skill',
  },
  lyra: {
    name: 'Lyra',
    base: { hp: 38, mp: 26, atk: 7, def: 7, mag: 14, spd: 12 },
    growth: { hp: 6, mp: 5, atk: 1, def: 1, mag: 3, spd: 1 },
    skillMenu: 'Magic',
  },
  bram: {
    name: 'Bram',
    base: { hp: 66, mp: 8, atk: 16, def: 12, mag: 3, spd: 7 },
    growth: { hp: 12, mp: 1, atk: 3, def: 2, mag: 0, spd: 1 },
    skillMenu: 'Skill',
  },
};
const PARTY_ORDER: readonly MemberId[] = ['kael', 'lyra', 'bram'];
const MAX_LEVEL = 20;
// Experience needed to go from `level` to the next.
const expToNext = (level: number) => 16 * level * level + 8;

type SkillId = 'gale' | 'flare' | 'frost' | 'mend' | 'harpoon';
type SkillTarget = 'enemy' | 'enemies' | 'ally';
type Skill = {
  name: string;
  mp: number;
  target: SkillTarget;
  // Damage or healing: power + stat * statMul / 4, stat being atk or mag.
  power: number;
  stat: 'atk' | 'mag';
  statMul: number;
  heal?: boolean;
  fx: 'slash' | 'fire' | 'frost' | 'heal';
  sfx: 'slash' | 'fire' | 'frost' | 'heal' | 'crit';
};
const SKILLS: Record<SkillId, Skill> = {
  gale: {
    name: 'Gale Edge',
    mp: 5,
    target: 'enemies',
    power: 4,
    stat: 'atk',
    statMul: 6,
    fx: 'slash',
    sfx: 'slash',
  },
  flare: {
    name: 'Flare',
    mp: 6,
    target: 'enemy',
    power: 18,
    stat: 'mag',
    statMul: 9,
    fx: 'fire',
    sfx: 'fire',
  },
  frost: {
    name: 'Frost',
    mp: 9,
    target: 'enemies',
    power: 10,
    stat: 'mag',
    statMul: 6,
    fx: 'frost',
    sfx: 'frost',
  },
  mend: {
    name: 'Mend',
    mp: 5,
    target: 'ally',
    power: 26,
    stat: 'mag',
    statMul: 8,
    heal: true,
    fx: 'heal',
    sfx: 'heal',
  },
  harpoon: {
    name: 'Harpoon',
    mp: 4,
    target: 'enemy',
    power: 8,
    stat: 'atk',
    statMul: 10,
    fx: 'slash',
    sfx: 'crit',
  },
};
const SKILLS_OF: Record<MemberId, readonly SkillId[]> = {
  kael: ['gale'],
  lyra: ['flare', 'frost', 'mend'],
  bram: ['harpoon'],
};

type ItemId = 'tonic' | 'ether' | 'salve';
const ITEMS: Record<ItemId, { name: string; hp?: number; mp?: number; revive?: boolean }> = {
  tonic: { name: 'Tonic', hp: 45 },
  ether: { name: 'Ether', mp: 18 },
  salve: { name: 'Kelp Salve', revive: true, hp: 25 },
};
const ITEM_ORDER: readonly ItemId[] = ['tonic', 'ether', 'salve'];

type EnemyKind = 'jelly' | 'crab' | 'wraith' | 'boss';
type EnemyDef = {
  name: string;
  hp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
  exp: number;
  gold: number;
  // Size of the sprite in pixels (32 or 64).
  size: number;
  // Chance in 16 to use its special instead of a plain attack.
  special: { name: string; chance: number; target: 'one' | 'all'; power: number };
};
const ENEMIES: Record<EnemyKind, EnemyDef> = {
  jelly: {
    name: 'Brine Jelly',
    hp: 26,
    atk: 12,
    def: 4,
    mag: 9,
    spd: 7,
    exp: 9,
    gold: 6,
    size: 32,
    special: { name: 'Sting Spray', chance: 4, target: 'all', power: 7 },
  },
  crab: {
    name: 'Reef Crab',
    hp: 40,
    atk: 15,
    def: 12,
    mag: 2,
    spd: 5,
    exp: 13,
    gold: 9,
    size: 32,
    special: { name: 'Vise Claw', chance: 3, target: 'one', power: 14 },
  },
  wraith: {
    name: 'Gull Wraith',
    hp: 34,
    atk: 14,
    def: 7,
    mag: 12,
    spd: 13,
    exp: 16,
    gold: 12,
    size: 32,
    special: { name: 'Shriek', chance: 4, target: 'all', power: 9 },
  },
  boss: {
    name: 'Bellwyrm',
    hp: 720,
    atk: 30,
    def: 12,
    mag: 22,
    spd: 13,
    exp: 0,
    gold: 0,
    size: 64,
    special: { name: 'Toll of Ruin', chance: 5, target: 'all', power: 20 },
  },
};

// Monster groups by area. Each entry is a list of kinds, drawn with equal odds.
const ENCOUNTERS: Record<'field' | 'shrine', readonly (readonly EnemyKind[])[]> = {
  field: [['jelly'], ['jelly', 'jelly'], ['crab'], ['jelly', 'crab'], ['jelly', 'jelly', 'jelly']],
  shrine: [
    ['wraith'],
    ['wraith', 'jelly'],
    ['crab', 'crab'],
    ['wraith', 'wraith'],
    ['crab', 'wraith', 'jelly'],
  ],
};
// Steps between encounters: a random count in [min, min + spread).
const ENCOUNTER_STEPS = { min: 9, spread: 14 };

const START = {
  gold: 30,
  items: { tonic: 3, ether: 1, salve: 1 } as Record<ItemId, number>,
  innCost: 10,
};

// Text. '\n' breaks a line; each array entry is one page of a message window (up to
// four lines of 26 characters).
const TEXT = {
  intro: [
    'Brinehollow. For a hundred\nyears the tide bell rang\nhere every dusk, calling the\nfish home and the storms away.',
    'Seven days ago, it fell\nsilent.',
  ],
  elder: [
    'ELDER OREN: Kael. The bell\nin the Sunken Belfry has\nstopped. Something coils\naround it, down in the dark.',
    'Take Lyra and Bram. Follow\nthe coast road south, over\nthe river, to the sea cave\nin the eastern cliffs.',
    "And Kael... rest at Tam's\nstall before you go. The\ncave does not forgive the\ntired.",
  ],
  elderAfter: ['ELDER OREN: Listen... the\nbell sings again. The sea\nwill remember us now.'],
  fisher: [
    'MIRA: The nets come up\nempty every morning. Even\nthe gulls have turned\nstrange and pale.',
  ],
  child: [
    'PIP: I saw a jelly as big\nas a rowboat in the tall\ngrass! Grown-ups never\nbelieve me.',
  ],
  innAsk: ["TAM: Rest at the Driftwood\nInn? It's 10 gold a night."],
  innYes: ['TAM: Sleep well. The tide\nwill wait for you.'],
  innPoor: ["TAM: Ten gold, friend. The\nsea is generous; I can't\nafford to be."],
  innNo: ['TAM: Suit yourself.'],
  signVillage: ['South: Saltwind Coast.\nMind the tall grass.'],
  signCave: ['SUNKEN BELFRY\nThe tide keeps what it\ntakes. Turn back.'],
  door: ['The door is latched.'],
  locked: ['Nobody answers.'],
  chestEmpty: ['The chest is empty.'],
  bossIntro: [
    'Something stirs around the\ncracked bronze bell...',
    'BELLWYRM: Hsss... the bell\nis mine. Its song is mine.\nThe sea forgets you all.',
  ],
  ending: [
    'The Bellwyrm sinks into the\nblack water. Lyra lays a\nhand on the cracked bronze.',
    'Bram heaves the clapper.\nOne deep note rolls out\nacross the bay...',
    'and far away, in\nBrinehollow, the nets begin\nto fill.',
  ],
  gameOver: ['The tide takes you...'],
} as const;

const CREDITS = [
  'SALTWIND SAGA',
  'a ROSIE engine demo',
  '',
  'Virtual SNES: modes 1 and 7,',
  'HDMA, color math, mosaic.',
  '',
  'Thanks for playing!',
] as const;

export {
  MemberId,
  Stats,
  PARTY,
  PARTY_ORDER,
  MAX_LEVEL,
  expToNext,
  SkillId,
  SkillTarget,
  Skill,
  SKILLS,
  SKILLS_OF,
  ItemId,
  ITEMS,
  ITEM_ORDER,
  EnemyKind,
  EnemyDef,
  ENEMIES,
  ENCOUNTERS,
  ENCOUNTER_STEPS,
  START,
  TEXT,
  CREDITS,
};
