/* The call strip sample runs locally with the two rooms rendered in the sidebar. */
(function () {
    'use strict';
    const strip = document.getElementById('cp-vs-strip');
    if (!strip) return;
    const rooms = [...document.querySelectorAll('[data-vs-join]')].map((button) => {
        const row = button.closest('li');
        const people = row.querySelector('.cp-vs-people');
        return {
            button, people, occupants: [...people.children], count: row.querySelector('.cp-vs-count'),
            name: button.dataset.vsName, canTalk: button.dataset.vsTalk === 'true',
        };
    });
    const nameEl = document.getElementById('cp-vs-name');
    const countEl = document.getElementById('cp-vs-count');
    const peopleEl = document.getElementById('cp-vs-people');
    const statusEl = document.getElementById('cp-vs-status');
    const muteBtn = document.getElementById('cp-vs-mute');
    const leaveBtn = document.getElementById('cp-vs-leave');
    let active = null;
    let muted = false;

    const paintRoster = (list, roster) => list.replaceChildren(...roster.map((person) => person.cloneNode(true)));

    function paint(previous) {
        const state = active ? (!active.canTalk ? 'listening' : muted ? 'muted' : 'able to speak') : '';
        const you = document.createElement('li');
        you.textContent = `You (${state})`;
        for (const room of rooms) {
            const joined = room === active;
            const label = joined ? 'Leave' : 'Join';
            room.button.textContent = label;
            room.button.setAttribute('aria-label', `${label} ${room.name}`);
            room.button.toggleAttribute('data-vs-active', joined);

            // The sidebar and strip paint from the same room roster, never from each other's DOM.
            const roster = joined ? [...room.occupants, you] : room.occupants;
            const count = roster.length ? `· ${roster.length} in` : '';
            room.count.textContent = count;
            room.count.hidden = room.people.hidden = !roster.length;
            paintRoster(room.people, roster);
            if (joined) {
                nameEl.textContent = room.name;
                countEl.textContent = count;
                paintRoster(peopleEl, roster);
            }
        }

        strip.hidden = !active;
        muteBtn.hidden = !active || !active.canTalk;
        muteBtn.setAttribute('aria-pressed', String(muted));
        if (active) {
            leaveBtn.setAttribute('aria-label', `Leave ${active.name} from the call strip`);
            statusEl.textContent = `You are ${state} in ${active.name}.`;
        } else {
            peopleEl.replaceChildren();
            statusEl.textContent = previous ? `You left ${previous.name}.` : '';
            previous?.button.focus();
        }
    }

    function selectRoom(next) {
        if (next === active) return;
        const previous = active;
        active = next;
        muted = false;
        paint(previous);
    }

    for (const room of rooms) {
        room.button.addEventListener('click', () => selectRoom(active === room ? null : room));
    }
    leaveBtn.addEventListener('click', () => selectRoom(null));
    muteBtn.addEventListener('click', () => {
        if (!active || !active.canTalk) return;
        muted = !muted;
        paint();
    });
})();
