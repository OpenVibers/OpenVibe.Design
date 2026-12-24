'use strict';
// The test boot keeps an idle connection open as long as production does (server/index.js, KEEP_ALIVE_MS). With
// Node's 5 s default, a request a test sent after more than 5 s off HTTP could reuse the socket just as the server
// closed it, and fetch failed with ECONNRESET (icons.test.js went red on main this way, 12-24).
//   node test/boot-keep-alive.test.js
const assert = require('node:assert/strict');
const net = require('node:net');
const { boot, check, done } = require('./helpers/boot');
const { KEEP_ALIVE_MS } = require('../server/index');

const ask = (socket) => new Promise((resolve, reject) => {
    let got = '';
    const onData = (chunk) => { got += chunk; if (/\r\n\r\n/.test(got)) { off(); resolve(got); } };
    const onEnd = () => { off(); reject(new Error('the server closed the connection')); };
    const off = () => { socket.off('data', onData); socket.off('end', onEnd); socket.off('error', onEnd); };
    socket.on('data', onData); socket.once('end', onEnd); socket.once('error', onEnd);
    socket.write('GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n');
});

(async () => {
    const t = await boot();
    try {
        await check('an idle connection outlives Node\'s 5 s default, as in production', async () => {
            assert.ok(KEEP_ALIVE_MS > 5_000);
            const { port } = new URL(t.base);
            const socket = net.connect(Number(port), '127.0.0.1');
            socket.setEncoding('utf8');
            try {
                const first = await ask(socket);
                assert.match(first, new RegExp(`keep-alive: timeout=${KEEP_ALIVE_MS / 1000}`, 'i'), 'the server names production\'s idle limit');
                await new Promise((r) => setTimeout(r, 6_000));
                assert.ok(!socket.destroyed && socket.readyState === 'open', 'still open after 6 s idle');
                assert.match(await ask(socket), /^HTTP\/1\.1 /, 'the reused connection answers');
            } finally { socket.destroy(); }
        });
    } finally { await t.close(); }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
