'use strict';
/**
 * /system: the design system in one map. Every reference page of openvibe.design, grouped the way a builder looks for
 * it (foundations, components, guidance, platforms), each with what it holds counted from the source that holds it.
 * The bar's System place opens it; More lists the same pages in the same order.
 *
 *   systemPage({ themes })   themes: the theme count (null when the catalogue did not answer: then no count shows)
 *   GROUPS                   the map, for the nav and tests
 */
const { layout, esc } = require('../render/layout');

const count = (fn) => { try { const n = fn(); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; } };

const glyphs = require('openvibe-shared/glyphs');
const G = { font: 'text', mark: 'heart', motion: 'wave', kit: 'layers', forms: 'sliders', loading: 'menu', progress: 'arrow-right', rules: 'clipboard', patterns: 'clipboard-check', prompt: 'chat', apps: 'computer', api: 'wave' };
const glyph = (name) => glyphs.svg(G[name] || name, { size: 24 });

function groups({ themes = null } = {}) {
    const n = {
        icons: count(() => require('openvibe-shared/glyphs').NAMES.length),
        formats: count(() => { const t = require('openvibe-shared/tokens').TARGETS; return Array.isArray(t) ? t.length : Object.keys(t).length; }),
        effects: count(() => require('./motion').EFFECTS.length),
        components: count(() => require('./components-list').GROUPS.reduce((s, g) => s + (Array.isArray(g[3]) ? g[3].length : 0), 0)),
        shapes: count(() => require('./loading').SHAPES.length),
        rules: count(() => require('../rules/register').RULES.length),
        patterns: count(() => require('../patterns/catalog').patterns.length),
        prompts: count(() => require('./prompts').list().length),
        // The web, Android and iOS: the platforms the tokens and components are drawn for.
        platforms: 3,
    };
    return [
        { id: 'foundations', title: 'Foundations', lede: 'What every interface is made of: colour, type, icons, the mark and how things move.', items: [
            { href: '/themes', name: 'Themes', n: themes, unit: 'themes', text: 'Colour, type and shape for every site at once, each checked for contrast.', glyph: 'palette' },
            { href: '/tokens', name: 'Tokens', n: n.formats, unit: 'formats', text: 'Any theme as CSS, Tailwind, Compose, SwiftUI, Flutter, Figma or DTCG.', glyph: 'code' },
            { href: '/fonts', name: 'Fonts', text: 'Typefaces and pairings that read well on every screen.', glyph: 'font' },
            { href: '/icons', name: 'Icons', n: n.icons, unit: 'icons', text: 'One line, one grid, in the text’s colour; draw new ones with AI.', glyph: 'shapes' },
            { href: '/brand', name: 'The mark', text: 'The Pair: its forms, sizes, motion and the rules for using it.', glyph: 'mark' },
            { href: '/motion', name: 'Motion', n: n.effects, unit: 'effects', text: 'One kit of effects and one set of curves, shared by every site.', glyph: 'motion' },
        ] },
        { id: 'components', title: 'Components', lede: 'The parts pages are built from, each the same on every site and specified for native apps.', items: [
            { href: '/components', name: 'Components', n: n.components, unit: 'parts', text: 'Each defined once: anatomy, states and roles, for the web, Compose and SwiftUI.', glyph: 'puzzle' },
            { href: '/kit', name: 'Kit', text: 'Every piece an OpenVibe page is made of, live, with the code to use it.', glyph: 'kit' },
            { href: '/forms', name: 'Forms', text: 'Fields, choices and errors that read the same on every site.', glyph: 'forms' },
            { href: '/loading', name: 'Loading', n: n.shapes, unit: 'shapes', text: 'Placeholders the size of what replaces them. Never a spinning ring.', glyph: 'loading' },
            { href: '/progress', name: 'Progress', text: 'Every state of an upload or a job, in words and one bar.', glyph: 'progress' },
            { href: '/uploader', name: 'Uploader', text: 'The shared file picker and queue: choose a file and keep going.', glyph: 'upload' },
        ] },
        { id: 'guidance', title: 'Guidance', lede: 'What we decided and what production taught us, so new work starts from it.', items: [
            { href: '/rules', name: 'Rules', n: n.rules, unit: 'rules', text: 'Every style, design and organization decision, with the day and the reason.', glyph: 'rules' },
            { href: '/patterns', name: 'Patterns', n: n.patterns, unit: 'patterns', text: 'Each with the bug that taught it, a live demo and native code.', glyph: 'patterns' },
            { href: '/prompts', name: 'Prompts', n: n.prompts, unit: 'prompts', text: 'Every instruction this site sends an AI model, word for word.', glyph: 'prompt' },
        ] },
        { id: 'platforms', title: 'Platforms', lede: 'Taking the system off this site: into apps, code and AI assistants.', items: [
            { href: '/native', name: 'Apps', n: n.platforms, unit: 'platforms', text: 'From the web to Android and iOS, without a frame: the road and the rules.', glyph: 'apps' },
            { href: '/developers', name: 'Developers', text: 'The API, MCP for AI assistants, and how to use any of it in your own app.', glyph: 'api' },
        ] },
    ];
}

// Columns that divide the cards (the even-grid pattern): six and three go three across, four and two go in twos.
const colsFor = (k) => (k % 3 === 0 ? 3 : 2);

function systemPage({ themes = null } = {}) {
    const gs = groups({ themes });
    const total = gs.reduce((s, g) => s + g.items.length, 0);
    const card = (x) => `<li><a class="ds-sys" href="${esc(x.href)}"><span class="ds-sys-ic">${glyph(x.glyph)}</span><span class="ds-sys-t"><b>${esc(x.name)}</b>${x.n ? `<em>${esc(x.n.toLocaleString('en-US'))} ${esc(x.unit)}</em>` : ''}</span><small>${esc(x.text)}</small></a></li>`;
    const body = `<article class="sy">
<header class="sy-hero"><p class="sy-eye">The system</p><h1 class="sy-h1">Everything OpenVibe is made of.</h1>
<p class="sy-lede">${total} references in four groups: the foundations, the components built on them, the rules and patterns that guide new work, and the ways to take it into your own app. The same parts are on every OpenVibe site.</p></header>
${gs.map((g) => `<section class="sy-group" id="${esc(g.id)}" aria-labelledby="sy-${esc(g.id)}-h"><div class="sy-head"><h2 id="sy-${esc(g.id)}-h">${esc(g.title)}</h2><p>${esc(g.lede)}</p></div><ul class="ds-system-grid sy-grid" style="--sy-cols:${colsFor(g.items.length)}">${g.items.map(card).join('')}</ul></section>`).join('')}
</article>`;
    return layout({
        title: 'OpenVibe Design System: Themes & UI Kit',
        description: 'Everything OpenVibe is made of: themes, tokens, fonts, icons, the mark and motion; components, the kit and forms; the rules and patterns; and apps and developer tools.',
        path: '/system',
        active: '/system',
        styles: ['css/rules.css'],
        body,
    });
}

module.exports = { systemPage, groups };
