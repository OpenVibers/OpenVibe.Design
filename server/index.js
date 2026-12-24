'use strict';

/**
 * OpenVibe.Design — process entry. `node server/index.js` listens on PORT (5090) behind nginx (deploy/).
 * The Arena's job loop starts here, never under DESIGN_DRILL; the HTTP server, the loop, the JWKS refresher and
 * the database are what stop.
 */
const { createApp } = require('./app');
const { gracefulStop } = require('openvibe-sdk/service');
const { seedOfficial } = require('./elements/official');

// How long an idle keep-alive connection stays open: longer than a client's own idle limit, so the server
// never closes a connection just as it is reused (Node's 5 s default answered such a request with a reset). The test
// boot (test/helpers/boot.js) listens with the same value.
const KEEP_ALIVE_MS = 65_000;

/**
 * The process stop (openvibe-sdk/service): stop taking connections, drain the requests in flight, stop the Arena
 * loop, the JWKS refresher and the database, then exit. Exported so a test can inject `exit` and `signals: false`.
 */
function createLifecycle({ server, ctx, exit, signals } = {}) {
    return gracefulStop({
        name: 'OpenVibe.Design',
        server,
        deadlineExitCode: 0,
        exit,
        signals,
        deadlineMs: 10_000,
        close: [
            () => ctx.jobs.stop(),
            () => ctx.fonts.stop(),
            () => ctx.searchIndex.stop(),
            () => ctx.keys.client.stop(),
            () => ctx.s.close(),
        ],
    });
}

async function start() {
    const { app, ctx } = await createApp();
    const { config } = ctx;
    // The first official pack (LOOI), free and published by OpenVibe itself, once; a failure never blocks boot.
    await seedOfficial(ctx.gallery, ctx.log || console);
    // Socket activation (2026-10-31): systemd's .socket unit holds the listener across restarts, so a deploy
    // queues requests in the kernel instead of answering 502. Without the socket unit, the usual listen.
    const socketActivated = process.env.LISTEN_FDS === '1' && Number(process.env.LISTEN_PID) === process.pid;
    const server = app.listen(...(socketActivated ? [{ fd: 3 }] : [config.port, config.host]), () => {
        console.log(`[OpenVibe.Design] ${config.nodeEnv} on http://${config.host}:${config.port}, public ${config.baseUrl} (network ${config.networkUrl}, ai ${config.ai.url})`);
        // Load the Network's signing key now, not on the first sign-in, so /api/ready reports sign-in as it is.
        ctx.keys.ensure().catch(() => {});
        // Generate queued Arena rounds. DESIGN_DRILL=1 keeps the loop off (a test or a drill drives tick()).
        ctx.jobs.start();
        if (!config.drill) ctx.fonts.start();
        if (!config.drill && ctx.watch) ctx.watch.start();
        // The icon and theme pages in OpenVibe.Search: a sweep a minute after boot and every six hours.
        if (!config.drill) ctx.searchIndex.start();
        ctx.designs.resume().catch((err) => console.warn('[OpenVibe.Design] resume designs:', err.message));
        if (ctx.deepDive) ctx.deepDive.resume().catch((err) => console.warn('[OpenVibe.Design] resume deep dives:', err.message));
    });
    server.keepAliveTimeout = KEEP_ALIVE_MS;
    createLifecycle({ server, ctx });
    return { server, ctx };
}

if (require.main === module) {
    start().catch((err) => {
        console.error('[OpenVibe.Design] failed to start:', err);
        process.exit(1);
    });
}

module.exports = { start, createLifecycle, KEEP_ALIVE_MS };
