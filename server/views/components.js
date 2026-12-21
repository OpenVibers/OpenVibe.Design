'use strict';
/**
 * /components: the OpenVibe design system's components, drawn natively everywhere (openvibe-shared/components 4.42.0).
 * One component at a time (?c=card): what it is for, the real thing (a sample kit document rendered through kit.js),
 * its parts and the tokens each wears (swatches in the default theme), props, states, accessibility, how it behaves on a
 * phone and a computer, and its code for the web (the kit document and kit.js), Android (Compose) and iOS (SwiftUI)
 * (?p=web|android|ios). Server-rendered and whole without JavaScript; kit-web.js adds the copy buttons.
 *
 *   componentsPage({ id, platform, themes })
 */
const kit = require('openvibe-shared/kit');
const components = require('openvibe-shared/components');
const tokens = require('openvibe-shared/tokens');
const { BUILTIN_THEMES } = require('openvibe-shared/builtin-themes');
const { layout, esc } = require('../render/layout');
const { registryLinks } = require('./component-registry');

// A sample kit document for each component: what the page shows rendered, and what the Web tab prints.
const card = (n, title, extra = {}) => ({ type: 'card', props: { href: `/components?c=card#${n}`, title, type: 'stream', ...extra } });
const SAMPLES = {
    button: { type: 'section', props: { title: 'Buttons' }, children: [{ type: 'button', props: { label: 'Go live', href: '/components?c=button', icon: 'live' } }, { type: 'button', props: { label: 'Not now', kind: 'quiet' } }, { type: 'button', props: { label: 'Delete the room', kind: 'danger', small: true } }] },
    card: card(1, 'Seattle at night, chat picks the route', { live: true, who: 'alex', count: [1204, 'watching'], sub: 'IRL · Capitol Hill' }),
    rail: { type: 'rail', props: { id: 'sample-rail', title: 'Live now', more: { href: '/components?c=rail', label: 'See all' } }, children: [card(1, 'Seattle at night', { live: true, who: 'alex' }), card(2, 'Surf race on Utopia', { who: 'kiwi', corner: '3 laps' }), card(3, 'Building a robot arm', { who: 'maru', badge: 'NEW' })] },
    row: { type: 'list', props: {}, children: [{ type: 'row', props: { href: '/components?c=row', title: 'night-owls', sub: 'ana: anyone up for the surf race?', meta: '17:29', mark: 'Night owls', unread: 2 } }] },
    list: { type: 'list', props: { title: 'Your rooms', more: { href: '/components?c=list', label: 'All' } }, children: [{ type: 'row', props: { href: '/components?c=list', title: 'night-owls', sub: '38 here', mark: 'Night owls' } }, { type: 'row', props: { href: '/components?c=list', title: 'surf-crew', sub: 'jules: in five', mark: 'Surf crew', meta: '17:12' } }, { type: 'row', props: { href: '/components?c=list', title: 'builders', sub: 'a new world went up', mark: 'Builders', meta: 'Tue' } }] },
    section: { type: 'section', props: { title: 'Notifications', note: 'Saved to your account' }, children: [{ type: 'notice', props: { kind: 'info', text: 'You will hear when someone you follow goes live.' } }] },
    fold: { type: 'fold', props: { title: 'Put this room on your site', meta: 'two ways' }, children: [{ type: 'notice', props: { kind: 'info', text: 'Copy the embed code, or link to the room.' } }] },
    tabs: { type: 'tabs', props: { base: '/components?c=tabs', param: 'tab', active: 'live', items: [{ key: 'live', label: 'Live', count: 12 }, { key: 'clips', label: 'Clips' }, { key: 'about', label: 'About' }] } },
    stats: { type: 'stats', props: { items: [[1204, 'watching now'], [48, 'people chatting'], [12, 'streams live', '/components?c=stats']] } },
    notice: { type: 'section', props: { title: 'Notices' }, children: [{ type: 'notice', props: { kind: 'ok', text: 'Saved. Every OpenVibe site follows.' } }, { type: 'notice', props: { kind: 'error', text: 'That name is taken. Try another.' } }] },
    share: { type: 'share', props: { title: 'Seattle at night, chat picks the route', url: 'https://openvibe.live/alex', text: 'IRL stream: chat picks where we walk next.' } },
    empty: { type: 'empty', props: { title: 'No public rooms yet', text: 'Start the first one: public, or private to the people you invite.', icon: 'chat', action: { href: '/components?c=empty', label: 'Start a room' } } },
};

const vibe = tokens.fromTheme(BUILTIN_THEMES.find((t) => t.slug === 'vibe'));
const tokenValue = (path) => path.split('.').reduce((o, k) => (o ? o[k] : null), vibe);
const swatch = (path) => {
    const t = tokenValue(path);
    if (!t || t.$type !== 'color') return '';
    const c = tokens.parseColor(t.$value);
    return c ? `<i class="tk-dot" style="background:${esc(t.$value)}"></i>` : '';
};

function anatomy(spec) {
    return `<ul class="cp-parts">${spec.anatomy.map((p) => `<li><b>${esc(p.part)}</b>${p.optional ? ' <span class="cp-opt">optional</span>' : ''}`
        + `${Object.keys(p.tokens || {}).length ? `<span class="cp-tokens">${Object.entries(p.tokens).map(([k, v]) => `<span class="cp-tok">${swatch(v)}<small>${esc(k)}</small><code>${esc(v)}</code></span>`).join('')}</span>` : ''}`
        + `${p.note ? `<small class="cp-note">${esc(p.note)}</small>` : ''}</li>`).join('')}</ul>`;
}
function facts(spec) {
    const props = Object.entries(spec.props).map(([k, p]) => `<code>${esc(k)}</code>${p.required ? '*' : ''}`).join(' ');
    const rows = [
        ['Role', esc(spec.role)],
        ['Props', `${props} <small class="cp-note">* required</small>`],
        ['States', esc((spec.states || []).join(' · '))],
        ['Name', esc(spec.a11y.name)],
        ['Keys', esc(spec.a11y.keys)],
        spec.a11y.minTarget ? ['Target', esc(spec.a11y.minTarget)] : null,
        ['Phone', esc(spec.layout.phone || '')],
        ['Computer', esc(spec.layout.computer || spec.layout.tablet || '')],
    ].filter(Boolean);
    const variants = spec.variants ? Object.entries(spec.variants).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${Object.entries(v).map(([n, d]) => `<code>${esc(n)}</code> ${esc(d)}`).join('<br>')}</dd></div>`).join('') : '';
    return `<dl class="cp-facts">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}${variants}</dl>`;
}

const PLATFORMS = [{ key: 'web', label: 'Web' }, { key: 'android', label: 'Android' }, { key: 'ios', label: 'iOS' }];

/* The voice strip (Chat voice BUILD, OpenVibe.Chat#994): not a Shared kit spec — it is Chat's own sidebar
   voice rows plus the call strip call.js mounts over the messages — so its page is drawn here in the same
   shape as the spec pages: a live sample (Join/Leave are a demo toggle), its parts, states and code. */
const VOICE_STRIP_SPEC = {
    id: 'voice-strip', name: 'Voice strip', web: 'call.js strip mount',
    summary: 'A server’s voice rooms in the chat sidebar, joinable in one tap; the joined call mounts as a strip above the messages, never a separate page.',
    role: 'sidebar section + in-page call strip',
    anatomy: [
        { part: 'Voice row', tokens: { icon: 'size.icon', count: 'color.text.muted', minHeight: 'size.tap' }, note: 'headphones glyph, room name, and the count when anyone is in' },
        { part: 'Who is in it', tokens: { text: 'color.text.muted' }, note: 'the first occupants’ names under the row; the count says the rest' },
        { part: 'Join', tokens: { label: 'color.text.primary', border: 'color.line.base', active: 'color.accent.base', radius: 'radius.pill', minHeight: 'size.tap' }, note: 'one tap joins that room here; it reads Leave while you are in it' },
        { part: 'Strip', tokens: { background: 'color.bg.surface', border: 'color.line.base', radius: 'radius.md', controlHeight: 'size.tap' }, note: 'the joined call above the messages: room name, count, people, mute and leave' },
        { part: 'Nothing extra', tokens: {}, note: 'a server with no voice room renders nothing extra: no section, no strip, no button' },
    ],
    props: {
        channels: { type: 'list', required: true },
        occupants: { type: 'map slug → people' },
        talk: { type: 'boolean per room (the room role decides)' },
    },
    states: ['empty (no voice room)', 'occupied', 'joined', 'listening', 'talking', 'focused'],
    a11y: { name: 'the room’s name, with who is in it', keys: 'Tab to Join, Enter or Space joins or leaves; the strip’s status is announced politely', minTarget: '44 px' },
    layout: {
        phone: 'the voice section sits in the chat sidebar; the strip spans the messages column above the feed',
        computer: 'the same sidebar section and strip, beside the members column',
    },
};
const VOICE_HEADPHONES = '<svg class="ovk-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16v-4a8 8 0 0 1 16 0v4"/><rect x="3" y="15" width="4" height="6" rx="1.5"/><rect x="17" y="15" width="4" height="6" rx="1.5"/></svg>';
function voiceStripSample() {
    const row = (name, slug, talk, people) => `<li><div class="cp-vs-row">${VOICE_HEADPHONES}<span class="cp-vs-name">${esc(name)}</span><span class="cp-vs-count"${people.length ? '' : ' hidden'}>${people.length ? `· ${people.length} in` : ''}</span><button type="button" class="cp-vs-join" data-vs-join="${esc(slug)}" data-vs-name="${esc(name)}" data-vs-talk="${talk}" aria-label="Join ${esc(name)}">Join</button></div><ul class="cp-vs-people"${people.length ? '' : ' hidden'}>${people.join('')}</ul></li>`;
    return `<div class="cp-vs-demo"><div class="cp-vs-side"><p class="cp-vs-group">Voice channels</p><ul class="cp-vs-list">`
        + row('Lounge', 'lounge', true, ['<li>Ana</li>', '<li>Ben <span class="cp-vs-state">(muted)</span></li>', '<li>Maru</li>'])
        + row('Stage', 'stage', false, [])
        + `</ul><p class="cp-vs-note">A server with no voice room draws none of this.</p></div>`
        + `<div class="cp-vs-main"><section id="cp-vs-strip" class="cp-vs-strip" hidden aria-labelledby="cp-vs-h">`
        + `<h3 id="cp-vs-h"><span id="cp-vs-name"></span> <span id="cp-vs-count" class="cp-vs-count"></span></h3>`
        + `<ul id="cp-vs-people" class="cp-vs-people2"></ul>`
        + `<p class="cp-vs-controls"><button type="button" id="cp-vs-mute" aria-pressed="false">Mute microphone</button><button type="button" id="cp-vs-leave">Leave the call</button></p></section>`
        + `<p id="cp-vs-status" class="cp-vs-status" role="status"></p>`
        + `<ol class="cp-vs-msgs"><li><b>#general</b> — the strip sits above these messages; the chat keeps working around the call.</li><li>Maru: deploy at four, I will be in voice.</li></ol></div></div>`;
}
function componentTabs() {
    return [...components.SPECS.filter((spec) => spec.id !== VOICE_STRIP_SPEC.id), VOICE_STRIP_SPEC]
        .map((spec) => ({ key: spec.id, label: spec.name }));
}

const VOICE_STRIP_CODE = {
    web: `<!-- In Chat’s room sidebar. The page config includes:
     voiceChannels: [{ slug: "lounge", name: "Lounge", channel: "room-lounge", talk: true }] -->
<button type="button" data-oc-voice-join="room-lounge"
    data-oc-voice-talk="1" aria-label="Join Lounge">Join</button>
<div id="oc-call-strip" hidden></div>
<script src="/web/call.js" defer></script>`,
    android: `@Composable
fun VoiceStrip(room: String, people: List<String>, canTalk: Boolean,
    muted: Boolean, onMute: () -> Unit, onLeave: () -> Unit) {
    Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.padding(16.dp)) {
            val count = people.size
            Text("$room · $count in")
            people.forEach { Text(it) }
            Row {
                if (canTalk) {
                    TextButton(onClick = onMute) { Text(if (muted) "Unmute" else "Mute") }
                } else {
                    Text("Listening")
                }
                TextButton(onClick = onLeave) { Text("Leave $room") }
            }
        }
    }
}`,
    ios: `struct VoiceStrip: View {
    let room: String
    let people: [String]
    let canTalk: Bool
    let muted: Bool
    let onMute: () -> Void
    let onLeave: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\\(room) · \\(people.count) in").font(.headline)
            ForEach(people.indices, id: \\.self) { Text(people[$0]) }
            HStack {
                if canTalk {
                    Button(muted ? "Unmute" : "Mute", action: onMute)
                } else {
                    Text("Listening")
                }
                Button("Leave \\(room)", action: onLeave)
            }
        }
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }
}`,
};

function voiceStripPage(platform = 'web') {
    const spec = VOICE_STRIP_SPEC;
    const p = PLATFORMS.some((x) => x.key === platform) ? platform : 'web';
    const code = VOICE_STRIP_CODE[p];
    const how = p === 'web' ? 'Chat renders the sidebar rows and mounts the strip with call.js. The page config lists the joinable rooms and who may talk in each.'
        : 'Draw the strip above the message list. Pass the selected room’s participants and talk permission from call state.';
    const base = '/components?c=voice-strip';
    const body = `<header class="ds-page-h"><p class="ds-kicker">Components</p><h1>One design system, drawn natively everywhere</h1>
<p class="ds-lede">Every OpenVibe component is described by what it is: its parts, the tokens they wear, its states, and how it reads to a screen reader. The web draws it with the kit; an Android or iOS app draws the same component with its own views, so an app is never a web page in a frame.</p></header>
${kit.tabs({ base: '/components', param: 'c', active: spec.id, label: 'Components', items: componentTabs() })}
<section class="cp" aria-labelledby="cp-h"><div class="cp-head"><h2 id="cp-h">${esc(spec.name)}</h2><p class="ds-lede">${esc(spec.summary)}</p></div>
<div class="cp-stage" aria-label="${esc(spec.name)}, drawn by the kit">${voiceStripSample()}<p class="cp-vs-note">Sample only: Join and Leave above toggle the sample strip; they join no call.</p></div>
<div class="cp-grid"><div><h3>Parts and their tokens</h3>${anatomy(spec)}</div><div><h3>How it behaves</h3>${facts(spec)}</div></div>
<h3 id="cp-code">Code</h3>
${kit.tabs({ base, param: 'p', active: p, label: 'Platform', items: PLATFORMS.map((x) => ({ ...x, href: `${base}&p=${x.key}#cp-code` })) })}
<p class="tk-how">${esc(how)}</p>
${kit.snippet({ code, id: 'cp-code-snip', label: 'Copy the code' })}</section>
<footer class="cn-foot"><p><a href="/components?c=card">The kit components</a> · <a href="/components/registry">The interface pages</a> · <a href="/rules">How OpenVibe decides</a></p></footer>`;
    return layout({
        title: `${spec.name}: an OpenVibe component for web, Android and iOS`,
        description: `${spec.summary} Its parts, states and accessibility, with code for the web, Jetpack Compose and SwiftUI.`,
        path: base,
        body: `<div class="ds-wrap tk">${body}</div>`,
        active: '/components',
        styles: ['css/component-registry.css', 'css/specimens.css', 'css/voice-strip.css'],
        scripts: ['js/voice-strip.js'],
    });
}

function componentsPage({ id = '', platform = 'web' } = {}) {
    if (id === VOICE_STRIP_SPEC.id) return voiceStripPage(platform);
    const specs = components.SPECS;
    const spec = components.get(id) || specs[0];
    const sample = SAMPLES[spec.id];
    const rendered = sample && components.validate(sample).ok ? components.render(sample, kit) : '';
    const p = PLATFORMS.some((x) => x.key === platform) ? platform : 'web';
    const code = p === 'android' ? `${components.PREAMBLE.compose}\n\n${spec.native.compose}`
        : p === 'ios' ? `${components.PREAMBLE.swiftui}\n\n${spec.native.swiftui}`
            : `// A kit document (JSON). The web renders it with openvibe-shared/components:\n//   components.render(doc, kit) gives ${spec.web}(…)\n${JSON.stringify(sample, null, 2)}`;
    const how = p === 'android' ? 'Jetpack Compose, on the theme file from Tokens (Android): Material 3 roles for colour, OvScale for sizes.'
        : p === 'ios' ? 'SwiftUI, on the theme file from Tokens (iOS): OvTokens (the theme you wear) for colour, OvScale for sizes.'
            : `The same component as data: a server sends this, the web renders it with ${spec.web}, and a native app with its own view.`;
    const base = `/components?c=${encodeURIComponent(spec.id)}`;
    const body = `<header class="ds-page-h"><p class="ds-kicker">Components</p><h1>One design system, drawn natively everywhere</h1>
<p class="ds-lede">Every OpenVibe component is described by what it is: its parts, the tokens they wear, its states, and how it reads to a screen reader. The web draws it with the kit; an Android or iOS app draws the same component with its own views, so an app is never a web page in a frame.</p></header>
${kit.tabs({ base: '/components', param: 'c', active: spec.id, label: 'Components', items: componentTabs() })}
<section class="cp" aria-labelledby="cp-h"><div class="cp-head"><h2 id="cp-h">${esc(spec.name)}</h2><p class="ds-lede">${esc(spec.summary)}</p></div>
<div class="cp-stage" aria-label="${esc(spec.name)}, drawn by the kit">${rendered}</div>
<div class="cp-grid"><div><h3>Parts and their tokens</h3>${anatomy(spec)}</div><div><h3>How it behaves</h3>${facts(spec)}</div></div>
<h3 id="cp-code">Code</h3>
${kit.tabs({ base: `${base}`, param: 'p', active: p, label: 'Platform', items: PLATFORMS.map((x) => ({ ...x, href: `${base}&p=${x.key}#cp-code` })) })}
<p class="tk-how">${esc(how)}</p>
${kit.snippet({ code, id: 'cp-code-snip', label: 'Copy the code' })}</section>
<section class="cr"><h2>Shared interfaces</h2><p>Web, Android and iOS definitions for the navigation, composer, sheets, settings and motion used across OpenVibe. <a href="/components/registry">See the whole registry</a>, or read it as JSON at <code>/api/v1/components</code>.</p>${registryLinks()}</section>
${kit.fold({ id: 'cp-docs', title: 'Kit documents: screens as data', body: `<p>A screen can be sent as a tree of these components, for example <code>{ "type": "rail", "children": [{ "type": "card", … }] }</code>. Every OpenVibe client renders the same document with its own views, so a screen can change without an app release (the server-driven UI pattern of Airbnb and DivKit). Documents are checked strictly: known components and props only, typed values, which children each takes, a size limit, and https or same-site links.</p><p>${kit.button({ href: '/api/v1/components', label: 'The specs as JSON', kind: 'quiet', small: true })} ${kit.button({ href: '/tokens', label: 'The tokens they wear', kind: 'quiet', small: true })}</p>` })}
<footer class="cn-foot"><p><a href="/changes">Every Shared release, and the component it changed</a> · <a href="/components/registry">The interface pages</a> · <a href="/rules">How OpenVibe decides</a></p></footer>`;
    return layout({
        title: `${spec.name}: an OpenVibe component for web, Android and iOS`,
        description: `${spec.summary} Its parts, tokens, states and accessibility, with code for the web, Jetpack Compose and SwiftUI.`,
        path: `/components?c=${encodeURIComponent(spec.id)}`,
        body: `<div class="ds-wrap tk">${body}</div>`,
        active: '/components',
        styles: ['css/component-registry.css', 'css/specimens.css'],
    });
}

module.exports = { componentsPage, SAMPLES, VOICE_STRIP_SPEC };
