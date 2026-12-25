'use strict';
/**
 * Is a typeface the model drew ready for brand and UI text? (plan 289: evaluate font authoring)
 *
 * Making a font file is not the same as making a usable typeface. This reads one face and says, in plain
 * words, which of the five things it needs are true, so nobody calls it ready on the strength of a download:
 *
 *   coverage    every character the maker promises (CHARSET) has an outline
 *   readable    every letter and digit draws ink and no two are drawn the same, compared as the filled outlines the
 *               compiler places (moved, restarted or renumbered copies are the same letter). A heuristic, and it
 *               says so (`heuristic: true`): it tells a row of blocks from a face, not whether the face reads well
 *   consistent  capitals share one cap height and one baseline, small letters share one x-height
 *   licence     the open face it started from is the one recorded when it was drawn (family, licence, version),
 *               that licence allows the one it is offered under, and its name is not the base's, word for word
 *               (an OFL font's name may be a Reserved Font Name). A base the catalog does not know cannot pass; a
 *               catalog that cannot be read, a base that changed or left it, or a base never recorded is unknown
 *               (`unknown: true`), which blocks too
 *   export      the OTF (desktop, iOS, Android) and the WOFF2 (the web), each decoded, are this face (its family
 *               name), Regular, of this drawing (the revision in the version string), with every drawn character
 *               mapped to the outline drawn for it: a cut-short file or one built from an older drawing fails
 *
 * One more is reported but does not block: variants. A brand or UI family usually wants a bold too, and saying so
 * is part of being honest about "ready". With the Bold maker off (`bold` null) the face has one style; with it on,
 * `bold` is { drawn, check } (check: server/typefaces/bold.js's sharesHeights), and a Bold that shares the
 * Regular's heights makes it two.
 *
 *   await evaluate({ face, compiled, base, catalog, bold })
 *     -> { ready, label, checks: [{ id, ok, blocking, title, words, unknown?, heuristic? }] }
 *
 * `face.baseSource` is the catalog entry recorded when it was drawn ({ id, family, license, version }); `base` is the
 * catalog's entry now, or null; `catalog` is 'read', or 'unavailable' when the catalog could not be read. No I/O
 * beyond decoding the files it is given.
 */
const opentype = require('opentype.js');
const wawoff2 = require('wawoff2');
const glyph = require('./glyph');
const path = require('./path');
const shape = require('./shape');
const { CHARSET, checkedGlyphs, metrics, revisionOf } = require('./compile');

/** How far a capital's top, bottom or a small letter's top may stray from the face's own, as a share of the em. */
const DRIFT = 0.06;
/** Capitals with a flat top and a flat foot: the letters a cap height and a baseline are read from. */
const FLAT_CAPS = 'EFHIKLMNTXZ';
/** Small letters with a flat top at the x-height. */
const FLAT_SMALL = 'mnrvwxz';
/** The letters and digits a reader tells apart. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Characters that may share one outline: they look alike in many good faces. */
const ALIKE = [new Set(['l', 'I', '1']), new Set(['0', 'O', 'o'])];
/** Two letters are drawn the same when no more than this share of their joint ink is one letter's alone. */
const SAME = 0.01;
/** An outline draws no ink when it fills less than this share of its own box (or under MIN_INK square units). */
const INK_SHARE = 0.02;
const MIN_INK = 200;
/** Which licence a face drawn from a base may be offered under: OFL stays OFL, UFL stays UFL; Apache allows either. */
const OUTPUT_LICENCES = { 'OFL-1.1': ['OFL-1.1'], 'UFL-1.0': ['UFL-1.0'], 'Apache-2.0': ['Apache-2.0', 'OFL-1.1'] };
/** Words in a family name that are not its name: a face may say it is a sans or rounded without reusing anything. */
const GENERIC = new Set(['sans', 'serif', 'mono', 'display', 'one', 'text', 'pro', 'slab', 'condensed', 'round', 'rounded',
    'code', 'book', 'new', 'std', 'flex', 'variable', 'grotesk', 'hand', 'script', 'italic', 'narrow', 'sc']);

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const list = (chars, max = 12) => chars.slice(0, max).join(' ') + (chars.length > max ? ' and ' + (chars.length - max) + ' more' : '');

/** The face's glyphs, read the way the compiler reads them, with their bounds. */
function readGlyphs(face) {
    const out = new Map();
    for (const g of checkedGlyphs(face && face.glyphs)) out.set(g.char, g);
    return out;
}

/** An outline's commands, as opentype.js writes them. */
const commandsOf = (d) => { const p = path.parse(d); return p.ok ? path.pathOf(p.segments).commands : []; };

function coverage(glyphs) {
    const missing = [...CHARSET].filter((c) => !glyphs.has(c));
    return missing.length
        ? { ok: false, words: 'Not drawn yet: ' + list(missing) + '.' }
        : { ok: true, words: 'All ' + CHARSET.length + ' letters, digits and marks are drawn.' };
}

function readable(glyphs) {
    const note = ' (Compared as filled outlines: a shape check, not a reading test.)';
    const inks = new Map();
    for (const [c, g] of glyphs) inks.set(c, shape.ink(commandsOf(g.d), { align: true }));
    const blank = [...inks].filter(([, k]) => !k.box || k.area < Math.max(MIN_INK, INK_SHARE * (k.box.x2 - k.box.x1) * (k.box.y2 - k.box.y1)))
        .map(([c]) => c);
    // Letters and digits that fill the same ink, wherever in its advance each one sits.
    const chars = [...LETTERS].filter((c) => inks.has(c) && !blank.includes(c));
    const group = new Map(chars.map((c) => [c, c]));
    const root = (c) => { while (group.get(c) !== c) c = group.get(c); return c; };
    for (let i = 0; i < chars.length; i++) {
        for (let j = i + 1; j < chars.length; j++) {
            const o = shape.overlap(inks.get(chars[i]), inks.get(chars[j]));
            if (o.xor <= SAME * o.union) group.set(root(chars[j]), root(chars[i]));
        }
    }
    const groups = new Map();
    for (const c of chars) groups.set(root(c), (groups.get(root(c)) || []).concat(c));
    const same = [];
    for (const members of groups.values()) {
        if (members.length < 2 || ALIKE.some((set) => members.every((c) => set.has(c)))) continue;
        same.push(...members);
    }
    const words = [];
    if (blank.length) words.push('These draw no ink a reader could see (the outline folds back on itself): ' + list(blank) + '.');
    if (same.length) words.push('These are drawn the same, so a reader cannot tell them apart: ' + list(same) + '.');
    return words.length
        ? { ok: false, heuristic: true, words: words.join(' ') + note }
        : { ok: true, heuristic: true, words: 'Every letter and digit draws its own shape.' + note };
}

function consistent(glyphs) {
    const limit = glyph.UPEM * DRIFT;
    const off = [];
    const caps = [...FLAT_CAPS].filter((c) => glyphs.has(c));
    const capTop = median(caps.map((c) => glyphs.get(c).bounds.y2));
    for (const c of caps) {
        const b = glyphs.get(c).bounds;
        if (Math.abs(b.y2 - capTop) > limit || Math.abs(b.y1) > limit) off.push(c);
    }
    const small = [...FLAT_SMALL].filter((c) => glyphs.has(c));
    const xTop = median(small.map((c) => glyphs.get(c).bounds.y2));
    for (const c of small) {
        const b = glyphs.get(c).bounds;
        if (Math.abs(b.y2 - xTop) > limit || Math.abs(b.y1) > limit) off.push(c);
    }
    if (caps.length < 3 || small.length < 3) return { ok: false, words: 'Too few letters are drawn to measure the cap height and the x-height.' };
    if (small.length && xTop >= capTop - limit) return { ok: false, words: 'The small letters are as tall as the capitals, so words read as all capitals.' };
    return off.length
        ? { ok: false, words: 'Off the shared height or the baseline: ' + list(off) + '. Redraw them to match.' }
        : { ok: true, words: 'Capitals share one height and baseline; small letters share one x-height.' };
}

/**
 * A name's words: split at spaces, marks, a small letter followed by a capital (FiraRound is Fira Round) and where
 * letters meet digits (Lato2 is Lato 2, Fira9 Sans is Fira 9 Sans).
 */
const nameWords = (s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])/g, ' ')
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Does a face's name carry its base's name: one of the base's own words as a whole word, or the base's whole name
 * run together over whole words (Firasans Text). A word that only contains it (Safira, Interval) is its own name.
 */
function reusesName(name, family) {
    const mine = nameWords(name);
    const theirs = nameWords(family);
    const own = theirs.filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w));
    if (own.some((w) => mine.includes(w))) return true;
    const whole = theirs.join('');
    for (let i = 0; whole && i < mine.length; i++) {
        let run = '';
        for (let j = i; j < mine.length && run.length < whole.length; j++) if ((run += mine[j]) === whole) return true;
    }
    return false;
}

/** The base recorded when the face was drawn, or null. */
function sourceOf(face) {
    const b = face && face.baseSource;
    if (!b || typeof b !== 'object' || !b.family || !b.license || !b.version) return null;
    return { id: b.id ? String(b.id) : null, family: String(b.family), license: String(b.license), version: String(b.version) };
}

const unknown = (words) => ({ ok: false, unknown: true, words });

function licence(face, base, catalog) {
    const offered = String(face.license || '');
    if (!face.baseFamily) return { ok: true, words: 'Drawn from a description, not from another font, and offered under the ' + offered + '.' };
    const source = sourceOf(face);
    if (catalog === 'unavailable') {
        return unknown('The open font library could not be read just now, so where ' + face.baseFamily + ' came from cannot be checked. Open this again later.');
    }
    if (!base) {
        return source
            ? unknown(source.family + ' was in the open font library (version ' + source.version + ', ' + source.license + ') when this was drawn and is not now, so its licence cannot be checked again.')
            : { ok: false, words: 'It says it is based on ' + face.baseFamily + ', which is not in the open font library, so its licence cannot be checked.' };
    }
    if (!source) return unknown('It says it is based on ' + base.family + ', but which version of it was drawn from was not recorded, so its licence cannot be vouched for.');
    if (source.family !== base.family || source.license !== base.license || source.version !== base.version) {
        return unknown(source.family + ' has changed in the open font library since this was drawn (then version ' + source.version + ', ' + source.license
            + '; now ' + base.family + ' version ' + base.version + ', ' + base.license + '), so the licence it was drawn under cannot be confirmed.');
    }
    const allowed = OUTPUT_LICENCES[source.license] || [];
    if (!allowed.includes(offered)) return { ok: false, words: source.family + ' is under the ' + source.license + ', which does not allow offering a font drawn from it under the ' + offered + '.' };
    if (source.license === 'OFL-1.1' && reusesName(face.name, source.family)) {
        return { ok: false, words: 'The name repeats ' + source.family + '. A font drawn from an OFL font may not carry its reserved name; give it its own.' };
    }
    return { ok: true, words: 'Drawn from ' + source.family + ' version ' + source.version + ' (' + source.license + '), offered under the ' + offered + ', with its own name.' };
}

/** A name from a decoded font's name table, whichever platform carries it. */
function nameOf(font, key) {
    for (const platform of ['windows', 'macintosh', 'unicode']) {
        const t = font.names && font.names[platform] && font.names[platform][key];
        if (t && t.en != null) return String(t.en);
    }
    const t = font.names && font.names[key];
    return t && t.en != null ? String(t.en) : '';
}

/** Each drawn character's outline where the compiler puts it, in whole font units as a CFF font keeps it. */
function placed(checked) {
    const out = new Map();
    for (const g of metrics(checked).glyphs) {
        const commands = commandsOf(g.d).map((c) => {
            const m = { ...c };
            for (const k of ['x', 'x1', 'x2']) if (m[k] !== undefined) m[k] = Math.round(m[k] + g.left);
            for (const k of ['y', 'y1', 'y2']) if (m[k] !== undefined) m[k] = Math.round(m[k]);
            return m;
        });
        out.set(g.char, shape.ink(commands));
    }
    return out;
}

/** What is wrong with one decoded file, as plain sentences; empty when it is this face, this drawing. */
function fileProblems(label, buffer, want, expected) {
    let font;
    try {
        font = opentype.parse(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    } catch { return ['The ' + label + ' does not read back.']; }
    const problems = [];
    const family = nameOf(font, 'fontFamily');
    const style = nameOf(font, 'fontSubfamily');
    const rev = (/\brev ([0-9a-f]{12})\b/.exec(nameOf(font, 'version')) || [])[1] || null;
    if (family !== want.family) problems.push('The ' + label + ' is of another face (' + (family || 'no name') + '), not ' + want.family + '.');
    if (style !== 'Regular') problems.push('The ' + label + ' is ' + (style || 'no style') + ', not Regular.');
    if (rev !== want.revision) problems.push('The ' + label + ' was built from ' + (rev ? 'another drawing of this face' : 'a drawing it does not name') + ', not this one.');
    const lost = [];
    const differ = [];
    for (const [char, ink] of expected) {
        const index = font.charToGlyphIndex(char);
        if (!(index > 0)) { lost.push(char); continue; }
        const got = shape.ink(font.glyphs.get(index).path.commands);
        const o = shape.overlap(got, ink);
        // Rounding to whole units moves an edge by half a unit at most: one unit per row, and a hundredth of the ink.
        if (o.xor > 0.01 * o.union + shape.STEP * shape.rowsOf(got, ink)) differ.push(char);
    }
    if (lost.length) problems.push('Drawn but missing from the ' + label + ': ' + list(lost) + '.');
    if (differ.length) problems.push('The ' + label + ' has other outlines than the ones drawn for: ' + list(differ) + '.');
    return problems;
}

async function exported(face, checked, compiled) {
    if (!compiled || !compiled.ok || !Buffer.isBuffer(compiled.otf) || !Buffer.isBuffer(compiled.woff2)) return { ok: false, words: 'The font files could not be built.' };
    if (compiled.woff2.slice(0, 4).toString('latin1') !== 'wOF2') return { ok: false, words: 'The web file is not a WOFF2.' };
    let web;
    try { web = Buffer.from(await wawoff2.decompress(compiled.woff2)); } catch { return { ok: false, words: 'The WOFF2 does not decode: it is cut short or damaged.' }; }
    const want = { family: String(face.name || '').trim(), revision: revisionOf(checked) };
    const expected = placed(checked);
    const problems = fileProblems('OTF', compiled.otf, want, expected).concat(fileProblems('WOFF2', web, want, expected));
    return problems.length
        ? { ok: false, words: problems.join(' ') }
        : { ok: true, words: 'The OTF (desktop and phones) and the WOFF2 (the web) both decode as ' + want.family + ' Regular, this drawing (revision '
            + want.revision + '), with every drawn character in the outline drawn for it.' };
}

/** The styles: one (Regular) until a Bold that shares its heights is drawn. Reported, never blocking. */
function variants(bold) {
    if (!bold) return { ok: false, words: 'One style, Regular. A brand or UI family usually needs a bold too; the maker does not draw one yet.' };
    if (!bold.drawn) return { ok: false, words: 'One style, Regular. A brand or UI family usually needs a bold too: draw the Bold below.' };
    if (!bold.check || !bold.check.ok) {
        return { ok: false, words: 'Regular and a Bold, but the Bold does not share the Regular\'s heights yet.'
            + (bold.check && bold.check.words ? ' ' + String(bold.check.words) : '') };
    }
    return { ok: true, words: 'Two styles, Regular and Bold, on one baseline, cap height and x-height.' };
}

async function evaluate({ face = {}, compiled = null, base = null, catalog = 'read', bold = null } = {}) {
    const checked = checkedGlyphs(face && face.glyphs);
    const glyphs = readGlyphs(face);
    const checks = [
        { id: 'coverage', title: 'Every character', ...coverage(glyphs) },
        { id: 'readable', title: 'Readable', ...readable(glyphs) },
        { id: 'consistent', title: 'One rhythm', ...consistent(glyphs) },
        { id: 'licence', title: 'Licence', ...licence(face, base, catalog) },
        { id: 'export', title: 'Web and native files', ...(await exported(face, checked, compiled)) },
    ].map((c) => ({ ...c, blocking: true }));
    const styles = variants(bold);
    checks.push({ id: 'variants', title: 'Styles', blocking: false, ...styles });
    const failing = checks.filter((c) => c.blocking && !c.ok).length;
    const unsure = checks.some((c) => c.blocking && !c.ok && c.unknown);
    return {
        ready: failing === 0,
        label: failing === 0
            ? 'Ready for brand and UI text, in ' + (styles.ok ? 'two styles' : 'one style')
            : 'Not ready yet: ' + failing + (failing === 1 ? ' thing' : ' things') + (unsure ? ' to fix or check' : ' to fix'),
        checks,
    };
}

/** What to record about the open face a typeface is drawn from: the catalog entry as it is now. */
function baseSourceOf(entry) {
    if (!entry || !entry.family || !entry.license || !entry.version) return null;
    return { id: entry.id ? String(entry.id) : null, family: String(entry.family), license: String(entry.license), version: String(entry.version) };
}

module.exports = { evaluate, baseSourceOf, reusesName, OUTPUT_LICENCES, DRIFT, SAME };
