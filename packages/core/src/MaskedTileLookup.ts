// Masked per-screen terrain overrides.
//
// An entry matches a world point when the point lies on the entry's screen and
// (localX & maskX) === matchX and (y & maskY) === matchY. Entries are checked in
// the order given; the first active match wins.
type MaskedTileEntry<V> = {
  screen: number;
  maskX: number;
  maskY: number;
  matchX: number;
  matchY: number;
  value: V;
};

type MaskedLookupOptions = { screenSize: number; height: number };

function lookupMaskedTile<V, E extends MaskedTileEntry<V>>(
  entries: Iterable<E>,
  x: number,
  y: number,
  options: MaskedLookupOptions,
  isActive: (entry: E) => boolean = () => true,
): V | null {
  if (y < 0 || y >= options.height) return null;
  const screen = Math.floor(x / options.screenSize),
    localX = x - screen * options.screenSize;
  for (const entry of entries) {
    if (
      isActive(entry) &&
      entry.screen === screen &&
      (localX & entry.maskX) === entry.matchX &&
      (y & entry.maskY) === entry.matchY
    )
      return entry.value;
  }
  return null;
}

// Entries whose screen lies in [firstScreen, lastScreen] and whose anchor
// (screen origin + matchX, widened by `width`) overlaps the camera window.
type VisibleWindowOptions = { screenSize: number; viewWidth: number; width: number };

function entriesInWindow<E extends Pick<MaskedTileEntry<unknown>, 'screen' | 'matchX'>>(
  entries: readonly E[],
  cam: number,
  firstScreen: number,
  lastScreen: number,
  options: VisibleWindowOptions,
): E[] {
  return entries.filter((e) => {
    const left = e.screen * options.screenSize + e.matchX;
    return (
      e.screen >= firstScreen &&
      e.screen <= lastScreen &&
      left + options.width >= cam &&
      left < cam + options.viewWidth
    );
  });
}

export {
  MaskedTileEntry,
  MaskedLookupOptions,
  VisibleWindowOptions,
  lookupMaskedTile,
  entriesInWindow,
};
