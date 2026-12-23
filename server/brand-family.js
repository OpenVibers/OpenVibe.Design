'use strict';
/**
 * The OpenVibe brand as one versioned family (plan 149): every file /brand offers (the mark's SVGs, the kit's
 * pictures, the motion, the brand face and the app icon), each with its content revision, its size in bytes and a
 * URL that carries that revision, plus one version for the whole family. A site, a script or a person can pin the
 * family, see exactly which bytes changed, and fetch each file at an address no CDN can serve stale.
 *
 *   family({ base })  { family, version, shared, mark, type, files: [{ name, kind, label, type, url, rev, bytes }] }
 *   svgRev(name)    the revision of one of the mark's SVG downloads (null for a name that is not one)
 *   zip({ base })   { name, bytes, version }: every file in the family plus family.json and a README, in one ZIP named
 *                   openvibe-brand-<version>.zip; built once per version and base, the same bytes every time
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
const { zipOf } = require('./glyphs/export');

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
    const file = path.join(PUBLIC_DIR, rel);
    return { name, kind, label, type: typeOf(name), url: asset(rel), rev: assetVersion(rel), bytes: sizeOf(file), read: () => fs.readFileSync(file) };
}

/** An openvibe-shared file, at the content-addressed /shared URL openvibe-shared itself hands out. */
function shared(url, name, kind, label) {
    const [rel, query] = url.split('?');
    const file = path.join(SHARED_DIR, rel.replace(/^\/shared\//, ''));
    return { name, kind, label, type: typeOf(name), url, rev: new URLSearchParams(query).get('v'), bytes: sizeOf(file), read: () => fs.readFileSync(file) };
}

/** Every file in the family, each with read() for its bytes (the ZIP's source; not part of the JSON). */
function entries() {
    return [
        ...brand.FILES.map((f) => {
            const svg = brand.file(f.name);
            const r = rev(svg);
            return { name: f.name, kind: 'mark', label: f.label, type: 'image/svg+xml', url: `/brand/${f.name}?v=${r}`, rev: r, bytes: Buffer.byteLength(svg), read: () => Buffer.from(svg) };
        }),
        ...brand.KIT.map(([file, label]) => own(`brand/kit/${file}`, 'kit', label)),
        ...brand.MOTION.map((m) => own(`brand/motion/${m.name}`, 'motion', `${m.label} (${m.note})`)),
        shared(serve.url('ov-brand.woff2'), 'ov-brand.woff2', 'font', 'The brand face: Nunito, Latin, 700 to 900'),
        shared(appIcons.url('network', 512), 'openvibe-app-icon-512.png', 'icon', 'App icon, 512 px'),
    ];
}

const zipName = (version) => `openvibe-brand-${version}.zip`;

function family({ base = '' } = {}) {
    const at = String(base).replace(/\/+$/, '');
    const files = entries().map(({ read, ...f }) => f);
    // One version for the family: it changes when any file's bytes, name or address change, and only then.
    const version = rev(files.map((f) => `${f.name} ${f.rev} ${f.url}`).join('\n'));
    return {
        family: 'openvibe-brand',
        version,
        shared: SHARED_VERSION,
        mark: { source: 'openvibe-shared/mark', name: 'Pair', colors: { ...mark.COLORS }, forms: Object.keys(mark.FORMS || {}), heavyAtOrBelowPx: 22 },
        type: { names: { family: 'Nunito', weights: [800, 900], file: 'ov-brand.woff2' }, text: { family: 'Inter', fallback: 'system-ui' } },
        zip: { name: zipName(version), url: `${at}/brand/${zipName(version)}` },
        files: files.map((f) => ({ ...f, url: at + f.url })),
    };
}

// Media is already packed, so it is stored as it is (level 0); text is deflated.
const PACKED = new Set(['.png', '.jpg', '.gif', '.webm', '.mp4', '.woff2']);
let zipped = null;

/** The whole family as one ZIP, named after its version: a folder per kind, family.json and a README at the top. */
function zip({ base = '' } = {}) {
    const fam = family({ base });
    const key = `${fam.version} ${base}`;
    if (zipped && zipped.key === key) return zipped.out;
    const dir = fam.zip.name.replace(/\.zip$/, '');
    const readme = `The OpenVibe brand, version ${fam.version} (openvibe-shared ${fam.shared})

mark/    the mark as SVG
kit/     profile pictures, logos and banners
motion/  the mark's intro as video, GIF and PNG
font/    the brand face: Nunito, Latin, 700 to 900
icon/    the app icon, 512 px

family.json lists every file with its revision, its size and an address that keeps these exact bytes.
Rules and code: ${fam.zip.url.replace(/\/[^/]+$/, '')}
`;
    const files = entries().map((f) => ({ name: `${dir}/${f.kind}/${f.name}`, data: f.read(), level: PACKED.has(path.extname(f.name)) ? 0 : 9 }));
    const bytes = zipOf([
        { name: `${dir}/README.txt`, data: readme },
        { name: `${dir}/family.json`, data: JSON.stringify(fam, null, 2) + '\n' },
        ...files,
    ]);
    const out = { name: fam.zip.name, version: fam.version, bytes };
    zipped = { key, out };
    return out;
}

module.exports = { family, svgRev, zip, zipName };
