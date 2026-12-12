const STYLE_DRAWS = ['tilemap', 'sprite', 'image', 'text', 'rect', 'line'];
const STYLE_EFFECTS = [
    'lineScroll',
    'paletteLines',
    'lineBackground',
    'affine',
    'colorMath',
    'brightness',
    'mosaic',
    'window',
    'frontLayer',
    'tileFlip',
];
const STYLE_FREE = {};
// The same rules, reporting instead of applying: to see what a style would change.
function checkOnly(style) {
    const out = {};
    for (const [k, v] of Object.entries(style)) {
        if (v === undefined)
            continue;
        out[k] = typeof v === 'string' ? 'check' : { ...v, mode: 'check' };
    }
    return out;
}
// Lines for a debug overlay (DebugOverlay's `extra`): one per broken rule.
function styleReport(violations) {
    return violations.map((v) => `style ${v.rule} ×${v.count}: ${v.message}`);
}
const hex = (c) => '#' +
    [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('');
function to555(v) {
    const q = ((v * 31 + 127) / 255) | 0;
    return (q << 3) | (q >> 2);
}
// Colour mapping for the palette rule, cached per colour (the cache is dropped when it
// grows past 65536 entries).
class PaletteMap {
    constructor(colors) {
        this.cache = new Map();
        if (colors === 'bgr555')
            this.colors = null;
        else {
            if (colors.length === 0)
                throw new RangeError('style palette needs at least one colour');
            this.colors = colors.map((c, i) => {
                if (!Number.isInteger(c) || c < 0 || c > 0xffffffff)
                    throw new RangeError(`style palette colour ${i} is not an RGBA integer`);
                return (c | 0xff000000) >>> 0;
            });
        }
    }
    // The allowed colour nearest to c (opaque).
    map(c) {
        const hit = this.cache.get(c);
        if (hit !== undefined)
            return hit;
        const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
        let best;
        if (this.colors === null)
            best = (to555(r) | (to555(g) << 8) | (to555(b) << 16) | 0xff000000) >>> 0;
        else {
            best = this.colors[0];
            let bd = Infinity;
            for (const p of this.colors) {
                const dr = (p & 255) - r, dg = ((p >>> 8) & 255) - g, db = ((p >>> 16) & 255) - b, d = dr * dr + dg * dg + db * db;
                if (d < bd) {
                    bd = d;
                    best = p;
                }
            }
        }
        if (this.cache.size >= 65536)
            this.cache.clear();
        this.cache.set(c, best);
        return best;
    }
}
// The rule names a style may have.
const STYLE_RULE_NAMES = [
    'resolution',
    'palette',
    'rotation',
    'scale',
    'alpha',
    'spritesPerLine',
    'tileSize',
    'colorsPerTile',
    'subPalettes',
    'spritesPerFrame',
    'spriteSizes',
    'tileCount',
    'paletteBlock',
    'backgroundLayers',
    'effects',
    'draws',
    'indexedArt',
    'tint',
    'spriteArea',
    'onePalette',
    'paletteRanges',
    'scrollPlane',
    'clip',
];
// Throws unless a rule's mode is 'check' or 'enforce'.
function checkMode(m, name) {
    if (m !== 'check' && m !== 'enforce')
        throw new RangeError(`style ${name} must be 'check' or 'enforce', not ${String(m)}`);
}
// Throws unless a check-only rule's mode is 'check'.
function checkOnlyMode(m, name) {
    if (m !== 'check')
        throw new RangeError(`style ${name} can only be 'check', not ${String(m)}`);
}
// Throws unless a is a non-empty list of integers from lo to hi.
function checkInts(a, name, lo, hi) {
    if (!Array.isArray(a) || a.length === 0)
        throw new RangeError(`style ${name} needs a list`);
    for (const v of a)
        if (!Number.isInteger(v) || v < lo || v > hi)
            throw new RangeError(`style ${name} values must be integers ${lo}..${hi}, not ${v}`);
}
// Throws unless sizes is a non-empty list of [width, height] pairs, each 1..4096.
function checkSizePairs(sizes, name, intsName) {
    if (!Array.isArray(sizes) || sizes.length === 0)
        throw new RangeError(`style ${name} needs a list`);
    for (const sz of sizes) {
        if (!Array.isArray(sz) || sz.length !== 2)
            throw new RangeError(`style ${name} entries are [width, height]`);
        checkInts(sz, intsName, 1, 4096);
    }
}
// Throws on a rule name the style does not know.
function checkRuleNames(style) {
    for (const k of Object.keys(style))
        if (!STYLE_RULE_NAMES.includes(k))
            throw new RangeError(`unknown style rule "${k}"`);
}
// Validates the picture rules: resolution, palette, rotation, scale and alpha.
function checkPictureRules(style) {
    if (style.resolution) {
        const r = style.resolution;
        checkMode(r.mode, 'resolution');
        if (r.width === undefined && r.height === undefined && r.sizes === undefined)
            throw new RangeError('style resolution needs a width, a height or sizes');
        if (r.width !== undefined)
            checkInts([r.width], 'resolution width', 1, 4096);
        if (r.height !== undefined)
            checkInts([r.height], 'resolution height', 1, 4096);
        if (r.sizes !== undefined)
            checkSizePairs(r.sizes, 'resolution sizes', 'resolution sizes');
    }
    if (style.palette)
        checkMode(style.palette.mode, 'palette');
    if (style.rotation)
        checkMode(style.rotation, 'rotation');
    if (style.scale)
        checkMode(style.scale, 'scale');
    if (style.alpha) {
        checkMode(style.alpha.mode, 'alpha');
        checkInts(style.alpha.levels, 'alpha levels', 0, 16);
    }
}
// Validates the sprite and tile limits, from spritesPerLine to backgroundLayers.
function checkLimitRules(style) {
    if (style.spritesPerLine) {
        checkMode(style.spritesPerLine.mode, 'spritesPerLine');
        checkInts([style.spritesPerLine.limit], 'spritesPerLine limit', 1, 4096);
    }
    if (style.tileSize) {
        checkMode(style.tileSize.mode, 'tileSize');
        checkInts(style.tileSize.sizes, 'tileSize sizes', 1, 4096);
    }
    if (style.colorsPerTile) {
        checkMode(style.colorsPerTile.mode, 'colorsPerTile');
        checkInts([style.colorsPerTile.limit], 'colorsPerTile limit', 1, 256);
    }
    if (style.subPalettes) {
        checkMode(style.subPalettes.mode, 'subPalettes');
        checkInts([style.subPalettes.size], 'subPalettes size', 1, 256);
        checkInts([style.subPalettes.count], 'subPalettes count', 1, 256);
        if (style.subPalettes.size * style.subPalettes.count > 256)
            throw new RangeError('style subPalettes: count x size is more than 256 colours');
    }
    if (style.spritesPerFrame) {
        checkMode(style.spritesPerFrame.mode, 'spritesPerFrame');
        checkInts([style.spritesPerFrame.limit], 'spritesPerFrame limit', 1, 65536);
    }
    if (style.spriteSizes) {
        checkMode(style.spriteSizes.mode, 'spriteSizes');
        checkSizePairs(style.spriteSizes.sizes, 'spriteSizes', 'spriteSizes sizes');
    }
    if (style.tileCount) {
        checkOnlyMode(style.tileCount.mode, 'tileCount');
        checkInts([style.tileCount.limit], 'tileCount limit', 1, 65536);
    }
    if (style.paletteBlock) {
        checkMode(style.paletteBlock.mode, 'paletteBlock');
        checkInts([style.paletteBlock.size], 'paletteBlock size', 1, 4096);
    }
    if (style.backgroundLayers) {
        checkMode(style.backgroundLayers.mode, 'backgroundLayers');
        checkInts([style.backgroundLayers.limit], 'backgroundLayers limit', 1, 4096);
    }
}
// Validates the drawing rules: effects, draws, indexedArt, tint and spriteArea.
function checkDrawingRules(style) {
    if (style.effects) {
        checkMode(style.effects.mode, 'effects');
        if (!Array.isArray(style.effects.allowed))
            throw new RangeError('style effects needs a list (it may be empty)');
        for (const e of style.effects.allowed)
            if (!STYLE_EFFECTS.includes(e))
                throw new RangeError(`unknown style effect "${String(e)}" (${STYLE_EFFECTS.join(', ')})`);
    }
    if (style.draws) {
        checkMode(style.draws.mode, 'draws');
        if (!Array.isArray(style.draws.allowed))
            throw new RangeError('style draws needs a list (it may be empty)');
        for (const d of style.draws.allowed)
            if (!STYLE_DRAWS.includes(d))
                throw new RangeError(`unknown style draw "${String(d)}" (${STYLE_DRAWS.join(', ')})`);
    }
    if (style.indexedArt)
        checkMode(style.indexedArt, 'indexedArt');
    if (style.tint)
        checkMode(style.tint, 'tint');
    if (style.spriteArea) {
        const a = style.spriteArea;
        checkMode(a.mode, 'spriteArea');
        checkInts([a.left, a.top], 'spriteArea left and top', -4096, 4096);
    }
}
// Validates the check-only console rules: onePalette, paletteRanges, scrollPlane and clip.
function checkConsoleRules(style) {
    if (style.onePalette)
        checkOnlyMode(style.onePalette, 'onePalette');
    if (style.paletteRanges) {
        const r = style.paletteRanges;
        checkOnlyMode(r.mode, 'paletteRanges');
        for (const k of ['tilemap', 'sprite']) {
            const v = r[k];
            if (v === undefined)
                continue;
            if (!Array.isArray(v) || v.length !== 2)
                throw new RangeError(`style paletteRanges ${k} is [first, last]`);
            checkInts(v, `paletteRanges ${k}`, 0, 255);
            if (v[0] > v[1])
                throw new RangeError(`style paletteRanges ${k}: first is past last`);
        }
    }
    if (style.scrollPlane) {
        const r = style.scrollPlane;
        checkOnlyMode(r.mode, 'scrollPlane');
        checkInts([r.width, r.height], 'scrollPlane size', 1, 65536);
        if (r.block !== undefined)
            checkInts([r.block], 'scrollPlane block', 1, 4096);
    }
    if (style.clip) {
        checkOnlyMode(style.clip.mode, 'clip');
        checkInts(style.clip.lefts, 'clip lefts', 0, 4096);
    }
}
// Validates a style and returns it, so bad rules fail when the Stage is made.
// Each group throws on its first bad rule, in the order the rules are listed.
function checkStyleRules(style) {
    checkRuleNames(style);
    checkPictureRules(style);
    checkLimitRules(style);
    checkDrawingRules(style);
    checkConsoleRules(style);
    return style;
}
// Whether a picture size keeps to a resolution rule, and the sizes it allows, in words.
function resolutionAllows(r, w, h) {
    if (r.sizes?.some(([sw, sh]) => sw === w && sh === h))
        return true;
    if (r.width === undefined && r.height === undefined)
        return false;
    return (r.width === undefined || r.width === w) && (r.height === undefined || r.height === h);
}
function resolutionText(r) {
    const out = (r.sizes ?? []).map(([w, h]) => `${w}x${h}`);
    if (r.width !== undefined && r.height !== undefined)
        out.push(`${r.width}x${r.height}`);
    else if (r.width !== undefined)
        out.push(`width ${r.width}`);
    else if (r.height !== undefined)
        out.push(`height ${r.height}`);
    return out.join(' or ');
}
// The allowed level nearest to a (ties go to the larger).
function nearestLevel(levels, a) {
    let best = levels[0];
    for (const l of levels) {
        const d = Math.abs(l - a), bd = Math.abs(best - a);
        if (d < bd || (d === bd && l > best))
            best = l;
    }
    return best;
}
export { STYLE_FREE, STYLE_EFFECTS, STYLE_DRAWS, checkOnly, styleReport, PaletteMap, checkStyleRules, resolutionAllows, resolutionText, nearestLevel, hex, };
