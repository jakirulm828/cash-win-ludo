import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { api } from "./api";
import { taka } from "./shared";

/**
 * Leaving a live match. The Back button never leaves the match by itself:
 * pressing Back (or the Exit button) only opens this sheet, and the sheet
 * has a single option — Exit. Only pressing that Exit ends the match:
 * the opponent is declared winner immediately and the prize is credited
 * to their account. Tapping outside the sheet stays in the match.
 * While still searching (no opponent yet) Exit cancels the search and
 * the entry fee is refunded. Once the match is finished, Back simply
 * goes home.
 */
export function useExitMatch({
  gameId,
  playerId,
  opponentName,
  prize,
  waiting,
  finished,
  onExited,
}: {
  gameId: number;
  playerId: number;
  opponentName: string;
  prize: number;
  waiting: boolean;
  finished: boolean;
  onExited: () => void;
}): { requestExit: () => void; exitSheet: ReactNode } {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const requestExit = () => {
    if (finished) {
      onExited();
      return;
    }
    setError("");
    setOpen(true);
  };

  const confirmExit = () => {
    if (busy) return;
    setBusy(true);
    setError("");
    api
      .exitGame({ playerId, gameId })
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ["state"] });
        setOpen(false);
        onExited();
      })
      .catch((e: unknown) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : "Exit করা যায়নি, আবার চেষ্টা করুন।");
      });
  };

  const exitSheet = open ? (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 pb-safe sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Exit match"
      onClick={() => {
        if (!busy) setOpen(false);
      }}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[var(--surface)] p-5 text-center shadow-2xl ring-1 ring-[var(--border)]"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="font-display text-xl font-extrabold">খেলা থেকে বের হবেন?</p>
        <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
          {waiting ? (
            <>
              এখনো প্রতিপক্ষ আসেনি। Exit করলে সার্চ বন্ধ হয়ে যাবে এবং এন্ট্রি
              ফি আপনার অ্যাকাউন্টে ফেরত যাবে।
            </>
          ) : (
            <>
              Exit চাপ দিলেই ম্যাচ শেষ হয়ে যাবে —{" "}
              <span className="font-bold text-[var(--text)]">{opponentName}</span>{" "}
              সঙ্গে সঙ্গে উইনার হবে এবং প্রাইজ {taka(prize)} তার অ্যাকাউন্টে
              চলে যাবে। এই ম্যাচে আর ঢোকা যাবে না।
            </>
          )}
        </p>
        {error && (
          <p className="mt-3 rounded-2xl bg-red-900/60 px-3 py-2 text-sm font-semibold text-red-100" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={confirmExit}
          disabled={busy}
          aria-label={
            waiting
              ? "Exit and cancel search"
              : `Exit match, ${opponentName} wins`
          }
          className="font-display mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-red-600 py-3.5 text-lg font-bold text-white disabled:opacity-50"
        >
          <LogOut size={20} />
          {busy ? "Exit হচ্ছে…" : "Exit"}
        </button>
        <p className="mt-3 text-xs text-[var(--dim)]">
          ম্যাচে থাকতে চাইলে বাইরে ট্যাপ করুন।
        </p>
      </div>
    </div>
  ) : null;

  return { requestExit, exitSheet };
}
