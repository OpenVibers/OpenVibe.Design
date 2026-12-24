#!/usr/bin/env node
'use strict';
// The overlay lint on a real overlay file: an OBS scene, stinger or alert page, in one theme, over the synthetic scene.
//   node scripts/overlay-lint.js <theme> <scene|stinger|alert> <overlay.html|.css> [parts.json]
// parts.json lists the text parts to read: [{ "label", "text": "<selector>|<fallback>", "on": ["<selector>", …], "large"? }].
// Without it, the parts of Live's own /obs pages are used (scene.html and alerts.html); a selector that is gone is
// reported as unassessed, never passed. Prints the report as JSON; exits 1 when it fails or a part was not read.
const fs = require('fs');
const { lint, KINDS } = require('../server/overlays/lint');
const { findTheme } = require('../server/tokens/exports');

// The text parts of Live's /obs pages (OpenVibe.Live public/obs), by the selectors they draw with.
const PARTS = {
    scene: [
        { label: 'The heading', text: '.sc-h', on: ['body'], large: true },
        { label: 'The line under it', text: '.sc-sub', on: ['body'] },
        { label: 'The name pill', text: '.sc-who|body', on: ['.sc-who', 'body'] },
        { label: 'The countdown', text: '.sc-chip|body', on: ['.sc-chip', 'body'] },
        { label: 'The footer', text: '.sc-foot', on: ['body'] },
    ],
    alert: [
        { label: 'What happened', text: '.al-what', on: ['.al', 'body'] },
        { label: 'The name in it', text: '.al-what em', on: ['.al', 'body'] },
        { label: 'The message', text: '.al-msg', on: ['.al', 'body'] },
    ],
    stinger: [],
};

function main(argv) {
    const [themeId, kind, file, partsFile] = argv;
    if (!themeId || !KINDS.includes(kind) || !file) {
        process.stderr.write(`usage: overlay-lint.js <theme> <${KINDS.join('|')}> <overlay.html|.css> [parts.json]\n`);
        return 2;
    }
    const found = findTheme([], themeId);
    if (!found) { process.stderr.write(`no built-in theme "${themeId}"\n`); return 2; }
    const parts = partsFile ? JSON.parse(fs.readFileSync(partsFile, 'utf8')) : PARTS[kind];
    const report = lint({ kind, source: fs.readFileSync(file, 'utf8'), theme: found.theme, parts });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return report.ok ? 0 : 1;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main, PARTS };
