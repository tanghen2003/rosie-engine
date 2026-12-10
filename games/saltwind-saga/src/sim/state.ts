// Game state: plain data only (numbers, strings, booleans, arrays, records), so it hashes,
// snapshots and restores. Rules live in the other sim modules.
import {
  EnemyKind,
  ItemId,
  MemberId,
  PARTY,
  PARTY_ORDER,
  START,
  SkillId,
  expToNext,
} from '../content/data.js';
import { MapId, START_POS } from '../content/maps.js';
import { SfxName, SongName } from '../content/sound.js';

type Scene = 'title' | 'field' | 'battle' | 'ending' | 'gameover';

// What happened during a step: sounds for `present`, and battle bounds for the host's
// replay tools.
type GameEvent = { type: 'sfx'; id: SfxName } | { type: 'battle'; begins: boolean };

type Member = {
  id: MemberId;
  level: number;
  exp: number;
  hp: number;
  mp: number;
  maxHp: number;
  maxMp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
};

type Player = {
  x: number; // tile
  y: number;
  facing: number; // 0 down, 1 up, 2 left, 3 right
  moving: boolean;
  moveT: number; // pixels moved toward the next tile (0..15)
  walk: number; // pixels walked, for the walk animation
};

type Wanderer = {
  x: number;
  y: number;
  facing: number;
  moveT: number;
  moving: boolean;
  wait: number;
};

type Choice = { id: 'inn'; options: string[]; cursor: number };
type Dialog = {
  pages: string[];
  page: number;
  chars: number; // characters of the page shown so far (typewriter)
  choice: Choice | null;
  // What happens when the last page closes.
  after: 'none' | 'boss' | 'endingNext' | 'gameOver' | 'introDone';
};

// Where a fade leads.
type Next =
  | { scene: 'field'; map: MapId; x: number; y: number; facing: number }
  | { scene: 'battle'; group: EnemyKind[]; boss: boolean }
  | { scene: 'title' }
  | { scene: 'ending' }
  | { scene: 'gameover' }
  | { scene: 'backToField' };
type Fade = { out: boolean; t: number; frames: number; mosaic: boolean; next: Next | null };

type Enemy = {
  kind: EnemyKind;
  hp: number;
  maxHp: number;
  gauge: number;
  hurt: number; // frames of the hit flash left
  dying: number; // frames of the death fade left (when hp is 0)
  turns: number;
};

type Side = 'party' | 'enemy';
type Action = {
  side: Side;
  actor: number;
  kind: 'fight' | 'skill' | 'item' | 'guard' | 'flee' | 'special';
  skill?: SkillId;
  item?: ItemId;
  targetSide: Side;
  target: number; // -1 = all of that side
};
type Hit = {
  side: Side;
  index: number;
  amount: number;
  heal: boolean;
  mp: boolean;
  miss: boolean;
  crit: boolean;
  revive: boolean;
};
type ActionAnim = { action: Action; t: number; hits: Hit[]; label: string };
type Popup = {
  side: Side;
  index: number;
  value: number;
  heal: boolean;
  mp: boolean;
  miss: boolean;
  t: number;
};

type BattleMenu = {
  member: number;
  level: 'command' | 'skill' | 'item' | 'target';
  cursor: number; // in the current list
  command: number; // chosen command (kept while choosing a target)
  pick: string; // chosen skill or item id
  targetSide: Side;
  targetAll: boolean;
};

type Battle = {
  boss: boolean;
  area: 'coast' | 'shrine';
  enemies: Enemy[];
  gauges: number[];
  guard: boolean[];
  ready: number[];
  menu: BattleMenu | null;
  queue: Action[];
  anim: ActionAnim | null;
  popups: Popup[];
  phase: 'intro' | 'run' | 'win' | 'lose' | 'fled';
  t: number;
  // Lines shown after the fight (victory spoils, level ups), one page at a time.
  report: string[];
  reportPage: number;
  exp: number;
  gold: number;
  // Short banner text (skill names, "Escaped!"), with frames left.
  banner: string;
  bannerT: number;
};

type State = {
  seed: number;
  rng: number;
  frame: number;
  scene: Scene;
  sceneT: number;
  music: SongName | null;
  fade: Fade | null;
  map: MapId;
  player: Player;
  wanderers: Wanderer[];
  party: Member[];
  gold: number;
  items: Record<ItemId, number>;
  chests: number; // bit i = chest id i opened
  flags: { metElder: boolean; bossBeaten: boolean; introShown: boolean };
  steps: number; // steps until the next random encounter
  dialog: Dialog | null;
  menu: { open: boolean; t: number };
  battle: Battle | null;
  // Credits scroll position on the ending screen.
  credits: number;
};

function statsAt(id: MemberId, level: number) {
  const { base, growth } = PARTY[id];
  const k = level - 1;
  return {
    maxHp: base.hp + growth.hp * k,
    maxMp: base.mp + growth.mp * k,
    atk: base.atk + growth.atk * k,
    def: base.def + growth.def * k,
    mag: base.mag + growth.mag * k,
    spd: base.spd + growth.spd * k,
  };
}

function newMember(id: MemberId, level = 1): Member {
  const st = statsAt(id, level);
  return { id, level, exp: 0, hp: st.maxHp, mp: st.maxMp, ...st };
}

function newPlayer(): Player {
  return {
    x: START_POS.x,
    y: START_POS.y,
    facing: START_POS.facing,
    moving: false,
    moveT: 0,
    walk: 0,
  };
}

// A fresh adventure (keeps seed, rng and frame).
function newGame(s: State) {
  s.map = START_POS.map;
  s.player = newPlayer();
  s.wanderers = [];
  s.party = PARTY_ORDER.map((id) => newMember(id));
  s.gold = START.gold;
  s.items = { ...START.items };
  s.chests = 0;
  s.flags = { metElder: false, bossBeaten: false, introShown: false };
  s.steps = 12;
  s.dialog = null;
  s.menu = { open: false, t: 0 };
  s.battle = null;
  s.credits = 0;
}

function createState(seed: number): State {
  const s = {
    seed: seed >>> 0,
    rng: seed >>> 0 || 0x9e3779b9,
    frame: 0,
    scene: 'title',
    sceneT: 0,
    music: 'title',
    fade: null,
  } as State;
  newGame(s);
  return s;
}

// State is plain JSON data, so a snapshot is a deep copy.
type Snapshot = State;
const snapshotState = (s: State): Snapshot => JSON.parse(JSON.stringify(s)) as Snapshot;
const restoreState = (d: Snapshot): State => JSON.parse(JSON.stringify(d)) as State;

export {
  Scene,
  GameEvent,
  Member,
  Player,
  Wanderer,
  Choice,
  Dialog,
  Next,
  Fade,
  Enemy,
  Side,
  Action,
  Hit,
  ActionAnim,
  Popup,
  BattleMenu,
  Battle,
  State,
  Snapshot,
  statsAt,
  newMember,
  newGame,
  createState,
  snapshotState,
  restoreState,
  expToNext,
};
