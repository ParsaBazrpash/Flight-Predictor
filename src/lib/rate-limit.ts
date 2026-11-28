/**
 * Per-client request limits for the API routes.
 *
 * Every route spends something limited: AeroDataBox units (400 a month),
 * WeatherAPI calls, or Anthropic credit for the assistant. A limit per client
 * stops one visitor or script from using it all, and a daily cap on the
 * assistant bounds what the Anthropic key can spend however many clients there are.
 *
 * NFR 4: no IP address is stored. Clients are keyed by a salted hash that lives
 * in memory only, for at most the longest window, and the salt changes on every
 * restart.
 *
 * Limitation: counters are per server instance. On Vercel, several instances
 * each keep their own, so this is a first line of defence, not a guarantee. A
 * shared store (or a Vercel Firewall rule) is the real fix, and an open decision.
 */
import { createHash, randomBytes } from "node:crypto";

interface Window {
  limit: number;
  ms: number;
}

export interface RatePolicy {
  name: string;
  /** Per client. Every window must have room for a request to pass. */
  windows: Window[];
  /** Across all clients on this instance, per UTC day. */
  dailyTotal?: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const envInt = (name: string, fallback: number) => {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const POLICIES = {
  /** Each question costs two model calls. */
  assistant: {
    name: "assistant",
    windows: [
      { limit: 8, ms: MINUTE },
      { limit: 60, ms: HOUR },
    ],
    dailyTotal: envInt("ASSISTANT_DAILY_LIMIT", 1000),
  },
  /** Search and predict can each spend AeroDataBox units. */
  flights: {
    name: "flights",
    windows: [
      { limit: 20, ms: MINUTE },
      { limit: 200, ms: HOUR },
    ],
  },
  /** Weather, history and accuracy. */
  general: {
    name: "general",
    windows: [{ limit: 60, ms: MINUTE }],
  },
} satisfies Record<string, RatePolicy>;

/** Bounds memory if many clients arrive at once. */
const MAX_CLIENTS = 10_000;
const SALT = randomBytes(16);

/** Request times per policy and client, newest last. */
const hits = new Map<string, number[]>();
const daily = new Map<string, { day: string; count: number }>();

function clientKey(request: Request) {
  // Vercel sets x-forwarded-for; its first entry is the client.
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  return createHash("sha256").update(SALT).update(ip).digest("base64url").slice(0, 22);
}

function prune(now: number) {
  for (const [key, times] of hits) {
    const longest = Number(key.split(":")[1]);
    if (!times.length || now - times[times.length - 1] > longest) hits.delete(key);
  }
}

export type RateResult = { ok: true } | { ok: false; retryAfterSeconds: number; message: string };

/** Counts this request against `policy`. Sliding windows. */
export function checkRate(request: Request, policy: RatePolicy, now = Date.now()): RateResult {
  if (policy.dailyTotal) {
    const day = new Date(now).toISOString().slice(0, 10);
    const entry = daily.get(policy.name);
    const count = entry?.day === day ? entry.count : 0;
    if (count >= policy.dailyTotal) {
      const tomorrow = Date.parse(`${day}T00:00:00Z`) + 24 * HOUR;
      return {
        ok: false,
        retryAfterSeconds: Math.ceil((tomorrow - now) / 1000),
        message: "This feature has reached its daily limit. Please try again tomorrow.",
      };
    }
  }

  const longest = Math.max(...policy.windows.map((w) => w.ms));
  const key = `${policy.name}:${longest}:${clientKey(request)}`;
  const times = (hits.get(key) ?? []).filter((t) => now - t < longest);

  for (const w of policy.windows) {
    const inWindow = times.filter((t) => now - t < w.ms);
    if (inWindow.length >= w.limit) {
      hits.set(key, times);
      const retryAfterSeconds = Math.max(1, Math.ceil((inWindow[0] + w.ms - now) / 1000));
      return {
        ok: false,
        retryAfterSeconds,
        message: `Too many requests. Please wait ${retryAfterSeconds} seconds and try again.`,
      };
    }
  }

  times.push(now);
  if (!hits.has(key) && hits.size >= MAX_CLIENTS) {
    prune(now);
    // Still full: forget the client seen longest ago.
    if (hits.size >= MAX_CLIENTS) hits.delete(hits.keys().next().value!);
  }
  hits.set(key, times);

  if (policy.dailyTotal) {
    const day = new Date(now).toISOString().slice(0, 10);
    const entry = daily.get(policy.name);
    daily.set(policy.name, { day, count: entry?.day === day ? entry.count + 1 : 1 });
  }
  return { ok: true };
}
