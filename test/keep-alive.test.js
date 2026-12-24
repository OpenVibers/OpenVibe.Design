'use strict';
/**
 * The test servers do not close an idle connection on their own clock; only the client does, before it sends.
 *
 * icons.test.js went red on CI (Design #626, e884108): a test drew six at once in-process, keeping the process busy
 * past Node's 5 s keep-alive without a request, and the next POST went into a socket the app's test server reset at
 * that moment ("fetch failed", ECONNRESET). A server that closes idle sockets says so to the client as
 * `Keep-Alive: timeout=N`; with keepAliveTimeout 0 it sends no timeout, and the race is gone. The app's test server
 * and the Network, Bench and AI stand-ins (which the app itself calls with the same pooled fetch) are each checked.
 */
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const { startAi } = require('./helpers/ai');

const timeoutOf = (res) => (/timeout=\d+/.exec(String(res.headers.get('keep-alive') || '')) || [null])[0];

(async () => {
    const t = await boot();
    const ai = await startAi();
    try {
        await check('the app\'s test server never times out an idle connection under the client', async () => {
            const res = await t.get('/api/ready');
            assert.equal(timeoutOf(res), null);
            assert.equal(res.headers.get('connection'), 'keep-alive', 'the connection is still reused');
        });

        await check('nor do the Network, Bench and AI stand-ins the app calls', async () => {
            for (const [who, base] of [['Network', t.network.url], ['Bench', t.bench.url], ['AI', ai.url]]) {
                const res = await fetch(base + '/api/.well-known/jwks');
                await res.arrayBuffer();
                assert.equal(timeoutOf(res), null, who);
            }
        });
    } finally {
        await ai.close();
        await t.close();
    }
    done();
})();
