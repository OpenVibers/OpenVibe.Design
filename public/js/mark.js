/**
 * "Use it" and a logo's file maker in the browser (server/views/mark-use.js). Both are GET forms of radio chips that
 * work without this script; with it, each press asks the server for the panel again (the sentence is drawn by
 * openvibe-publishing there, never here) and swaps it in, and the maker's preview and links follow its choices.
 * It listens on the document, so the panel /icons opens in its sheet works the same as the one on a page.
 */
(function () {
    'use strict';
    const HEX = /^#?[0-9a-f]{6}$/i;
    const query = (form) => {
        const p = new URLSearchParams();
        new FormData(form).forEach((v, k) => { if (String(v) !== '') p.set(k, String(v)); });
        return p;
    };

    // "Use it": one request at a time counts; a later press wins over an earlier answer.
    let asked = 0;
    function refresh(form, focus) {
        const panel = form.closest('[data-mk-use]');
        if (!panel) return;
        const p = query(form);
        const n = ++asked;
        fetch(`${panel.getAttribute('data-mk-use')}?part=use&${p}`, { headers: { accept: 'text/html' } })
            .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
            .then((html) => {
                if (n !== asked || !panel.isConnected) return;
                const box = document.createElement('div');
                box.innerHTML = html;
                const next = box.firstElementChild;
                if (!next) return;
                panel.replaceWith(next);
                if (window.OpenVibeKitWeb) window.OpenVibeKitWeb.enhance(next);
                // The press keeps its place: the same choice has the focus in the new panel.
                const again = focus && next.querySelector(focus.type === 'radio' ? `input[name="${focus.name}"][value="${CSS.escape(focus.value)}"]` : `input[name="${focus.name}"]`);
                if (again) { again.focus(); if (again.type === 'text') again.setSelectionRange(again.value.length, again.value.length); }
                if (!next.closest('dialog')) history.replaceState(null, '', `${location.pathname}?${p}#use`);
            })
            .catch(() => { /* the panel stays as it was; "Show it" without script still works */ });
    }
    let typing = null;
    document.addEventListener('change', (e) => {
        const form = e.target && e.target.closest && e.target.closest('[data-mk-use-form]');
        if (!form || e.target.name === 'use_hex') return;
        // A colour pressed replaces one typed.
        if (e.target.name === 'use_color') { const hex = form.querySelector('input[name=use_hex]'); if (hex) hex.value = ''; }
        refresh(form, e.target);
    });
    document.addEventListener('input', (e) => {
        const form = e.target && e.target.closest && e.target.closest('[data-mk-use-form]');
        if (!form || e.target.name !== 'use_hex') return;
        const v = e.target.value.trim();
        if (v && !HEX.test(v)) return;
        clearTimeout(typing);
        typing = setTimeout(() => refresh(form, e.target), 250);
    });
    document.addEventListener('submit', (e) => {
        const form = e.target && e.target.closest && e.target.closest('[data-mk-use-form]');
        if (form) { e.preventDefault(); refresh(form, null); }
    });

    // The maker on a logo's page: the preview and both files follow the chips; the address is the one to share.
    const maker = document.querySelector('[data-mk-maker]');
    if (maker) {
        const base = maker.getAttribute('data-mk-maker');
        const img = maker.querySelector('[data-mk-img]');
        const show = () => {
            const p = query(maker).toString();
            const q = p ? `?${p}` : '';
            if (img) img.src = `${base}svg${q}`;
            maker.querySelectorAll('[data-mk-file]').forEach((a) => { a.href = `${base}${a.getAttribute('data-mk-file')}${q}`; });
            history.replaceState(null, '', `${location.pathname}${q}#make`);
        };
        maker.addEventListener('change', show);
        maker.addEventListener('submit', (e) => { e.preventDefault(); show(); });
    }
})();
