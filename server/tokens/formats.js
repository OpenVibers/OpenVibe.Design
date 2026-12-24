'use strict';
/**
 * The compilers: the token set as the file one tool reads. Each takes the token document and writes the source text
 * for one format — no network, no disk, no state. Every format carries the same groups: the colours, the motion, the
 * corners, the spacing, sizes and type scale (scaleList), and the mark.
 *
 *   tokensJson(doc)     the DTCG document (JSON)
 *   css(doc)            :root { … } with every variable
 *   tailwind(doc)       a Tailwind preset (module.exports = { theme: { extend: { … } } })
 *   styleDictionary(doc) the Style Dictionary source
 *   swift(doc)          a Swift enum OVTokens (SwiftUI)
 *   kotlin(doc)         a Kotlin object OVTokens (Jetpack Compose)
 *   androidXml(doc)     an Android colors.xml
 */
const tokens = require('openvibe-shared/tokens');
const { MOTION, BRAND, colourList, radiusList, scaleList } = require('./kit');

const metaOf = (doc) => (doc && doc.$extensions && doc.$extensions['network.openvibe']) || { name: 'Theme', slug: 'theme', mode: 'dark' };
const camel = (path) => String(path).split('.').map((p, i) => (i ? p[0].toUpperCase() + p.slice(1) : p)).join('').replace(/[^A-Za-z0-9]/g, '');
// Android resource names: letters, digits and underscores only.
const snake = (path) => String(path).split('.').map((p) => p.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()).join('_');
const hex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();
// SwiftUI's Font.Weight for a CSS weight (100…900).
const SWIFT_WEIGHT = { 100: 'ultraLight', 200: 'thin', 300: 'light', 400: 'regular', 500: 'medium', 600: 'semibold', 700: 'bold', 800: 'heavy', 900: 'black' };
const cssValue = (s) => (s.type === 'fontWeight' ? String(s.n) : `${s.n}px`);

/** A colour as 0xAARRGGBB and as #RRGGBB (opaque) or #AARRGGBB (not): null when it cannot be read. */
function argb(value) {
    const c = tokens.parseColor(value);
    if (!c) return null;
    const a = Math.round(c.a * 255);
    return { opaque: c.a >= 1, argb: `${hex2(a)}${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`, rgb: `${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}` };
}

const CSS_NAME = /^--[a-z0-9-]{1,64}$/;
const CSS_COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([0-9.,\s%]+\)|hsla?\([0-9.,\s%deg]+\))$/i;

// Text for a comment: one line, no comment terminators, nothing XML would refuse.
const safe = (s) => String(s == null ? '' : s)
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/\*\//g, '* /')
    .replace(/--/g, '- -')
    .replace(/[^\x20-\x7e\u00a0-\uffff]/g, '')
    .trim()
    .slice(0, 160);

const header = (doc, kind) => {
    const m = metaOf(doc);
    const line = `${safe(m.name)} (${m.mode === 'light' ? 'light' : 'dark'}) — OpenVibe design tokens, from openvibe.design. Regenerate instead of editing.`;
    return kind === 'xml' ? `<!-- ${line} -->` : `// ${line}`;
};

/** The DTCG document, as JSON. */
function tokensJson(doc) {
    return `${JSON.stringify(doc, null, 2)}\n`;
}

/** :root { … } — the theme's colours by the network's own names, the kit's motion, the mark's colours. */
function css(doc) {
    const m = metaOf(doc);
    const lines = [];
    lines.push(`    /* the theme's colours */`);
    // A community theme's values reach a stylesheet people paste: only a custom property's name and a colour pass.
    for (const c of colourList(doc)) if (CSS_NAME.test(c.css) && CSS_COLOUR.test(String(c.value))) lines.push(`    ${c.css}: ${c.value};`);
    lines.push(`    /* the kit's motion (openvibe-shared/ov-fx) */`);
    for (const d of MOTION.durations) lines.push(`    ${d.css}: ${d.ms}ms;`);
    for (const e of MOTION.easings) lines.push(`    ${e.css}: cubic-bezier(${e.value.join(', ')});`);
    lines.push(`    /* the kit's shape (openvibe-shared kit.css) */`);
    for (const r of radiusList(doc)) lines.push(`    ${r.css}: ${r.px}px;`);
    lines.push(`    /* the kit's spacing, sizes and type (openvibe-shared/tokens) */`);
    for (const sc of scaleList(doc)) lines.push(`    ${sc.css}: ${cssValue(sc)};`);
    lines.push(`    /* the mark */`);
    for (const b of BRAND) lines.push(`    ${b.css}: ${b.value};`);
    lines.push(`    color-scheme: ${m.mode === 'light' ? 'light' : 'dark'};`);
    return `/* ${safe(m.name)} (${m.mode === 'light' ? 'light' : 'dark'}) — OpenVibe design tokens, from openvibe.design. Regenerate instead of editing. */\n:root {\n${lines.join('\n')}\n}\n`;
}

/** A Tailwind preset: the colours, the durations and the curves, under theme.extend. */
function tailwind(doc) {
    const colors = {};
    for (const c of colourList(doc)) {
        const parts = c.path.replace(/^color\./, '').split('.');
        let o = colors;
        for (const p of parts.slice(0, -1)) o = o[p] || (o[p] = {});
        o[parts[parts.length - 1]] = c.value;
    }
    for (const b of BRAND) {
        colors.brand = colors.brand || {};
        colors.brand[b.id] = b.value;
    }
    const transitionDuration = {};
    for (const d of MOTION.durations) transitionDuration[d.id] = `${d.ms}ms`;
    const transitionTimingFunction = {};
    for (const e of MOTION.easings) transitionTimingFunction[e.id] = `cubic-bezier(${e.value.join(', ')})`;
    const borderRadius = {};
    for (const r of radiusList(doc)) borderRadius[`ov-${r.id}`] = `${r.px}px`;
    // spacing: space.* by its own name and size.* as ov-tap…; fontSize and fontWeight: the type scale.
    const spacing = {};
    const fontSize = {};
    const fontWeight = {};
    for (const sc of scaleList(doc)) {
        const id = sc.path.split('.').pop();
        if (sc.path.startsWith('space.')) spacing[id] = cssValue(sc);
        else if (sc.path.startsWith('size.')) spacing[`ov-${id}`] = cssValue(sc);
        else if (sc.path.startsWith('type.size.')) fontSize[id] = cssValue(sc);
        else if (sc.path.startsWith('type.weight.')) fontWeight[id] = cssValue(sc);
    }
    const config = { theme: { extend: { colors, transitionDuration, transitionTimingFunction, borderRadius, spacing, fontSize, fontWeight } } };
    return `${header(doc, 'js')}\nmodule.exports = ${JSON.stringify(config, null, 4)};\n`;
}

/** The Style Dictionary source: value and type for every token, under its path. */
function styleDictionary(doc) {
    const out = {};
    const put = (obj, path, leaf) => {
        const parts = String(path).split('.');
        let o = obj;
        for (const p of parts.slice(0, -1)) o = o[p] || (o[p] = {});
        o[parts[parts.length - 1]] = leaf;
    };
    for (const c of colourList(doc)) put(out, c.path, { value: c.value, type: 'color', description: c.description });
    for (const d of MOTION.durations) put(out, `motion.duration.${d.id}`, { value: `${d.ms}ms`, type: 'duration', description: d.description });
    for (const e of MOTION.easings) put(out, `motion.easing.${e.id}`, { value: e.value.slice(), type: 'cubicBezier', description: e.description });
    for (const r of radiusList(doc)) put(out, `shape.radius.${r.id}`, { value: `${r.px}px`, type: 'dimension', description: r.description });
    for (const sc of scaleList(doc)) put(out, sc.path, { value: sc.type === 'fontWeight' ? sc.n : cssValue(sc), type: sc.type, description: sc.description });
    for (const b of BRAND) put(out, `brand.${b.id}`, { value: b.value, type: 'color', description: b.description });
    return `${JSON.stringify(out, null, 2)}\n`;
}

/** SwiftUI: an enum OVTokens of colours (from hex) and the kit's motion (TimeInterval, in seconds). */
function swift(doc) {
    const m = metaOf(doc);
    const lines = [];
    lines.push(header(doc, 'swift'));
    lines.push('import SwiftUI');
    lines.push('');
    lines.push('extension Color {');
    lines.push('    /// A colour from a 0xAARRGGBB literal (opaque when the alpha byte is FF).');
    lines.push('    init(hex: UInt32) {');
    lines.push('        self.init(.sRGB,');
    lines.push('                  red: Double((hex >> 16) & 0xFF) / 255,');
    lines.push('                  green: Double((hex >> 8) & 0xFF) / 255,');
    lines.push('                  blue: Double(hex & 0xFF) / 255,');
    lines.push('                  opacity: Double((hex >> 24) & 0xFF) / 255)');
    lines.push('    }');
    lines.push('}');
    lines.push('');
    lines.push(`/// OpenVibe's tokens for ${safe(m.name)} (${m.mode === 'light' ? 'light' : 'dark'}).`);
    lines.push('public enum OVTokens {');
    for (const c of colourList(doc)) {
        const a = argb(c.value);
        if (!a) continue;
        lines.push(`    /// ${safe(c.description)}`);
        lines.push(`    public static let ${camel(c.path.replace(/^color\./, ''))} = Color(hex: 0x${a.argb})`);
    }
    for (const d of MOTION.durations) {
        lines.push(`    /// The kit's motion: ${d.css} (${d.ms} ms).`);
        lines.push(`    public static let ${d.name}: TimeInterval = ${d.ms / 1000}`);
    }
    for (const e of MOTION.easings) {
        lines.push(`    /// The kit's motion: ${e.css}.`);
        lines.push(`    public static let ${e.name} = Animation.timingCurve(${e.value.join(', ')})`);
    }
    for (const r of radiusList(doc)) {
        lines.push(`    /// The kit's shape: ${r.css}, ${safe(r.description).toLowerCase()}.`);
        lines.push(`    public static let ${r.name}: CGFloat = ${r.px}`);
    }
    for (const sc of scaleList(doc)) {
        lines.push(`    /// ${safe(sc.description)}: ${sc.css}.`);
        lines.push(sc.type === 'fontWeight'
            ? `    public static let ${sc.name}: Font.Weight = .${SWIFT_WEIGHT[sc.n]}`
            : `    public static let ${sc.name}: CGFloat = ${sc.n}`);
    }
    for (const b of BRAND) {
        lines.push(`    /// ${safe(b.description)}`);
        lines.push(`    public static let ${b.name} = Color(hex: 0x${argb(b.value).argb})`);
    }
    lines.push('}');
    return `${lines.join('\n')}\n`;
}

/** Jetpack Compose: an object OVTokens of colours (Color(0xFF…)) and the kit's motion (milliseconds). */
function kotlin(doc) {
    const m = metaOf(doc);
    const lines = [];
    lines.push(header(doc, 'kotlin'));
    lines.push('package network.openvibe.tokens');
    lines.push('');
    lines.push('import androidx.compose.animation.core.CubicBezierEasing');
    lines.push('import androidx.compose.ui.graphics.Color');
    lines.push('import androidx.compose.ui.text.font.FontWeight');
    lines.push('import androidx.compose.ui.unit.dp');
    lines.push('import androidx.compose.ui.unit.sp');
    lines.push('');
    lines.push(`/** OpenVibe's tokens for ${safe(m.name)} (${m.mode === 'light' ? 'light' : 'dark'}). */`);
    lines.push('object OVTokens {');
    for (const c of colourList(doc)) {
        const a = argb(c.value);
        if (!a) continue;
        lines.push(`    /** ${safe(c.description)} */`);
        lines.push(`    val ${camel(c.path.replace(/^color\./, ''))} = Color(0x${a.argb})`);
    }
    for (const d of MOTION.durations) {
        lines.push(`    /** The kit's motion: ${d.css} (${d.ms} ms). */`);
        lines.push(`    const val ${d.name} = ${d.ms}L`);
    }
    for (const e of MOTION.easings) {
        lines.push(`    /** The kit's motion: ${e.css}. */`);
        lines.push(`    val ${e.name} = CubicBezierEasing(${e.value.map((n) => `${n}f`).join(', ')})`);
    }
    for (const r of radiusList(doc)) {
        lines.push(`    /** The kit's shape: ${r.css}, ${safe(r.description).toLowerCase()}. */`);
        lines.push(`    val ${r.name} = ${r.px}.dp`);
    }
    for (const sc of scaleList(doc)) {
        lines.push(`    /** ${safe(sc.description)}: ${sc.css}. */`);
        lines.push(`    val ${sc.name} = ${sc.type === 'fontWeight' ? `FontWeight(${sc.n})` : `${sc.n}.${sc.unit}`}`);
    }
    for (const b of BRAND) {
        lines.push(`    /** ${safe(b.description)} */`);
        lines.push(`    val ${b.name} = Color(0x${argb(b.value).argb})`);
    }
    lines.push('}');
    return `${lines.join('\n')}\n`;
}

/** Android: a colors.xml. */
function androidXml(doc) {
    const m = metaOf(doc);
    const lines = [];
    lines.push('<?xml version="1.0" encoding="utf-8"?>');
    lines.push(header(doc, 'xml'));
    lines.push('<resources>');
    for (const c of colourList(doc)) {
        const a = argb(c.value);
        if (!a) continue;
        lines.push(`    <!-- ${safe(c.description)} -->`);
        lines.push(`    <color name="ov_${snake(c.path.replace(/^color\./, ''))}">#${a.opaque ? a.rgb : a.argb}</color>`);
    }
    for (const b of BRAND) {
        lines.push(`    <!-- ${safe(b.description)} -->`);
        lines.push(`    <color name="ov_brand_${b.id}">#${argb(b.value).rgb}</color>`);
    }
    for (const r of radiusList(doc)) {
        lines.push(`    <!-- The kit's shape: ${safe(r.description).toLowerCase()} -->`);
        lines.push(`    <dimen name="ov_radius_${r.id}">${r.px}dp</dimen>`);
    }
    for (const sc of scaleList(doc)) {
        lines.push(`    <!-- ${safe(sc.description)} -->`);
        lines.push(sc.type === 'fontWeight'
            ? `    <integer name="ov_${snake(sc.path)}">${sc.n}</integer>`
            : `    <dimen name="ov_${snake(sc.path)}">${sc.n}${sc.unit}</dimen>`);
    }
    lines.push('</resources>');
    return `${lines.join('\n')}\n`;
}

module.exports = { tokensJson, css, tailwind, styleDictionary, swift, kotlin, androidXml, argb };
