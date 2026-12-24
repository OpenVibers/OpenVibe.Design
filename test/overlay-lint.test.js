'use strict';
/**
 * The overlay lint (plan 288): a theme-derived stream overlay (an OBS scene, a stinger, an alert) is read from its own
 * CSS in the theme's exported colours. Its text is checked over the synthetic scene (stand-in stream frames) when the
 * overlay is see-through, and its motion against the budget: slow loops only, no flash, no spin, transform and
 * opacity only, a one-shot that settles in time, and a reduced-motion or Off rule.
 */
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { check, done } = require('./helpers/boot');
const { lint, colour, SCENE } = require('../server/overlays/lint');
const { findTheme } = require('../server/tokens/exports');

const vibe = findTheme([], 'vibe').theme;
const paper = findTheme([], 'paper').theme;

// A synthetic alert: see-through page, a card of the theme over the stream, the kit's motion, an Off rule.
const alert = (card = 88, extra = '') => `<!DOCTYPE html><html><head><style>
body { background: transparent !important; color: var(--text-primary, #000); }
.al { background: color-mix(in srgb, var(--bg-card, #fff) ${card}%, transparent); animation: alIn var(--ov-dur-4, .7s) var(--ov-ease-spring, ease) both; }
.al-msg { color: var(--text-primary, #000); }
@keyframes alIn { from { opacity: 0; transform: translateY(-2vw) scale(.92); } }
${extra}
@media (prefers-reduced-motion: reduce) { .al { animation: none; } }
</style></head><body><div class="al"><p class="al-msg">Ada followed</p></div></body></html>`;
const PARTS = [{ label: 'The message', text: '.al-msg', on: ['.al', 'body'] }];

(async () => {
    await check('a see-through alert is read over every frame of the synthetic scene, in the theme\'s own colours', async () => {
        const r = lint({ kind: 'alert', source: alert(), theme: vibe, parts: PARTS });
        assert.equal(r.verdict, 'pass', JSON.stringify(r));
        assert.equal(r.ok, true);
        assert.deepEqual(r.scene, SCENE.map((f) => f.id));
        const [msg] = r.contrast;
        assert.ok(SCENE.some((f) => f.id === msg.on), 'the weakest frame is named');
        // The fallback (#000 on #fff) would read 21:1 on a white frame too; the theme's own light text is what is read.
        assert.ok(msg.ratio >= 4.5 && msg.ratio < 21, `${msg.ratio}`);
        const light = lint({ kind: 'alert', source: alert(), theme: paper, parts: PARTS }).contrast[0];
        assert.notEqual(light.ratio, msg.ratio, 'a light theme is read in its own colours');
    });

    await check('a card too thin for the stream fails on the frame that breaks it', async () => {
        const r = lint({ kind: 'alert', source: alert(15), theme: vibe, parts: PARTS });
        assert.equal(r.verdict, 'fail');
        assert.equal(r.contrast[0].status, 'fail');
        assert.equal(r.contrast[0].on, 'white', 'light text over a white frame is the weakest');
        // A solid page needs no stand-in frame: it is read on the overlay itself.
        const solid = alert(88).replace('background: transparent !important', 'background: var(--bg-primary)');
        assert.equal(lint({ kind: 'scene', source: solid, theme: vibe, parts: PARTS }).contrast[0].on, 'overlay');
    });

    await check('motion: flashes, busy loops, spins and repainting loops fail; a slow transform drift passes', async () => {
        const extra = `
.flash { animation: blink 200ms linear infinite; } @keyframes blink { 50% { opacity: 0; } }
.busy { animation: bob 1s ease-in-out infinite; } @keyframes bob { to { transform: translateY(4px); } }
.spin { animation: turn 8s linear infinite; } @keyframes turn { to { transform: rotate(360deg); } }
.slide { animation: walk 9s linear infinite; } @keyframes walk { to { left: 40px; } }
.drift { animation: float 28s var(--ov-ease-in-out) infinite alternate; } @keyframes float { to { transform: translate(14vmax, 10vmax); } }`;
        const r = lint({ kind: 'alert', source: alert(88, extra), theme: vibe, parts: PARTS });
        const fails = (sel) => r.motion.findings.filter((f) => f.selector === sel && f.severity === 'fail').map((f) => f.id);
        assert.deepEqual(fails('.flash'), ['flash']);
        assert.deepEqual(fails('.busy'), ['busy-loop']);
        assert.deepEqual(fails('.spin'), ['spin']);
        assert.deepEqual(fails('.slide'), ['repaint']);
        assert.deepEqual(fails('.drift'), [], 'a slow drift of transform is fine');
        assert.ok(r.motion.findings.some((f) => f.selector === '.flash' && f.id === 'token' && f.severity === 'advice'), 'a hard-coded time is advice');
        assert.equal(r.verdict, 'fail');
    });

    await check('a stinger settles within its budget, a staggered part counts its delay, and moving needs a reduced rule', async () => {
        const stinger = `.wipe { animation: wipe 2.6s var(--ov-ease-out) both; } @keyframes wipe { from { transform: translateX(-100%); } }
.title { animation: rise var(--ov-dur-4) both; } .title:nth-child(3) { animation-delay: 1.9s; } @keyframes rise { from { opacity: 0; } }`;
        const r = lint({ kind: 'stinger', source: stinger, theme: vibe, parts: [] });
        const ids = r.motion.findings.filter((f) => f.severity === 'fail').map((f) => `${f.id}:${f.selector}`);
        assert.ok(ids.includes('slow:.wipe'), ids.join());
        const third = r.motion.findings.find((f) => f.selector === '.title:nth-child(3)');
        assert.ok(third && third.say.includes('2420 ms'), `the third title settles at 1.9 s + its own 520 ms: ${ids.join()}`);
        assert.ok(ids.includes('reduced-motion:null'), 'no reduced-motion rule');
        assert.equal(r.motion.reduced, false);
        const calm = lint({ kind: 'stinger', source: `${stinger} html[data-ov-motion=off] .wipe { animation: none; }`, theme: vibe, parts: [] });
        assert.equal(calm.motion.reduced, true, 'the network\'s Off switch counts');
        assert.equal(calm.motion.animations.find((a) => a.name === 'rise').durationMs, 520, 'the kit\'s --ov-dur-4');
    });

    await check('a part that cannot be read is unassessed, never a pass', async () => {
        const extra = '.sc-h { background: linear-gradient(120deg, #fff, #4f7cff); background-clip: text; color: transparent; }';
        const parts = [{ label: 'Gone', text: '.no-such', on: ['body'] }, { label: 'Gradient text', text: '.sc-h', on: ['body'], large: true }];
        const r = lint({ kind: 'scene', source: alert(88, extra), theme: vibe, parts });
        assert.deepEqual(r.contrast.map((c) => c.status), ['unassessed', 'unassessed']);
        assert.equal(r.contrast[1].need, 3, 'large text needs 3:1');
        assert.equal(r.verdict, 'partial');
        assert.equal(r.ok, false);
        const mixed = colour('color-mix(in srgb, #ff0000 50%, transparent)', new Map()).c;
        assert.deepEqual([mixed.r, mixed.a], [255, 0.5], 'color-mix with transparent keeps the colour and halves it');
    });

    await check('a flash is found however the CSS writes it: wrapped, guarded, after a statement, in longhand, counted', async () => {
        const blink = '@keyframes blink { 50% { opacity: 0; } }';
        const still = '@media (prefers-reduced-motion: reduce) { .x { animation: none; } }';
        const flashing = {
            'a no-preference query': `@media (prefers-reduced-motion: no-preference) { .x { animation: blink 200ms linear infinite; } } ${blink}`,
            'a :not(Off) guard': `html:not([data-ov-motion=off]) .x { animation: blink 200ms linear infinite; } ${blink} ${still}`,
            '@charset before it': `@charset "utf-8"; .x { animation: blink 200ms linear infinite; } ${blink} ${still}`,
            '@import before it': `@import url(fonts.css); .x { animation: blink 200ms linear infinite; } ${blink} ${still}`,
            'an @supports block': `@supports (display: grid) { .x { animation: blink 200ms linear infinite; } } ${blink} ${still}`,
            'an @layer block': `@layer base { .x { animation: blink 200ms linear infinite; } } ${blink} ${still}`,
            'longhands': `.x { animation-name: blink; animation-duration: 200ms; animation-iteration-count: infinite; } ${blink} ${still}`,
            'six counted repeats': `.x { animation: blink 200ms linear 6; } ${blink} ${still}`,
            'a staggered part made to loop': `.x { animation: blink 200ms both; } .x:nth-child(2) { animation-iteration-count: infinite; } ${blink} ${still}`,
        };
        for (const [how, source] of Object.entries(flashing)) {
            const r = lint({ kind: 'alert', source, theme: vibe, parts: [] });
            assert.equal(r.verdict, 'fail', `${how}: ${JSON.stringify(r.motion)}`);
            assert.ok(r.motion.findings.some((f) => f.id === 'flash'), `${how}: ${JSON.stringify(r.motion.findings)}`);
        }
        // The guarded and the no-preference forms honour the viewer's choice, so they need no other reduced rule.
        const guarded = lint({ kind: 'alert', source: flashing['a :not(Off) guard'].replace(still, ''), theme: vibe, parts: [] });
        assert.equal(guarded.motion.reduced, true);
        // Only Off stills: another value of the switch plays.
        const full = lint({ kind: 'alert', source: `html[data-ov-motion=full] .x { animation: blink 200ms infinite; } ${blink} ${still}`, theme: vibe, parts: [] });
        assert.ok(full.motion.findings.some((f) => f.id === 'flash'), JSON.stringify(full.motion));
        // A mixed rule stills only its Off selector.
        const mixed = lint({ kind: 'alert', source: `html[data-ov-motion=off] .y, .x { animation: blink 200ms infinite; } ${blink}`, theme: vibe, parts: [] });
        assert.deepEqual(mixed.motion.findings.filter((f) => f.id === 'flash').map((f) => f.selector), ['.x']);
        // Three repeats are allowed (no more than three flashes a second).
        const three = lint({ kind: 'alert', source: `.x { animation: blink 200ms linear 3; } ${blink} ${still}`, theme: vibe, parts: [] });
        assert.ok(!three.motion.findings.some((f) => f.id === 'flash'), JSON.stringify(three.motion.findings));
    });

    await check('a duration in the overlay\'s own variable counts, and animation: none is not motion', async () => {
        const slow = lint({ kind: 'alert', source: ':root { --in: 3s; } .x { animation: rise var(--in) both; } @keyframes rise { from { opacity: 0; } } @media (prefers-reduced-motion: reduce) { .x { animation: none; } }', theme: vibe, parts: [] });
        assert.ok(slow.motion.findings.some((f) => f.id === 'slow' && f.say.includes('3000 ms')), JSON.stringify(slow.motion));
        const none = lint({ kind: 'alert', source: '.x { animation: none; }', theme: vibe, parts: [] });
        assert.deepEqual(none.motion.findings, []);
        assert.equal(none.verdict, 'pass');
    });

    await check('text faded by opacity is unassessed, never read as solid', async () => {
        const source = 'body { background: transparent; } .c { background: #000000; } .m { color: #ffffff; }';
        const parts = [{ label: 'm', text: '.m', on: ['.c', 'body'] }];
        assert.equal(lint({ kind: 'alert', source, theme: vibe, parts }).contrast[0].status, 'pass');
        for (const faded of ['.m { opacity: .3; }', '.c { opacity: 30%; }', 'body { opacity: var(--dim); }']) {
            const c = lint({ kind: 'alert', source: `${source} ${faded}`, theme: vibe, parts }).contrast[0];
            assert.equal(c.status, 'unassessed', `${faded}: ${JSON.stringify(c)}`);
            assert.equal(c.ratio, null);
        }
        assert.equal(lint({ kind: 'alert', source: `${source} .m { opacity: 1; }`, theme: vibe, parts }).contrast[0].status, 'pass');
    });

    const STILL = '@media (prefers-reduced-motion: reduce) { * { animation: none; transition: none; } }';
    const RISE = '@keyframes rise { from { opacity: 0; } }';
    const BLINK = '@keyframes blink { 50% { opacity: 0; } }';
    const run = (source, kind = 'alert', parts = []) => lint({ kind, source, theme: vibe, parts });
    const ids = (r, severity) => r.motion.findings.filter((f) => f.severity === severity).map((f) => f.id);

    await check('a picture under the text or gradient text by its fill is unassessed, and !important wins the cascade', async () => {
        const parts = [{ label: 'm', text: '.m', on: ['.c'] }];
        // White text over a white gradient that sits on a black colour: the colour alone would read 21:1.
        for (const ground of ['.c { background-color: #000; background-image: linear-gradient(#fff, #fff); }',
            '.c { background-color: #000; background-image: url(card.png); }',
            '.c { background: url(card.png); background-color: #000; }']) {
            const c = run(`${ground} .m { color: #fff; }`, 'alert', parts).contrast[0];
            assert.equal(c.status, 'unassessed', `${ground}: ${JSON.stringify(c)}`);
        }
        assert.equal(run('.c { background-color: #000; background-image: none; } .m { color: #fff; }', 'alert', parts).contrast[0].status, 'pass');
        assert.equal(run('.c { background-image: url(x.png); background: #000; } .m { color: #fff; }', 'alert', parts).contrast[0].status, 'pass', 'the shorthand resets the picture');
        const fill = run('.c { background: #000; } .m { color: #fff; -webkit-text-fill-color: transparent; background: linear-gradient(#000, #111); -webkit-background-clip: text; }', 'alert', parts).contrast[0];
        assert.equal(fill.status, 'unassessed', JSON.stringify(fill));
        const important = run('.c { background: #000 !important; } .c { background: #fff; } .m { color: #fff; }', 'alert', parts).contrast[0];
        assert.deepEqual([important.status, important.ratio], ['pass', 21], JSON.stringify(important));
    });

    await check('a timing this cannot read is unassessed, not 0 ms: calc(), keyframes from elsewhere; a capital unit is read', async () => {
        const calc = run(`.x { animation: rise calc(2 * 1.5s) both; } ${RISE} ${STILL}`);
        assert.equal(calc.verdict, 'partial', JSON.stringify(calc.motion));
        assert.deepEqual(ids(calc, 'unassessed'), ['unread']);
        const delay = run(`.x { animation: rise 1s both; } .x:nth-child(2) { animation-delay: calc(3 * 1s); } ${RISE} ${STILL}`);
        assert.equal(delay.verdict, 'partial', JSON.stringify(delay.motion));
        const upper = run(`.x { animation: rise 3S both; } ${RISE} ${STILL}`);
        assert.ok(ids(upper, 'fail').includes('slow'), JSON.stringify(upper.motion));
        const elsewhere = run(`.x { animation: ovPulse 200ms 6; } ${STILL}`);
        assert.equal(elsewhere.verdict, 'partial', JSON.stringify(elsewhere.motion));
        const quoted = run(`.x { animation: "blink" 200ms 6; } @keyframes "blink" { 50% { opacity: 0; } } ${STILL}`);
        assert.ok(ids(quoted, 'fail').includes('flash'), JSON.stringify(quoted.motion));
    });

    await check('motion outside the <style> counts: style attributes, a linked or an imported sheet', async () => {
        const attr = run(`<html><head><style>${STILL}</style></head><body><div style="animation: blink 200ms linear infinite"></div></body></html>`, 'stinger');
        assert.equal(attr.verdict, 'fail', JSON.stringify(attr.motion));
        const stagger = run(`<html><style>.x { animation: rise 1s both; animation-delay: calc(var(--i) * 300ms); } ${RISE} ${STILL}</style><div class="x" style="--i: 9"></div></html>`);
        assert.equal(stagger.verdict, 'partial', JSON.stringify(stagger.motion));
        for (const source of ['<!DOCTYPE html><link rel="stylesheet" href="/stinger.css"><div class="x"></div>', '@import url("/stinger.css"); .y { color: red; }']) {
            const r = run(source, 'stinger');
            assert.equal(r.verdict, 'partial', `${source}: ${JSON.stringify(r.motion)}`);
            assert.ok(r.motion.findings.some((f) => f.id === 'unread' && f.say.includes('/stinger.css')), JSON.stringify(r.motion.findings));
        }
    });

    await check('a transition is held to the one-shot budget and needs a reduced rule', async () => {
        for (const t of ['.x { transition: opacity 5s; }', '.x { transition-property: opacity; transition-duration: 5s; }', '.x { transition: transform .2s, opacity 3s .5s; }']) {
            const r = run(`${t} ${STILL}`);
            assert.ok(ids(r, 'fail').includes('slow'), `${t}: ${JSON.stringify(r.motion)}`);
        }
        assert.equal(run(`.x { transition: none; } .y { transition: opacity var(--ov-dur-2) var(--ov-ease-out); } ${STILL}`).verdict, 'pass');
        assert.deepEqual(ids(run('.y { transition: opacity var(--ov-dur-2) var(--ov-ease-out); }'), 'fail'), ['reduced-motion']);
    });

    await check('a longhand that speeds up a loop, a counted visibility flash and an empty reduced block fail', async () => {
        const fast = run(`.x { animation: blink 5s linear infinite; } .x.fast { animation-duration: 200ms; } ${BLINK} ${STILL}`, 'scene');
        assert.deepEqual(fast.motion.findings.filter((f) => f.id === 'flash').map((f) => f.selector), ['.x.fast'], JSON.stringify(fast.motion));
        const hide = run(`.x { animation: hide 200ms 6; } @keyframes hide { 50% { visibility: hidden; } } ${STILL}`);
        assert.ok(ids(hide, 'fail').includes('flash'), JSON.stringify(hide.motion));
        for (const empty of ['@media (prefers-reduced-motion: reduce) {}', 'html[data-ov-motion=off] .x {}']) {
            const r = run(`.x { animation: rise 1s both; } ${RISE} ${empty}`);
            assert.deepEqual(ids(r, 'fail'), ['reduced-motion'], `${empty}: ${JSON.stringify(r.motion)}`);
        }
    });

    await check('the script lints a real overlay file and exits 1 when it fails', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-overlay-'));
        const script = path.join(__dirname, '..', 'scripts', 'overlay-lint.js');
        const run = (source, kind) => {
            const file = path.join(dir, `${kind}.html`);
            fs.writeFileSync(file, source);
            fs.writeFileSync(path.join(dir, 'parts.json'), JSON.stringify(PARTS));
            try { return { code: 0, out: execFileSync(process.execPath, [script, 'vibe', kind, file, path.join(dir, 'parts.json')], { encoding: 'utf8' }) }; } catch (e) { return { code: e.status, out: e.stdout }; }
        };
        const good = run(alert(), 'alert');
        assert.equal(good.code, 0);
        assert.equal(JSON.parse(good.out).verdict, 'pass');
        const bad = run(alert(15), 'alert');
        assert.equal(bad.code, 1);
        assert.equal(JSON.parse(bad.out).contrast[0].on, 'white');
        fs.rmSync(dir, { recursive: true, force: true });
    });
    done();
})();
