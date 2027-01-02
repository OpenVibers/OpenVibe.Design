'use strict';
/**
 * /icons: the OpenVibe glyphs (plan L32). Every glyph the network draws, in one hand: search them, see one large with
 * the Font Awesome names it stands for, copy or download its SVG, and use them on any site. Below: the Font Awesome
 * names the network still uses that have no glyph yet (most used first), and "Draw an icon", where OpenVibe.AI drafts
 * candidates that an admin reviews before any of them joins the set.
 *
 * Server-rendered and whole without JavaScript: the grid, the drafts and the forms work as they are; icons.js adds the
 * live search, the sizes, the detail panel and the copy buttons; kit-web.js the snippet copy buttons.
 *
 *   iconsPage({ base, drafts, mine, reviewer, notice, error, draw })
 */
const kit = require('openvibe-shared/kit');
const { words: findWords } = require('../glyphs/aliases');
const glyphs = require('openvibe-shared/glyphs');
const { layout, esc } = require('../render/layout');
const usage = require('../glyphs/fa-usage.json');
const ex = require('../glyphs/export');
const parity = require('../glyphs/parity');
const { rightsOf } = require('../glyphs/references');
const { SET_WORDS } = require('./mark-use');
const { css: useCss } = require('../glyphs/use');

const BRANDS = new Set(['youtube', 'twitch', 'github', 'discord', 'twitter', 'x-twitter', 'facebook', 'instagram', 'tiktok', 'reddit', 'google', 'apple', 'android', 'windows', 'linux', 'steam', 'spotify', 'kickstarter', 'patreon', 'paypal', 'stripe', 'bitcoin', 'ethereum', 'telegram', 'whatsapp', 'slack', 'linkedin', 'mastodon', 'bluesky', 'vimeo', 'soundcloud', 'itch-io', 'npm', 'node-js', 'docker', 'cloudflare', 'chrome', 'firefox', 'safari', 'edge', 'opera', 'gitlab', 'bitbucket', 'figma', 'openai', 'markdown', 'kick', 'rumble', 'trello']);

/** Each glyph's Font Awesome names, for search and the detail panel. */
function faByGlyph() {
    const m = new Map();
    for (const [fa, g] of Object.entries(glyphs.FA)) { if (!m.has(g)) m.set(g, []); m.get(g).push(fa); }
    return m;
}

/** The names the network asks Font Awesome for that no glyph covers yet, brand logos aside; most used first. */
// Brand logos are drawn too since Shared 4.72.0 (Simple Icons, CC0): a name the brands draw is not still Font Awesome's.
let brands = null;
try { brands = require('openvibe-shared/brands'); } catch { brands = null; }
const brandDrawn = (name) => !!(brands && brands.fromFa && brands.fromFa(name));
function stillFontAwesome() {
    return usage.names.filter((n) => !glyphs.fromFa(n.name) && !BRANDS.has(n.name) && !brandDrawn(n.name));
}

const inner = (name) => glyphs.path(name);
const svg = (d, size = 24) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${d}</svg>`;
// A draft's solid twin (L50): filled, its class="ln" parts drawn as lines (icons.css .is-solid).
const solidSvg = (d, size = 24) => `<svg class="is-solid" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${d}</svg>`;

/** One line under "Get them all": do the npm packages, Android file, favicon and sprite match the code points? */
function exportCheck() {
    let r;
    try { r = require('../glyphs/export-parity').current(); } catch { return ''; }
    const report = '<a href="/api/v1/glyphs/parity/exports">See the report</a>.';
    if (r.ok) return `<p class="ic-more" data-ic-exports="ok">Checked against the code points: the npm packages (JavaScript, React, Vue, Svelte), the Android file, the favicon set and the SVG sprite each carry all ${esc(r.list.codePoints)} glyphs. ${report}</p>`;
    const short = r.formats.filter((f) => !f.ok).map((f) => `${f.label} (${f.carries} of ${f.of})`);
    if (!r.list.ok) short.unshift('the code-point list itself');
    return `<p class="ic-more" data-ic-exports="short">Not yet matching the code points: ${esc(short.join(', '))}. ${report}</p>`;
}

function iconsPage({ base = 'https://openvibe.design', drafts = [], mine = [], reviewer = false, notice = '', error = '', draw = '', q = '', set = '', results = '', price = null, guest = null, ways = null, signedIn = false, drawing = '' } = {}) {
    const fa = faByGlyph();
    const left = stillFontAwesome();
    const covered = usage.names.filter((n) => glyphs.fromFa(n.name)).reduce((a, n) => a + n.uses, 0);
    const total = usage.names.filter((n) => !BRANDS.has(n.name)).reduce((a, n) => a + n.uses, 0);
    const tile = (name) => {
        const aliases = fa.get(name) || [];
        const drawn = glyphs.META[name] && /Opus/.test(glyphs.META[name].by) ? 'Drawn for the set' : 'From the kit';
        return `<a class="ic-tile" href="/icons/${esc(name)}" data-name="${esc(name)}" data-fa="${esc(aliases.join(' '))}" data-words="${esc(findWords(name).join(' '))}" data-by="${esc(drawn)}">${svg(inner(name))}<span>${esc(name)}</span></a>`;
    };

    const hero = `<header class="ic-hero">
  <p class="ic-eye">The OpenVibe glyphs</p>
  <h1 class="ic-h1">One hand for every icon.</h1>
  <p class="ic-lede">${glyphs.NAMES.length} icons in the mark&rsquo;s own line: a 24-unit grid, strokes two units wide with round ends, in the colour of the text around them. They stand in for ${Object.keys(glyphs.FA).length} Font Awesome names, ${Math.round((100 * covered) / Math.max(1, total))}% of what the network&rsquo;s pages ask for. The search below finds ${brands ? brands.SLUGS.length : 'the'} brands, the AI apps and our sites&rsquo; marks too, each ready for a post.</p>
  <div class="ic-acts">${kit.button({ href: '#get', label: 'Get them all', icon: 'download' })}${kit.button({ href: '#draw', label: 'Draw an icon', kind: 'quiet', icon: 'spark' })}${kit.button({ href: '/icons/font-awesome-alternative', label: 'Switch from Font Awesome', kind: 'quiet', icon: 'code' })}</div>
</header>`;

    // The most used first, in view; the rest in a fold that says how many it holds (the owner, 10-31: short pages by
    // counted folds, never by hiding). Wide screens open it (icons.js); the finder searches inside it and opens it.
    const used = new Map();
    for (const n of usage.names) { const g = glyphs.fromFa(n.name); if (g) used.set(g, (used.get(g) || 0) + n.uses); }
    const ranked = [...glyphs.NAMES].sort((a, b) => (used.get(b) || 0) - (used.get(a) || 0) || (a < b ? -1 : 1));
    const FIRST = 48;
    const first = ranked.slice(0, FIRST);
    const rest = glyphs.NAMES.filter((n) => !first.includes(n));
    const browse = `<section class="ic-sec" aria-labelledby="ic-all">
  <h2 id="ic-all" class="ovk-sr">Every glyph</h2>
  <form class="ic-tools" method="get" action="/icons#ic-all" role="search" data-ic-tools>
    <label class="ic-find">${kit.icon('search')}<span class="ovk-sr">Find any icon or logo</span><input type="search" name="q" placeholder="Any icon or logo: heart, twitch, Claude…" autocomplete="off" data-ic-find value="${esc(q)}"></label>
    <div class="ic-sizes" role="group" aria-label="Size" data-ic-sizes hidden>${[16, 20, 24, 32].map((n) => `<button type="button" class="ic-size" data-ic-size="${n}" aria-pressed="${n === 24 ? 'true' : 'false'}">${n}</button>`).join('')}</div>
    ${kit.chips({ name: 'set', single: true, options: [['', 'Everything', !set], ...Object.entries(SET_WORDS).map(([v, l]) => [v, l, set === v])] })}
    <noscript><button type="submit" class="ic-btn">Find</button></noscript>
  </form>
  <div class="mk-results" data-mk-results${results ? '' : ' hidden'}>${results}</div>
  <div data-ic-browse${results ? ' hidden' : ''}>
  <p class="ic-grid-cap">The ${FIRST} the network uses most</p>
  <div class="ic-grid" data-ic-grid style="--ic-size:24px">${first.map(tile).join('')}</div>
  <details class="ic-fold" data-ic-more><summary>All ${glyphs.NAMES.length} glyphs <span>${rest.length} more, A to Z</span></summary>
  <div class="ic-grid" data-ic-grid style="--ic-size:24px">${rest.map(tile).join('')}</div></details>
  </div>
</section>
<dialog class="ic-sheet" data-ic-sheet aria-labelledby="ic-sheet-h"><div class="ic-sheet-in">
  <div class="ic-sheet-head"><h2 id="ic-sheet-h" data-ic-sheet-name></h2><button type="button" class="ovk-icon-btn" data-ic-close aria-label="Close">${kit.icon('close')}</button></div>
  <div class="ic-sheet-big" data-ic-sheet-big></div>
  <p class="ic-sheet-meta" data-ic-sheet-meta></p>
  <div class="ic-sheet-acts"><button type="button" class="ic-btn" data-ic-copy>Copy the SVG</button><a class="ic-btn" data-ic-download href="#" download>SVG</a><a class="ic-btn" data-ic-png href="#" download>PNG</a><a class="ic-btn is-go" data-ic-page href="#">Its page ${kit.icon('arrow-right')}</a></div>
  <div data-ic-sheet-use></div>
</div></dialog>`;

    const leftHtml = left.length ? `<section class="ic-sec" aria-labelledby="ic-left">
  <div class="ic-sec-head"><h2 id="ic-left">Still Font Awesome</h2><p>The names the network&rsquo;s pages asked Font Awesome for that no glyph draws yet, most used first (counted ${esc(usage.counted)}). Brand logos are drawn too now. Tap one to draw it.</p></div>
  <ul class="ic-left">${left.slice(0, 24).map((n) => `<li><a href="/icons?draw=${encodeURIComponent(n.name)}#draw">${esc(n.name)}</a><small>${n.uses}</small></li>`).join('')}</ul>
  ${left.length > 24 ? `<details class="ic-fold ic-left-fold"><summary>${left.length - 24} more <span>each used a few times</span></summary><ul class="ic-left">${left.slice(24).map((n) => `<li><a href="/icons?draw=${encodeURIComponent(n.name)}#draw">${esc(n.name)}</a><small>${n.uses}</small></li>`).join('')}</ul></details>` : ''}
</section>` : '';

    const compare = (d) => {
        const all = [...glyphs.NAMES].sort();
        const at = all.findIndex((n) => n > d.name);
        const neighbours = [all[(at + all.length - 2) % all.length], all[(at + all.length - 1) % all.length], all[at % all.length], all[(at + 1) % all.length]].filter(Boolean);
        const styles = [['thin', 1], ['light', 1.5], ['regular', 2], ['bold', 2.5], ['solid', 2], ['duotone', 2]];
        const sample = (path, size, width, style) => style === 'solid'
            ? `<svg class="ic-compare-solid" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${path}</svg>`
            : `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="stroke-width:${width}" aria-hidden="true">${style === 'duotone' && d.solid_svg ? `<g class="ic-compare-duo">${d.solid_svg}</g>` : ''}${path}</svg>`;
        const samples = (name, size, width, style, candidate) => {
            const path = candidate ? (style === 'solid' && d.solid_svg ? d.solid_svg : d.svg) : (glyphs.path(name) || '');
            return sample(path, size, width, style);
        };
        return `<details class="ic-compare"><summary>Compare styles with four neighbours</summary>${styles.map(([style, width]) => `<div class="ic-compare-row"><b>${style}</b>${[16, 20, 32].map((size) => `<div class="ic-compare-size"><small>${size}px</small><div>${samples(d.name, size, width, style, true)}${neighbours.map((n) => samples(n, size, width, style, false)).join('')}</div></div>`).join('')}</div>`).join('')}</details>${referencesLine(d)}`;
    };
    // What each reference's licence allows, and how the lookup went (plan 291): a failed search, an empty one and
    // results without a licence each say so; a draft made before the lookup was recorded shows its references alone.
    const rightsWords = (r) => {
        const x = rightsOf(r.license);
        if (!x.known) return 'rights unknown: look only';
        if (x.informs) return x.credit === 'required' ? 'credit the author' : 'no credit needed';
        if (x.commercial !== 'allowed') return 'no commercial use: look only';
        return x.changes === 'not allowed' ? 'no changes allowed: look only' : 'keeps its own licence: look only';
    };
    const lookupWords = (l, count) => {
        if (!l || !l.status || l.status === 'not_asked') return '';
        const withheld = Number(l.withheld) || 0;
        const said = { unavailable: 'The reference search did not answer, so this was drawn without references.',
            empty: 'The reference search found none.',
            withheld: `The reference search found ${withheld}, but none named its licence, so none was kept.` }[l.status]
            || (withheld ? `${withheld} more left out: no licence named.` : '');
        return [said, l.fallback && count ? 'Exchange did not answer; Iconify did.' : ''].filter(Boolean).join(' ');
    };
    const referencesLine = (d) => {
        const refs = d.references_json || d.references || [];
        const note = lookupWords(d.references_lookup, refs.length);
        if (!refs.length && !note) return '';
        return `<p class="ic-compare-refs ic-draft-refs" data-lookup="${esc((d.references_lookup && d.references_lookup.status) || 'not_recorded')}">${refs.length ? `References: ${refs.map((r) => `<a href="${esc(r.preview)}" target="_blank" rel="noopener">${esc(r.setName)} · ${esc(r.name)} · ${esc(r.license)} · ${esc(rightsWords(r))}${r.source ? ` · via ${esc(r.source)}` : ''}</a>`).join(' · ')}` : ''}${note ? `<span>${esc(note)}</span>` : ''}</p>`;
    };
    const draftCard = (d, actions = '') => `<li class="ic-draft is-${esc(d.status)}"><div class="ic-draft-art"${d.solid_svg ? ' title="The line drawing, and its solid twin as the sites show it at 18 px and under"' : ''}>${svg(d.svg, 40)}${d.solid_svg ? solidSvg(d.solid_svg, 20) : svg(d.svg, 20)}</div><div class="ic-draft-t"><b>${esc(d.name)}</b>${actions && d.sentence ? `<span>${esc(d.sentence)}</span>` : ''}<small>${esc(d.status === 'draft' ? 'waiting for review' : d.status)}${d.model ? ` · ${esc(d.model)}` : ''}</small></div>${actions}${actions ? compare(d) : ''}</li>`;
    const reviewForm = (d) => `<div class="ic-draft-acts">${['approve', 'reject'].map((a) => `<form method="post" action="/icons/drafts/${esc(d.id)}/review"><input type="hidden" name="action" value="${a}"><button type="submit" class="ic-btn${a === 'approve' ? ' is-go' : ''}">${a === 'approve' ? 'Approve' : 'Reject'}</button></form>`).join('')}</div>`;
    const drawSec = `<section class="ic-sec" id="draw" aria-labelledby="ic-draw">
  <div class="ic-sec-head"><h2 id="ic-draw">Draw an icon</h2><p>Name it and say what it stands for. OpenVibe.AI draws a few candidates in this hand; each is checked before review. House rules: centre on the 24-unit grid, long side 18–20 units, 1/1.5/2/2.5-unit line weights, and 2.5-unit gaps so shapes stay clear at 16 px. Solids should stay under 2.6 times the line ink.</p></div>
  ${notice ? kit.notice({ kind: 'ok', text: notice }) : ''}${error ? kit.notice({ kind: 'error', text: error }) : ''}
  ${price ? `<p class="ic-price">${price.usd == null ? 'One AI run a draft' : Number(price.usd) === 0 ? `Free to draft${guest ? `; guests can draw ${guest.perDay} a day` : ''}` : `About $${Number(price.usd) < 0.0001 ? Number(price.usd).toFixed(6) : Number(price.usd) < 0.01 ? Number(price.usd).toFixed(4) : Number(price.usd).toFixed(2)} a draft`}<small>${esc(price.note || '')}${price.model ? ` Cheapest now: ${esc(price.model)}.` : ''} Prices before the draft, never after.</small></p>` : ''}
  <form class="ic-form" method="post" action="/icons/draft">
    <label><span>Name</span><input name="name" required pattern="[a-z][a-z0-9\\-]{1,31}" maxlength="32" placeholder="hot-tub" value="${esc(draw)}" autocomplete="off" spellcheck="false"></label>
    <label class="ic-grow"><span>What it stands for</span><input name="sentence" maxlength="200" placeholder="A tub with steam over it: a hot tub at a rental"></label>
    ${guest && guest.turnstile ? `<div class="cf-turnstile ic-human" data-sitekey="${esc(guest.turnstile)}" data-theme="auto" data-size="flexible"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : ''}
    ${waysHtml(ways, signedIn)}
    <button type="submit" class="ic-btn is-go">${kit.icon('spark')} Draw it</button>
  </form>
  ${drawing ? `<p class="ic-more ic-drawing" data-ic-drawing="${esc(drawing)}" role="status">${kit.icon('spark')} A coding agent is drawing it in Codes. This page shows the drafts when it is done.</p>
  <script>(() => { const el = document.querySelector('[data-ic-drawing]'); if (!el) return; const id = el.getAttribute('data-ic-drawing');
    const tick = async () => { try { const r = await fetch('/api/v1/glyphs/harness/' + encodeURIComponent(id), { credentials: 'same-origin' }); const j = await r.json();
      if (j.done) { location.replace('/icons?drafted=' + (j.kept || 0) + '#draw'); return; } el.lastChild.textContent = ' A coding agent is drawing it in Codes (' + (j.state || 'working') + '). This page shows the drafts when it is done.'; } catch (e) {}
      setTimeout(tick, 8000); }; setTimeout(tick, 4000); })();</script>` : ''}
  ${guest ? `<p class="ic-more">No account needed: you can draw ${guest.perDay} icon${guest.perDay === 1 ? '' : 's'} a day as a guest. <a href="/auth/login?next=${encodeURIComponent('/icons#draw')}">Sign in</a> to draw more and see your drafts on any device.</p>` : ''}
  ${mine.length ? `<h3>${guest ? 'Your drafts, on this browser' : 'Your drafts'}</h3><ul class="ic-drafts">${mine.map((d) => draftCard(d)).join('')}</ul>` : ''}
  ${reviewer ? `<h3>Waiting for review</h3>${drafts.length ? `<ul class="ic-drafts">${drafts.map((d) => draftCard(d, reviewForm(d))).join('')}</ul>` : '<p class="ic-more">Nothing waiting.</p>'}` : ''}
</section>`;

    const packs = [
        ['ov-glyphs-svg.zip', 'Every SVG', `${glyphs.NAMES.length} files and the licence, in a ZIP`],
        ...['ov-glyphs.woff2', 'ov-glyphs.ttf', 'ov-glyphs.otf', 'ov-glyphs.svg', 'ov-glyphs-font.css', 'ov-glyphs-fa.css'].map((f) => [f, ex.PACK[f].label, ex.PACK[f].about]),
    ];
    const get = `<section class="ic-sec" id="get" aria-labelledby="ic-get">
  <div class="ic-sec-head"><h2 id="ic-get">Get them all</h2><p>Free, MIT. The fonts carry every glyph at its own character (U+E001 up, never reused), so a document made with them keeps working. Each glyph&rsquo;s page makes a PNG at any size and colour.</p></div>
  <p class="ic-more"><a href="/icons/kit"><b>Make a kit</b></a>: a font with only the icons your site uses, from a few hundred bytes.</p>
  ${exportCheck()}
  <ul class="ic-packs">${packs.map(([f, label, about]) => `<li><a href="/icons/pack/${esc(f)}" download><b>${esc(label)}</b><small>${esc(about)}</small><code>${esc(f)}</code></a></li>`).join('')}</ul>
  ${stylesHtml(parity.report())}
</section>`;

    const use = `<section class="ic-sec" id="use" aria-labelledby="ic-use">
  <div class="ic-sec-head"><h2 id="ic-use">Use them</h2><p>Every OpenVibe site already shows them in place of Font Awesome&rsquo;s (the navbar loads the drop-in). Anyone else can too; it is open source (MIT).</p></div>
  <div class="ic-use">
    <div><h3>On any page</h3>${kit.snippet({ code: `<script src="${base}/ov-icon.js" defer></script>\n<ov-icon name="heart"></ov-icon>\n<ov-icon name="mic" size="16" label="Microphone"></ov-icon>`, id: 'ic-use-wc', label: 'Copy the HTML' })}<p class="ic-more">A web component: no sign-in, any framework. It follows the text&rsquo;s size and colour and turns solid when small.</p></div>
    <div><h3>In place of Font Awesome</h3>${kit.snippet({ code: `<script src="${base}/shared/ov-glyphs.js" defer></script>\n<!-- your <i class="ovg-fill" data-ov-icon="eye"> now shows the glyph -->`, id: 'ic-use-web', label: 'Copy the HTML' })}<p class="ic-more">Sizes, animations and transforms keep working: <a href="/icons/font-awesome-alternative">what keeps working</a>.</p></div>
    <div><h3>In React, Vue or Svelte</h3>${kit.snippet({ code: `npm i ${base}/icons/npm/openvibe-icons-react.tgz\n\nimport { Icon, BellIcon } from 'openvibe-icons-react';\n<Icon name="bell" size={16} />`, id: 'ic-use-npm', label: 'Copy' })}<p class="ic-more">No registry account: npm installs it from this site. <a href="/icons/npm/openvibe-icons-vue.tgz">Vue</a>, <a href="/icons/npm/openvibe-icons-svelte.tgz">Svelte</a> and <a href="/icons/npm/openvibe-icons.tgz">plain JavaScript</a> (<code>svg('bell', { size: 16 })</code>) the same way. Solid at 18 px and under, like the sites.</p></div>
    <div><h3>As a font</h3>${kit.snippet({ code: `<link rel="stylesheet" href="${base}/shared/ov-glyphs-font.css">\n<i class="ovi ovi-eye"></i>`, id: 'ic-use-font', label: 'Copy the HTML' })}</div>
    <div><h3>On a server</h3>${kit.snippet({ code: "const glyphs = require('openvibe-shared/glyphs');\n\nglyphs.svg('live', { size: 20 });   // a standalone SVG\nglyphs.fromFa('eye');                // 'eye' (a Font Awesome name works too)", id: 'ic-use-node', label: 'Copy the code' })}</div>
    <div><h3>Switching from another set?</h3><p class="ic-more">Font Awesome, Lucide, Material or MUI: <a href="/icons/migrate">paste your page</a> and see every icon with its OpenVibe twin. Their names work in <code>&lt;ov-icon name="lucide:settings"&gt;</code> too.</p></div>
    <div><h3>As data</h3>${kit.snippet({ code: `GET ${base}/api/v1/glyphs\nGET ${base}/api/v1/glyphs?names=heart,fa-gear\nGET ${base}/api/v1/glyphs/search?q=heart\nGET ${base}/api/v1/marks?q=twitch&set=icon,brand,ai,site\nGET ${base}/icons/brand/twitch.svg?color=brand&ground=circle\nGET ${base}/api/v1/glyphs/suggest?label=deep%20dive\nGET ${base}/api/v1/glyphs/<name>?style=thin|light|regular|bold|solid|duotone\nPOST ${base}/api/v1/glyphs/draft\nGET ${base}/icons/<name>.svg?style=auto|line|solid`, id: 'ic-use-api', label: 'Copy' })}</div>
  </div>
</section>`;

    const suggestSec = `<section class="ic-sec" id="suggest" aria-labelledby="ic-suggest">
  <div class="ic-sec-head"><h2 id="ic-suggest">Choose an icon for a button</h2><p>Type what the button says. The set&rsquo;s names and keywords answer first; for words that are new, a small model ranks the shortlist, and when nothing fits, draw one. The same API is <code>GET /api/v1/glyphs/suggest?label=</code>.</p></div>
  <form class="ic-suggest" data-ic-suggest-form>
    <label class="ic-grow"><span>Button label</span><input name="label" placeholder="Deep dive, add to cart, go live…" maxlength="120" autocomplete="off" data-ic-suggest-label></label>
    <button type="submit" class="ic-btn is-go">${kit.icon('spark')} Suggest</button>
  </form>
  <div class="ic-suggest-out" data-ic-suggest-out hidden></div>
</section>`;
    return layout({
        title: 'Free Icon Library & SVG Icons',
        description: `${glyphs.NAMES.length} icons in one hand, the OpenVibe mark's: search them, copy or download their SVG, use them in place of Font Awesome, and draw new ones with OpenVibe.AI.`,
        path: '/icons', active: '/icons', styles: ['css/icons.css'], scripts: ['js/icons.js', 'js/mark.js'], inlineStyles: [useCss()],
        body: `<article class="ic">${hero}${suggestSec}${browse}${get}${leftHtml}${drawSec}${use}</article>`,
    });
}

/**
 * Every style as a font (plan 147): one row a style with its three files, and what the parity check read from them:
 * how many of the glyphs the style's files draw at their code points (the least any of its files draws, never the size
 * of the set), which file falls short, or, when a file maps a glyph to an empty outline, that the style is incomplete and
 * which glyphs show nothing. When glyph-codepoints.json itself is short, it is named, not the fonts.
 */
function stylesHtml(check) {
    const cp = check.codepoints;
    const title = (st) => st[0].toUpperCase() + st.slice(1);
    const list = (names) => `${names.slice(0, 5).join(', ')}${names.length > 5 ? ', …' : ''}`;
    const cpNote = cp.ok ? '' : `glyph-codepoints.json ${[cp.missing.length ? `gives no code point to ${cp.missing.length} glyph${cp.missing.length === 1 ? '' : 's'} (${list(cp.missing)})` : '', cp.unique ? '' : 'gives two glyphs the same code point'].filter(Boolean).join(' and ')}.`;
    const broken = (f) => Boolean(f.error || f.missing.length || f.extra.length);
    const incomplete = (check.styles || []).filter((s) => s.blank.length);
    const head = check.ok
        ? `Every style draws all ${check.glyphs} glyphs at the same code points, read from the character maps and outlines of each WOFF2, TTF and OTF.`
        : [cpNote,
            check.fonts.some(broken) ? 'The files named below miss a glyph, carry a stray code point or could not be read.' : '',
            incomplete.length ? `Incomplete: ${incomplete.map((s) => `${title(s.style)} draws ${s.drawn} of ${check.glyphs}, and ${s.blank.length} of its characters map to an empty outline and show nothing`).join('; ')}.` : '',
            !check.fonts.length ? 'No font file was read.' : ''].filter(Boolean).join(' ');
    const rows = ex.FONT_STYLES.map((st) => {
        const files = ex.fontsOf(st);
        const read = check.fonts.filter((f) => f.style === st);
        const short = read.filter(broken);
        const least = read.length ? Math.min(...read.map((f) => f.drawn)) : 0;
        const blank = [...new Set(read.flatMap((f) => f.blank))];
        const off = !read.length || short.length || blank.length || least < check.glyphs;
        const note = !read.length ? 'not checked'
            : short.length ? short.map((f) => `${f.file}: ${f.error || [f.missing.length ? `${f.missing.length} missing` : '', f.extra.length ? `${f.extra.length} stray` : '', f.blank.length ? `${f.blank.length} blank` : ''].filter(Boolean).join(', ')}`).join('; ')
                : blank.length ? `incomplete: ${least} of ${check.glyphs} drawn, ${blank.length} blank (${list(blank)})`
                    : `${least} of ${check.glyphs}`;
        return `<li><b>${esc(title(st))}</b><span class="ic-style-files">${Object.entries(files).map(([x, f]) => `<a href="/icons/pack/${esc(f)}" download>${esc(x.toUpperCase())}</a>`).join('')}</span><small${off ? ' class="is-off"' : ''}>${esc(note)}</small></li>`;
    }).join('');
    return `<h3 id="ic-styles">Every style as a font</h3><p class="ic-more">${esc(head)} <a href="/api/v1/glyphs/parity">The check as data</a>.</p><ul class="ic-styles">${rows}</ul>`;
}

/** The registry as data (GET /api/v1/glyphs). */
function glyphsJson() {
    const fa = faByGlyph();
    return { count: glyphs.NAMES.length, glyphs: glyphs.NAMES.map((n) => ({ name: n, svg: glyphs.path(n), solid: glyphs.solid(n) || '', fa: fa.get(n) || [], by: glyphs.META[n].by })), fa: glyphs.FA };
}

/**
 * How to draw it (2026-11-16): the ways (methods.js) as a row of choices, and under them what each runs on, from
 * Exchange's models by kind and Codes' coding agents. A choice left on Auto lets AI pick the model for the task.
 */
function waysHtml(ways, signedIn) {
    if (!ways || !Array.isArray(ways.methods)) return '';
    // Shared's ov-forms turns each select into OpenVibe's own list (a menu, a sheet on a phone): the note is its second line.
    const opt = (list, label) => `<option value="">${label}</option>${(list || []).map((m) => `<option value="${esc(m.id)}"${m.note ? ` data-desc="${esc(m.note)}"` : ''}>${esc(m.name)}</option>`).join('')}`;
    const pick = (cls, label, name, list, first, title) => `<label data-ic-for="${cls}"><span>${label}</span><select name="${name}" data-ov-title="${esc(title)}"${(list || []).length > 8 ? ' data-ov-search="on"' : ''}>${opt(list, first)}</select></label>`;
    const methods = ways.methods.filter((m) => (signedIn || !m.signedIn) && m.available !== false);
    return `<fieldset class="ic-ways"><legend>How to draw it</legend>
    <div class="ic-way-list" role="radiogroup">${methods.map((m, i) => `<label class="ic-way"><input type="radio" name="method" value="${esc(m.id)}" data-what="${esc(m.what)}"${i === 0 ? ' checked' : ''}><span>${esc(m.name)}</span></label>`).join('')}</div>
    <p class="ic-way-what" data-ic-what aria-live="polite">${esc(methods[0] ? methods[0].what : '')}</p>
    ${signedIn ? `<div class="ic-way-picks">
      ${pick('write refine auto', 'Model', 'model', ways.models && ways.models.draw, 'Auto: AI picks for icons', 'The model that draws it')}
      ${pick('trace', 'Image model', 'image', ways.models && ways.models.image, 'Auto: AI picks for pictures', 'The model that paints it')}
      ${pick('harness', 'Coding agent', 'harness', ways.harnesses, 'Pick an agent', 'The coding agent that draws it')}
      ${pick('write refine trace auto harness', 'Judge', 'judge', ways.models && ways.models.vision, 'Geometry only', 'A vision model that orders the drawings')}
    </div>` : ''}
    <p class="ic-more">Models and prices are Exchange&rsquo;s (<a href="https://openvibe.exchange/models">openvibe.exchange</a>). Whatever draws it, every drawing is measured: a gear, a star or a heart has to come out exact.</p>
  </fieldset>
  <script>(() => { const f = document.currentScript.closest('form'); if (!f) return; const what = f.querySelector('[data-ic-what]');
    const show = () => { const c = f.querySelector('input[name=method]:checked'); const m = (c && c.value) || 'auto'; if (what && c) what.textContent = c.getAttribute('data-what');
      f.querySelectorAll('[data-ic-for]').forEach((el) => { el.hidden = !el.getAttribute('data-ic-for').split(' ').includes(m); }); };
    f.addEventListener('change', (e) => { if (e.target && e.target.name === 'method') show(); }); show(); })();</script>`;
}

module.exports = { iconsPage, glyphsJson, stillFontAwesome, waysHtml, stylesHtml };
