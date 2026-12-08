# Dear Sir/Madam

A browser-based arcade game about exercising the EU's right of access to documents
(Regulation (EC) No 1049/2001) via the transparency platform asktheeu.org.

You play Marta, a freelance journalist in Brussels. Fragments of request text rain
down — every letter is built from three parts: ■ intro, ● request, ★ ending.
Catch one of each part in the same colour to complete a request, dodge the junk,
juggle three institutions (blue ★ Commission, amber ◆ Council, magenta ● EEAS/Frontex),
and survive the waiting game: 15 working days, a single +15-day extension,
confirmatory applications, administrative silence. Once sent, a request blocks
out its slot at the top and counts down right there.

The game currently runs in **endless mode**: there are no levels — a stack of
little calendars in the top-right corner counts down your remaining working
days. One calendar is a working week of 5 days (~1.87 real seconds per working
day, so a week lasts ~9 seconds); the run starts with four calendars and every
request that receives an answer adds a new one to the stack. Calendars vanish
once they run down to zero; the run ends when the whole stack is gone. Clutter
can only be removed by catching a green shredder block (they glow red and tear
out a filled part while no request carries clutter). The level/scenario
progression is still in the code and can be re-enabled by setting
`useLevels = true` in `js/game.js`.

## Run

No backend. Just open `index.html` directly in a browser (works from `file://`),
or serve the folder statically if you prefer:

```
cd "Dear Sir Madam"
python3 -m http.server 8000   # or: npx serve
# open http://localhost:8000/
```

## Controls

- ←/→ or A/D — run
- Z / Space / ↑ — jump (double jump unlocks after your first successful request)
- Fragments fill the request of their own colour automatically — no manual switching
- Enter — SEND a complete request
- Dodge junk and red shredder blocks; a green shredder (while you have clutter) removes clutter
- Gamepad and touch controls supported

## URL parameters (testing / reproducibility)

- `?seed=12345` — fixed RNG seed (shown on the end screen; runs are replayable)
- `?lang=en|fr|de|es` — language
- `?sim=1&runs=1000` — headless simulation: 1000 auto-plays, outcome distribution vs. the
  real asktheeu.org stats (±10 points check). Result JSON in `#sim-result`.
- `?autotest=1` — bot plays a live run on the canvas; result JSON in `#autotest-result`.

## Headless Firefox testing

```
firefox --headless --screenshot shot.png --window-size=1100,900 "http://localhost:8000/"
firefox --headless --dump-dom --virtual-time-budget=120000 "http://localhost:8000/?sim=1&runs=1000" | grep -A40 sim-result
firefox --headless --dump-dom --virtual-time-budget=90000 "http://localhost:8000/?autotest=1&seed=42" | grep -A20 autotest-result
```

In VMs where the Firefox compositor crashes (`RenderCompositorSWGL failed mapping
default framebuffer`), `--dump-dom`/`--screenshot` die with a channel error. Drive
Marionette instead (`firefox --headless --marionette --marionette-port 2828`) and speak
the length-prefixed `[0,id,command,params]` protocol — e.g. `WebDriver:NewSession`,
`WebDriver:Navigate`, `WebDriver:ExecuteAsyncScript` with
`DSM.Sim.run(1000,{}).then(r=>cb(JSON.stringify(r)))`.

## Structure

- `index.html`, `css/style.css` — shell, HUD, screens
- `js/rng.js` — seeded RNG (mulberry32)
- `js/calendar.js` — working-day calendar (Mon–Fri + EU holidays; all countdowns use it)
- `js/game.js` — engine: fixed-timestep loop, player, fragments, request state machine
- `js/sim.js` — headless simulation + bot
- `data/*.js` — all content is data-driven plain-JS data files (fragments, scenarios, rights codex, strings EN/FR/DE/ES). They load via `<script>` tags so the game also runs when opened directly via `file://` — no server needed.

## Sources

See the in-game credits screen. Regulation (EC) No 1049/2001 (EUR-Lex), asktheeu.org
(Access Info Europe), AskTheEU 2020 user survey, Access Info Europe Council report
2011–2013, and related guides. Cases dramatised from real request patterns; not legal advice.
