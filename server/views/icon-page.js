'use strict';
/**
 * One glyph's own page, /icons/<name> (plan L32 I5/I7), and /icons/font-awesome-alternative.
 *
 * A glyph page is what a search for "<name> icon" should land on: the glyph on its 24-unit grid, the Font Awesome names
 * it stands in for, every way to get it (SVG, PNG at any size and colour, the font, the sprite, the drop-in), and the
 * glyphs near it. The PNG maker is a plain GET form, so it works without JavaScript; icon.js previews as you change it.
 * ImageObject JSON-LD carries the licence (MIT) and where to get it, which is what earns an image the "Licensable" mark.
 *
 *   glyphPage({ base, name, opts })     faAlternativePage({ base })     related(name, n)
 */
const kit = require('openvibe-shared/kit');
const glyphs = require('openvibe-shared/glyphs');
const { layout, esc } = require('../render/layout');
const ex = require('../glyphs/export');
const formats = require('../glyphs/formats');
const motion = require('../glyphs/motion');
const usage = require('../glyphs/fa-usage.json');
const { usePanel } = require('./mark-use');
const { css: useCss } = require('../glyphs/use');
const FA_SOLID = 'fa-' + 'solid';   // written this way: the page keeps Font Awesome's words as text, never as markup.
const FA_LIGHT = 'fa-' + 'light';
const FA_BRANDS = 'fa-' + 'brands';

const title = (name) => name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' ');
const faOf = (name) => Object.entries(glyphs.FA).filter(([, g]) => g === name).map(([fa]) => fa).sort();
const drawn = (name) => (glyphs.META[name] && /Opus/.test(glyphs.META[name].by) ? 'Drawn for the set' : 'From the kit');
const glyph = (name, size = 24, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${glyphs.path(name)}</svg>`;
/** The glyph as the sites show it at that size (L50): its solid drawing at 18 px and under when it has one. */
const glyphAt = (name, size) => (glyphs.solid(name) && size <= ex.SOLID_BELOW
    ? `<svg class="is-solid" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${glyphs.solid(name)}</svg>`
    : glyph(name, size, size <= ex.SOLID_BELOW ? 'is-small' : ''));
const LADDER = [12, 16, 20, 24, 32, 48];

/** The glyphs that share a word with this one (its name or its Font Awesome names), then its neighbours. */
function related(name, n = 12) {
    const words = (g) => new Set([g, ...faOf(g)].flatMap((s) => s.split('-')).filter((w) => w.length > 2));
    const mine = words(name);
    const scored = glyphs.NAMES.filter((g) => g !== name).map((g) => [g, [...words(g)].filter((w) => mine.has(w)).length]).filter(([, s]) => s > 0)
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([g]) => g);
    const i = glyphs.NAMES.indexOf(name);
    const near = [...glyphs.NAMES.slice(i + 1), ...glyphs.NAMES.slice(0, i)].filter((g) => !scored.includes(g));
    return [...scored, ...near].slice(0, n);
}

function glyphPage({ base = 'https://openvibe.design', name, opts = ex.options(), useIt = null }) {
    const fa = faOf(name);
    const cp = ex.codepointOf(name);
    const T = title(name);
    const q = ex.query(opts);
    const svgUrl = `/icons/${name}.svg`;
    const pngUrl = `/icons/${name}.png${q}`;
    const faLine = fa.length ? `In place of Font Awesome&rsquo;s ${fa.slice(0, 6).map((f) => `<code>fa-${esc(f)}</code>`).join(', ')}${fa.length > 6 ? ` and ${fa.length - 6} more` : ''}.` : '';
    const sel = (field, list, cur, label, attrs = '') => `<label class="gp-field"${attrs}><span>${label}</span><select name="${field}" data-gp="${field}">${list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    const range = (field, min, max, step, cur, label, unit) => `<label class="gp-field"><span>${label} <output data-gp-out="${field}">${cur}${unit}</output></span><input type="range" name="${field}" min="${min}" max="${max}" step="${step}" value="${cur}" data-gp="${field}"></label>`;

    const styles = [['thin', 1], ['light', 1.5], ['regular', 2], ['bold', 2.5], ['solid', 2], ['duotone', 2]];
    const styleRow = styles.map(([style, width]) => {
        const solidMissing = style === 'solid' && !glyphs.solid(name);
        return `<figure class="gp-style${solidMissing ? ' is-missing' : ''}"><span>${glyphs.svg(name, { size: 40, style: style === 'solid' && solidMissing ? 'regular' : style })}</span><figcaption>${style}${solidMissing ? ' (line)' : ''}</figcaption></figure>`;
    }).join('');
    const tags = (glyphs.META[name] && glyphs.META[name].tags || []).slice(0, 16);
    const keywords = `<section class="ic-sec gp-keywords" aria-labelledby="gp-keywords">
  <div class="ic-sec-head"><h2 id="gp-keywords">Names and keywords</h2><p>The names it answers to and the words people search with. <code>${esc(name)}</code> is its registry name${fa.length ? `; it stands in for ${fa.slice(0, 8).map((f) => `<code>fa-${esc(f)}</code>`).join(', ')}${fa.length > 8 ? ` and ${fa.length - 8} more` : ''}` : ''}.</p></div>
  <div class="gp-styles" aria-label="Every style">${styleRow}</div>
  <p class="gp-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</p>
  <form class="gp-find" action="/icons" method="get" role="search"><label for="gp-q">Find another glyph</label><input id="gp-q" type="search" name="q" placeholder="a name, a keyword or a Font Awesome name" autocomplete="off"><button type="submit" class="ic-btn">Search the set</button></form>
</section>
<section class="ic-sec" id="gp-suggest" aria-labelledby="gp-suggest-h">
  <div class="ic-sec-head"><h2 id="gp-suggest-h">Suggest one for a button</h2><p>Type what the button says. The set&rsquo;s names and keywords answer first; a small model orders the shortlist when the words are new. The API is <code>GET /api/v1/glyphs/suggest?label=</code>.</p></div>
  <form class="gp-suggest" data-gp-suggest><label class="ic-grow"><span>Button label</span><input name="label" maxlength="120" placeholder="Deep dive, add to cart, go live…" autocomplete="off"></label><button type="submit" class="ic-btn is-go">${kit.icon('spark')} Suggest</button></form>
  <div class="gp-suggest-out" data-gp-suggest-out hidden></div>
</section>`;
    const hero = `<nav class="gp-crumbs" aria-label="Breadcrumb"><a href="/icons">Icons</a><span aria-hidden="true">/</span><span>${esc(name)}</span></nav>
<header class="gp-hero">
  <figure class="gp-stage">${glyph(name, 168, 'gp-big')}<figcaption>On the 24-unit grid, strokes two units wide</figcaption></figure>
  <div class="gp-say">
    <p class="ic-eye">The OpenVibe glyphs</p>
    <h1 class="gp-h1">${esc(T)}</h1>
    <p class="gp-lede">A free ${esc(T.toLowerCase())} icon in the OpenVibe hand, as SVG, PNG and a font. ${faLine}</p>
    <dl class="gp-facts">
      <div><dt>Name</dt><dd><code>${esc(name)}</code></dd></div>
      ${cp ? `<div><dt>Character</dt><dd><code>U+${esc(cp)}</code></dd></div>` : ''}
      <div><dt>Drawn</dt><dd>${esc(drawn(name))}</dd></div>
      <div><dt>Licence</dt><dd>MIT, free for any use</dd></div>
    </dl>
    <div class="ic-acts">
      <a class="ic-btn is-go" href="${svgUrl}" download="${esc(name)}.svg">${kit.icon('download')} SVG</a>
      <a class="ic-btn" href="#png">${kit.icon('image')} Make a PNG</a>
      <button type="button" class="ic-btn" data-gp-copy="${svgUrl}" hidden>Copy the SVG</button>
      <a class="ic-btn" href="/icons/kit?names=${encodeURIComponent(name)}">Put it in a kit</a>
    </div>
  </div>
</header>
<section class="gp-ladder" aria-labelledby="gp-ladder-h">
  <h2 class="gp-ladder-h" id="gp-ladder-h">Every size by itself</h2>
  <p class="gp-ladder-p">${glyphs.solid(name)
        ? `At ${ex.SOLID_BELOW} px and under it switches to its solid drawing, which stays clear when small; above that it is the line. Sites do it with no code, and the files below do it on <code>style=auto</code>.`
        : 'Its lines grow a little heavier when small, so it stays clear; it has no solid drawing because it is made of lines.'}</p>
  ${['light', 'dark'].map((t) => `<div class="gp-sizes is-${t}" role="img" aria-label="${esc(name)} at ${LADDER.join(', ')} pixels, on ${t}">${LADDER.map((sz) => `<span style="font-size:${sz}px">${glyphAt(name, sz)}<i>Aa</i><small>${sz}</small></span>`).join('')}</div>`).join('')}
</section>
${keywords}`;

    const maker = `<section class="ic-sec" id="png" aria-labelledby="gp-png">
  <div class="ic-sec-head"><h2 id="gp-png">Make a PNG</h2><p>Any size up to 1024 pixels at 1×, 2× or 3×, in any colour or the mark&rsquo;s two, a lighter or heavier line, flat or with the mark&rsquo;s depth and glow, room around it and a ground behind it &mdash; with the corner you want on that ground. The link rebuilds the same file every time.</p></div>
  <form class="gp-maker" method="get" action="/icons/${esc(name)}#png" data-gp-form>
    <div class="gp-preview" data-gp-preview data-ground="${esc(opts.ground)}"><img src="${esc(pngUrl)}" alt="${esc(T)} icon, ${opts.size} pixels" width="${Math.min(opts.size, 256)}" height="${Math.min(opts.size, 256)}" data-gp-img></div>
    <div class="gp-controls">
      ${sel('size', ex.SIZES.map((s) => [s, `${s} px`]), opts.size, 'Size')}
      ${sel('scale', [[1, '1×'], [2, '2× (sharp screens)'], [3, '3×']], opts.scale, 'Density')}
      <label class="gp-field"><span>Colour</span><span class="gp-colour"><input type="color" value="#${esc(opts.color === 'mark' ? '4f7cff' : opts.color)}" data-gp-colour aria-label="Line colour"><input type="text" name="color" value="${esc(opts.color)}" maxlength="6" pattern="mark|[0-9a-fA-F]{3}|[0-9a-fA-F]{6}" spellcheck="false" data-gp="color"><button type="button" class="gp-chip" data-gp-mark aria-pressed="${opts.color === 'mark'}">The mark&rsquo;s</button></span></label>
      ${range('stroke', 1, 3, 0.25, opts.stroke, 'Line', '')}
      ${range('pad', 0, 40, 1, opts.pad, 'Room around it', '%')}
      ${sel('style', [['auto', `Auto: ${glyphs.solid(name) ? `solid at ${ex.SOLID_BELOW} px and under` : 'the line (it has no solid)'}`], ['line', 'Line'], ['solid', glyphs.solid(name) ? 'Solid' : 'Solid (it has none: the line)']], opts.style, 'Style')}
      ${sel('fx', [['flat', 'Flat'], ['depth', 'Depth: light to deep'], ['glow', 'A glow behind it'], ['depth-glow', 'Depth and a glow']], opts.fx, 'Finish')}
      ${sel('ground', [['none', 'None, transparent'], ['circle', 'A circle'], ['squircle', 'A rounded square'], ['square', 'A square']], opts.ground, 'Ground')}
      ${sel('rounding', [['none', 'None, square corners'], ['soft', 'Soft: a 12% corner'], ['round', 'Round: the app-icon corner'], ['squircle', 'Squircle: the superellipse']], opts.rounding, 'Corners', (opts.ground === 'none' || opts.ground === 'circle') ? ' data-gp-round-field hidden' : ' data-gp-round-field')}
      <label class="gp-field" data-gp-bg-field${opts.ground === 'none' ? ' hidden' : ''}><span>Ground colour</span><span class="gp-colour"><input type="color" value="#${esc(opts.bg)}" data-gp-bgpick aria-label="Ground colour"><input type="text" name="bg" value="${esc(opts.bg)}" maxlength="6" pattern="[0-9a-fA-F]{3}|[0-9a-fA-F]{6}" spellcheck="false" data-gp="bg"></span></label>
      <div class="gp-go">
        <noscript><button type="submit" class="ic-btn">Show it</button></noscript>
        <a class="ic-btn is-go" href="${esc(pngUrl)}" download="${esc(name)}-${opts.size * opts.scale}.png" data-gp-png>${kit.icon('download')} PNG, ${opts.size * opts.scale} px</a>
        <a class="ic-btn" href="${esc(`/icons/${name}.svg${q}`)}" download="${esc(name)}.svg" data-gp-svg>SVG with these choices</a>
      </div>
    </div>
  </form>
</section>`;

    const faTag = fa.length ? `<i class="${FA_SOLID} fa-${esc(fa[0])}"></i>` : `<svg><use href="${base}/shared/ov-glyphs.svg#ovg-${esc(name)}"/></svg>`;
    // L50 step 3: every form people paste, built from the same drawing (server/glyphs/formats.js). The four most asked
    // for show; the rest sit in a counted fold, never behind tabs.
    const at24 = ex.options({ size: 24 });
    const mask = formats.cssMask(name, at24);
    const way = (h, code, id, note = '') => `<div class="gp-way"><h3>${h}</h3>${note ? `<p class="gp-note">${note}</p>` : ''}${kit.snippet({ code, id, label: 'Copy' })}</div>`;
    const first = [
        way('Any page', `<script src="${base}/ov-icon.js" defer></script>\n<ov-icon name="${name}"></ov-icon>`, 'gp-wc', 'No sign-in. It follows the text&rsquo;s size and colour, and turns solid when small.'),
        way('Inline SVG', formats.inlineSvg(name, at24), 'gp-inline', 'HTML, Vue, Svelte, Solid, Angular.'),
        way('React', formats.jsx(name, at24), 'gp-jsx'),
        way('A link', `${base}/icons/${name}.svg\n${base}/icons/${name}.png?size=512&color=mark${glyphs.solid(name) ? `\n${base}/icons/${name}.svg?style=solid` : ''}`, 'gp-url'),
    ];
    const more = [
        fa.length ? way('Font Awesome markup', `<script src="${base}/shared/ov-glyphs.js" defer></script>\n${faTag}`, 'gp-fa', 'Keep your markup; the drop-in draws ours.') : '',
        cp ? way('The font', `<link rel="stylesheet" href="${base}/shared/ov-glyphs-font.css">\n<i class="ovi ovi-${name}"></i>`, 'gp-font') : '',
        way('The sprite', `<svg width="24" height="24"><use href="${base}/shared/ov-glyphs.svg#ovg-${name}"/></svg>`, 'gp-sprite'),
        `<div class="gp-way"><h3>CSS, no markup</h3><p class="gp-note">A mask painted in the text&rsquo;s colour: <code>&lt;span class="icon-${esc(name)}"&gt;&lt;/span&gt;</code>. Or link it, with any others: <code>&lt;link rel="stylesheet" href="${esc(base)}/icons.css?names=${esc(name)}"&gt;</code>; add <code>is-solid</code> for the solid drawing.</p>
          <div class="gp-mask-demo" data-gp-mask-preview><span class="icon-${esc(name)}" aria-hidden="true"></span><span>Preview</span><button class="ic-btn" type="button" data-gp-mask-copy hidden aria-live="polite">Copy</button></div>
          <div class="ovk-snip"><pre id="gp-mask" tabindex="0"><code>${esc(mask)}</code></pre></div></div>`,
        way('Data URI', formats.dataUri(name, at24), 'gp-data', 'For an <code>&lt;img&gt;</code> or a CSS <code>url()</code>, in a fixed colour.'),
        way('ES module', `import ${name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())} from '${base}/icons/${name}.mjs';\n// { name, line, solid }: the drawings, for a component of your own`, 'gp-mjs'),
        way('Node', `require('openvibe-shared/glyphs').svg('${name}', { size: 24 })`, 'gp-node'),
        way('Android', `<!-- res/drawable/ic_${name.replace(/-/g, '_')}.xml -->\n${base}/icons/${name}.xml`, 'gp-android', `A VectorDrawable: <a href="/icons/${esc(name)}.xml" download="ic_${esc(name.replace(/-/g, '_'))}.xml">download the XML</a>. iOS: Xcode takes the SVG as it is (keep &ldquo;Preserve Vector Data&rdquo; on).`),
    ].filter(Boolean);
    const use = `<section class="ic-sec" aria-labelledby="gp-use">
  <div class="ic-sec-head"><h2 id="gp-use">Use it</h2><p>Every way is the same drawing, free to use with no sign-in. On an OpenVibe site the navbar already loads the drop-in, so Font Awesome&rsquo;s markup shows it.</p></div>
  <div class="gp-use">${first.join('')}</div>
  <details class="gp-more"><summary>${more.length} more ways <span>${more.map((m) => /<h3>([^<]+)<\/h3>/.exec(m)[1]).join(' · ')}</span></summary><div class="gp-use">${more.join('')}</div></details>
  <div class="gp-files"><span>Files:</span>
    <a class="ic-btn" href="/icons/${esc(name)}.svg" download="${esc(name)}.svg">SVG</a>
    ${[1, 2, 3].map((x) => `<a class="ic-btn" href="/icons/${esc(name)}.png?size=24&amp;scale=${x}" download="${esc(name)}-24@${x}x.png">PNG ${x}×</a>`).join('')}
    <a class="ic-btn" href="/icons/${esc(name)}.xml" download="ic_${esc(name.replace(/-/g, '_'))}.xml">Android XML</a>
    <a class="ic-btn" href="/icons/${esc(name)}/favicon.zip${esc(q)}" data-gp-fav download="${esc(name)}-favicon.zip">Favicon set</a>
  </div>
</section>`;

    // L50 step 7: make it move. Each preset on this glyph, played by pointing at it (or pressing, or tapping to replay
    // the draw); the one that suits it is marked. Nothing loops; calm stops it.
    const suits = motion.suggest(name);
    const lean = motion.nudgeOf(name);
    const moving = `<section class="ic-sec" id="move" aria-labelledby="gp-move">
  <div class="ic-sec-head"><h2 id="gp-move">Make it move</h2><p>One move when something happens: point at each, press it, or tap the first to draw it again. Nothing loops or spins, and calm or reduced motion stops them.</p></div>
  <ul class="mv-grid">${motion.PRESETS.map((p) => `<li><button type="button" class="mv-tile${p.id === suits ? ' is-suits' : ''}" data-mv="${esc(p.id)}"${p.id === 'nudge' ? ` style="--ovm-x:${lean.x}px;--ovm-y:${lean.y}px"` : ''}>${glyph(name, 40, `ovm-${p.id}${p.id === 'shake' ? ' ovm-demo' : ''}`)}<b>${esc(p.name)}</b><small>${esc(p.when)}</small>${p.id === suits ? '<i>Suits it</i>' : ''}</button></li>`).join('')}</ul>
  <div class="gp-use">
    <div class="gp-way"><h3>With &lt;ov-icon&gt;</h3>${kit.snippet({ code: `<ov-icon name="${name}" motion="${suits}"></ov-icon>${glyphs.solid(name) ? `\n<ov-icon name="${name}" motion="beat" on></ov-icon>  <!-- on: the solid drawing, as when turned on -->` : ''}`, id: 'gp-mv-wc', label: 'Copy' })}</div>
    <div class="gp-way"><h3>On any SVG</h3>${kit.snippet({ code: `<link rel="stylesheet" href="${base}/icons/pack/ov-icon-motion.css">\n<svg class="ovm-${suits}" …>…</svg>`, id: 'gp-mv-css', label: 'Copy' })}</div>
  </div>
</section>`;

    const near = related(name);
    const rel = `<section class="ic-sec" aria-labelledby="gp-rel">
  <div class="ic-sec-head"><h2 id="gp-rel">Near it</h2><p>Glyphs that share a word with ${esc(name)}, then its neighbours. <a href="/icons">All ${glyphs.NAMES.length}</a>.</p></div>
  <div class="ic-grid" style="--ic-size:24px">${near.map((g) => `<a class="ic-tile" href="/icons/${esc(g)}">${glyph(g)}<span>${esc(g)}</span></a>`).join('')}</div>
</section>`;

    const jsonLd = [
        {
            '@context': 'https://schema.org', '@type': 'ImageObject', name: `${T} icon`, caption: `${T} icon from the OpenVibe glyphs`,
            contentUrl: `${base}${svgUrl}`, thumbnailUrl: `${base}/icons/${name}.png?size=256`, encodingFormat: 'image/svg+xml',
            license: 'https://opensource.org/license/mit', acquireLicensePage: `${base}/icons/${name}`,
            creditText: 'OpenVibe', copyrightNotice: 'OpenVibe, MIT licence', creator: { '@type': 'Organization', name: 'OpenVibe', url: 'https://openvibe.network' },
            keywords: [name, ...fa.map((f) => `fa-${f}`), 'icon', 'svg', 'png', 'font'].join(', '),
        },
        { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Icons', item: `${base}/icons` },
            { '@type': 'ListItem', position: 2, name: T, item: `${base}/icons/${name}` },
        ] },
    ];
    const head = `${T} icon: free SVG, PNG and font`;
    return layout({
        title: head.length <= 40 ? head : `${T} icon: SVG, PNG, font`,
        description: `A free ${T.toLowerCase()} icon: download the SVG, make a PNG at any size and colour, or use the font.${fa.length ? ` A drop-in for Font Awesome's fa-${fa[0]}.` : ''} MIT.`.slice(0, 160),
        path: `/icons/${name}`, active: '/icons', styles: ['css/icons.css', 'css/icon-motion.css', 'css/demo-motion-controls.css'], scripts: ['js/icon.js', 'js/demo-motion-controls.js', ...(useIt ? ['js/mark.js'] : [])], jsonLd, inlineStyles: [mask, ...(useIt ? [useCss()] : [])],
        image: `${base}/icons/${name}.png?size=512&color=mark&pad=18&ground=squircle&bg=0b1020`, imageAlt: `The ${T.toLowerCase()} icon`,
        // "Use it" (2027-01-02): the same panel the search's sheet opens, whole here without script.
        body: `<article class="ic gp">${hero}${maker}${useIt ? usePanel({ entry: useIt.entry, choice: useIt.choice, base }) : ''}${use}${moving}${rel}</article>`,
    });
}

function faAlternativePage({ base = 'https://openvibe.design' } = {}) {
    const covered = usage.names.filter((n) => glyphs.fromFa(n.name)).reduce((a, n) => a + n.uses, 0);
    const total = usage.names.reduce((a, n) => a + n.uses, 0);
    const share = Math.round((100 * covered) / Math.max(1, total));
    const rows = [
        ['Your markup, unchanged', '<code>&lt;i class="' + FA_SOLID + ' fa-eye"&gt;</code> shows the glyph', 'yes'],
        ['Sizes', '<code>fa-2xs</code> … <code>fa-2xl</code>, <code>fa-1x</code> … <code>fa-10x</code>, <code>fa-fw</code>', 'yes'],
        ['Lists, borders, pulls', '<code>fa-ul</code>, <code>fa-li</code>, <code>fa-border</code>, <code>fa-pull-left</code>, <code>fa-pull-right</code>', 'yes'],
        ['Turns and flips', '<code>fa-rotate-90/180/270</code>, <code>fa-rotate-by</code>, <code>fa-flip-*</code>', 'yes'],
        ['Stacks and layers', '<code>fa-stack</code>, <code>fa-inverse</code>, <code>fa-layers</code> with counters and text', 'yes'],
        ['Animations', '<code>fa-beat</code>, <code>fa-bounce</code>, <code>fa-fade</code>, <code>fa-beat-fade</code>, <code>fa-flip</code>, <code>fa-shake</code>, with Font Awesome&rsquo;s variables', 'yes'],
        ['Spinners', '<code>fa-spin</code> breathes instead of spinning, and a spinner icon is three dots that take turns', 'ours'],
        ['Weights', '<code>fa-thin</code> and <code>' + FA_LIGHT + '</code> draw thinner lines from the same drawing', 'yes'],
        ['Power Transforms', '<code>data-fa-transform</code>: grow, shrink, up, down, left, right, rotate, flip', 'yes'],
        ['Web font', '<code>ov-glyphs.woff2</code>, with Font Awesome&rsquo;s class names on it (<code>ov-glyphs-fa.css</code>)', 'yes'],
        ['Desktop fonts', 'TTF and OTF, free', 'yes'],
        ['Subset fonts (kits)', '<a href="/icons/kit">Pick your icons, get a font with only those</a>: WOFF2, TTF and the CSS', 'yes'],
        ['Brand logos', 'Not ours to draw: keep Font Awesome Brands for those', 'no'],
        ['Price', 'Free, MIT, for everything above', 'yes'],
    ];
    const mark = { yes: ['ok', 'Yes'], ours: ['ours', 'Our way'], soon: ['soon', 'Soon'], no: ['no', 'Keep theirs'] };
    const faqs = [
        ['Is it free?', 'Yes. The glyphs, the fonts, the drop-in and the PNG maker are free for any use under the MIT licence.'],
        ['Do I change my HTML?', 'No. Add one script tag and your Font Awesome markup shows the OpenVibe glyphs, with its classes and animations working. Or use the font with Font Awesome\'s class names on it.'],
        ['What about icons you have not drawn?', `They stay Font Awesome's until they are drawn, so nothing goes blank. ${share}% of what OpenVibe's own pages ask Font Awesome for is covered today, and anyone signed in can ask OpenVibe.AI to draw a missing one.`],
        ['Brand logos?', 'Logos belong to their brands: keep Font Awesome Brands (or Simple Icons) for those.'],
        ['Does it work without JavaScript?', 'The font does: link ov-glyphs-fa.css and the font replaces Font Awesome\'s. The drop-in needs JavaScript and loads after the page has drawn.'],
        ['Desktop apps and design tools?', 'Download the TTF or OTF and type the character, or use the SVGs.'],
    ];
    const body = `<article class="ic legacy-alt">
<header class="ic-hero">
  <p class="ic-eye">A Font Awesome alternative</p>
  <h1 class="ic-h1">Keep your markup. Change your icons.</h1>
  <p class="ic-lede">One script tag, and every <code>fa-</code> icon on your page becomes an OpenVibe glyph: one hand, the mark&rsquo;s, in your text&rsquo;s colour and size. Font Awesome&rsquo;s classes, animations and transforms keep working. Free, MIT, with the fonts too.</p>
  <div class="ic-acts">${kit.button({ href: '#switch', label: 'Switch in a minute', icon: 'code' })}${kit.button({ href: '/icons', label: `See all ${glyphs.NAMES.length}`, kind: 'quiet', icon: 'grid' })}</div>
</header>
<section class="ic-sec" id="switch" aria-labelledby="fa-switch">
  <div class="ic-sec-head"><h2 id="fa-switch">Switch in a minute</h2><p>${Object.keys(glyphs.FA).length} Font Awesome names map to ${glyphs.NAMES.length} glyphs today. A name we have not drawn stays Font Awesome&rsquo;s, so nothing goes blank.</p></div>
  <ol class="legacy-steps">
    <li><b>Add the drop-in.</b>${kit.snippet({ code: `<script src="${base}/shared/ov-glyphs.js" defer></script>`, id: 'step1', label: 'Copy' })}</li>
    <li><b>Check what your pages use:</b> <a href="/icons/migrate">paste a page</a> and see each icon&rsquo;s twin, or look at <a href="/icons#ic-left">what is still Font Awesome</a>. Missing one? <a href="/icons#draw">Draw it</a>.</li>
    <li><b>Drop Font Awesome&rsquo;s stylesheet</b> once every name is covered: one less stylesheet and font on every first visit. Or use the font with Font Awesome&rsquo;s names on it:${kit.snippet({ code: `<link rel="stylesheet" href="${base}/shared/ov-glyphs-fa.css">`, id: 'step3', label: 'Copy' })}</li>
  </ol>
</section>
<section class="ic-sec" aria-labelledby="fa-parity">
  <div class="ic-sec-head"><h2 id="fa-parity">What keeps working</h2><p>Font Awesome&rsquo;s documented features, with its class names and CSS variables.</p></div>
  <div class="legacy-table" role="table" aria-label="Font Awesome features">${rows.map(([what, how, m]) => `<div role="row"><span role="cell" class="legacy-what">${what}</span><span role="cell" class="legacy-how">${how}</span><span role="cell" class="legacy-mark is-${mark[m][0]}">${mark[m][1]}</span></div>`).join('')}</div>
</section>
<section class="ic-sec" aria-labelledby="legacy-faq">
  <div class="ic-sec-head"><h2 id="legacy-faq">Questions</h2><p>Short answers.</p></div>
  <div class="legacy-faq">${faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
</section>
</article>`;
    return layout({
        title: 'A free Font Awesome alternative: same markup',
        description: `Keep your Font Awesome markup and show the OpenVibe glyphs: one script, the same classes, animations and transforms, plus free web and desktop fonts. MIT.`,
        path: '/icons/font-awesome-alternative', active: '/icons', styles: ['css/icons.css'], scripts: [],
        jsonLd: [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }],
        body,
    });
}

/** /icons/kit: pick glyphs, name the kit, get a font with only those (server/glyphs/kits.js). A plain form. */
function kitPage({ picked = [], name = '', fa = true, error = '' } = {}) {
    const on = new Set(picked);
    const tiles = glyphs.NAMES.map((n) => `<label class="kit-tile" data-name="${esc(n)}" data-fa="${esc(faOf(n).join(' '))}"><input type="checkbox" name="names" value="${esc(n)}"${on.has(n) ? ' checked' : ''}>${glyph(n)}<span>${esc(n)}</span></label>`).join('');
    const body = `<article class="ic kit">
<nav class="gp-crumbs" aria-label="Breadcrumb"><a href="/icons">Icons</a><span aria-hidden="true">/</span><span>Make a kit</span></nav>
<header class="ic-hero"><p class="ic-eye">Icon kits</p><h1 class="ic-h1">Only the icons you use.</h1>
<p class="ic-lede">Pick them, name the kit, and get a font with just those: three icons weigh under a kilobyte. WOFF2 for the web, TTF for apps, the CSS (with Font Awesome&rsquo;s class names if you like) and each icon&rsquo;s character, in one ZIP. Free, MIT, nothing to sign up for.</p></header>
${error ? kit.notice({ kind: 'error', text: error }) : ''}
<form class="kit-form" method="post" action="/icons/kit" data-kit-form>
  <div class="kit-opts">
    <label class="kit-name"><span>Kit name</span><input name="name" value="${esc(name || 'my-kit')}" maxlength="40" pattern="[A-Za-z0-9 _-]{1,40}" autocomplete="off" spellcheck="false"></label>
    <label class="kit-fa"><input type="checkbox" name="fa" value="1"${fa ? ' checked' : ''}><span>Font Awesome&rsquo;s class names too</span></label>
  </div>
  <div class="ic-tools" data-kit-tools hidden><label class="ic-find">${kit.icon('search')}<span class="ovk-sr">Find a glyph</span><input type="search" placeholder="Find: a name, or a Font Awesome name" autocomplete="off" data-kit-find></label><button type="button" class="ic-btn" data-kit-clear>Clear</button></div>
  <div class="kit-grid">${tiles}</div>
  <div class="kit-bar"><span class="kit-sum" data-kit-sum>${on.size ? `${on.size} picked` : 'Tick the icons you use'}</span><button type="submit" class="ic-btn is-go" data-kit-go>${kit.icon('download')} Download the kit</button></div>
</form>
<section class="ic-sec" aria-labelledby="kit-api"><div class="ic-sec-head"><h2 id="kit-api">As a link</h2><p>The same kit from a URL, for a build step or an agent: the names, the kit&rsquo;s name and whether to include Font Awesome&rsquo;s classes.</p></div>
${kit.snippet({ code: 'https://openvibe.design/icons/kit.zip?names=eye,live,heart&name=my-kit&fa=1', id: 'kit-url', label: 'Copy' })}</section>
</article>`;
    return layout({
        title: 'Make an icon kit: a font with only your icons',
        description: 'Pick the OpenVibe glyphs your site uses and get a font with only those: WOFF2, TTF, CSS with Font Awesome class names, free and MIT.',
        path: '/icons/kit', active: '/icons', styles: ['css/icons.css'], scripts: ['js/kit.js'], body,
    });
}

/**
 * /icons/migrate (plan L50 step 4): paste a page, a template or a component, and see every icon it asks for with its
 * OpenVibe twin: Font Awesome, Lucide (data-lucide, lucide-react/vue/svelte imports), Material Symbols and MUI. A plain
 * form; nothing is fetched or run, the text is only read (server/glyphs/aliases.js scan) and never kept.
 */
function migratePage({ base = 'https://openvibe.design', text = '', found = null, error = '' } = {}) {
    const SETS = { fa: 'Font Awesome', [FA_BRANDS]: 'Font Awesome brand', lucide: 'Lucide', material: 'Material' };
    const theirs = (f) => (f.set === 'fa' || f.set === FA_BRANDS ? `fa-${f.name}` : f.set === 'material' ? f.name : f.name);
    let results = '';
    if (found) {
        const matched = found.filter((f) => f.glyph || f.brand);
        const uses = found.reduce((a, f) => a + f.count, 0), usesOk = matched.reduce((a, f) => a + f.count, 0);
        const sets = [...new Set(found.map((f) => f.set))];
        const how = [
            sets.includes('fa') || sets.includes(FA_BRANDS) ? `<li><b>Font Awesome: keep your markup.</b> Add the drop-in, and every name with a twin shows ours, brands included.${kit.snippet({ code: `<script src="${base}/shared/ov-glyphs.js" defer></script>`, id: 'mg-fa', label: 'Copy' })}</li>` : '',
            sets.includes('lucide') || sets.includes('material') ? `<li><b>Lucide and Material: one tag each.</b> Add the web component, then swap each icon for the <code>&lt;ov-icon&gt;</code> in the table (or keep the old name with <code>lucide:</code> or <code>material:</code> in front).${kit.snippet({ code: `<script src="${base}/ov-icon.js" defer></script>`, id: 'mg-wc', label: 'Copy' })}</li>` : '',
        ].filter(Boolean).join('');
        const row = (f) => {
            const ours = f.glyph ? `<a class="mg-ours" href="/icons/${esc(f.glyph)}">${glyph(f.glyph, 22)}<span>${esc(f.glyph)}</span></a>`
                : f.brand ? `<span class="mg-ours is-brand">${esc(f.brand)} <small>the brand&rsquo;s own logo</small></span>`
                    : `<span class="mg-none">None yet. <a href="/icons?draw=${esc(String(f.name).replace(/_/g, '-').slice(0, 31))}#draw">Draw it</a></span>`;
            const use = f.glyph ? `<code>&lt;ov-icon name="${esc(f.glyph)}"&gt;&lt;/ov-icon&gt;</code>` : f.brand ? '<code>the drop-in draws it</code>' : '';
            return `<tr${f.glyph || f.brand ? '' : ' class="is-missing"'}><td><span class="mg-yours"><span class="mg-set">${esc(SETS[f.set] || f.set)}</span><code>${esc(theirs(f))}</code></span></td><td class="mg-n">${f.count}</td><td>${ours}</td><td>${use}</td></tr>`;
        };
        results = found.length ? `<section class="ic-sec" id="results" aria-labelledby="mg-res">
  <div class="ic-sec-head"><h2 id="mg-res">${matched.length} of ${found.length} have a twin</h2><p>${usesOk} of the ${uses} times your text asks for an icon would show an OpenVibe one. The rest stay as they are until someone draws them.</p></div>
  ${how ? `<ol class="legacy-steps">${how}</ol>` : ''}
  <div class="mg-wrap"><table class="mg-table"><thead><tr><th scope="col">Yours</th><th scope="col">Uses</th><th scope="col">OpenVibe</th><th scope="col">Use</th></tr></thead><tbody>${found.map(row).join('')}</tbody></table></div>
</section>` : `<section class="ic-sec" id="results" aria-labelledby="mg-res"><div class="ic-sec-head"><h2 id="mg-res">No icons found</h2><p>Nothing in that text looks like a Font Awesome class, a Lucide icon or a Material one. Paste the HTML of a page, a template, or a component&rsquo;s imports.</p></div></section>`;
    }
    const body = `<article class="ic mg">
<nav class="gp-crumbs" aria-label="Breadcrumb"><a href="/icons">Icons</a><span aria-hidden="true">/</span><span>Switch from another set</span></nav>
<header class="ic-hero">
  <p class="ic-eye">Switch icon sets</p>
  <h1 class="ic-h1">Paste your page. See your icons, ours.</h1>
  <p class="ic-lede">Font Awesome, Lucide, Material Symbols or MUI: paste a page&rsquo;s HTML, a template or a component, and every icon it uses comes back with its OpenVibe twin and the line to use it. Nothing is stored or fetched; the text is only read.</p>
</header>
${error ? kit.notice({ kind: 'error', text: error }) : ''}
<form class="mg-form" method="post" action="/icons/migrate#results">
  <label class="mg-label" for="mg-text">Your HTML or code</label>
  <textarea id="mg-text" name="text" rows="10" maxlength="400000" spellcheck="false" placeholder="&lt;i class=&quot;${FA_SOLID} fa-gear&quot;&gt;&lt;/i&gt;   &lt;i data-lucide=&quot;trash-2&quot;&gt;&lt;/i&gt;   import { Settings } from 'lucide-react'   &lt;span class=&quot;material-symbols-outlined&quot;&gt;home&lt;/span&gt;">${esc(text)}</textarea>
  <div class="mg-go"><button type="submit" class="ic-btn is-go">${kit.icon('search')} Find the twins</button><span>Up to 400 KB. Font Awesome, Lucide, Material, MUI.</span></div>
</form>
${results}
<section class="ic-sec" aria-labelledby="mg-api"><div class="ic-sec-head"><h2 id="mg-api">For a build step or an agent</h2><p>The same answer as data, and any set&rsquo;s name works in <code>&lt;ov-icon&gt;</code> and the drawings API.</p></div>
${kit.snippet({ code: `POST ${base}/api/v1/glyphs/migrate\nContent-Type: application/json\n\n{ "text": "<i data-lucide=\"settings\"></i>" }\n\n<ov-icon name="lucide:settings"></ov-icon>   <ov-icon name="material:delete"></ov-icon>`, id: 'mg-api-code', label: 'Copy' })}</section>
</article>`;
    return layout({
        title: 'Switch from Font Awesome, Lucide or Material',
        description: 'Paste your HTML or code and see every Font Awesome, Lucide, Material or MUI icon it uses with its free OpenVibe twin, and the line to use it.',
        path: '/icons/migrate', active: '/icons', styles: ['css/icons.css'], scripts: [], body,
    });
}

module.exports = { glyphPage, faAlternativePage, kitPage, migratePage, related, faOf, title };
