'use strict';
/**
 * Where a typeface the model draws may start from, what licence it is offered under and what it is called
 * (plan 289: evaluate reusable font authoring).
 *
 * Three rules, checked before a single model run is spent:
 *   - a base font must be in the open font library (server/fonts/catalog.js): a family the library does not
 *     carry ("Helvetica") has no licence we can pass on, so it is refused, not quietly labelled OFL
 *   - the new face is offered under the base's own licence (OFL stays OFL, UFL stays UFL, Apache stays Apache);
 *     with no base, it is the person's own drawing and is offered under the OFL, as before
 *   - the new face has a name of its own: not the base's family name (the OFL and the UFL keep that name for the
 *     original) and not the name of another font in the library. A name the person did not give is made from
 *     their words, with the base's name taken out.
 *
 *   sourceFor({ fonts, base, name, prompt }) -> { base, baseFamily, baseNote, license, name }   or throws a 422
 *   baseSource({ fonts, base })              -> { base, baseFamily, baseNote, license }        or throws a 422
 *
 * A library that cannot be read is not an empty library: the check answers 503 and no run is spent, rather than
 * passing a name it could not compare or calling an open base closed.
 */
const { FAMILY } = require('./compile');

/** The licence a face drawn from no base is offered under. */
const OWN_LICENSE = 'OFL-1.1';

/** The name a face gets when nothing else will do. */
const FALLBACK_NAME = 'New Face';

function refuse(code, detail) {
    return Object.assign(new Error(detail), { status: 422, code, detail });
}

/** The library could not be read: say so, and spend nothing. */
function unavailable() {
    const detail = 'The open font library could not be read just now, so the base and the name cannot be checked. Try again in a minute.';
    return Object.assign(new Error(detail), { status: 503, code: 'typeface.library_unavailable', detail });
}

/** The library, or a 503: never an empty list that lets every name through. */
async function libraryOf(fonts) {
    let all;
    try { all = await fonts.list(); } catch { throw unavailable(); }
    if (!Array.isArray(all)) throw unavailable();
    return all;
}

/** A name as words: lower case, one space between, nothing else. */
function words(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** A name's words, with a joined-up name taken apart first: "InterRounded" is "inter rounded". */
function parts(text) {
    return words(String(text || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2')).split(' ').filter(Boolean);
}

/**
 * Does the name carry this family's name, as whole words? "Inter Round" does, and so do "InterRounded" and
 * "RobotoSlab Soft" (the family written without its spaces, as in its PostScript name); "Winter Sans" does not.
 */
function carries(name, family) {
    const n = parts(name);
    const f = words(family).replace(/ /g, '');
    if (!n.length || !f) return false;
    for (let i = 0; i < n.length; i++) {
        let joined = '';
        for (let j = i; j < n.length && joined.length < f.length; j++) {
            joined += n[j];
            if (joined === f) return true;
        }
    }
    return false;
}

/** Is the name this family's name, spaces and case aside? "RobotoSlab" is "Roboto Slab". */
function same(name, family) {
    const n = words(name).replace(/ /g, '');
    return Boolean(n) && n === words(family).replace(/ /g, '');
}

/** The library font a person or an agent named: by its slug ("roboto-slab") or by its family ("Roboto Slab"). */
async function findBase(fonts, asked) {
    const wanted = String(asked || '').trim().slice(0, 100);
    if (!wanted) return null;
    if (/^[a-z0-9-]{1,100}$/.test(wanted)) {
        let bySlug;
        try { bySlug = await fonts.get(wanted); } catch { throw unavailable(); }
        if (bySlug) return bySlug;
    }
    const all = await libraryOf(fonts);
    return all.find((f) => words(f.family) === words(wanted)) || null;
}

/** Why this name is not the face's own, or null when it is. */
function clash(name, base, library) {
    if (base && carries(name, base.family)) return base.family;
    const taken = library.find((f) => same(name, f.family));
    return taken ? taken.family : null;
}

/** A name made from the person's words, with the base's name taken out. */
function nameFrom(prompt, base, library) {
    let tokens = String(prompt || '').replace(/[^A-Za-z0-9 .'-]/g, ' ').split(/\s+/).filter(Boolean);
    const family = base ? words(base.family).split(' ') : [];
    if (family.length) {
        const kept = [];
        for (let i = 0; i < tokens.length; i++) {
            const window = tokens.slice(i, i + family.length).map(words).join(' ');
            if (window === family.join(' ')) { i += family.length - 1; continue; }
            kept.push(tokens[i]);
        }
        tokens = kept;
    }
    const picked = tokens.slice(0, 4).join(' ').slice(0, 60).trim();
    if (!picked || !FAMILY.test(picked) || clash(picked, base, library)) return FALLBACK_NAME;
    return picked;
}

/** The base a face is drawn from, checked against the library, with the licence it passes on. */
async function baseSource({ fonts, base = null } = {}) {
    const asked = String(base || '').trim();
    const found = asked ? await findBase(fonts, asked) : null;
    if (asked && !found) {
        throw refuse('typeface.base_not_open', '"' + asked.slice(0, 80) + '" is not in the open font library, so its licence cannot be passed on. '
            + 'Pick a base from openvibe.design/fonts, or leave the base out.');
    }
    return {
        base: found,
        baseFamily: found ? found.family : null,
        baseNote: found ? 'Keep the letterforms of ' + found.family + ' (' + found.category + '), and change the style to the description above.' : null,
        license: found ? found.license : OWN_LICENSE,
    };
}

async function sourceFor({ fonts, base = null, name = null, prompt = '' } = {}) {
    const from = await baseSource({ fonts, base });
    const found = from.base;
    const library = await libraryOf(fonts);
    const given = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    let chosen;
    if (given) {
        if (!FAMILY.test(given)) throw refuse('typeface.name_invalid', 'A name is letters, digits, spaces, dots, dashes and apostrophes.');
        const taken = clash(given, found, library);
        if (taken) {
            throw refuse('typeface.name_taken', '"' + taken + '" is the name of ' + (found && taken === found.family ? 'the base font' : 'a font in the open library')
                + '. Give your typeface a name of its own.');
        }
        chosen = given;
    } else {
        chosen = nameFrom(prompt, found, library);
    }
    return { ...from, name: chosen };
}

module.exports = { sourceFor, baseSource, carries, nameFrom, OWN_LICENSE, FALLBACK_NAME };
