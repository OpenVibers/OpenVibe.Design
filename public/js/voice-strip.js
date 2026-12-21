/* The voice-strip sample's demo toggle (/components?c=voice-strip): Join mounts the sample strip naming
   that room, Leave unmounts it — the same shape as Chat's call.js strip, with no call behind it. */
(function () {
    'use strict';
    var strip = document.getElementById('cp-vs-strip');
    if (!strip) return;
    var nameEl = document.getElementById('cp-vs-name');
    var muteBtn = document.getElementById('cp-vs-mute');
    function paint() {
        document.querySelectorAll('[data-vs-join]').forEach(function (b) {
            var mine = !strip.hidden && b.getAttribute('data-vs-join') === strip.getAttribute('data-vs-channel');
            b.textContent = mine ? 'Leave' : 'Join';
            b.setAttribute('aria-pressed', mine ? 'true' : 'false');
        });
    }
    document.querySelectorAll('[data-vs-join]').forEach(function (b) {
        b.addEventListener('click', function () {
            var ch = b.getAttribute('data-vs-join');
            if (!strip.hidden && strip.getAttribute('data-vs-channel') === ch) {
                strip.hidden = true;
            } else {
                strip.hidden = false;
                strip.setAttribute('data-vs-channel', ch);
                if (nameEl) nameEl.textContent = b.getAttribute('data-vs-name') || ch;
            }
            paint();
        });
    });
    var leave = document.getElementById('cp-vs-leave');
    if (leave) leave.addEventListener('click', function () { strip.hidden = true; paint(); });
    if (muteBtn) muteBtn.addEventListener('click', function () {
        var on = muteBtn.getAttribute('aria-pressed') === 'true';
        muteBtn.setAttribute('aria-pressed', String(!on));
        muteBtn.textContent = !on ? 'Unmute' : 'Mute';
    });
    paint();
})();
