# Model service (Flask)

Serves the delay model. Takes a flight and a WeatherAPI.com response, and returns the
chance of a 15+ minute departure delay.

| File | What it is |
|---|---|
| `app.py` | The API endpoints |
| `features.py` | Turns API data into the eight model inputs |
| `model/delay_model.py` | The model, as generated pure Python. Don't edit it |
| `model/carrier_lookup.json` | Who flies each AA flight number. Also generated |

Training and the tests live outside this repo, in `../../model-training/`, next to the
notebook and the dataset.

## Run it

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/flask --app app run --port 5001
```

On Windows the commands live in `.venv\Scripts\`. Port 5001 because macOS AirPlay
holds 5000. Then run `npm run dev` at the repo root and use the temporary panel on
the home page. **Run with sample data** needs nothing else. **Run with live data**
needs `AERODATABOX_API_KEY` and `WEATHERAPI_KEY` in `.env.local`.

Flask doesn't reload on its own, so restart it after changing anything here.

## API

`GET /health` returns `{status, modelVersion}`.

`POST /predict`:

```jsonc
{
  "flight": {
    "origin": "DFW",                              // the only origin accepted
    "flightNumber": "AA1234",                     // the operating carrier comes from this
    "destination": "ORD",
    "scheduledDeparture": "2026-11-07T23:30:00Z"  // must carry a UTC offset
  },
  "schedule": { "departuresSameHour": 42, "departuresSameDay": 812 },
  "weather": { /* forecast.json, exactly as WeatherAPI.com returns it */ }
}
```

The response carries `delayProbability`, `modelVersion`, `generatedAt`,
`weatherReading` (the reading used) and `features` (the exact model inputs).

Errors use the app's `{error: {code, message}}` shape: `VALIDATION_ERROR` (400),
`FORECAST_OUT_OF_RANGE` (404), `PREDICTION_UNAVAILABLE` (503).

## Where each model input comes from

| Feature | Source | How |
|---|---|---|
| `weather_present_code` | WeatherAPI `condition.code` | Mapped to the NOAA code the model saw; table in `features.py` |
| `weather_wind_cross_runway_mps` | WeatherAPI `wind_kph`, `wind_degree` | `speed × \|sin(direction − 170°)\|`, relative to runway 17/35 |
| `day_of_week` | Flight departure | Local day, Monday = 1 |
| `near_holiday_3d` | Flight departure | Within 3 days of a U.S. federal holiday |
| `destination` | Flight | As is |
| `carrier` | Flight number | AA numbers go through `model/carrier_lookup.json`, because flight APIs label regional flights AA; other brands keep their own code |
| `sched_departures_same_hour`, `sched_departures_same_day` | AeroDataBox listing, counted in `src/lib/schedule-counts.ts` | Sent in `schedule`. The sample run sends medians for a 2025 Saturday instead |

The weather reading is current conditions if departure is within an hour of the
response's `localtime_epoch`, otherwise the forecast hour containing departure. This
is the same rule as `src/lib/adapters/weatherapi.ts`.

Training used observed weather at departure, while the service reads a forecast for
flights more than an hour out. WeatherAPI's free plan only covers three days. Carriers
and destinations the model never saw are accepted and scored as unknown categories.

## Deploying to Vercel

This service deploys with the Next app as one Vercel project; see `vercel.json` at the
repo root. It has no public route, because `/predict` has no authentication. The Next
app reaches it through a service binding, and Vercel injects the URL as `MODEL_API_URL`,
so don't set that variable on the project.

To run both services together the way they deploy, use `vercel dev --local` at the repo
root. It needs a newer Python than the 3.9 macOS ships; 3.12 works.
