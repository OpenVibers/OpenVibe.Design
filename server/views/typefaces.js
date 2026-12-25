'use strict';
/**
 * The typefaces and vectors a person makes with the model (plan R1 item 8, Seven Domains §11).
 *
 * Two makers and two pages. Every page is server-rendered and shows its content: the form, the drawings,
 * the specimen and the downloads are all in the HTML, and nothing is behind a tab.
 *
 * The specimen shows the face in its own voice: the font is written into the page as a data URL, so the
 * letters on screen are the letters the person just made.
 */
const { layout, esc } = require('../render/layout');
const kit = require('openvibe-shared/kit');

/** The stylesheet both pages share. */
const STYLES = ['css/typefaces.css'];
const itemStyle = require('../vectors/item-style');
/** A drawing's words as a person reads them: an item's without its details line, with its rarity and type beside. */
const wordsOf = (v) => (v.kind === 'item' ? itemStyle.parseItem(v.prompt).text : String(v.prompt || ''));
const kindOf = (v) => {
    if (v.kind !== 'item') return String(v.kind || '');
    const it = itemStyle.parseItem(v.prompt);
    return (itemStyle.RARITIES[it.rarity] || {}).name + ' ' + String((itemStyle.TYPES[it.type] || {}).name || 'item').toLowerCase();
};

/** The font as a data URL the page can use: the specimen is drawn in the face it just made. */
function fontFace(woff2, weight = 400) {
    if (!woff2) return '';
    return '@font-face{font-family:"OpenVibe Made";src:url(data:font/woff2;base64,' + woff2.toString('base64') + ') format("woff2");font-weight:' + Number(weight) + ';font-style:normal;font-display:swap}';
}

/**
 * The Bold (plan 289), when the maker draws one: the face in its Bold, whether it shares the Regular's heights, its
 * files, and the button that draws it (again). Empty when the Bold maker is off.
 */
function boldSection(face, bold) {
    if (!bold) return '';
    const has = Array.isArray(face.boldGlyphs) && face.boldGlyphs.length > 0;
    const files = has && bold.compiled && bold.compiled.ok;
    return '<section class="tf-redraw tf-bold" id="bold"><h2>Bold</h2>'
        + (has
            ? '<p class="tf-sample tf-words" style="font-family:\'OpenVibe Made\',sans-serif;font-weight:700">The quick brown fox jumps over the lazy dog.</p>'
              + '<p class="tf-check ' + (bold.check.ok ? 'is-ok' : 'is-off') + '"><b>' + (bold.check.ok ? 'Same heights as the Regular.' : 'Not the same heights yet.') + '</b> ' + esc(bold.check.words) + '</p>'
              + (files ? '<p><a href="/api/v1/typefaces/' + esc(face.id) + '/bold.woff2" download>Download the Bold WOFF2</a> · <a href="/api/v1/typefaces/' + esc(face.id) + '/bold.otf" download>Download the Bold OTF</a></p>' : '')
            : '<p>The model draws a Bold to go with this face: thicker strokes, the same baseline, cap height and x-height.</p>')
        + '<form method="post" action="/fonts/made/' + esc(face.id) + '/bold"><button type="submit">' + (has ? 'Draw the Bold again' : 'Draw the Bold') + '</button></form>'
        + '<p class="tf-lastnote">It takes about four model runs, from your own allowance.</p></section>';
}

/** "Aa" (or the first two letters it has) drawn from a typeface's own outlines, as one inline SVG. */
function sample(glyphs) {
    const list = Array.isArray(glyphs) ? glyphs.filter((g) => g && typeof g.d === 'string' && /^[MmLlHhVvCcSsQqTtZz0-9.,\s-]+$/.test(g.d)) : [];
    const by = new Map(list.map((g) => [g.char, g]));
    const picked = ['A', 'a'].every((c) => by.has(c)) ? [by.get('A'), by.get('a')] : list.slice(0, 2);
    if (!picked.length) return '<span class="tf-sample is-empty">Not drawn yet</span>';
    let x = 0;
    const paths = picked.map((g) => { const p = '<path transform="translate(' + x + ' 0)" d="' + esc(g.d) + '"/>'; x += Number(g.advance) || 600; return p; }).join('');
    return '<svg class="tf-sample" viewBox="0 -800 ' + x + ' 1000" aria-hidden="true"><g transform="scale(1 -1)" fill="currentColor">' + paths + '</g></svg>';
}

/** The maker: describe a face, start from an open one. */
function make({ bases = [], mine = [], signedIn = false, left = 0, perDay = 0 } = {}) {
    const options = bases.map((b) => '<option value="' + esc(b.id) + '">' + esc(b.family) + ' — ' + esc(b.category) + ' · ' + esc(b.license) + '</option>').join('');
    // Each typeface you made is shown in itself: "Aa" drawn from its own stored outlines (validated paths, font units,
    // baseline at 0), so the list reads as a shelf of faces, not a list of names (Opus's design pass, 11-08).
    const owned = mine.length
        ? '<section class="tf-owned"><h2>Your typefaces <span class="tf-n">' + mine.length + '</span></h2><ul class="tf-shelf">' + mine.map((f) => '<li><a href="/fonts/made/' + esc(f.id) + '">'
            + sample(f.glyphs) + '<b>' + esc(f.name) + '</b><span>' + esc(f.glyphs.length) + ' letters</span></a></li>').join('') + '</ul></section>'
        : '';
    const body = '<div class="tf"><header class="tf-hero"><p class="tf-eyebrow">AI typefaces</p><h1>Describe a typeface.</h1>'
        + '<p>The model draws the letters, one batch at a time. You get the outlines, the font files and the licence.</p></header>'
        + (signedIn
            ? '<form class="tf-form" method="post" action="/fonts/make"><label for="tf-prompt">What kind of typeface?</label>'
              + '<textarea id="tf-prompt" name="prompt" required maxlength="600" placeholder="rounded geometric sans for a kids\' app, high x-height, open apertures"></textarea>'
              + '<label for="tf-name">Name it <small>optional</small></label><input id="tf-name" name="name" maxlength="60" placeholder="Bubble Sans">'
              + '<label for="tf-base">Start from an open font <small>optional</small></label><select id="tf-base" name="base" data-ov-native><option value="">No base, just the description</option>' + options + '</select>'
              + '<p class="tf-cap">Your typeface keeps the base font\'s licence and needs a name of its own.</p>'
              + '<button type="submit">Draw the typeface</button>'
              + '<p class="tf-cap">' + esc(perDay) + ' model runs a day. You have ' + esc(left) + ' left today.</p></form>'
            : '<p class="tf-signin"><a href="/auth/login">Sign in</a> to draw a typeface. The runs are charged to your own allowance.</p>')
        + owned
        + '</div>';
    return layout({ title: 'AI Typeface Generator: Describe & Download', description: 'Describe a typeface and the model draws it: the outlines, a WOFF2 and an OTF, under the open licence of the font it starts from.',
        path: '/fonts/make', active: '/fonts', styles: STYLES, body });
}

/** The look-alike pairs at UI sizes (server/typefaces/small-sizes.js): the face set small, and what the pixels say. */
function smallSizes(result) {
    if (!result) return '';
    const sizes = Array.isArray(result.sizes) ? result.sizes : [];
    const words = result.ok ? 'Told apart' : (result.unknown ? 'Not known yet' : 'Some look the same');
    const lines = sizes.map((n) => '<p class="tf-ui"><small>' + esc(n) + ' px</small><span style="font-family:\'OpenVibe Made\',sans-serif;font-size:' + Number(n) + 'px">Il1 O0o rn m cl d vv w S5 Z2 B8 g9</span></p>').join('');
    return '<section class="tf-small"><h2>At ' + sizes.map(esc).join(' and ') + ' px</h2>' + lines
        + '<p class="tf-verdict ' + (result.ok ? 'is-ok' : 'is-no') + '"><b>' + esc(words) + '.</b> ' + esc(result.why) + '</p>'
        + '<p class="tf-note">A pixel check, not a reading test: each pair is drawn from the font file at these sizes, and the pixels that differ are counted.</p></section>';
}

/** The specimen: the face in its own voice, the download, and the redraw. */
/** Is it ready: each check as a line, passed or to fix, so a download is not mistaken for a finished face. */
function readyPanel(ready) {
    if (!ready || !Array.isArray(ready.checks)) return '';
    // A check that could not be made (unknown) blocks like a failure, and shows as a question rather than a cross.
    const items = ready.checks.map((c) => '<li class="tf-check ' + (c.ok ? 'is-ok' : c.blocking ? 'is-fix' : 'is-note') + '">'
        + kit.icon(c.ok ? 'check' : c.blocking && !c.unknown ? 'close' : 'info')
        + '<span><b>' + esc(c.title) + '</b> ' + esc(c.words) + '</span></li>').join('');
    return '<section class="tf-ready" aria-labelledby="tf-ready-h"><h2 id="tf-ready-h">Is it ready?</h2>'
        + '<p class="tf-verdict' + (ready.ready ? ' is-ok' : '') + '">' + esc(ready.label) + '</p><ul>' + items + '</ul></section>';
}

function specimen({ face, compiled, chars = '', ready = null, small = null, bold = null } = {}) {
    const glyphs = Array.isArray(face.glyphs) ? face.glyphs : [];
    const css = (compiled && compiled.ok ? fontFace(compiled.woff2) : '') + (bold && bold.compiled && bold.compiled.ok ? fontFace(bold.compiled.woff2, 700) : '');
    const sample = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const rows = chars.split('').map((c) => {
        const g = glyphs.find((x) => x.char === c);
        return '<option value="' + esc(c) + '"' + (g ? '' : ' disabled') + '>' + esc(c) + '</option>';
    }).join('');
    const letters = sample.split('').map((c) => {
        const g = glyphs.find((x) => x.char === c);
        return '<span class="tf-letter' + (g ? '' : ' tf-missing') + '">' + esc(c) + '</span>';
    }).join('');
    const body = '<div class="tf tf-specimen"><a class="tf-back" href="/fonts/make">' + kit.icon('back') + ' Make another</a>'
        + '<header class="tf-hero"><p class="tf-eyebrow">' + esc(face.license) + (face.model ? ' · drawn by ' + esc(face.model) : '') + '</p>'
        + '<h1 class="tf-name" style="font-family:\'OpenVibe Made\',sans-serif">' + esc(face.name) + '</h1>'
        + '<p>' + esc(face.prompt) + '</p></header>'
        + '<p class="tf-sample" style="font-family:\'OpenVibe Made\',sans-serif">' + esc(sample) + '</p>'
        + '<p class="tf-sample tf-words" style="font-family:\'OpenVibe Made\',sans-serif">The quick brown fox jumps over the lazy dog.</p>'
        + '<div class="tf-letters">' + letters + '</div>'
        + readyPanel(ready)
        + smallSizes(small)
        + '<section class="tf-download"><h2>Take it with you</h2><p>'
        + (compiled && compiled.ok
            ? '<a href="/api/v1/typefaces/' + esc(face.id) + '/font.woff2" download>Download the WOFF2</a> · <a href="/api/v1/typefaces/' + esc(face.id) + '/font.otf" download>Download the OTF</a>'
            : 'The font files are being compiled. Try again in a moment.')
        + '</p><p class="tf-note">The font is yours, offered under the ' + esc(face.license) + '. The name table says which model drew it.</p></section>'
        + boldSection(face, bold)
        + '<section class="tf-redraw"><h2>Redraw one letter</h2><p>Say what to change and the model draws that letter again, in the same style.</p>'
        + '<form method="post" action="/fonts/made/' + esc(face.id) + '/glyph"><label for="tf-char">Letter</label>'
        + '<select id="tf-char" name="char" data-ov-native>' + rows + '</select>'
        + '<label for="tf-note">What to change</label><input id="tf-note" name="note" required maxlength="400" placeholder="make the tail longer and curl it up">'
        + '<button type="submit">Redraw the letter</button></form>'
        + (face.note ? '<p class="tf-lastnote">Last note: ' + esc(face.note) + '</p>' : '')
        + '</section></div>';
    return layout({ title: face.name + ' — a typeface you made', description: 'A typeface you described, drawn by the model, with the outlines and the font files.',
        path: '/fonts/made/' + face.id, active: '/fonts', styles: STYLES, robots: 'noindex, nofollow',
        inlineStyles: css ? [css] : [], body });
}

/** The vector maker: one drawing from a prompt. */
function vectorMake({ mine = [], signedIn = false, left = 0, perDay = 0, kind = 'icon', models = [], rarities = {}, types = {} } = {}) {
    const opt = (value, label, on) => '<option value="' + esc(value) + '"' + (on ? ' selected' : '') + '>' + esc(label) + '</option>';
    // An item icon (2026-11-16): the house item style, in its rarity's colours, showing what its type shows. The
    // fields appear when Item icon is chosen (CSS :has, no script), and ride on the drawing's prompt.
    const itemFields = '<fieldset class="tv-item"><legend>The item</legend>'
        + '<label for="tv-rarity">Rarity</label><select id="tv-rarity" name="rarity" data-ov-native>'
        + Object.entries(rarities).map(([k, r]) => opt(k, r.name, k === 'common')).join('') + '</select>'
        + '<label for="tv-type">What it is</label><select id="tv-type" name="type" data-ov-native>'
        + Object.entries(types).map(([k, t]) => opt(k, t.name, k === 'item')).join('') + '</select>'
        + '<label for="tv-hint">A clue <small>optional: an emoji or a word that says who or what it is</small></label>'
        + '<input id="tv-hint" name="hint" maxlength="12" autocomplete="off" placeholder="🧙"></fieldset>';
    const modelField = '<label for="tv-model">Model <small>any model AI offers; your own keys and machines are on your AI settings</small></label>'
        + '<select id="tv-model" name="model" data-ov-native>' + opt('', 'Best available', true)
        + models.map((m) => opt((m.provider ? m.provider + '::' : '') + m.model, m.model + (m.provider ? ' · ' + m.provider : ''), false)).join('') + '</select>';
    // Your drawings as drawings: each one's own SVG as a picture (an <img> runs nothing), with what it was asked to be.
    const owned = mine.length
        ? '<section class="tf-owned"><h2>Your drawings <span class="tf-n">' + mine.length + '</span></h2><ul class="tf-gallery">' + mine.map((v) => '<li><a href="/vectors/made/' + esc(v.id) + '">'
            + '<img src="/vectors/made/' + esc(v.id) + '.svg" alt="" loading="lazy" width="160" height="160"><span>' + esc(wordsOf(v).slice(0, 80)) + '</span><small>' + esc(kindOf(v)) + '</small></a></li>').join('') + '</ul></section>'
        : '';
    const body = '<div class="tf"><header class="tf-hero"><p class="tf-eyebrow">AI vectors</p><h1>Describe a drawing.</h1>'
        + '<p>One clean SVG: an icon, an illustration, a pattern or an item icon in the house style. You can draw it again, change it with a note, and take it away.</p></header>'
        + (signedIn
            ? '<form class="tf-form" method="post" action="/vectors/make"><label for="tv-prompt">What should it be?</label>'
              + '<textarea id="tv-prompt" name="prompt" required maxlength="600" placeholder="a paper plane folded from a single sheet, mid-flight, flat two-colour"></textarea>'
              + '<label for="tv-kind">What kind</label><select id="tv-kind" name="kind" data-ov-native>' + opt('icon', 'Icon', kind === 'icon') + opt('illustration', 'Illustration', kind === 'illustration') + opt('pattern', 'Pattern', kind === 'pattern') + opt('item', 'Item icon', kind === 'item') + '</select>'
              + itemFields + modelField
              + '<button type="submit">Draw it</button>'
              + '<p class="tf-cap">' + esc(perDay) + ' model runs a day. You have ' + esc(left) + ' left today.</p></form>'
            : '<p class="tf-signin"><a href="/auth/login">Sign in</a> to draw a vector. The runs are charged to your own allowance.</p>')
        + owned + '</div>';
    return layout({ title: 'AI Vector Generator for SVG Icons', description: 'Describe an icon, an illustration or a pattern and the model draws it as one clean SVG you can download.',
        path: '/vectors/make', active: '/fonts', styles: STYLES, body });
}

/** The drawing: the SVG, the downloads and the notes. */
function vector({ vector: v } = {}) {
    const body = '<div class="tf tf-vector"><a class="tf-back" href="/vectors/make">' + kit.icon('back') + ' Make another</a>'
        + '<header class="tf-hero"><p class="tf-eyebrow">' + esc(kindOf(v)) + (v.model ? ' · drawn by ' + esc(v.model) : '') + '</p>'
        + '<h1>' + esc(wordsOf(v)) + '</h1></header>'
        + '<figure class="tf-figure">' + v.svg + '</figure>'
        + '<section class="tf-download"><h2>Take it with you</h2><p>'
        + '<a href="/vectors/made/' + esc(v.id) + '.svg" download>Download the SVG</a> · <a href="/vectors/made/' + esc(v.id) + '.png" download>Download the PNG</a>'
        + '</p><p class="tf-note">The drawing is yours, offered under the ' + esc(v.license) + '.</p></section>'
        + '<section class="tf-redraw"><h2>Change it</h2><p>Say what to change, or leave the note empty to draw it again.</p>'
        + '<form method="post" action="/vectors/made/' + esc(v.id) + '/edit"><label for="tv-note">What to change</label>'
        + '<input id="tv-note" name="note" maxlength="400" placeholder="make the wings longer and add a shadow">'
        + '<button type="submit" name="regenerate" value="1">Draw it again</button></form>'
        + (v.note ? '<p class="tf-lastnote">Last note: ' + esc(v.note) + '</p>' : '')
        + '</section></div>';
    return layout({ title: 'A drawing you made', description: 'An SVG the model drew for you, clean and ready to use.',
        path: '/vectors/made/' + v.id, active: '/fonts', styles: STYLES, robots: 'noindex, nofollow', body });
}

module.exports = { make, specimen, vectorMake, vector };
