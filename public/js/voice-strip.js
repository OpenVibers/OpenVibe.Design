/* The call strip sample runs locally with the two rooms rendered in the sidebar. */
(function () {
    'use strict';
    const strip = document.getElementById('cp-vs-strip');
    if (!strip) return;
    const buttons = [...document.querySelectorAll('[data-vs-join]')];
    const nameEl = document.getElementById('cp-vs-name');
    const countEl = document.getElementById('cp-vs-count');
    const peopleEl = document.getElementById('cp-vs-people');
    const statusEl = document.getElementById('cp-vs-status');
    const muteBtn = document.getElementById('cp-vs-mute');
    const leaveBtn = document.getElementById('cp-vs-leave');
    let active = null;
    let muted = false;

    function paintStatus() {
        const state = active.dataset.vsTalk !== 'true' ? 'listening' : muted ? 'muted' : 'able to speak';
        peopleEl.lastElementChild.textContent = `You (${state})`;
        muteBtn.setAttribute('aria-pressed', String(muted));
        statusEl.textContent = `You are ${state} in ${active.dataset.vsName}.`;
    }

    function selectRoom(next) {
        const previous = active;
        active = next;
        muted = false;
        for (const button of buttons) {
            const label = button === active ? 'Leave' : 'Join';
            button.textContent = label;
            button.setAttribute('aria-label', `${label} ${button.dataset.vsName}`);
            button.toggleAttribute('data-vs-active', button === active);
        }
        if (!active) {
            strip.hidden = true;
            peopleEl.replaceChildren();
            statusEl.textContent = `You left ${previous.dataset.vsName}.`;
            previous.focus();
            return;
        }

        const participants = active.closest('li').querySelector('.cp-vs-people').children;
        nameEl.textContent = active.dataset.vsName;
        countEl.textContent = `· ${participants.length + 1} in`;
        peopleEl.replaceChildren(...Array.from(participants, (person) => person.cloneNode(true)), document.createElement('li'));
        muteBtn.hidden = active.dataset.vsTalk !== 'true';
        leaveBtn.setAttribute('aria-label', `Leave ${active.dataset.vsName} from the call strip`);
        strip.hidden = false;
        paintStatus();
    }

    for (const button of buttons) {
        button.addEventListener('click', () => selectRoom(active === button ? null : button));
    }
    leaveBtn.addEventListener('click', () => selectRoom(null));
    muteBtn.addEventListener('click', () => {
        if (!active || muteBtn.hidden) return;
        muted = !muted;
        paintStatus();
    });
})();
