import { beforeEach, describe, expect, it, vi } from "vitest";
const { createAero, createFlask, createDays, createWeather, createAssistant, createGuard } = vi.hoisted(
  () => ({
    createAero: vi.fn(),
    createFlask: vi.fn(),
    createDays: vi.fn(),
    createWeather: vi.fn(),
    createAssistant: vi.fn(),
    createGuard: vi.fn(),
  }),
);

vi.mock("@/lib/adapters/aerodatabox", () => ({ createAeroDataBoxFlights: createAero }));
vi.mock("@/lib/adapters/flask-model", () => ({
  createFlaskModel: createFlask,
  createDayListings: createDays,
}));
vi.mock("@/lib/adapters/weatherapi", () => ({ createWeatherApi: createWeather }));
vi.mock("@/lib/adapters/anthropic-assistant", () => ({
  createAnthropicAssistant: createAssistant,
  createAnthropicGuard: createGuard,
}));

const weatherApi = { conditions: vi.fn(), forecast: vi.fn() };
const innerSearch = vi.fn(async () => []);

beforeEach(() => {
  delete process.env.AERODATABOX_API_KEY;
  delete process.env.WEATHERAPI_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.MODEL_API_URL;
  createAero.mockReset();
  createFlask.mockReset();
  createDays.mockReset();
  createWeather.mockReset();
  createAssistant.mockReset();
  createGuard.mockReset();
  createAero.mockReturnValue({ search: innerSearch, findById: async () => null });
  createFlask.mockReturnValue({ predict: vi.fn() });
  createDays.mockReturnValue(vi.fn());
  createWeather.mockReturnValue(weatherApi);
  createAssistant.mockReturnValue({ reply: vi.fn() });
  createGuard.mockReturnValue({ check: vi.fn() });
  innerSearch.mockClear();
});

async function loadServices() {
  vi.resetModules();
  return import("@/lib/services");
}

describe("service composition", () => {
  it("uses the mock flights and no external clients without keys", async () => {
    const services = await loadServices();
    const flights = await services.flights.search({ origin: "DFW" });
    expect(flights.map((flight) => flight.flightNumber)).toContain("AA1234");
    expect(services.weather).toBeNull();
    expect(services.assistant).toBeNull();
    expect(services.assistantGuard).toBeNull();
    expect(createAero).not.toHaveBeenCalled();
    expect(createFlask).not.toHaveBeenCalled();
    expect(createWeather).not.toHaveBeenCalled();
    expect(createAssistant).not.toHaveBeenCalled();
  });

  it("selects the live adapters only when their keys are set", async () => {
    process.env.AERODATABOX_API_KEY = "aero-key";
    process.env.WEATHERAPI_KEY = "weather-key";
    process.env.ANTHROPIC_API_KEY = "anthropic-key";
    process.env.MODEL_API_URL = "http://model.test";
    const services = await loadServices();

    expect(createAero).toHaveBeenCalledWith("aero-key", { destinationCountries: ["US"] });
    expect(createWeather).toHaveBeenCalledWith("weather-key");
    expect(createFlask).toHaveBeenCalledWith("http://model.test", expect.any(Function), weatherApi);
    expect(createAssistant).toHaveBeenCalledWith("anthropic-key");
    expect(createGuard).toHaveBeenCalledWith("anthropic-key");
    expect(services.weather).toBe(weatherApi);
    expect(services.assistant).not.toBeNull();
    expect(services.assistantGuard).not.toBeNull();

    await expect(services.flights.search({ origin: "JFK" })).rejects.toMatchObject({
      name: "UnsupportedSearchError",
      message: expect.stringMatching(/Dallas/),
    });
    expect(innerSearch).not.toHaveBeenCalled();
  });
});
