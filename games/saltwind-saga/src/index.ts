// Public surface of the game, used by the host and the tests.
export { SaltwindSaga, SaltwindModule } from './game.js';
export { prepareConsole, MAX_WIDTH } from './present/console.js';
export { GameEvent, State, Member } from './sim/state.js';
