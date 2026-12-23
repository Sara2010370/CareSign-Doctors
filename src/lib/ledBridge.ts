import { useEffect, useRef } from "react";

// JS contract is 0–255 per channel. LedBridge.java scales it to the hardware's 0–15.
export const LED_MAX = 255;

export type LedSignState = "Working" | "Stuck";
export type RoomPhase = "VACANT" | "IN_SESSION" | "OVERTIME";

type R = unknown; // native returns boolean (true = accepted); false or a negative number = error
export interface CareSignLedBridge {
  setState?: (state: LedSignState) => R;
  working?: () => R;
  stuck?: () => R;
  occupied?: () => R;
  available?: () => R;
  blink?: (r: number, g: number, b: number, times: number) => R;
  setColor?: (r: number, g: number, b: number) => R;
  off?: () => R;
  status?: () => string;
}

export interface LedCommand {
  key: string;
  run: (b: CareSignLedBridge) => R;
  hold?: (b: CareSignLedBridge) => R; // steady state after a blink
  holdAfterMs?: number;
}

const getBridge = () =>
  (window as unknown as { CareSignLed?: CareSignLedBridge }).CareSignLed;

const isOk = (r: R) => !(r === false || (typeof r === "number" && r < 0));

// LedBridge.java blink timing: 450 ms on + 300 ms off per blink
const BLINK_CYCLE_MS = 450 + 300;

export interface PhaseOptions {
  overtimeRgb?: [number, number, number]; // default red
  blinkTimes?: number; // default 3
}

export function phaseCommand(phase: RoomPhase, opts: PhaseOptions = {}): LedCommand {
  const [or, og, ob] = opts.overtimeRgb ?? [LED_MAX, 0, 0];
  const times = opts.blinkTimes ?? 3;

  const red = (b: CareSignLedBridge) =>
    b.setColor ? b.setColor(LED_MAX, 0, 0) : b.occupied?.();
  const overtimeSolid = (b: CareSignLedBridge) =>
    b.setColor ? b.setColor(or, og, ob) : b.occupied?.();

  if (phase === "VACANT")
    return {
      key: "phase:VACANT",
      run: (b) => (b.available ? b.available() : b.setColor?.(0, LED_MAX, 0)),
    };
  if (phase === "IN_SESSION")
    return {
      key: "phase:IN_SESSION",
      run: (b) => (b.occupied ? b.occupied() : red(b)),
    };
  return {
    key: `phase:OVERTIME:${or},${og},${ob}:${times}`,
    run: (b) => (b.blink ? b.blink(or, og, ob, times) : overtimeSolid(b)),
    hold: overtimeSolid,
    holdAfterMs: times * BLINK_CYCLE_MS + 250,
  };
}

export function queueCommand(state: LedSignState): LedCommand {
  return {
    key: `queue:${state}`,
    run: (b) =>
      b.setState ? b.setState(state) : state === "Working" ? b.working?.() : b.stuck?.(),
  };
}

/**
 * Sends the command, retries on failure, and resends every 60 s and when the tab becomes visible.
 * Pass null to do nothing (e.g. when another component owns the LED).
 */
export function useLedSync(cmd: LedCommand | null) {
  const cmdRef = useRef(cmd);
  cmdRef.current = cmd;
  const key = cmd ? cmd.key : null;

  useEffect(() => {
    if (!cmdRef.current) return;

    let cancelled = false;
    let tries = 0;
    const timers: number[] = [];

    const call = (fn: (b: CareSignLedBridge) => R) => {
      const b = getBridge();
      if (!b) return false;
      try {
        const ok = isOk(fn(b));
        if (!ok) console.warn("[CareSignLed] native call failed", b.status?.());
        return ok;
      } catch (e) {
        console.warn("[CareSignLed] native call threw", e);
        return false;
      }
    };

    const attempt = () => {
      if (cancelled) return;
      const c = cmdRef.current;
      if (!c) return;
      if (call(c.run)) {
        if (c.hold) {
          timers.push(window.setTimeout(() => !cancelled && call(c.hold!), c.holdAfterMs ?? 3000));
        }
        return;
      }
      if (++tries < 6) timers.push(window.setTimeout(attempt, 1500 * tries));
    };
    attempt();

    const resend = () => {
      const c = cmdRef.current;
      if (!c) return;
      call(c.hold ?? c.run);
    };
    const hb = window.setInterval(resend, 60_000);
    const onVis = () => document.visibilityState === "visible" && resend();
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      clearInterval(hb);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [key]);
}
