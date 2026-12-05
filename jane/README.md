# 🎈 Jane — AI voice assistant (routed by Jev)

Jane is a Jarvis-style voice assistant. She shows up as a **pink gas balloon** and works on
**phones and PCs** (it's a web app you can install on your home screen).

You talk (or type) → **Jev**, the AI router, decides which skill should handle it → Jane answers
out loud and shows the result.

| Skill | What Jane does | What you get |
|---|---|---|
| ✉️ **email** | Reads an email you paste and writes the reply (or writes a new email) | Editable reply + 2 other tones, *Copy*, *Open in mail app* |
| 🧊 **model3d** | Designs 3D-printable pieces: decorations, event pieces, cake toppers, signs, holders… | Live 3D preview, **STL download** (any slicer) and **OpenSCAD** source, print settings |
| 💡 **electronics** | LEDs, LED strips, servos, animatronics, sensors on ESP32 / Arduino / Pico | Parts list, pin-by-pin wiring, power sizing, complete code (.ino / .py), steps, safety |
| 💬 **chat** | Ideas, questions, planning, anything else | Answer in Markdown |

Skills connect: an electronics project suggests a printable enclosure and has a **“Design the
3D part”** button that sends it to the 3D skill. Follow-ups work too (*“make it 20% bigger”*,
*“add a heart on the side”*), because Jane remembers her last results.

## Run it

Needs Node.js 22.18+ (it runs the TypeScript directly, no build step) and Claude API access.

```bash
cd jane
npm install
cp .env.example .env    # put your ANTHROPIC_API_KEY in .env (or run `ant auth login`)
npm start
```

Open **http://localhost:3000** on the PC. Tap the balloon and speak, or type.

### Keep Jane running 24/7

| Where | Command | What it does |
|---|---|---|
| Your PC | `npm run forever` | Restarts Jane within seconds if she ever crashes. Leave the window open. |
| PC, VPS or cloud with Docker | `docker compose up -d` | Runs in the background, restarts after crashes **and after reboots**. Reads `.env`. |
| Linux server without Docker | systemd unit below | Same, managed by the system. |

```ini
# /etc/systemd/system/jane.service  →  sudo systemctl enable --now jane
[Service]
WorkingDirectory=/path/to/jane
ExecStart=/usr/bin/node --env-file-if-exists=.env server.ts
Restart=always
User=youruser
[Install]
WantedBy=multi-user.target
```

Check she's alive any time at `/api/health`. A computer that sleeps or shuts down stops Jane
too, so for true 24/7 use a machine that stays on, or a small cloud server.

### On your phone

- Same Wi-Fi: open `http://<your-PC-IP>:3000`. Typing works right away.
- **Voice needs HTTPS** on phones (browsers only allow the mic on `https://` or `localhost`).
  The easiest way is a tunnel, e.g. `cloudflared tunnel --url http://localhost:3000`, then open
  the `https://…` link it prints. Or deploy the folder to any Node host.
- Then use *Add to Home Screen* — Jane opens full-screen like an app.
- If other people can reach the server, set an access code so they can't use your API key:
  `JANE_ACCESS_TOKEN=some-secret npm start`, and type the same code in Jane's ⚙︎ settings.

### Settings (⚙︎)

- **Language**: PT / EN / ES (voice in and out follow it).
- **“Jane…” mode**: always listening; say *“Jane, …”* and the request. Best on Chrome/Edge.
- **Voice**: pick the speaking voice your device offers.
- 🔊 mutes the spoken answers.

### Environment variables

| Variable | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | – | Claude API key (or use `ant auth login`) |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Where the server listens |
| `JANE_ACCESS_TOKEN` | – | Optional access code required from the browser |
| `JANE_MODEL` | `claude-opus-5-5` | Claude model used by Jev and all skills |

## How it's built

**Jev is Jane's brain, written in type-safe TypeScript.** Every answer from Claude is described
by a [Zod](https://zod.dev) schema: the same schema tells Claude what to return *and* checks the
reply before it reaches the screen, so the code always gets the exact type it expects. Requests
from the browser are validated the same way. The route table is typed too: a new route without
its skill and data type doesn't compile.

```bash
npm run typecheck   # tsc, strict mode
npm test            # Jev end-to-end against a fake Claude server (no API key needed)
```

```
jane/
├── server.ts            plain Node http server: static files + POST /api/jane
├── jev/                 the brain
│   ├── types.ts         request schema, routes, Skill / SkillResult types
│   ├── router.ts        Jev: picks the skill (typed decision) and rewrites the task
│   ├── claude.ts        askJSON(schema) → typed value; refusal fallback, error handling
│   └── skills/          email.ts · model3d.ts · electronics.ts · chat.ts · persona.ts
├── test/jev.test.ts     routing, schema rejection, refusals, request validation
└── public/
    ├── index.html       balloon UI (SVG), PWA manifest, service worker
    ├── app.js           voice in (Web Speech API), voice out (speechSynthesis), cards
    ├── viewer.js        three.js preview, CSG holes (three-bvh-csg), STL export
    └── shapes.js        3D part format, shared by server (OpenSCAD) and browser (STL)
```

- The 3D skill builds objects from printable primitives (box, sphere, ellipsoid, cylinder/cone,
  torus, star, heart, 3D text) plus *subtract* parts for holes, LED channels and hollows.
  Units are millimetres, Z up, bed at z = 0.
- If the main model declines a request, the API automatically retries on a fallback model
  (`fallbacks: "default"`).
- **Adding a skill**: add the route name to `ROUTES` in `jev/types.ts`, create
  `jev/skills/<name>.ts` (a Zod schema + a `Skill<YourData>`), then add it to `RouteData` and
  `SKILLS` in `jev/router.ts` — the compiler tells you if anything is missing. Finally add a card
  renderer in `public/app.js`.

### Ideas for next steps

- Connect Gmail / Outlook so Jane reads the inbox and sends replies herself (OAuth).
- Send STL files straight to the printer (OctoPrint / Bambu / Klipper API).
- Flash the generated code to an ESP32 from the browser (Web Serial).
