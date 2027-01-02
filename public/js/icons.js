/**
 * /icons in the browser (server/views/icons.js): find any icon or logo as you type (every set, or one by its chip), see
 * the grid at 16, 20, 24 or 32 px, open one large (with what it stands for, Copy the SVG, SVG, PNG, its page and "Use
 * it"), and Escape or the close button shuts it. Without this script the search is a form and every tile a link.
 */
(function () {
    'use strict';
    const $ = (s, el = document) => el.querySelector(s);
    const first = $('[data-ic-grid]');
    if (!first) return;
    // Two grids: the most used, and the rest in a counted fold (data-ic-more). One section holds both.
    const grid = first.closest('section') || first;
    const grids = Array.prototype.slice.call(grid.querySelectorAll('[data-ic-grid]'));
    const more = $('[data-ic-more]');
    // Wide screens have the room: the fold opens there. A phone keeps it closed until asked.
    if (more && window.matchMedia && window.matchMedia('(min-width: 900px)').matches) more.open = true;
    // One search over every set (2027-01-02): the server answers (GET /icons?part=results), nearest first, the same
    // list a search without script gets, with the sets as chips. While it shows, the browsing grids step aside.
    const tools = $('[data-ic-tools]');
    const sizes = $('[data-ic-sizes]');
    if (sizes) sizes.hidden = false;
    const find = $('[data-ic-find]');
    const results = $('[data-mk-results]');
    const browse = $('[data-ic-browse]');
    let timer = null, asked = 0;
    const setOf = () => { const c = tools && tools.querySelector('input[name=set]:checked'); return c ? c.value : ''; };
    const run = () => {
        const q = find ? find.value.trim() : '', set = setOf();
        const url = new URL(location.href);
        if (q) url.searchParams.set('q', q); else url.searchParams.delete('q');
        if (set) url.searchParams.set('set', set); else url.searchParams.delete('set');
        history.replaceState(null, '', url.pathname + url.search + url.hash);
        if (!results || !browse) return;
        if (!q && (!set || set === 'icon')) { results.hidden = true; results.innerHTML = ''; browse.hidden = false; return; }
        const n = ++asked;
        fetch(`/icons?part=results&q=${encodeURIComponent(q)}&set=${encodeURIComponent(set)}`, { headers: { accept: 'text/html' } })
            .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
            .then((html) => { if (n !== asked) return; results.innerHTML = html; results.hidden = false; browse.hidden = true; })
            .catch(() => { if (n === asked) { results.innerHTML = '<p class="ic-none" role="status">The search did not answer. Try again.</p>'; results.hidden = false; } });
    };
    if (find) find.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 140); });
    if (tools) {
        tools.addEventListener('change', (e) => { if (e.target && e.target.name === 'set') run(); });
        tools.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); run(); });
    }

    // Choose an icon for a button's words: GET /api/v1/glyphs/suggest. The free keyword answer comes at once; rank=1
    // lets a small model order the shortlist when the words are new. A name with no good match is a door to Draw.
    const suggest = $('[data-ic-suggest-form]');
    if (suggest) {
        const out = $('[data-ic-suggest-out]');
        const label = $('[data-ic-suggest-label]', suggest);
        const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const run = async () => {
            const words = label.value.trim();
            if (!words) { out.hidden = true; return; }
            out.hidden = false;
            out.innerHTML = '<p class="ic-more">Looking for the nearest icons…</p>';
            try {
                const r = await fetch(`/api/v1/glyphs/suggest?label=${encodeURIComponent(words)}&limit=8&rank=1`, { headers: { accept: 'application/json' } });
                const data = await r.json();
                if (!r.ok) throw new Error(data.detail || 'Suggestions are unavailable.');
                const tiles = (data.glyphs || []).map((g) => `<a class="ic-sugg" href="/icons/${encodeURIComponent(g.name)}" title="${esc((g.tags || []).join(', '))}"><span class="ic-sugg-ic">${svgOf(g.name)}</span><b>${esc(g.name)}</b><small>${esc((g.tags || []).slice(0, 3).join(' · '))}</small></a>`).join('');
                const draw = /^[a-z][a-z0-9-]{1,31}$/.test(words.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) ? words.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : '';
                out.innerHTML = `${data.ranked ? `<p class="ic-more">Ranked by a small model${data.model ? ` (${esc(data.model)})` : ''} for “${esc(words)}”.</p>` : ''}`
                    + (tiles ? `<div class="ic-suggs">${tiles}</div>` : '<p class="ic-more">No glyph has these words yet.</p>')
                    + `<p class="ic-more">${data.new ? 'Nothing fits well. ' : ''}<a href="${draw ? `/icons?draw=${encodeURIComponent(draw)}#draw` : '#draw'}">${data.new ? 'Draw one' : 'Draw a different one'}</a>${data.draft_price && data.draft_price.usd != null ? ` · about $${Number(data.draft_price.usd) < 0.01 ? Number(data.draft_price.usd).toFixed(4) : Number(data.draft_price.usd).toFixed(2)} a draft` : ''}.</p>`;
            } catch (err) {
                out.innerHTML = `<p class="ic-more">${esc(err.message)}</p>`;
            }
        };
        suggest.addEventListener('submit', (e) => { e.preventDefault(); run(); });
        label.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    }

    // Sizes.
    document.querySelectorAll('[data-ic-size]').forEach((b) => b.addEventListener('click', () => {
        grids.forEach((g) => g.style.setProperty('--ic-size', `${b.dataset.icSize}px`));
        document.querySelectorAll('[data-ic-size]').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    }));

    // One glyph, large.
    const sheet = $('[data-ic-sheet]');
    let current = null, currentSet = 'icon';
    const svgOf = (name) => {
        const t = grid.querySelector(`[data-ic-grid] .ic-tile[data-name="${CSS.escape(name)}"] svg`);
        return t ? t.innerHTML : '';
    };
    const standalone = (name) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svgOf(name)}</svg>`;
    grid.addEventListener('click', (e) => {
        const t = e.target.closest('.ic-tile');
        // A tile is a link to the glyph's page: a plain click opens it here large, a new-tab click follows the link.
        if (!t || !sheet || typeof sheet.showModal !== 'function' || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        current = t.dataset.name;
        // A logo from the search (brand, AI app, site) or one of our glyphs: the same sheet, its own files and page.
        const set = t.classList.contains('is-mark') ? t.dataset.set : 'icon';
        currentSet = set;
        const at = set === 'icon' ? `/icons/${encodeURIComponent(current)}` : `/icons/${set}/${encodeURIComponent(current)}`;
        $('[data-ic-sheet-name]', sheet).textContent = t.dataset.title || current;
        const big = $('[data-ic-sheet-big]', sheet);
        big.innerHTML = '';
        const mark = set === 'icon' ? null : t.querySelector('.ov-mk');
        for (let i = 0; i < 4; i++) {
            if (mark) { const m = mark.cloneNode(true); m.style.fontSize = `${[12, 18, 32, 60][i]}px`; big.append(m); } else big.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 24 24" aria-hidden="true">${svgOf(current)}</svg>`);
        }
        const fa = (t.dataset.fa || '').split(' ').filter(Boolean);
        const meta = $('[data-ic-sheet-meta]', sheet);
        meta.textContent = '';
        if (set !== 'icon') meta.append({ brand: 'A brand’s logo: its source, guidelines and licence are on its page.', ai: 'An AI app’s mark: its source and licence are on its page.', site: 'One of our sites’ marks, free to use.' }[set] || '');
        else {
            meta.append(`${t.dataset.by}. `);
            if (fa.length) {
                meta.append('In place of Font Awesome\'s ');
                fa.slice(0, 12).forEach((f, i) => { const c = document.createElement('code'); c.textContent = `fa-${f}`; meta.append(c, i < Math.min(fa.length, 12) - 1 ? ', ' : ''); });
                if (fa.length > 12) meta.append(` and ${fa.length - 12} more`);
                meta.append('.');
            } else meta.append('No Font Awesome name maps to it.');
        }
        const own = set === 'icon' ? '' : '?color=brand';
        const dl = $('[data-ic-download]', sheet);
        dl.href = `${at}.svg${own}`; dl.setAttribute('download', `${current}.svg`);
        const png = $('[data-ic-png]', sheet);
        png.href = `${at}.png?size=512${own ? '&color=brand' : ''}`; png.setAttribute('download', `${current}-512.png`);
        $('[data-ic-page]', sheet).href = at;
        // "Use it": the server's panel for this mark (mark.js keeps it live as its choices are pressed).
        const slot = $('[data-ic-sheet-use]', sheet);
        if (slot) {
            slot.innerHTML = '<p class="ic-more" role="status">Getting its choices…</p>';
            const asked = current;
            fetch(`/icons/${set}/${encodeURIComponent(current)}?part=use`, { headers: { accept: 'text/html' } })
                .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
                .then((html) => { if (asked !== current) return; slot.innerHTML = html; if (window.OpenVibeKitWeb) window.OpenVibeKitWeb.enhance(slot); })
                .catch(() => { if (asked === current) slot.innerHTML = `<p class="ic-more"><a href="${at}#use">Use it on its page</a>.</p>`; });
        }
        sheet.showModal();
    });
    if (sheet) {
        $('[data-ic-close]', sheet).addEventListener('click', () => sheet.close());
        sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
        const copy = $('[data-ic-copy]', sheet);
        copy.addEventListener('click', () => {
            if (!current || !navigator.clipboard) return;
            const text = currentSet === 'icon' ? Promise.resolve(standalone(current)) : fetch($('[data-ic-download]', sheet).href).then((r) => (r.ok ? r.text() : Promise.reject(new Error('no svg'))));
            text.then((svg) => navigator.clipboard.writeText(svg)).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy the SVG'; }, 1400); }, () => {});
        });
    }
})();
