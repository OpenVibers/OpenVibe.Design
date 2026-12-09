'use strict';
// The composer page's specimen: the real shared composer (openvibe-shared ov-composer.js) once per skin. A box here
// sends nothing: its submit stops before the composer hears it.
(function () {
    const go = () => {
        if (!window.OpenVibeComposer || !window.OpenVibeComposer.mount) return;
        document.querySelectorAll('[data-ovc-spec]').forEach((host) => {
            const skin = host.getAttribute('data-ovc-spec');
            host.addEventListener('submit', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
            window.OpenVibeComposer.mount(host, {
                preset: 'comment',
                placeholder: 'Write a reply…',
                noDraft: true,
                ...(skin && skin !== 'soft' ? { skin } : {}),
            });
        });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
