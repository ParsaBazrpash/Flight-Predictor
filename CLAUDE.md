# app/ — Next.js application

Scoped rules for the application code. The root `../CLAUDE.md` holds the full
project context; this file governs everything under `app/`.

## Baseline authority

Two documents govern this project and override anything below:

- **Requirements Documentation** — `../docs/baseline/requirements.txt`
- **Project Management Plan** — `../docs/baseline/project-management-plan.txt`

Anything stated in either is a rule. Anything absent from both is an **open
decision** for the Architecture Documentation (due 2026-10-16) — never present a
suggestion as a requirement. When asserting what the project requires, cite the
document and section.

### Binding requirements that shape this code

| Rule | Source | How it shows up here |
|---|---|---|
| Never fabricate an explanation the backend didn't return | UC4, UC5 exceptions | `confidence`/`factors` are optional in `contracts.ts`; UI renders the bare prediction when absent |
| Log every prediction generated | UC2, UC6 | `/api/predict` calls `predictionLog.record()` |
| Already-departed flights show actual status, not a prediction | UC2 exception | `PredictResponse` is a discriminated union |
| Empty search results are a normal outcome | UC1 exception | Returns `{flights: []}`; UI shows "No Flights Found" |
| Model, dataset and frontend stay separately updatable | NFR 5 | Ports + adapters; handlers never import a provider |
| Validate all input; errors disclose nothing internal | NFR 4 | Zod at every boundary; `ApiError` codes, real cause logged server-side only |
| Collect no PII; disclose LLM sharing | NFR 4 | No user accounts, no tracking, no profiling fields |
| Search < 5s, prediction < 5s, assistant first token < 10s | NFR 2 | Budget for any added dependency or round trip |
| External calls time out and retry with backoff | NFR 3 | Required in every real adapter |
| Runs on Chrome | NFR 7 | Baseline target |
| Every feature traces to a use case or NFR | PMP scope-creep risk | Flag untraceable work before building |

## Committed stack (PMP Table 1 — do not substitute)

Next.js · Node.js · Vercel · Google Colab · Google Drive · ONNX Runtime · GitHub ·
an LLM provider API. Added here beyond the PMP: **TypeScript**, **Tailwind CSS**,
**Zod**. Anything further is a team decision.

## Architecture

```
src/lib/contracts.ts   Zod schemas + types for every API boundary — the shared contract
src/lib/ports.ts       Interfaces: FlightRepository, PredictionService,
                       HistoryRepository, PredictionLog
src/lib/adapters/      Concrete implementations (currently mocks only)
src/lib/services.ts    Composition root — the ONLY place an adapter is selected
src/lib/risk.ts        Risk severity bands, shared by every surface
src/lib/http.ts        Body parsing, validation, safe error responses
src/app/api/           Route handlers, one per use case
```

Rules: import types from `contracts.ts` rather than redeclaring them; a route
handler never imports a provider directly; adding a data source means writing an
adapter that satisfies a port, then pointing `services.ts` at it. Schema changes
are a cross-team decision — both frontend and backend compile against them.

## Design system

Tokens live in `src/app/globals.css`. **Components reference tokens by role, never
raw hex.** Adding a literal color to a component is a bug.

### Typography
System font stack only — `system-ui, -apple-system, "Segoe UI", Roboto, Helvetica,
Arial, sans-serif`. **No web fonts, no Google Fonts, no display or serif faces.**
Nothing should be downloaded to render text. `tabular-nums` on any column of
figures that must align vertically (table rows, axis ticks, percentages).

### Surfaces & ink
| Role | Token | Light | Dark |
|---|---|---|---|
| Page plane | `--page` | `#f9f9f7` | `#0d0d0d` |
| Card / chart surface | `--surface` | `#fcfcfb` | `#1a1a19` |
| Primary ink | `--ink-primary` | `#0b0b0b` | `#ffffff` |
| Secondary ink | `--ink-secondary` | `#52514e` | `#c3c2b7` |
| Muted (axes, captions) | `--ink-muted` | `#898781` | `#898781` |
| Hairline border | `--border` | `rgba(11,11,11,.10)` | `rgba(255,255,255,.10)` |
| Gridline | `--gridline` | `#e1e0d9` | `#2c2c2a` |

### Risk severity — reserved, never themed, never reused as series colors
| Level | Token | Hex | Threshold |
|---|---|---|---|
| Low | `--risk-low` | `#0ca30c` | p < 0.20 |
| Moderate | `--risk-moderate` | `#fab219` | 0.20 ≤ p < 0.40 |
| Elevated | `--risk-elevated` | `#ec835a` | 0.40 ≤ p < 0.65 |
| High | `--risk-high` | `#d03b3b` | p ≥ 0.65 |

Thresholds live in `src/lib/risk.ts` — never inline them in a component. **They are
placeholders**: no baseline document defines severity bands, and the PMP requires
accuracy targets to be agreed with the sponsor. Confirm with RTX.

A severity color is **always** accompanied by its text label and the percentage.
Color alone never carries meaning — `warning` and `elevated` fall below 3:1 on the
light surface by design, and the label is the mitigation.

### Categorical series (UC3 trends) — assigned by entity, never by rank
| Series | Token | Light | Dark |
|---|---|---|---|
| Delay | `--series-delay` | `#2a78d6` | `#3987e5` |
| Cancellation | `--series-cancellation` | `#eb6834` | `#d95926` |
| Diversion | `--series-diversion` | `#1baf7a` | `#199e70` |

Validated all-pairs in both modes: CVD ΔE 9.2 light / 9.4 dark (target ≥ 8),
normal-vision ΔE 24.0 / 20.9 (floor ≥ 15).

- **Capped at three.** A fourth measure becomes its own chart, not a fourth hue.
- A filter that removes a series must not repaint the survivors.
- Diversion aqua measures 2.74:1 on the light surface, so any chart using it
  **must** carry visible direct labels or a table view.
- Re-run the validator before changing any series color.

### Sequential ramp
One hue, light → dark (`--seq-100` … `--seq-700`), for continuous magnitude only.
Never a rainbow. Never a hue at a diverging midpoint.

### Charting rules
- **Never a dual-axis chart.** Two measures of different scale → two charts,
  small multiples, or index to a common base.
- Legend present for ≥ 2 series; ≤ 4 series also directly labeled.
- Thin marks, 2px lines, ≥ 8px markers, recessive grid and axes.
- Hover/tooltip by default on any plotted chart.
- A table view always exists — identity is never color-alone.

### Accessibility
Target **WCAG 2.1 AA**. This operationalizes the Requirements doc's otherwise
untestable "intuitive and accessible navigation" (NFR 1); confirm the standard
with the team before the Architecture Documentation locks.
Visible keyboard focus is global (`:focus-visible` in `globals.css`) — do not
remove outlines. Dark mode is selected, not an automatic inversion; it follows the
OS setting and must stay overridable via `[data-theme]`.

## Open decisions — not requirements
Database · live flight data provider · historical dataset · component library ·
charting library · test frameworks · LLM provider and model · access control for
the UC6 maintainer endpoint · risk-band thresholds · WCAG target.
