# Bolo Fit

**Bolo, aur fit raho.** A voice-first fitness app for India. Speak in Hindi, Hinglish or English to log
meals, ask your AI coach what to eat or which exercise to do, and work out at home with a camera coach that
counts your reps and corrects your form out loud.

Built for **India Runs on Voice** (Scaler × Wispr), Round 2.

## Run it

```bash
docker compose up --build
```

Open <http://localhost:3000> in **Chrome**. No keys are needed: without them the app uses its built-in rules,
offline workout planner and the browser's voice. For the full experience, copy `.env.example` to `.env` and
add an OpenAI-compatible AI key (we use Azure OpenAI) and a Sarvam AI key.

Without Docker: `scripts/dev.sh` starts all three APIs and the web app at <http://localhost:5173>.

## Deploy

On [Render](https://render.com): Dashboard → **New → Blueprint** → pick this repo. `render.yaml` creates the
three APIs and the web app, and asks once for the AI and Sarvam keys. The web app proxies `/api/*` to the APIs,
so the browser sees one HTTPS URL (needed for the mic and camera). On the free plan the services sleep after
15 minutes and the diary resets on restart, so open the app a few minutes before a demo.
To host only the web app on Netlify instead, `netlify.toml` points it at the same Render APIs.

## What it does

| Tab | What you get |
|---|---|
| **Aaj** | Today at a glance: kcal left (ring), protein, carbs, fat, water, every meal as a thali. Tap the mic and talk: "2 roti aur ek katori dal khayi" → it reads back the calories and asks "jod doon?" → "haan". Water and exercise log straight away. |
| **Coach** | The whole conversation. Ask anything about food and fitness: "khane ke baad kya exercise karun?", "kitni calories bachi?", "dinner mein kya khaun?", "samosa burn karne ke liye kitna chalna padega?". The coach sees your real diary, your targets and the time you last ate. |
| **Workout** | Camera coach (on-device pose tracking): plans a workout from your voice, counts reps, corrects form in Hinglish, five home exercises. Every set's calories go into today's diary. |
| **Profile** | Voice onboarding with only 4 questions (age, height, weight, target weight). Calorie and protein targets are calculated (Mifflin-St Jeor, max 500 kcal deficit, safe minimums) and become the diary's goals. Voice, speed, language, what the coach remembers. |

**Guardrails:** every sentence passes an instant safety check first. Emergencies (chest pain → 112), self-harm
(Tele-MANAS 14416), adult topics, medication doses, crash diets and off-topic requests ("python code likh do")
get a safe reply and never reach the AI. The AI itself is told to answer only food and fitness questions, uses
tools for every number, and its replies are checked again on the way out.

## How it fits together

```
                      ┌──────────────────────── web (React 19, nginx :3000) ────────────────────────┐
  mic ─► Sarvam STT ─►│  one conversation engine                                                   │
  (or Chrome speech)  │   onboarding? ─► coach /onboard                                             │
                      │   pending meal? ─► "haan" / "nahi" / correction                             │
                      │   safety check ─► coach /guard (rules, instant)                             │
                      │   diary brain  ─► diary /parse ─► log food / water / exercise / undo        │
                      │   questions    ─► coach /chat  (AI + tools, sees the diary)                 │
  speaker ◄─ Sarvam ◄─│  replies (Bulbul v4 flash, Ritu voice; device voice without a key)          │
                      │  Workout tab: MediaPipe pose on device ─► rules ─► spoken cues ─► diary     │
                      └──────────┬────────────────────────┬──────────────────────────┬─────────────┘
                     /api/diary  │           /api/coach   │            /api/workout  │
                     diary-api (Node)         coach (Python FastAPI)    workout-api (Node)
                     meals, water, chats,     onboarding, targets,      AI plans and set reviews,
                     notes, Sarvam speech     guardrails, AI coach      Sarvam speech
```

| Service | Folder | Tests |
|---|---|---|
| Web app | `web/` (React 19 + Vite + TS) | `cd web && npm test` (174) |
| Diary API | `services/diary-api/` (Node, Express) | `cd services/diary-api && npm test` (55) |
| Workout API | `services/workout-api/` (Node) | `cd services/workout-api && npm test` (15) |
| Coach API | `services/coach/` (Python, FastAPI) | `cd services/coach && .venv/bin/python -m pytest` (154) |

The AI never invents numbers: the diary brain only picks foods from our one food list (owned by the diary service; the coach and the Foods tab read the same list, and users can add their own foods),
the coach calls tools for calories, targets and exercise minutes (MET formula), and the camera rules, not an
AI, count reps and judge form.

## The food list

One file, [`services/diary-api/src/data/foods.tsv`](services/diary-api/src/data/foods.tsv), holds every food (about 560 across
21 categories: breads, rice, dal, vegetable dishes, paneer, meat, fish, South Indian, street food, sweets, drinks, fruits,
nuts, fast food, packaged items, fitness foods and more). Each row has English and Hindi names, spellings people use, per
100 g calories, carbs, fat, protein, fibre, sodium and sugar, serving sizes, and what it contains (dairy, egg, meat, fish)
for the diet and allergy checks. The numbers are **estimates** written from typical published ranges (IFCT 2017, USDA), not
lab data, and the app says so. The coach and the Foods tab read the same list through the API, and users can add their own
foods on top. `npm test` in `services/diary-api` checks the file: unique ids, Hindi names, calories that match the macros,
and no two foods sharing a spelling.

## Keys (all optional) — `.env`

| Variable | Adds | Without it |
|---|---|---|
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | AI coach answers, diary understanding of free speech, AI workout plans | Rule-based coach, phrase parser, offline planner |
| `SARVAM_API_KEY` | Hindi/Hinglish speech-to-text and the natural Ritu voice | Chrome's speech recognition and the device voice |
| `SARVAM_SPEAKER` | Default voice (users can change it in Profile) | `ritu_hi_conversation` |

Never commit `.env`; it is git-ignored.

## Team

- **Diary** (voice meal logging, diary API): teammate 1
- **Workout** (camera coach, pose rules, workout API): teammate 2
- **Coach** (AI coach, guardrails, onboarding and targets, unified app and design): Arnit

Docs: [coaching rules](docs/coaching-rules.md), [calorie method](docs/calories.md),
[design plan](DESIGN_PLAN.md), [design memory](DESIGN_MEMORY.md).

*Not a medical device. Diet and fitness suggestions only; nutrition values are approximate. Stop exercising
if you feel pain, dizziness or breathlessness, and talk to a doctor.*
