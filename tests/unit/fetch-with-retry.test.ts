import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithRetry, UpstreamError } from "@/lib/adapters/fetch-with-retry";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchWithRetry", () => {
  it("returns the first successful response", async () => {
    const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await fetchWithRetry("https://example.test/a");
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("retries 429 and 5xx, then returns the later success", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await fetchWithRetry("https://example.test/a", {}, { backoffMs: 1, timeoutMs: 500 });
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry a client error other than 429", async () => {
    const fetchMock = vi.fn(async () => new Response("no", { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchWithRetry("https://example.test/a", {}, { backoffMs: 1 })).rejects.toMatchObject({
      name: "UpstreamError",
      status: 400,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("retries a network failure", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await fetchWithRetry("https://example.test/a", {}, { backoffMs: 1, timeoutMs: 500 });
    expect(response.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("wraps a timeout as an upstream error", async () => {
    vi.stubGlobal(
      "fetch",
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          const abort = () => reject(init?.signal?.reason ?? new Error("aborted"));
          if (init?.signal?.aborted) abort();
          else init?.signal?.addEventListener("abort", abort, { once: true });
        }),
    );
    await expect(
      fetchWithRetry("https://example.test/a", {}, { timeoutMs: 30, retries: 0 }),
    ).rejects.toBeInstanceOf(UpstreamError);
  });
});
