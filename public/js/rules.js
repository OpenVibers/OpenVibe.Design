// /rules: the filter. Without it every rule shows; with it, typing narrows the register and says how many match.
(function () {
    'use strict';
    var form = document.querySelector('[data-rl-find]');
    if (!form) return;
    var input = form.querySelector('input');
    var count = form.querySelector('[data-rl-count]');
    var rules = Array.prototype.slice.call(document.querySelectorAll('.rl-rule[data-rl-text]'));
    var areas = Array.prototype.slice.call(document.querySelectorAll('[data-rl-area]'));
    form.hidden = false;
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    function apply() {
        var words = String(input.value || '').toLowerCase().split(/\s+/).filter(Boolean);
        var shown = 0;
        rules.forEach(function (r) {
            var text = r.getAttribute('data-rl-text');
            var match = words.every(function (w) { return text.indexOf(w) !== -1; });
            r.hidden = !match;
            if (match) shown += 1;
        });
        areas.forEach(function (a) {
            var any = a.querySelector('.rl-rule:not([hidden])');
            if (any) a.removeAttribute('data-rl-empty'); else a.setAttribute('data-rl-empty', '');
        });
        count.textContent = words.length ? shown + ' of ' + rules.length : '';
    }
    input.addEventListener('input', apply);

    // A narrower register can move the selected heading far from the old scroll position.
    // Remember it only while it is on screen, so resizing leaves readers who scrolled away alone.
    const register = form.closest('.rl');
    const selectedAnchor = () => {
        const anchor = register.querySelector(':is(.rl-sec, .rl-rule):target');
        return anchor?.getClientRects().length ? anchor : null;
    };
    const pageEvents = new AbortController();
    let anchorInView = null;
    let width = window.innerWidth;
    function rememberAnchor() {
        if (!register.isConnected || window.innerWidth !== width) return;
        const anchor = selectedAnchor();
        const top = anchor?.getBoundingClientRect().top;
        anchorInView = top >= 0 && top < window.innerHeight ? anchor : null;
    }
    window.addEventListener('scroll', rememberAnchor, { passive: true, signal: pageEvents.signal });
    window.addEventListener('hashchange', rememberAnchor, { signal: pageEvents.signal });
    window.addEventListener('resize', () => {
        if (!register.isConnected || window.innerWidth === width) return;
        width = window.innerWidth;
        const anchor = selectedAnchor();
        if (anchor && anchor === anchorInView) {
            const top = anchor.getBoundingClientRect().top;
            const offset = parseFloat(getComputedStyle(anchor).scrollMarginTop);
            if (top < offset - 1 || top >= window.innerHeight) {
                anchor.scrollIntoView({ block: 'start', behavior: 'instant' });
            }
        }
        rememberAnchor();
    }, { signal: pageEvents.signal });
    document.addEventListener('ov:boost:load', () => {
        if (!register.isConnected) pageEvents.abort();
    }, { signal: pageEvents.signal });
    rememberAnchor();
})();
