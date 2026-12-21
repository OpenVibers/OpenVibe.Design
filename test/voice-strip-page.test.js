'use strict';
/**
 * The voice-strip component page (/components?c=voice-strip): Chat's sidebar voice rows and the call strip
 * mounted over the messages, drawn as a live sample (Join/Leave are a demo toggle on this page only), with
 * its parts, states and phone/computer behaviour — the page the Chat voice build (OpenVibe.Chat#994) names.
 */
const assert = require('assert');
const { boot, check, done } = require('./helpers/boot');

(async () => {
    const t = await boot();
    try {
        await check('the voice-strip page draws the sidebar rows and the strip sample, with its anatomy', async () => {
            const { componentsPage } = require('../server/views/components');
            const html = componentsPage({ id: 'voice-strip' });
            assert.match(html, /Voice strip/, 'the component has its own page, not the first spec as a fallback');
            assert.match(html, /data-vs-join="lounge"/, 'a configured voice room draws a Join button');
            assert.match(html, /id="cp-vs-strip"/, 'the strip sample is in the page');
            assert.match(html, /Who is in it/, 'the occupants are part of the anatomy');
            assert.match(html, /nothing extra/, 'a server with no voice room renders neither, and the page says so');
            assert.match(html, /voice-strip\.js/, 'the sample toggle script is loaded');
        });

        await check('over HTTP the page answers and the neighbouring spec pages still answer', async () => {
            const mine = await t.get('/components?c=voice-strip');
            assert.strictEqual(mine.status, 200);
            assert.match(mine.text, /data-vs-join=/);
            const other = await t.get('/components?c=button');
            assert.strictEqual(other.status, 200);
            assert.match(other.text, /Buttons|button/i);
        });
    } finally { await t.close(); }
    done();
})().catch((e) => { console.error(e); process.exit(1); });
