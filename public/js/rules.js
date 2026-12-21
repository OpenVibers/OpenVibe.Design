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

    // Remember the selected heading while it is visible, including when the index is sticky.
    const register = form.closest('.rl');
    const index = register.querySelector('.rl-areas');
    const selectedAnchor = () => {
        const anchor = register.querySelector(':is(.rl-sec, .rl-rule):target');
        return anchor?.getClientRects().length ? anchor : null;
    };
    function headingIsVisible(anchor) {
        const heading = anchor.querySelector('.rl-sec-head h2, .rl-rule-head h3');
        if (!heading?.getClientRects().length) return false;
        const rect = heading.getBoundingClientRect();
        if (rect.top < -1 || rect.bottom > window.innerHeight + 1) return false;
        const masthead = document.querySelector('#navbar-mount');
        return ![masthead, index].some((header) => {
            if (!header || !['sticky', 'fixed'].includes(getComputedStyle(header).position)) return false;
            const chrome = header === masthead ? header.querySelector('.openvibe-navbar') : header;
            if (!chrome) return false;
            const bounds = chrome.getBoundingClientRect();
            return rect.top < bounds.bottom - 1 && rect.bottom > bounds.top + 1 &&
                rect.left < bounds.right && rect.right > bounds.left;
        });
    }
    const pageEvents = new AbortController();
    let anchorInView = null;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const viewportChanged = () => window.innerWidth !== width || window.innerHeight !== height;
    function rememberAnchor() {
        if (!register.isConnected || viewportChanged()) return;
        const anchor = selectedAnchor();
        anchorInView = anchor && headingIsVisible(anchor) ? anchor : null;
    }
    window.addEventListener('scroll', rememberAnchor, { passive: true, signal: pageEvents.signal });
    window.addEventListener('hashchange', rememberAnchor, { signal: pageEvents.signal });
    document.getElementById('navbar-mount')?.addEventListener('transitionend', (event) => {
        if (event.propertyName === 'transform' && event.target.matches('.openvibe-navbar')) rememberAnchor();
    }, { signal: pageEvents.signal });
    window.addEventListener('resize', () => {
        if (!register.isConnected || !viewportChanged()) return;
        width = window.innerWidth;
        height = window.innerHeight;
        const anchor = selectedAnchor();
        if (anchor && anchor === anchorInView && !headingIsVisible(anchor)) {
            anchor.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
        rememberAnchor();
    }, { signal: pageEvents.signal });
    document.addEventListener('ov:boost:load', () => {
        if (!register.isConnected) pageEvents.abort();
    }, { signal: pageEvents.signal });
    rememberAnchor();
})();
