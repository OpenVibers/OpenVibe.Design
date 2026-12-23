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
 */
const { FAMILY } = require('./compile');

/** The licence a face drawn from no base is offered under. */
const OWN_LICENSE = 'OFL-1.1';

/** The name a face gets when nothing else will do. */
const FALLBACK_NAME = 'New Face';

function refuse(code, detail) {
    return Object.assign(new Error(detail), { status: 422, code, detail });
}

/** A name as words: lower case, one space between, nothing else. */
function words(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Does the name carry this family's name, as whole words? "Inter Round" does, "Winter Sans" does not. */
function carries(name, family) {
    const n = words(name);
    const f = words(family);
    return Boolean(n && f) && (' ' + n + ' ').includes(' ' + f + ' ');
}

/** The library font a person or an agent named: by its slug ("roboto-slab") or by its family ("Roboto Slab"). */
async function findBase(fonts, asked) {
    const wanted = String(asked || '').trim().slice(0, 100);
    if (!wanted) return null;
    if (/^[a-z0-9-]{1,100}$/.test(wanted)) {
        const bySlug = await fonts.get(wanted).catch(() => null);
        if (bySlug) return bySlug;
    }
    const all = await fonts.list().catch(() => []);
    return all.find((f) => words(f.family) === words(wanted)) || null;
}

/** Why this name is not the face's own, or null when it is. */
function clash(name, base, library) {
    if (base && carries(name, base.family)) return base.family;
    const taken = library.find((f) => words(f.family) === words(name));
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

async function sourceFor({ fonts, base = null, name = null, prompt = '' } = {}) {
    const asked = String(base || '').trim();
    const found = asked ? await findBase(fonts, asked) : null;
    if (asked && !found) {
        throw refuse('typeface.base_not_open', '"' + asked.slice(0, 80) + '" is not in the open font library, so its licence cannot be passed on. '
            + 'Pick a base from openvibe.design/fonts, or leave the base out.');
    }
    const library = await fonts.list().catch(() => []);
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
    return {
        base: found,
        baseFamily: found ? found.family : null,
        baseNote: found ? 'Keep the letterforms of ' + found.family + ' (' + found.category + '), and change the style to the description above.' : null,
        license: found ? found.license : OWN_LICENSE,
        name: chosen,
    };
}

module.exports = { sourceFor, carries, nameFrom, OWN_LICENSE, FALLBACK_NAME };
