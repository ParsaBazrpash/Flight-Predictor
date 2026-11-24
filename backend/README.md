# Model service (Flask)

Serves the delay model. Takes a flight and a WeatherAPI.com response, and returns the
chance of a 15+ minute departure delay.

| File | What it is |
|---|---|
| `app.py` | The API endpoints |
| `features.py` | Turns API data into the 27 model inputs |
| `model/delay_model.py` | The model, as generated pure Python (18 MB). Don't edit it |
| `model/carrier_lookup.json` | Who flies each AA flight number. Also generated |
| `model/destination_lookup.json` | Distance and time zone of each destination. Also generated |

The installer that generates `model/`, and the tests, live outside this repo, in
`../../model-training/`, next to the dataset.

## Run it

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/flask --app app run --port 5001
```

On Windows the commands live in `.venv\Scripts\`. Port 5001 because macOS AirPlay
holds 5000. Then run `npm run dev` at the repo root. Predictions on the home page, and
**Run with live data** in the temporary panel, need `AERODATABOX_API_KEY` and
`WEATHERAPI_KEY` in `.env.local`. **Run with sample data** needs neither.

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
    "scheduledDeparture": "2026-11-07T23:30:00Z", // must carry a UTC offset
    "scheduledArrival": "2026-11-08T01:55:00Z"    // so must this
  },
  "schedule": {
    "departuresSameDay": 812,
    "sameHourFlightNumbers": ["AA1234", "AA3457"] // same DFW hour, all airlines
  },
  "weather": { /* forecast.json, exactly as WeatherAPI.com returns it */ }
}
// schedule and weather may be null
```

The response carries `delayProbability`, `modelVersion`, `generatedAt`,
`weatherReading` (the reading used, `null` when there was none) and `features` (the exact
model inputs, `null` where one is blank).

Errors use the app's `{error: {code, message}}` shape: `VALIDATION_ERROR` (400),
`PREDICTION_UNAVAILABLE` (503).

## Where each model input comes from

| Feature | Source | How |
|---|---|---|
| `weather_temp_c`, `weather_dewpoint_c`, `weather_dewpoint_spread_c` | WeatherAPI `temp_c`, `dewpoint_c` | As is, and the difference |
| `weather_present_code` | WeatherAPI `condition.code` | Mapped to the NOAA code the model saw; table in `features.py` |
| `weather_wind_speed_mps`, `weather_wind_calm` | WeatherAPI `wind_kph` | Under 1.5 m/s is calm, recorded as 0, as NOAA does |
| `weather_wind_dir_deg` | WeatherAPI `wind_degree` | Nearest ten degrees, north is 360; blank when calm |
| `weather_wind_gust_mps` | WeatherAPI `gust_kph` | Blank below 7.2 m/s, the lowest gust NOAA reports |
| `weather_wind_along_runway_mps`, `weather_wind_cross_runway_mps` | WeatherAPI `wind_kph`, `wind_degree` | Components relative to runway 17/35 (170°), unsigned |
| `weather_precip_mm`, `weather_precip_period_h`, `weather_precip_rate_mm_per_h` | WeatherAPI `precip_mm` | Period is always 1 hour |
| `weather_ceiling_m` | None | Always blank; WeatherAPI has no ceiling |
| `is_weekend`, `month_cos`, `dow_cos` | Flight departure | DFW date. `cos(2π × month / 12)`, `cos(2π × weekday / 7)`, Monday = 1 |
| `scheduled_dep_minutes_since_midnight`, `dep_minute_of_day_sin`, `dep_minute_of_day_cos` | Flight departure | DFW local time |
| `scheduled_arrival_minutes_since_midnight` | Flight arrival | Local time at the destination, by `model/destination_lookup.json` |
| `distance_miles` | Destination | `model/destination_lookup.json` |
| `carrier`, `carrier_flight`, `route_carrier` | Flight number, destination | AA numbers go through `model/carrier_lookup.json`, because flight APIs label regional flights AA; other brands keep their own code |
| `sched_departures_same_hour_carrier` | AeroDataBox listing | Flights that hour by the same operating airline, this flight included |
| `sched_departures_same_day` | AeroDataBox listing, counted in `src/lib/schedule-counts.ts` | Sent in `schedule` |

The model accepts blanks. On 2025 flights with weather, a blank ceiling changed ROC AUC by
less than 0.001 overall and by 0.002 when any weather code was reported. A destination the
model never saw leaves distance and arrival blank.

A flight is always scored with whatever it has (team decision). How far off that leaves it,
on 2025 flights, of which 30% left late from January to August:

| Missing | When | ROC AUC | Average prediction |
|---|---|---|---|
| Nothing | Within the forecast | 0.712 | 28% |
| Weather | Beyond the 3-day forecast, or a WeatherAPI failure | 0.628 | 38% |
| Schedule counts | An AeroDataBox failure | 0.655 | 10% |
| Both | | 0.529 | 25% |

Only 570 of 2.3 million training rows had no weather, and none had no counts.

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
