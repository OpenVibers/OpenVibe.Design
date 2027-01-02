// /components/inputs: the maker draws the kind with the settings pressed and shows its HTML; "Show it in" paints this
// tab in the dark or light built-in theme (nothing is saved) and back in the person's own.
(function () {
    'use strict';
    var M = window.OVInputsMake;
    var form = document.getElementById('in-maker');
    var live = document.getElementById('in-m-live');
    var code = document.querySelector('#in-m-code code');
    if (!M || !form || !live || !code) return;
    var last = form.kind.value;
    function draw() {
        var k = M.byId(form.kind.value);
        if (!k) return;
        if (k.id !== last) {
            last = k.id;
            form.label.value = k.title;
            form.placeholder.value = k.ph || '';
            ['min', 'max', 'step'].forEach(function (a) { form[a].value = (k.attrs || {})[a] != null ? k.attrs[a] : ''; });
        }
        form.querySelectorAll('[data-in-set]').forEach(function (el) { el.hidden = k.set.indexOf(el.getAttribute('data-in-set')) < 0; });
        var s = { id: 'my-' + k.id, label: form.label.value, placeholder: form.placeholder.value, min: form.min.value, max: form.max.value, step: form.step.value };
        ['filled', 'end', 'invalid', 'disabled', 'required', 'readonly', 'native'].forEach(function (f) { s[f] = k.set.indexOf(f) >= 0 && form[f].checked; });
        var html = M.make(k, s);
        live.innerHTML = html;
        code.textContent = html;
    }
    form.addEventListener('input', draw);
    form.addEventListener('change', draw);
    form.addEventListener('submit', function (e) { e.preventDefault(); });

    var T = window.OpenVibeThemeLoader;
    var look = document.querySelector('[data-in-look]');
    if (look && T && T.THEMES && T.applyVars) {
        look.hidden = false;
        look.addEventListener('change', function (e) {
            var v = e.target.value;
            if (T.THEMES[v]) T.applyVars(T.THEMES[v]); else if (T.resolveAndApply) T.resolveAndApply();
        });
    }
})();
