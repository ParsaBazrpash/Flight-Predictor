"use client";

/**
 * The home page's flight lookup — form, results and the prediction shown —
 * held above the pages, so moving to "What We Do" and back keeps it.
 *
 * Memory only, never storage (NFR 4): closing or reloading the tab clears it,
 * as the assistant's notice promises.
 *
 * The UC5 assistant writes here too: an estimate it gives opens in the lookup
 * as if it had been searched, using the assistant's own result, so the two
 * always agree and no quota is spent twice.
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Flight, PredictResponse } from "@/lib/contracts";
import { dfwDate } from "@/lib/schedule-counts";

export type Phase = "idle" | "loading" | "done";

export interface LookupState {
  flightNumber: string;
  destination: string;
  date: string;
  phase: Phase;
  results: Flight[];
  selected: PredictResponse | null;
  error: string | null;
}

const INITIAL: LookupState = {
  flightNumber: "",
  destination: "",
  date: "",
  phase: "idle",
  results: [],
  selected: null,
  error: null,
};

interface LookupContext {
  state: LookupState;
  update: (changes: Partial<LookupState>) => void;
  /** Starts a lookup. Its response counts only while `isCurrent(id)` holds. */
  nextRequest: () => number;
  isCurrent: (id: number) => boolean;
  /** Shows one flight and its result, as if the user had looked it up. */
  showFlight: (flight: Flight, result: PredictResponse) => void;
}

const Context = createContext<LookupContext | null>(null);

export function LookupStateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(INITIAL);
  const requestId = useRef(0);

  const update = useCallback(
    (changes: Partial<LookupState>) => setState((s) => ({ ...s, ...changes })),
    [],
  );

  const showFlight = useCallback((flight: Flight, result: PredictResponse) => {
    requestId.current++; // supersedes any lookup in flight
    setState({
      flightNumber: flight.flightNumber,
      destination: flight.destination,
      date: dfwDate(flight.scheduledDeparture),
      phase: "done",
      results: [flight],
      selected: result,
      error: null,
    });
  }, []);

  const nextRequest = useCallback(() => ++requestId.current, []);
  const isCurrent = useCallback((id: number) => id === requestId.current, []);

  const value = useMemo(
    () => ({ state, update, nextRequest, isCurrent, showFlight }),
    [state, update, nextRequest, isCurrent, showFlight],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLookup() {
  const context = useContext(Context);
  if (!context) throw new Error("useLookup needs a LookupStateProvider");
  return context;
}
