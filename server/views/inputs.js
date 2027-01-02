'use strict';
/**
 * /components/inputs: every input of openvibe-shared's forms on one page (plan INPUTS_DESIGN, asks 168 and 169,
 * 2027-01-02). Each kind live in each state, its HTML to copy and its settings to press. The kinds are the pinned
 * Shared's: one that its docs/forms.md does not name yet is not drawn, never an empty place.
 *
 *   inputsPage({ doc, version })
 */
const fs = require('node:fs');
const path = require('node:path');
const kit = require('openvibe-shared/kit');
const make = require('../../public/js/inputs-make');
const { layout, esc } = require('../render/layout');

const SHARED = path.dirname(require.resolve('openvibe-shared/package.json'));
let pinned = null;
/** The pinned Shared's forms docs and version, read once. */
function pinnedDocs() {
    if (pinned) return pinned;
    let doc = '';
    try { doc = fs.readFileSync(path.join(SHARED, 'docs', 'forms.md'), 'utf8'); } catch { /* no docs: the kinds of 4.109 */ }
    pinned = { doc, version: require('openvibe-shared/package.json').version };
    return pinned;
}

const FLAGS = [['filled', 'Filled'], ['end', 'At its end'], ['invalid', 'Error'], ['disabled', 'Off'], ['required', 'Required'], ['readonly', 'Read only'], ['native', 'The browser’s own']];
const tagOf = (k) => ({ field: k.type === 'textarea' ? '<textarea>' : `<input type="${k.type}">`, select: k.multiple ? '<select multiple>' : '<select>', check: k.role ? '<input type="checkbox" role="switch">' : '<input type="checkbox">', radio: '<input type="radio">' }[k.kind] || `<input type="${k.kind}">`);

function cell(k, [state, word]) {
    const why = (k.none || {})[state];
    if (why) return `<div class="in-cell in-none" data-in-state="${state}"><span class="in-state">${esc(word)}</span><p>${esc(why)}</p></div>`;
    const html = make.make(k, { ...make.STATE[state], id: `in-${k.id}-${state}`, ...(k.kind === 'check' ? {} : { label: word, pre: `${k.title}:` }) });
    return `<div class="in-cell" data-in-state="${state}">${k.kind === 'check' ? `<span class="in-state" aria-hidden="true">${esc(word)}</span>` : ''}${html}</div>`;
}

function maker(kinds) {
    const k = kinds.find((x) => x.id === 'number') || kinds[0];
    const shows = (set) => (k.set.includes(set) ? '' : ' hidden');
    const html = make.make(k, { id: `my-${k.id}`, filled: true });
    const nums = ['min', 'max', 'step'].map((a) => `<div class="ov-field"><label for="in-m-${a}">${a === 'min' ? 'Least' : a === 'max' ? 'Most' : 'Step'}</label><input id="in-m-${a}" name="${a}" type="number" value="${esc((k.attrs || {})[a] ?? '')}"></div>`).join('');
    return `<div class="in-make">
  <form class="in-make-set" id="in-maker" aria-label="Its settings">
    <div class="ov-field"><label for="in-m-kind">Kind</label><select id="in-m-kind" name="kind">${kinds.map((x) => `<option value="${esc(x.id)}"${x === k ? ' selected' : ''}>${esc(x.title)} · ${esc(tagOf(x))}</option>`).join('')}</select></div>
    <div class="ov-field"><label for="in-m-label">Label</label><input id="in-m-label" name="label" value="${esc(k.title)}" autocomplete="off"></div>
    <div class="ov-field" data-in-set="placeholder"${shows('placeholder')}><label for="in-m-ph">Placeholder</label><input id="in-m-ph" name="placeholder" value="${esc(k.ph || '')}" autocomplete="off"></div>
    <div class="in-make-nums" data-in-set="range"${shows('range')}>${nums}</div>
    <div class="in-make-flags">${FLAGS.map(([f, word]) => `<label data-in-set="${f}"${shows(f)}><input type="checkbox" role="switch" name="${f}"${f === 'filled' ? ' checked' : ''}> ${esc(word)}</label>`).join('')}</div>
  </form>
  <div class="in-make-out">
    <div class="in-make-live" id="in-m-live" aria-live="polite">${html}</div>
    ${kit.snippet({ code: html, id: 'in-m-code', label: 'Copy the HTML' })}
  </div>
</div>`;
}

function inputsPage({ doc, version } = pinnedDocs()) {
    const kinds = make.released(doc);
    const rows = kinds.map((k) => `<section class="in-kind" id="in-k-${esc(k.id)}" aria-labelledby="in-k-${esc(k.id)}-h">
  <h3 id="in-k-${esc(k.id)}-h">${esc(k.title)}<code>${esc(tagOf(k))}</code></h3>
  <div class="in-cells">${make.STATES.map((s) => cell(k, s)).join('')}</div>
</section>`).join('\n');
    const body = `<article class="fm in">
<header class="fm-hero">
  <p class="fm-eye"><a href="/components/registry">Components</a> · Inputs</p>
  <h1 class="fm-h1">Every input, live</h1>
  <p class="fm-lede">Each kind of input OpenVibe draws, in each of its states: empty, filled, in focus, wrong, off and at its end. Underneath each is the plain HTML input, which holds the value and works without script. On a phone a list rises from the bottom and every target is a finger wide; on a computer it opens under the field. Press the settings below and copy the HTML.</p>
  <div class="in-look" data-in-look hidden>${kit.seg({ name: 'in-look', label: 'Show it in', options: [['yours', 'Your theme'], ['vibe', 'Dark'], ['daylight', 'Light']], value: 'yours' })}</div>
</header>
<section class="fm-sec" id="in-states" aria-labelledby="in-states-h">
  <div class="fm-sec-head"><h2 id="in-states-h">Each kind in each state</h2><p>${kinds.length} kinds from openvibe-shared ${esc(version)}. Tab through them, or tap one. A new kind appears here when a Shared release names it in its forms docs.</p></div>
  <div class="in-grid">${rows}</div>
</section>
<section class="fm-sec" id="in-make" aria-labelledby="in-make-h">
  <div class="fm-sec-head"><h2 id="in-make-h">Make one</h2><p>Choose a kind, press its settings and copy the HTML. It is the markup the rows above are drawn from. A page adds nothing else: the navbar brings the look.</p></div>
  ${maker(kinds)}
</section>
<section class="fm-sec" aria-labelledby="in-rule-h">
  <div class="fm-sec-head"><h2 id="in-rule-h">The rule</h2><p><a href="/rules#inputs-are-ours">Inputs are ours</a>: plain HTML underneath, nothing off by a pixel, a phone and a computer each designed. The select, the menus and what each attribute does are on <a href="/forms">Forms</a>.</p></div>
</section>
</article>`;
    return layout({
        title: 'Every input, live: OpenVibe inputs',
        description: 'Every OpenVibe input in each state (empty, filled, focus, error, off, at its end), live, with its HTML to copy and its settings to press.',
        path: '/components/inputs', active: '/components', styles: ['css/forms.css', 'css/inputs.css'], scripts: ['js/inputs-make.js', 'js/inputs-page.js'],
        shared: ['ov-forms.js'], sharedStyles: ['ov-forms.css'], body,
    });
}

module.exports = { inputsPage, pinnedDocs };
