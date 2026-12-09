import { useEffect, useState } from "react";
import { Timer, WifiOff } from "lucide-react";

/**
 * Re-render clock for countdowns. Driven by a self-rescheduling timeout
 * (not setInterval, which some phone webviews throttle or stall, freezing
 * the turn timer and stopping the turn from ever advancing), and refreshed
 * the moment the page becomes visible / focused again.
 */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const tick = () => {
      if (!alive) return;
      setNow(Date.now());
      timer = setTimeout(tick, intervalMs);
    };
    timer = setTimeout(tick, intervalMs);
    const wake = () => setNow(Date.now());
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("pageshow", wake);
    return () => {
      alive = false;
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("pageshow", wake);
    };
  }, [intervalMs]);
  return now;
}

/**
 * Seconds left until a turn deadline, derived directly from the deadline
 * itself (wall-clock epoch ms, travelling in board state) on every tick.
 * Deriving instead of accumulating per-tick decrements keeps the visible
 * countdown in lockstep with the moment the turn actually skips: an
 * accumulated countdown can drift ahead of the deadline (timer/performance
 * clock mismatch in phone webviews) and sit at 0 for seconds while the
 * player still has time — or, on the first turn, show 0 almost at once.
 * With no deadline yet (match just opened) the full allowance shows.
 */
export function useCountdownSeconds(deadline: number, totalSeconds: number): number {
  const [left, setLeft] = useState(totalSeconds);
  useEffect(() => {
    if (!deadline) {
      setLeft(totalSeconds);
      return;
    }
    const remaining = () =>
      Math.max(0, Math.min(totalSeconds, (deadline - Date.now()) / 1000));
    setLeft(remaining());
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (!alive) return;
      setLeft(remaining());
      timer = setTimeout(tick, 200);
    };
    timer = setTimeout(tick, 200);
    return () => {
      alive = false;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [deadline, totalSeconds]);
  return left;
}

/** Tracks browser connectivity; returns when the connection dropped. */
export function useOfflineSince(): number | null {
  // Start optimistic: some webviews report navigator.onLine=false while
  // perfectly connected. Only a real 'offline' event during play counts,
  // and callers also clear the banner whenever a poll succeeds.
  const [offlineSince, setOfflineSince] = useState<number | null>(null);
  useEffect(() => {
    const goOffline = () => setOfflineSince((prev) => prev ?? Date.now());
    const goOnline = () => setOfflineSince(null);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);
  return offlineSince;
}

/**
 * Turn countdown bar: Ludo gives 10 seconds per move.
 * Turns red in the last 3 seconds.
 */
export function TurnTimerBar({
  secondsLeft,
  totalSeconds,
  label,
}: {
  secondsLeft: number;
  totalSeconds: number;
  label: string;
}) {
  const clamped = Math.max(0, Math.min(totalSeconds, secondsLeft));
  const urgent = clamped <= 3;
  return (
    <div
      className="mb-3 rounded-2xl bg-[var(--surface)] px-3 py-2"
      role="timer"
      aria-label={`${label}: ${Math.ceil(clamped)} seconds left`}
    >
      <div className="flex items-center justify-between text-xs font-bold">
        <span className="flex items-center gap-1.5 text-[var(--dim)]">
          <Timer size={14} className={urgent ? "text-red-400" : "text-[var(--accent)]"} />
          {label}
        </span>
        <span className={urgent ? "text-red-400" : "text-[var(--accent)]"}>
          {Math.ceil(clamped)}s
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-black/40">
        <div
          className={`h-full rounded-full transition-[width] duration-200 ease-linear ${
            urgent
              ? "bg-gradient-to-r from-red-500 to-red-400"
              : "bg-gradient-to-r from-[#ffd600] to-[#ff9800]"
          }`}
          style={{ width: `${(clamped / totalSeconds) * 100}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Disconnect grace banner: whoever loses connection has 1 minute to come
 * back, otherwise the opponent is declared winner.
 */
export function DisconnectBanner({
  who,
  secondsLeft,
}: {
  who: "you" | "opponent";
  secondsLeft: number;
}) {
  const clamped = Math.max(0, Math.ceil(secondsLeft));
  const mm = Math.floor(clamped / 60);
  const ss = String(clamped % 60).padStart(2, "0");
  return (
    <div
      className="mb-3 flex items-center gap-2.5 rounded-2xl bg-red-900/70 px-3.5 py-2.5 text-sm font-semibold text-red-100 ring-1 ring-red-500/60"
      role="alert"
    >
      <WifiOff size={19} className="shrink-0" />
      <span>
        {who === "you"
          ? "Connection lost! Reconnect within "
          : "Opponent connection lost — waiting "}
        <span className="font-display font-extrabold">
          {mm}:{ss}
        </span>
        {who === "you"
          ? " or your opponent will be declared winner."
          : " for them to reconnect, otherwise you win."}
      </span>
    </div>
  );
}
