function lookupMaskedTile(entries, x, y, options, isActive = () => true) {
    if (y < 0 || y >= options.height)
        return null;
    const screen = Math.floor(x / options.screenSize), localX = x - screen * options.screenSize;
    for (const entry of entries) {
        if (isActive(entry) &&
            entry.screen === screen &&
            (localX & entry.maskX) === entry.matchX &&
            (y & entry.maskY) === entry.matchY)
            return entry.value;
    }
    return null;
}
function entriesInWindow(entries, cam, firstScreen, lastScreen, options) {
    return entries.filter((e) => {
        const left = e.screen * options.screenSize + e.matchX;
        return (e.screen >= firstScreen &&
            e.screen <= lastScreen &&
            left + options.width >= cam &&
            left < cam + options.viewWidth);
    });
}
export { lookupMaskedTile, entriesInWindow, };
