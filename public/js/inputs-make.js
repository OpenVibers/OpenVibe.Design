// /components/inputs: every input of openvibe-shared's forms as the plain HTML a page writes. One builder for the
// server (each kind in each state) and the browser (the maker), so what is drawn is what is copied.
(function (root) {
    'use strict';
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var STATES = [['empty', 'Empty'], ['filled', 'Filled'], ['focus', 'Focus'], ['error', 'Error'], ['off', 'Off'], ['end', 'At its end']];
    var F = ['filled', 'end', 'invalid', 'disabled', 'required', 'readonly', 'native', 'placeholder'];
    var C = ['filled', 'end', 'invalid', 'disabled', 'required', 'native'];
    var field = function (id, title, type, ph, val, bad, err, long, attrs, doc, more) {
        var k = { id: id, title: title, kind: 'field', type: type, ph: ph, val: val, bad: bad, err: err, long: long, attrs: attrs || {}, doc: doc || null, set: F };
        for (var m in more || {}) k[m] = more[m];
        return k;
    };
    // doc: what the pinned Shared's docs/forms.md says once a kind is released; null is there since 4.109 (select, boxes,
    // sliders, file) or 4.466 (colour). A kind whose words are not in the docs is not drawn at all.
    var KINDS = [
        field('text', 'Name', 'text', 'Your name', 'Ada', 'A', 'At least two letters', 'Augusta Ada King, Countess of Lovelace', { minlength: 2, maxlength: 40, autocomplete: 'off' }),
        field('search', 'Search', 'search', 'Search themes', 'warm', '', 'Type a word first', 'dark themes with a warm accent for long nights', { maxlength: 60 }),
        field('number', 'Amount', 'number', '', '12', '80', 'At most 50', '50', { min: 1, max: 50, step: 1 }, 'type="number"', { set: F.concat(['range']) }),
        field('email', 'Email', 'email', 'you@example.com', 'ada@example.com', 'ada@', 'Add the part after @', 'augusta.ada.king.countess@lovelace.example.com', { autocomplete: 'off' }, 'type="email"'),
        field('password', 'Password', 'password', '', 'correct horse', 'abc', 'At least 8 characters', 'correct horse battery staple', { minlength: 8, autocomplete: 'new-password' }, 'type="password"'),
        field('date', 'Day', 'date', '', '2027-01-08', '', 'Pick a day', '2027-12-31', { min: '2027-01-01', max: '2027-12-31' }, 'type="date"'),
        field('time', 'Time', 'time', '', '20:00', '', 'Pick a time', '23:30', { min: '08:00', max: '23:30', step: 1800 }, 'type="time"'),
        field('textarea', 'Note', 'textarea', 'Anything it should know', 'Bring the long cable.', '', 'Say a few words', 'Bring the long cable, the spare battery, both microphones and the stand that folds flat.', { rows: 2, maxlength: 90 }, '<textarea'),
        { id: 'select', title: 'How often', kind: 'select', opts: ['Hourly', 'Daily', 'Weekly', 'Every second Tuesday, after the last stream ends'], err: 'Choose how often', set: C },
        { id: 'multiple', title: 'Show on', kind: 'select', multiple: true, opts: ['Live', 'Chat', 'Codes', 'Games', 'Space'], err: 'Choose one site or more', set: C },
        { id: 'checkbox', title: 'Tell me when it ships', kind: 'check', long: 'Tell me when it ships, and once more the day before it closes for the year', err: 'Say yes to go on', set: C },
        { id: 'switch', title: 'Burn after reading', kind: 'check', role: 'switch', long: 'Burn it after reading, and forget who opened it and when', err: 'Turn it on to go on', set: C },
        { id: 'radio', title: 'Access', kind: 'radio', opts: ['Ask first', 'Full access'], long: 'Full access, and tell me afterwards what it did', err: 'Choose one', set: C },
        { id: 'range', title: 'Volume', kind: 'range', attrs: { min: 0, max: 100, step: 1 }, val: 64, set: ['filled', 'end', 'disabled', 'native', 'range'], none: { empty: 'Never empty: it starts at its least', error: 'Always a number it can hold' } },
        { id: 'file', title: 'A picture', kind: 'file', err: 'Add a picture', set: ['invalid', 'disabled', 'required', 'native'], none: { filled: 'Only a person can choose a file', end: 'No end: one file or, with multiple, many' } },
        { id: 'color', title: 'Accent', kind: 'color', val: '#7a4ddb', long: '#ffffff', set: ['filled', 'end', 'disabled', 'native'], none: { empty: 'Never empty: a colour is always set', error: 'Always a colour' } },
    ];
    var byId = function (id) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i].id === id) return KINDS[i]; return null; };
    // What a state asks of the builder; a kind that has no such state says why instead (k.none).
    var STATE = { empty: {}, filled: { filled: true }, focus: { filled: true }, error: { invalid: true, required: true }, off: { filled: true, disabled: true }, end: { end: true } };
    var attrs = function (o) { var s = ''; for (var a in o) if (o[a] !== '' && o[a] != null && o[a] !== false) s += o[a] === true ? ' ' + a : ' ' + a + '="' + esc(o[a]) + '"'; return s; };

    /** The HTML for kind k with settings s: { id, label, pre, filled, end, invalid, disabled, required, readonly, native, placeholder, min, max, step }. */
    function make(k, s) {
        s = s || {};
        var id = s.id || k.id, lab = (s.pre ? '<span class="dv-visually-hidden">' + esc(s.pre) + ' </span>' : '') + esc(s.label || k.title);
        var bad = !!(s.invalid && k.err), on = !bad && !!(s.filled || s.end);  // wrong is never also filled in
        var flags = { required: !!s.required, disabled: !!s.disabled, 'aria-invalid': bad ? 'true' : '', 'aria-describedby': bad ? id + '-e' : '', 'data-ov-native': !!s.native };
        var err = bad ? '\n  <p class="ov-field-error" id="' + id + '-e">' + esc(k.err) + '</p>' : '';
        var num = function (a) { return s[a] != null && s[a] !== '' ? s[a] : (k.attrs || {})[a]; };
        if (k.kind === 'field') {
            var value = bad ? k.bad : s.end ? k.long : on ? k.val : '';
            var a = {}; for (var x in k.attrs) a[x] = k.attrs[x];
            if (k.set.indexOf('range') >= 0) { a.min = num('min'); a.max = num('max'); a.step = num('step'); if (s.end && !bad) value = a.max; }
            a.placeholder = s.placeholder != null ? s.placeholder : k.ph; a.readonly = !!s.readonly;
            var tag = k.type === 'textarea'
                ? '<textarea id="' + id + '" name="' + id + '"' + attrs(a) + attrs(flags) + '>' + esc(value) + '</textarea>'
                : '<input id="' + id + '" name="' + id + '" type="' + k.type + '"' + attrs(a) + attrs({ value: value }) + attrs(flags) + '>';
            return '<div class="ov-field">\n  <label for="' + id + '">' + lab + '</label>\n  ' + tag + err + '\n</div>';
        }
        if (k.kind === 'select') {
            var pick = function (i) { return !on ? false : s.end ? (k.multiple || i === k.opts.length - 1) : (k.multiple ? i < 2 : i === 1); };
            var rows = (k.multiple ? '' : '\n    <option value="">Choose</option>') + k.opts.map(function (o, i) { return '\n    <option' + (pick(i) ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('');
            return '<div class="ov-field">\n  <label for="' + id + '">' + lab + '</label>\n  <select id="' + id + '" name="' + id + '"' + attrs({ multiple: !!k.multiple }) + attrs(flags) + '>' + rows + '\n  </select>' + err + '\n</div>';
        }
        if (k.kind === 'check') {
            // At its end a box shows its long example words, but only in place of its own title: a label a person typed
            // is theirs, drawn and copied as they wrote it.
            var own = s.label != null && s.label !== '' && s.label !== k.title;
            return '<label><input type="checkbox"' + attrs({ role: k.role, id: id, name: id, checked: on }) + attrs(flags) + '> ' + (s.end && !bad && !own ? esc(k.long) : lab) + '</label>' + err;
        }
        if (k.kind === 'radio') {
            var items = k.opts.map(function (o, i) { return '\n  <label><input type="radio" name="' + id + '" value="' + (i + 1) + '"' + attrs({ checked: on && i === (s.end ? 1 : 0), required: !!s.required, disabled: !!s.disabled, 'data-ov-native': !!s.native }) + '> ' + esc(s.end && !bad && i === 1 ? k.long : o) + '</label>'; }).join('');
            return '<div role="radiogroup" aria-labelledby="' + id + '-l"' + attrs({ 'aria-invalid': flags['aria-invalid'], 'aria-describedby': flags['aria-describedby'] }) + '>\n  <span class="ov-field-label" id="' + id + '-l">' + lab + '</span>' + items + err + '\n</div>';
        }
        var v = k.kind === 'range' ? (s.end ? num('max') : on ? k.val : num('min')) : k.kind === 'color' ? (s.end ? k.long : k.val) : null;
        var more = k.kind === 'range' ? { min: num('min'), max: num('max'), step: num('step') } : {};
        return '<div class="ov-field">\n  <label for="' + id + '">' + lab + '</label>\n  <input id="' + id + '" name="' + id + '" type="' + k.kind + '"' + attrs(more) + attrs({ value: v }) + attrs(flags) + '>' + err + '\n</div>';
    }

    /** The kinds the pinned Shared has released: its docs/forms.md names each one once it is there. */
    function released(doc) { return KINDS.filter(function (k) { return !k.doc || String(doc || '').indexOf(k.doc) >= 0; }); }

    var api = { KINDS: KINDS, STATES: STATES, STATE: STATE, byId: byId, make: make, released: released, esc: esc };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.OVInputsMake = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
