'use strict';
/**
 * The OpenVibe brand as one versioned family (plan 149): every file /brand offers (the mark's SVGs, the kit's
 * pictures, the motion, the brand face and the app icon), each with its content revision, its size in bytes and a
 * URL that carries that revision, plus one version for the whole family. A site, a script or a person can pin the
 * family, see exactly which bytes changed, and fetch each file at an address no CDN can serve stale.
 *
 *   family({ base })  { family, version, shared, mark, type, files: [{ name, kind, label, type, url, rev, bytes }] }
 *   svgRev(name)    the revision of one of the mark's SVG downloads (null for a name that is not one)
 *
 * Every revision is the first 10 hex of the SHA-256 of the bytes served (Design's own assets) or the revision
 * openvibe-shared already puts in its URL (the font and the app icon), so it changes exactly when the file does.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mark = require('openvibe-shared/mark');
const serve = require('openvibe-shared/serve');
const appIcons = require('openvibe-shared/app-icons');
const brand = require('./views/brand');
const { PUBLIC_DIR, asset, assetVersion } = require('./assets');

const SHARED_DIR = path.dirname(appIcons.DIR);
const SHARED_VERSION = require('openvibe-shared/package.json').version;
const TYPES = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webm: 'video/webm', mp4: 'video/mp4', woff2: 'font/woff2' };

const rev = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 10);
const typeOf = (name) => TYPES[path.extname(name).slice(1)] || 'application/octet-stream';
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return 0; } };

/** The revision of one of the mark's SVG downloads, from the exact bytes /brand/:file sends. */
function svgRev(name) {
    const svg = brand.file(name);
    return svg == null ? null : rev(svg);
}

/** A Design file under public/: its URL carries ?v=<rev>, which the static route answers as immutable. */
function own(rel, kind, label) {
    const name = path.basename(rel);
    return { name, kind, label, type: typeOf(name), url: asset(rel), rev: assetVersion(rel), bytes: sizeOf(path.join(PUBLIC_DIR, rel)) };
}

/** An openvibe-shared file, at the content-addressed /shared URL openvibe-shared itself hands out. */
function shared(url, name, kind, label) {
    const [file, query] = url.split('?');
    return { name, kind, label, type: typeOf(name), url, rev: new URLSearchParams(query).get('v'), bytes: sizeOf(path.join(SHARED_DIR, file.replace(/^\/shared\//, ''))) };
}

function family({ base = '' } = {}) {
    const at = String(base).replace(/\/+$/, '');
    const files = [
        ...brand.FILES.map((f) => {
            const svg = brand.file(f.name);
            const r = rev(svg);
            return { name: f.name, kind: 'mark', label: f.label, type: 'image/svg+xml', url: `/brand/${f.name}?v=${r}`, rev: r, bytes: Buffer.byteLength(svg) };
        }),
        ...brand.KIT.map(([file, label]) => own(`brand/kit/${file}`, 'kit', label)),
        ...brand.MOTION.map((m) => own(`brand/motion/${m.name}`, 'motion', `${m.label} (${m.note})`)),
        shared(serve.url('ov-brand.woff2'), 'ov-brand.woff2', 'font', 'The brand face: Nunito, Latin, 700 to 900'),
        shared(appIcons.url('network', 512), 'openvibe-app-icon-512.png', 'icon', 'App icon, 512 px'),
    ];
    // One version for the family: it changes when any file's bytes, name or address change, and only then.
    const version = rev(files.map((f) => `${f.name} ${f.rev} ${f.url}`).join('\n'));
    return {
        family: 'openvibe-brand',
        version,
        shared: SHARED_VERSION,
        mark: { source: 'openvibe-shared/mark', name: 'Pair', colors: { ...mark.COLORS }, forms: Object.keys(mark.FORMS || {}), heavyAtOrBelowPx: 22 },
        type: { names: { family: 'Nunito', weights: [800, 900], file: 'ov-brand.woff2' }, text: { family: 'Inter', fallback: 'system-ui' } },
        files: files.map((f) => ({ ...f, url: at + f.url })),
    };
}

module.exports = { family, svgRev };
