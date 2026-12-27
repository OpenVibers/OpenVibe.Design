# Changelog


## Unreleased — a plain Stop

- Home, system and create controls use registry drawings and centred icon cells. The icon rule measures painted ink in Chrome and rejects displaced catalogue controls at phone and desktop widths in both themes. Hover, focus and press states compare each glyph's painted ink with its own baseline capture, relative to its control and adjacent words on both axes, so a labelled button whose glyph slides while its box stays put fails.

- **The overlay lint answers for Live's real pages** (plan 288): `GET /api/v1/overlays/lint?kind=scene|alert&theme=<id>`
  reads the page OBS loads from OpenVibe.Live (`/obs/scene/starting/…`, `/obs/alerts/…`) through Design's guarded
  reader and returns the lint report in that built-in theme: each text part's contrast over the synthetic scene and the
  motion budget, with the address read and when. It is for Live's dashboard, to show the report beside each scene link.
  A page is read once for every theme and held ten minutes, and two requests at once share one read. When Live does
  not answer, the answer is a 503 `overlay.page_unreadable` with no report, held 30 s; a page without the overlay's
  parts is `partial`, never a pass. An unknown kind is a 400, and a theme that is not built in is a 404. Open to any
  origin, cached five minutes. The Live page parts moved from `scripts/overlay-lint.js` to `server/overlays/live-pages.js`.
  `test/overlays-api.test.js`.
- **/motion shows the ghost cursor on a real scene** (plan 288): a new section, "Show how it is used", puts
  openvibe-shared's `[data-ov-ghost]` on three real choices (List, Grid, Cards). Once the scene is on screen the cursor
  taps each in turn and the page draws it chosen. A tap, click, key or Tab inside it picks for real and the cursor goes
  for good. It plays slower with Calm and never with Off. The markup and CSS to copy sit beside it. The hero and the
  rules no longer say that Calm stops everything or that nothing ever plays by itself. `test/motion-ghost-chrome.test.js`
  checks it in Chrome at 390 and 1280 px, light and dark: 44 px choices, readable, no sideways scroll, Calm, Off and
  "Play them in full" (still one cursor).
- **Icons: measuring a drawing's symmetry is five times faster, with the same scores**: the search for each
  symmetry's best centre counted every ink pixel at every centre it tried, both ways, building a pair of numbers per
  pixel. It now works the mirror or turn out in place and stops counting a centre once the ink left could not beat
  the best centre found. The scores are the same to the last bit (412 drawings, the whole set and nudged copies);
  `test/icons.test.js` went from 87 s to 27 s here, after it had run into the suite's 90 s on CI and failed main
  and #626 with it.
- **Icons: a way with nothing to run on is refused on the server too** (plan 147): `POST /api/v1/glyphs/draft` and
  the /icons form check the chosen way against the same lists `GET /api/v1/glyphs/methods` and the page come from.
  With no drawing model, Draw, Draw, measure, fix and Auto's fallback to a model answer 409
  `design.glyph_way_unavailable` ("No model can draw icons here right now, so only exact shapes can be made …"),
  before a guest's attempt or a person's day is counted and before any model is asked; an exact shape still works.
  A picture now needs a drawing model for its line twin as well as an image model, and the methods list marks Draw
  and Draw, measure, fix `available: false` when no drawing model is listed. A list that could not be read is no
  longer kept for five minutes, and it is not taken for an empty one: when Exchange's catalogue or the person's own
  models answer an error, time out or answer no list, the methods say so (`unread`), no way is refused for it and
  AI's own route for the task draws it, as before.
- **The token files carry the spacing, tap size and type** (plan 293): every file at `/tokens/<theme>.<ext>` (the
  DTCG JSON, CSS, Tailwind, Style Dictionary, Swift, Kotlin and Android XML) now has the kit's `space.*`, `size.*`
  (`size.tap` is 44), `type.size.*` and `type.weight.*`, read from openvibe-shared/tokens' scales. They had only the
  colours, motion, corners and the mark, while the /tokens page and its code already said every theme carries these.
  Nothing was renamed; the names are only added. A test reads every value back out of all seven files, for every
  built-in theme and a community one.
- **Create says what it allows, from the numbers the server checks** (plan 150): /create now ends with three steps
  to start, a limits table and three short questions with their FAQPage data, all drawn by openvibe-shared's
  showcase (`steps`, `limits`, `faq`, `faqJsonLd`) and readable without JavaScript. The limits live in one place
  (`server/create/limits.js`): `designs.create()` enforces them, `GET /api/create/options` now answers them with the
  designs a day (guest 2, signed in 10), and the page and its sign-in note read them, where the note and the server
  each wrote their own numbers before.
- **A typeface you made can have a Bold with the same heights, behind a switch that is off by default** (plan 289).
  With `DESIGN_AI_MAKE_BOLD=1`, the specimen at `/fonts/made/:id` has a Bold section and a "Draw the Bold" button,
  and the API has `POST /api/v1/typefaces/:id/bold`. The model is told the Regular's cap height, x-height and
  baseline, and the bottom and top of each letter. A letter that comes back at another height is not kept. Each
  batch with missing or wrong letters is asked for once more, with the reasons. `server/typefaces/bold.js` checks
  the Bold against the Regular. It passes when the Bold has every letter, each within 30 units of the Regular's
  bottom and top, and when it is heavier. The page says whether it passed, and why not. The Bold downloads as its own
  OTF and WOFF2 (`/api/v1/typefaces/:id/bold.otf` and `.woff2`), in the same family, style Bold, weight 700. A Bold
  costs about four runs from the person's own allowance, under the same daily cap. It is refused before any run when
  too few runs are left. A Bold keeps the base rule a redrawn letter keeps: a base outside the open font library is
  refused before any run, and the family (Regular and Bold) takes the base's licence. Migration 0034 adds
  `bold_glyphs` and `bold_model`, and the account export includes them. With the switch off, the button, the routes and the files are all absent.
- **A stream overlay is checked before it goes on air** (plan 288): `server/overlays/lint.js` reads an OBS scene,
  stinger or alert from its own CSS in a theme's exported colours. Text on a see-through overlay is laid over a
  synthetic scene (black, white, grey, a green field, a bright sky) and must read 4.5:1 on the weakest frame (3:1 when
  large). A missing, unreadable or gradient colour (a background picture, gradient text by its fill) is unassessed,
  never a pass. Motion, animations and transitions, inline style attributes too, is held to a budget: loops of 4 s or
  more, no flash, no spin, transform and opacity only, a one-shot that settles in time (a staggered part counts its
  delay), and a reduced-motion or Off rule that holds a declaration. A timing it cannot read (calc()), keyframes or a
  linked sheet it does not have are unassessed. `node scripts/overlay-lint.js <theme> <kind> <file>` prints the report.
  Run on Live's real pages, Paper's alert name reads 4.2:1 over a black frame. Nothing is switched on.
- **Is it ready?** (plan 289) A typeface the model drew now says whether it is ready for brand and UI text,
  on its page (`/fonts/made/:id`) and in `GET /api/v1/typefaces/:id` (`readiness`): every character drawn; every
  letter draws ink and no two fill the same shape, compared as the outlines the compiler places (a heuristic, and it
  says so); one cap height, baseline and x-height; a licence the open face it started from allows, from the catalog
  entry recorded when it was drawn (`ai_typefaces.base_source`, migration 0035: a base outside the library cannot
  pass; an unreadable catalog, a base that changed or left it, or one never recorded is unknown; an OFL base's name
  is not reused, matched word for word); and an OTF and a WOFF2 that both decode as this face, Regular, this drawing
  (a revision in the version string) with the outlines drawn. It also says how many styles the face has: one (Regular), or two once a Bold that shares its heights is drawn
  (with `DESIGN_AI_MAKE_BOLD` on).
  The compiler now places each outline in whole font units, so a face drawn with decimals no longer drifts by a few
  units along each contour in its files; a digit beside a base's name (Inter2, Fira9 Sans) counts as reusing it.
  The base recorded is the library entry the base and name check (`server/typefaces/source.js`) found, by slug or by
  family in any case, on the form, the API and the MCP tool alike.
- **/brand's Files row, checked in a browser** (plan 149): at 1280 px the file cards in one row are now one height
  (they were 62 and 72 px), and a card's name is in the text colour again (Design's plain-link colour had won over
  the page's own rule). A new Chromium test checks the row at 390 and 1280 px, light and dark: no sideways scroll,
  44 px targets, "Download all" is the ZIP family.json names, and every card downloads.
- **Icon references say what their licence allows** (plan 291). Each reference the glyph drafter finds is labelled
  from its licence: credit the author, no credit needed, no commercial use, keeps its own licence, no changes allowed,
  or rights unknown. Only a reference whose licence lets a changed copy become MIT is named to the model; the others
  stay on the review list as look-only, and a licence nobody listed is never read as an open one. Each draft keeps how
  the lookup went (`references_lookup`: found, empty, withheld, unavailable or not asked), so the review list says
  when the search did not answer, found none, or found icons that named no licence, instead of showing nothing for
  all three. `GET /api/v1/glyphs/drafts` carries each reference's `rights` and the lookup; drafts from before show
  their references alone.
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
- **A typeface starts from an open font, keeps its licence and gets its own name** (plan 289). When the maker draws a
  typeface (the form, `POST /api/v1/typefaces` and the MCP tool), a base font the open library does not carry (such as
  "Helvetica") is refused before a model run is spent; it was taken and labelled OFL. The face is offered under the
  base's own licence (OFL, UFL or Apache), in the row and in the font file's name table; with no base it stays OFL. It
  may not be called by the base's name or another library font's name, and a name made from the description leaves
  the base's name out (`server/typefaces/source.js`). The maker lists each base's licence and says this under the
  choice. `test/typeface-source.test.js` checks all three paths. A font library that cannot be read answers 503 and
  spends no run (it was read as empty, so any name passed); a name that joins the base's words ("RobotoSlab",
  "InterRounded") is the base's name; the API refuses a base or name that is not text, as MCP does; and redrawing a
  letter of an older face runs the same base check and takes the base's licence.
- **Your look: the Icons choice shows what you chose and what it really does** (plan 148). The three choices now
  follow your account's choice when it arrives after the page has loaded (they kept showing this device's old one, over
  a page already drawn the account's way). Each sample screen now sets the choice the way a real page does instead of
  forcing one style on every icon, so the rules win in the real order: the size, then your choice, then the rule that
  fills the tab you are on. Under Line that tab is filled, as on the real app bar; the sample showed it as lines.
  `test/look-icons-chrome.test.js` checks first paint, the radios, every screen and the real app bar at 390 and 1280 px,
  light and dark.
- **Icons: with no drawing model, Auto says it makes only exact shapes** (plan 147): when there is no model to draw
  with (none on Exchange and none of the person's own keys or machines), Draw and Draw, measure, fix are already left
  off (above); Auto's note in `GET /api/v1/glyphs/methods` and on /icons now says it makes only the exact shapes
  instead of promising to draw, measure and fix. A list that could not be read (`unread`) is not an empty one, so Auto
  keeps its note there, also when the lists cannot be read at all (`methods.unreadOptions()`, the route's fallback).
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
