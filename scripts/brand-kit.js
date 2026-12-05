// The brand kit behind openvibe.design/brand#kit: renders OpenVibe's real mark (openvibe-shared/mark) into
// upload-ready pictures with headless Chrome, so profile pictures, logos and banners never drift from the mark.
//   node scripts/brand-kit.js [OUTDIR]   → OUTDIR/ov-*.png (default the system temp dir); default "vibe" look, plus
//   Winter variants for themes that pass a season live. The served files in public/brand/kit are these, renamed,
//   with the wide logos trimmed to the artwork (8 px margin) and the banners saved as JPEG (quality 90).
// The mark fills its frame (avatar mark ~92% of the square): rule "mark-fills-its-frame" (owner 12-05).
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const mark = require('openvibe-shared/mark');
const OUT = path.resolve(process.argv[2] || require('os').tmpdir());
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@700;800;900&family=Inter:wght@400;500;600&display=block">';

const THEMES = {
  vibe:   { bg1: '#0a0f18', bg2: '#101a33', glow: 'rgba(79,124,255,.38)', glow2: 'rgba(139,92,246,.30)', text: '#eef3ff', sub: '#a9b8d6', accent: '#4f7cff' },
  winter: { bg1: '#08111b', bg2: '#0d1926', glow: 'rgba(45,212,191,.30)', glow2: 'rgba(79,124,255,.30)', text: '#eaf4fb', sub: '#a3b9cc', accent: '#2dd4bf' },
};
const svg = (o = {}) => mark.svg({ form: 'pair', tone: 'brand', ...o });
const snow = (n, w, h) => Array.from({ length: n }, (_, i) => {
  const x = (i * 9301 + 49297) % 233280 / 233280 * w, y = (i * 4931 + 1777) % 133280 / 133280 * h, r = 1 + (i % 3);
  return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="#fff" opacity="${(0.12 + (i % 5) * 0.06).toFixed(2)}"/>`;
}).join('');

function bg(t, w, h, season) {
  return `background:
    radial-gradient(60% 70% at 22% 30%, ${t.glow}, transparent 70%),
    radial-gradient(55% 65% at 82% 75%, ${t.glow2}, transparent 70%),
    linear-gradient(140deg, ${t.bg1}, ${t.bg2});` + (season ? '' : '');
}

function page(w, h, body, css, transparent) {
  return `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>
  *{margin:0;box-sizing:border-box} html,body{width:${w}px;height:${h}px;overflow:hidden;${transparent ? 'background:transparent' : ''}}
  body{font-family:Nunito,sans-serif} ${css}</style></head><body>${body}</body></html>`;
}

const items = [];
for (const [name, t] of Object.entries(THEMES)) {
  const sfx = name === 'vibe' ? '' : '-' + name;
  const flakes = name === 'winter';
  // Square avatar (profile pictures, app icons): the mark on the theme's sky, safe inside a circle crop.
  items.push({ file: `ov-avatar${sfx}-1024.png`, w: 1024, h: 1024, html: page(1024, 1024,
    `<div class="s">${flakes ? `<svg class="fl" viewBox="0 0 1024 1024">${snow(60, 1024, 1024)}</svg>` : ''}<div class="m">${svg()}</div></div>`,
    `.s{width:1024px;height:1024px;${bg(t)};display:grid;place-items:center;position:relative}
     .fl{position:absolute;inset:0;width:100%;height:100%} .m{width:940px;height:940px;position:relative;filter:drop-shadow(0 10px 28px rgba(0,0,0,.45))} .m svg{width:100%;height:100%}`) });
  // Wide lockup on the sky (banners, headers): mark + www.OpenVibe.Network + line.
  for (const [w, h, tag] of [[1500, 500, 'banner-1500x500'], [1584, 396, 'banner-1584x396'], [1200, 630, 'card-1200x630'], [2560, 1440, 'banner-2560x1440']]) {
    const k = Math.min(h / 500, w / 1500);
    items.push({ file: `ov-${tag}${sfx}.png`, w, h, html: page(w, h,
      `<div class="s">${flakes ? `<svg class="fl" viewBox="0 0 ${w} ${h}">${snow(Math.round(w / 18), w, h)}</svg>` : ''}<div class="row"><div class="m">${svg()}</div><div><div class="n">OpenVibe<span>.Network</span></div><div class="t">One account. Every OpenVibe site.</div><div class="u">www.OpenVibe.Network</div></div></div></div>`,
      `.s{width:${w}px;height:${h}px;${bg(t)};display:grid;place-items:center;position:relative}
       .fl{position:absolute;inset:0;width:100%;height:100%}
       .row{display:flex;align-items:center;gap:${Math.round(28 * k)}px;position:relative}
       .m{width:${Math.round(320 * k)}px;height:${Math.round(320 * k)}px;filter:drop-shadow(0 ${Math.round(14 * k)}px ${Math.round(40 * k)}px rgba(0,0,0,.45))} .m svg{width:100%;height:100%}
       .n{font-weight:900;font-size:${Math.round(104 * k)}px;letter-spacing:-.02em;color:${t.text};line-height:1} .n span{color:${t.accent}}
       .t{font-family:Inter,sans-serif;font-weight:500;font-size:${Math.round(38 * k)}px;color:${t.sub};margin-top:${Math.round(14 * k)}px}
       .u{font-family:Inter,sans-serif;font-weight:600;font-size:${Math.round(30 * k)}px;color:${t.text};opacity:.75;margin-top:${Math.round(10 * k)}px;letter-spacing:.02em}`) });
  }
}
// Transparent marks and wide logos (Stripe/PayPal/app logos on their own backgrounds).
items.push({ file: 'ov-mark-1024-transparent.png', w: 1024, h: 1024, transparent: true, html: page(1024, 1024, `<div style="width:1024px;height:1024px;display:grid;place-items:center"><div style="width:1024px;height:1024px">${svg()}</div></div>`, '', true) });
for (const [tone, color, file] of [['ink', '#0f172a', 'ov-logo-wide-dark-text.png'], ['white', '#ffffff', 'ov-logo-wide-white-text.png']]) {
  items.push({ file, w: 1600, h: 400, transparent: true, html: page(1600, 400,
    `<div style="width:1600px;height:400px;display:flex;align-items:center;justify-content:center;gap:28px"><div style="width:400px;height:400px">${svg()}</div><div style="font-weight:900;font-size:220px;line-height:1;letter-spacing:-.03em;color:${color}">OpenVibe</div></div>`, '', true) });
}

const tmp = fs.mkdtempSync(path.join(OUT, '.tmp-'));
for (const it of items) {
  const f = path.join(tmp, 'p.html'); fs.writeFileSync(f, it.html);
  const args = ['--headless=new', '--hide-scrollbars', '--virtual-time-budget=6000', `--window-size=${it.w},${it.h}`, `--screenshot=${path.join(OUT, it.file)}`];
  if (it.transparent) args.push('--default-background-color=00000000');
  execFileSync('google-chrome', [...args, 'file://' + f], { stdio: 'ignore' });
  console.log(it.file);
}
fs.rmSync(tmp, { recursive: true, force: true });
