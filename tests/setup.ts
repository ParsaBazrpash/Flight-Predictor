/**
 * Tests always exercise the built-in mocks. A developer shell that has live
 * provider keys must not turn the suite into calls against those providers.
 */
for (const name of [
  "AERODATABOX_API_KEY",
  "WEATHERAPI_KEY",
  "ANTHROPIC_API_KEY",
  "MODEL_API_URL",
  "ASSISTANT_DAILY_LIMIT",
]) {
  delete process.env[name];
}

process.env.ASSISTANT_HISTORY_SECRET = "test-history-secret";
