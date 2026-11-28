# Predictive Analytics Application — app

Next.js front end and API layer for Group 5's RTX project.
The baseline requirements live in `../docs/baseline/`; `../CLAUDE.md` is the working summary.

## Run it

```bash
npm install
cp .env.example .env.local   # optional keys; see the comments in .env.example
npm run dev      # http://localhost:3000
```

Without `AERODATABOX_API_KEY`, flight search and predictions are built-in mocks. With it,
predictions need the Flask service running, and use weather only with `WEATHERAPI_KEY`.

The assistant needs `ANTHROPIC_API_KEY` and `ASSISTANT_HISTORY_SECRET` (any long random
string). Without the key it shows its "unavailable, use flight search" card. It works
with the mock flights, so you can try it with no other key.

The Flask model service runs separately; see [`backend/README.md`](backend/README.md).
On Vercel the two deploy as one project with Flask kept private; see `vercel.json`.

## What exists

| Path | Use case | State |
|---|---|---|
| `src/lib/contracts.ts` | all | **Real.** Zod schemas + types for every endpoint. |
| `src/lib/ports.ts` | all | **Real.** Interfaces the rest of the system plugs into. |
| `src/lib/adapters/mock.ts` | all | Scaffolding. Hard-coded data, replaced during Implementation. |
| `src/lib/adapters/aerodatabox.ts` | UC1, UC2 | **Real.** Live flight search/status via AeroDataBox (RapidAPI free plan). Used when the key is set. |
| `src/lib/adapters/weatherapi.ts` | §1 context | **Real.** Airport weather from WeatherAPI.com — current, or the hourly forecast for the flight's scheduled time (free plan: 3 days ahead). Needs `WEATHERAPI_KEY`; without it the card shows "Weather unavailable". |
| `src/lib/adapters/fetch-with-retry.ts` | NFR 3 | Timeout + retry with backoff for every real adapter. |
| `src/lib/service-area.ts` | UC1 | Service area: Dallas (DFW, DAL) departures to U.S. destinations. Enforced server-side; the UI's fixed "From" field reads it too. |
| `src/lib/services.ts` | all | Composition root — swap adapters here, nowhere else. |
| `src/app/api/flights/search` | UC1 | Handler real; live data with a key, mocked without. |
| `src/app/api/predict` | UC2, UC4 | Handler real (incl. departed-flight and logging paths). Uses the Flask model when `AERODATABOX_API_KEY` is set, mock predictions with mock flights otherwise. DFW departures only. Predicts with whatever inputs it can get. |
| `src/app/api/history` | UC3 | Handler real, aggregates mocked. |
| `src/app/api/weather` | §1 context | `GET ?airport=DFW[&at=ISO]` — current conditions, or the forecast for `at`; 404 when there is no U.S. report or `at` is beyond the forecast window. |
| `src/components/weather-panel.tsx` | §1 context | Departure/arrival weather tiles. Context only, never shown as a prediction factor. |
| `src/app/api/accuracy` | UC6 | Handler real, scoring not implemented. |
| `src/app/page.tsx` | UC1, UC2, UC4 | Working search → predict flow. Its state lives in `src/components/lookup-state.tsx`, above the pages, so it survives switching pages. |
| `backend/` | UC2 | **Real.** Flask service hosting the trained delay model. Answers `/api/predict`. The model installer and the tests live outside this repo, in `../model-training/`. |
| `src/lib/schedule-counts.ts` | UC2 | **Real.** What the model needs from the day's schedule, from a flight listing. |
| `src/lib/adapters/flask-model.ts` | UC2 | **Real.** Delay predictions from the Flask service. Each departure date's listing costs up to 4 of 400 monthly AeroDataBox units, cached an hour per instance. Gives no cancellation or diversion probability, confidence or factors, so those stay absent. |
| `src/app/api/assistant` | UC5 | **Real.** The conversational assistant. Streams its reply as newline-delimited `AssistantEvent` JSON. |
| `src/lib/adapters/anthropic-assistant.ts` | UC5 | **Real.** Claude Sonnet 5.5 behind the `AssistantModel` port, plus the screening call (`AssistantGuard`). Needs `ANTHROPIC_API_KEY`. |
| `src/lib/assistant/` | UC5 | Tools the model may call (search, predict, suggest), its instructions, the screening rules and fixed refusals, and signed history. |
| `src/lib/predict-flight.ts` | UC2, UC5 | The prediction step shared by `/api/predict` and the assistant, so both log every prediction. |
| `src/components/assistant/` | UC5 | The chat, docked as a side panel on every page from the root layout. An estimate it gives opens with full details on the home page. |
| `src/lib/rate-limit.ts` | none (protects quota) | Per-client limits on every API route, and a daily cap on the assistant. Per server instance only. |

### How the assistant stays honest and on topic

- It answers from the search and predict services only, through tools. Its cards show those
  results themselves, so it cannot display a figure the services did not return, and it
  gives no reasons for an estimate (UC4, UC5).
- A separate screening call with no tools turns away off-topic questions and prompt
  injection with fixed text, before the model with the tools sees them.
- The browser sends the conversation back with each question (the server keeps none,
  NFR 4). Assistant turns in it are signed by the server, and unsigned ones are dropped.
- Estimates made without a weather forecast (more than three days out) say they are less
  reliable.

## Working on this

`src/lib/contracts.ts` is the contract between all seven of us. Import types from
there rather than redeclaring them, and raise schema changes with the team before
merging — both the frontend and the backend compile against it.

Adding a real data source or database means writing an adapter that satisfies a
port in `src/lib/ports.ts`, then pointing `services.ts` at it. No route handler
should ever import a provider directly.

Two behaviors are requirements, not preferences:
- Every prediction generated by UC2 must be recorded — UC6 has nothing to score otherwise.
- Confidence and factors are optional. When they are missing, show the prediction
  without them. Never synthesize an explanation the backend did not return.

## Open decisions

Neither baseline document specifies these; they belong in the Architecture
Documentation (due 2026-10-16): database, historical
dataset, component/charting libraries, test frameworks, and access
control for the UC6 maintainer endpoint. The live flight data provider
(AeroDataBox, chosen 2026-10-06), the weather provider (WeatherAPI.com,
chosen 2026-10-19), the LLM provider (Anthropic, Claude Sonnet 5.5, used from
2026-11-27) and the assistant's side-panel layout still need to be recorded there.
So do the risk-band thresholds in `src/lib/risk.ts`, which are placeholders to
confirm with RTX, and a shared store or firewall rule for rate limits.
