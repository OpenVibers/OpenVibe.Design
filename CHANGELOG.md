# Changelog


## Unreleased — a plain Stop

- **The brand is one versioned family** (plan 149): `GET /brand/family.json` lists every file /brand offers (the
  mark's SVGs, the kit's pictures, the motion, the brand face and the app icon) with its revision, its size and an
  address that carries the revision, plus one version for the whole family and the openvibe-shared release it came
  from. Those addresses are kept for good, so no cache serves an old mark under them. /brand links each download at
  its revision and shows the family version.
- **The whole brand in one ZIP** (plan 149): /brand offers `openvibe-brand-<version>.zip` next to family.json, with
  every family file in a folder per kind (mark, kit, motion, font, icon), family.json and a README. The name is the
  family version, which covers everything the ZIP packs (each file's bytes, name, kind, label and address, and what
  family.json says about the mark and the type); the server's openvibe-shared release is left out of the ZIP, so a
  Shared release that changes no brand file keeps the name and its bytes. The name is kept for good; an old version answers 404 with the current name, and
  `/brand/openvibe-brand.zip` always leads to the current one.
- **Your look: the Icons choice shows what you chose and what it really does** (plan 148). The three choices now
  follow your account's choice when it arrives after the page has loaded (they kept showing this device's old one, over
  a page already drawn the account's way). Each sample screen now sets the choice the way a real page does instead of
  forcing one style on every icon, so the rules win in the real order: the size, then your choice, then the rule that
  fills the tab you are on. Under Line that tab is filled, as on the real app bar; the sample showed it as lines.
  `test/look-icons-chrome.test.js` checks first paint, the radios, every screen and the real app bar at 390 and 1280 px,
  light and dark.
- **The corner of a ground is a choice now** (plan AB.29): one corner scale for the marks, the app icons and the PNG
  maker, in one module (`server/glyphs/rounding.js`) — none, soft (a 12 % corner), round (the corner the app icons
  use) or squircle (a superellipse). `ground` still picks the shape (none, circle, square, squircle); `rounding`
  picks the corner of that square, wherever a ground is taken (`/icons/<name>.svg`, `.png`, `.xml`,
  `/icons/<name>/favicon.zip` and the maker's page): a name that is not one of the four is refused with a plain
  message. A file with no rounding given is byte for byte the file it was. The maker's page has a "Corners" control
  beside the ground, and the preview follows it.
- **Stage art can make a picture, still off by default** (plan 368): `POST /api/v1/stage-art/picture { prompt }` is the
  signed-in Stage editor's one way to a model. Behind the owner's gate it asks OpenVibe.AI's `image.picture` task for a
  free dry-run quote with the approved model, reserves that price from today's budget, makes the picture with that
  model and the quote as its cost ceiling, and settles at the final price AI reports (the rest goes back). Only a
  refusal from before any model was asked gives the whole price back (a 4xx from AI, or a run that failed with one of
  `image.picture`'s own refusals, such as its daily cap); no reported cost, AI not answering in time, a 5xx, a poll that
  breaks or a run that failed after the model (`media.upload_refused`) keeps it counted. A quote for
  another model, with no price or over the budget is refused before anything is reserved. Each refusal is problem+json
  `stage_art.<code>` with the plain `reason` the editor shows, never the model or money. A paid make that brings back
  no usable picture keeps its price and says so (`stage_art.make_unsure`), never "Nothing was spent"
  (`test/stage-art-picture.test.js`).
- **A session in the SDK's own cookie must write from openvibe.design too**: the same-origin check knew only the old
  `design_at` cookie, so a session in `ov_token` (the cookie every sign-in and refresh writes now) could change a
  theme or ask for Stage art from another origin, a sibling `*.openvibe.design` site or with no Origin at all. Every
  session cookie (`ov_token`, `ov_refresh`, `design_at`, `design_rt`) now counts as a cookie write
  (`server/http/same-origin.js`; `test/proxy.test.js`, `test/stage-art-picture.test.js`).
- **Generated Stage art has an owner gate, off by default** (plan 368): `design.stage_art` holds the switch (a fresh
  sign-in to change), the one approved image model and a daily budget in nano-USD. Each missing piece keeps it off,
  and `GET /api/v1/stage-art` says why in one line, with no model or money in it. The budget is enforced: a picture
  with no price (a missing or malformed one is never taken as 0), one over the cap, or one that would take the day past
  it is refused. A reservation is a priced offer for the approved model and today's date, and it lands only while the
  owner's settings, that model and the day are still current, also if they change while it is being written. Each
  reservation is settled or released exactly once, so repeating it never gives back another one (`server/stage-art.js`,
  migrations 0031 and 0032). Nothing calls a model yet.
- The controls rule: Stop is one plain little button a person may add, not a red-ringed disc that is always there.
- **/tokens checks the file you take** (plan 288): each half a theme exports carries the studio's contrast checks (five
  required pairs at 4.5:1, lines against cards as advice) and how it reads with protanopia, deuteranopia, tritanopia
  and in gray, naming the weakest pair and a success/danger pair that looks alike (`server/tokens/checks.js`). A
  see-through colour is read where it is drawn (over its card or button and what is under that); a pair the file lacks,
  cannot read or draws over an unknown colour is unassessed, and keeps the half from passing. Each half names the
  theme it comes from and whether it is the dark or light half; a failing pair says so in words and links to that
  theme in the studio.

What changed in OpenVibe.Design, newest first. Each site also publishes its patch notes at /updates.

## 0.1.0 — 2026-10-28

The service skeleton: sign-in and the theme API proxy.

- **Sign-in with OpenVibe.Network** (`server/auth/sso.js`, OAuth client `design`): authorization code with PKCE
  S256, a state check, a server-side code exchange, httpOnly `design_at` and `design_rt` cookies
  (SameSite=Lax, Secure in production), the `design_oauth` flow cookie, and `sanitizeNext` (this site's own origin
  only, no control characters or backslashes). `/auth/login`, `/auth/callback`, `/auth/logout`, `/auth/me`.
- **The theme API proxy** (`server/http/api.js`): all calls go to OpenVibe.Network's `/api/themes` with the
  person's access token from the cookie as a Bearer. `GET /api/themes` is the public catalogue, cached in memory
  for 5 minutes; `GET /api/themes/:idOrSlug` is one public theme; `GET`/`PUT /api/me/theme` read and save the
  person's theme (`source: 'studio'`); `GET /api/me/theme/history` and `POST /api/me/theme/history/:id/restore`
  read and roll back the history; `POST /api/themes/submit` submits a theme to the gallery. Writes need the
  request's Origin to be this site's own origin, otherwise 403 `design.cross_site`. Network 4xx answers pass
  through; a Network failure is 502; `/api/me/*` is `private, no-store`.
- **Pages** (`server/http/pages.js`, `server/views/index.js`): `/`, `/studio`, `/t/:slug` and `/developers`, all
  server-rendered through the OpenVibe Frame and complete without JavaScript, plus a 404. The views are plain
  placeholders here: the main session designs the pages and writes `public/js/studio.js`.
- **Plumbing** (`server/app.js`): helmet with the network's CSP, content-hashed `/css` and `/js`, `/api/health`,
  `/api/ready` (degraded when Network does not answer), `/release.json`, `/release-metrics`, `/shared/*`,
  `/robots.txt`, `/sitemap.xml` (the public themes), `/llms.txt`, a 120/min per-IP limit on `/api` and `/auth`,
  and a graceful stop.
- **Deploy:** `deploy/systemd/openvibe-design.service` (port 5090, `/etc/openvibe/design.env`) and
  `deploy/nginx/openvibe.design.conf` (TLS for openvibe.design, www → apex, GET/POST/PUT on `/api`, GET on
  `/auth`).
- **Tests:** `test/sso.test.js`, `test/proxy.test.js` and `test/pages.test.js`, each against an in-process
  OpenVibe.Network stand-in with a real RS256 key pair.
