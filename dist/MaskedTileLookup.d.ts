type MaskedTileEntry<V> = {
    screen: number;
    maskX: number;
    maskY: number;
    matchX: number;
    matchY: number;
    value: V;
};
type MaskedLookupOptions = {
    screenSize: number;
    height: number;
};
declare function lookupMaskedTile<V, E extends MaskedTileEntry<V>>(entries: Iterable<E>, x: number, y: number, options: MaskedLookupOptions, isActive?: (entry: E) => boolean): V | null;
type VisibleWindowOptions = {
    screenSize: number;
    viewWidth: number;
    width: number;
};
declare function entriesInWindow<E extends Pick<MaskedTileEntry<unknown>, 'screen' | 'matchX'>>(entries: readonly E[], cam: number, firstScreen: number, lastScreen: number, options: VisibleWindowOptions): E[];
export { MaskedTileEntry, MaskedLookupOptions, VisibleWindowOptions, lookupMaskedTile, entriesInWindow, };
