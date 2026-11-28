import { describe, expect, it } from "vitest";
import {
  AccuracyResponse,
  AirportCode,
  AssistantRequest,
  Flight,
  FlightNumber,
  FlightSearchRequest,
  HistoryRequest,
  HistoryResponse,
  PredictRequest,
  PredictResponse,
  Prediction,
  WeatherRequest,
} from "@/lib/contracts";
import { sampleFlight } from "../helpers";

describe("contract primitives", () => {
  it("accepts airport codes and flight numbers in the documented shape", () => {
    expect(AirportCode.safeParse("DFW").success).toBe(true);
    expect(AirportCode.safeParse("dfw").success).toBe(false);
    expect(AirportCode.safeParse("DFWA").success).toBe(false);
    expect(FlightNumber.safeParse("AA1234").success).toBe(true);
    expect(FlightNumber.safeParse("9E88").success).toBe(true);
    expect(FlightNumber.safeParse("AA 1234").success).toBe(false);
    expect(FlightNumber.safeParse("aa1234").success).toBe(false);
    expect(FlightNumber.safeParse("AAAA").success).toBe(false);
  });
});

describe("FlightSearchRequest", () => {
  it("requires at least one criterion", () => {
    expect(FlightSearchRequest.safeParse({}).success).toBe(false);
    expect(FlightSearchRequest.safeParse({}).error?.issues[0]?.message).toMatch(/flight number/i);
    expect(FlightSearchRequest.safeParse({ date: "2026-11-07" }).success).toBe(true);
    expect(FlightSearchRequest.safeParse({ destination: "ORD" }).success).toBe(true);
    expect(FlightSearchRequest.safeParse({ date: "11/07/2026" }).success).toBe(false);
  });
});

describe("PredictRequest and PredictResponse", () => {
  it("requires a flight id", () => {
    expect(PredictRequest.safeParse({ flightId: "f-1" }).success).toBe(true);
    expect(PredictRequest.safeParse({ flightId: "" }).success).toBe(false);
    expect(PredictRequest.safeParse({}).success).toBe(false);
  });

  it("distinguishes a prediction from an actual status", () => {
    const prediction = PredictResponse.safeParse({
      kind: "prediction",
      prediction: {
        predictionId: "p-1",
        flightId: "f-1",
        delayProbability: 0.42,
        explanation: {},
        modelVersion: "m",
        generatedAt: "2026-11-07T18:30:00.000Z",
      },
    });
    expect(prediction.success).toBe(true);

    const actual = PredictResponse.safeParse({
      kind: "actual",
      flightId: "f-3",
      status: "departed",
    });
    expect(actual.success).toBe(true);
    expect(PredictResponse.safeParse({ kind: "prediction", prediction: {} }).success).toBe(false);
  });
});

describe("Prediction", () => {
  it("requires only the delay probability and allows a bare explanation", () => {
    const parsed = Prediction.safeParse({
      predictionId: "p-1",
      flightId: "f-1",
      delayProbability: 0.5,
      explanation: {},
      modelVersion: "mock-0.0.0",
      generatedAt: "2026-11-07T18:30:00.000Z",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.cached).toBe(false);
      expect(parsed.data.cancellationProbability).toBeUndefined();
      expect(parsed.data.explanation.factors).toBeUndefined();
    }
  });

  it("rejects a probability outside 0 to 1 and a missing explanation object", () => {
    const flight = sampleFlight();
    expect(Flight.safeParse(flight).success).toBe(true);
    expect(
      Prediction.safeParse({
        predictionId: "p",
        flightId: "f",
        delayProbability: 1.2,
        explanation: {},
        modelVersion: "m",
        generatedAt: "2026-11-07T18:30:00.000Z",
      }).success,
    ).toBe(false);
    expect(
      Prediction.safeParse({
        predictionId: "p",
        flightId: "f",
        delayProbability: 0.2,
        modelVersion: "m",
        generatedAt: "2026-11-07T18:30:00.000Z",
      }).success,
    ).toBe(false);
  });
});

describe("HistoryRequest", () => {
  it("requires a filter and accepts a valid aggregate", () => {
    expect(HistoryRequest.safeParse({}).success).toBe(false);
    expect(HistoryRequest.safeParse({ origin: "DFW" }).success).toBe(true);
    expect(
      HistoryResponse.safeParse({
        sampleSize: 10,
        delayFrequency: 0.2,
        averageDelayMinutes: 12,
        cancellationFrequency: 0.01,
        diversionFrequency: 0,
        series: [{ period: "2026-04", delayFrequency: 0.2, averageDelayMinutes: 12 }],
      }).success,
    ).toBe(true);
  });
});

describe("WeatherRequest", () => {
  it("requires an airport and allows an optional time", () => {
    expect(WeatherRequest.safeParse({ airport: "DFW" }).success).toBe(true);
    expect(WeatherRequest.safeParse({ airport: "DFW", at: "2026-11-07T18:30:00.000Z" }).success).toBe(
      true,
    );
    expect(WeatherRequest.safeParse({ airport: "Dallas" }).success).toBe(false);
  });
});

describe("AssistantRequest", () => {
  it("requires a user question within the character limit, first and last", () => {
    expect(
      AssistantRequest.safeParse({
        messages: [{ role: "user", content: "Will AA1234 be delayed?" }],
      }).success,
    ).toBe(true);
    expect(AssistantRequest.safeParse({ messages: [] }).success).toBe(false);
    expect(
      AssistantRequest.safeParse({
        messages: [{ role: "assistant", content: "Hello" }],
      }).success,
    ).toBe(false);
    expect(
      AssistantRequest.safeParse({
        messages: [{ role: "user", content: "x".repeat(501) }],
      }).success,
    ).toBe(false);
    expect(
      AssistantRequest.safeParse({
        messages: [
          { role: "user", content: "Hi" },
          { role: "assistant", content: "Hello" },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("AccuracyResponse", () => {
  it("allows metrics to be absent", () => {
    expect(
      AccuracyResponse.safeParse({
        evaluatedPredictions: 0,
        pending: 2,
        flaggedForReview: 0,
        computedAt: "2026-11-07T18:30:00.000Z",
      }).success,
    ).toBe(true);
  });
});
