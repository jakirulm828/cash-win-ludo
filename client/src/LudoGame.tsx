import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, Trophy } from "lucide-react";
import { api } from "./api";
import { taka, type GameInfo } from "./shared";
import { playCapture, playDiceRoll, playLose, playPawnStep, playSix, playWin } from "./sound";
import { WinCelebration } from "./WinCelebration";
import { DisconnectBanner, useCountdownSeconds, useNow, useOfflineSince } from "./matchTimer";
import { useExitMatch } from "./exitMatch";
import {
  absIndex,
  applyMove,
  initialLudoState,
  movableTokens,
  passLudoTurn,
  resolveLudoRoll,
  LUDO_COLOR_NAMES as COLOR_NAMES,
  LUDO_HOME_COLS as HOME_COLS,
  LUDO_PATH as PATH,
  LUDO_SAFE_CELLS as SAFE,
  type LudoState,
} from "./ludoRules";

export { initialLudoState };

function parseState(raw: string): LudoState {
  try {
    const s = JSON.parse(raw) as LudoState;
    if (Array.isArray(s.tokens) && s.tokens.length === 2) return s;
  } catch {
    /* fall through */
  }
  return JSON.parse(initialLudoState()) as LudoState;
}

const COLORS = ["#1296db", "#009444"];
// Saturated base / home-column colours, as in the screenshot.
const BOARD_RED = "#ed1c24";
const BOARD_GREEN = "#009444";
const BOARD_YELLOW = "#ffdd00";
const BOARD_BLUE = "#29abe2";

/**
 * Bot move choice. The dice is a fair random roll for everyone — the bot
 * gets no luckier dice than the player; level only changes how well it
 * chooses among its legal moves. Every option is judged on: capturing
 * (worth more the further the victim had got), bringing a pawn home,
 * bringing a pawn out, reaching the safe home column / safe cells,
 * escaping danger, not landing where the opponent can capture next roll,
 * chasing an opponent pawn, and forming a two-pawn block that cannot be
 * captured. Hard judges sharply, medium with some noise, easy with
 * a lot of noise — so sometimes the player wins, sometimes the bot.
 */
function botChoose(state: LudoState, dice: number, level: number): number {
  const options = movableTokens(state, 1, dice);
  if (options.length === 0) return 0;
  if (level <= 1 && Math.random() < 0.2) {
    return options[Math.floor(Math.random() * options.length)] ?? options[0] ?? 0;
  }
  const oppTokens = state.tokens[0] ?? [];
  const myTokens = state.tokens[1] ?? [];
  const outCount = myTokens.filter((p) => p >= 0 && p < 56).length;
  // How threatened is a pawn standing on this absolute cell?
  const dangerAt = (abs: number): number => {
    if (SAFE.has(abs)) return 0;
    let attackers = 0;
    for (const op of oppTokens) {
      if (op < 0 || op > 50) continue;
      const behind = (abs - absIndex(0, op) + 52) % 52;
      if (behind >= 1 && behind <= 6) attackers += 1;
    }
    return attackers;
  };
  let best = options[0] ?? 0;
  let bestScore = -Infinity;
  for (const idx of options) {
    const next = applyMove(state, 1, idx);
    const before = myTokens[idx] ?? -1;
    const after = next.tokens[1]?.[idx] ?? -1;
    let score = Math.random() * (level >= 3 ? 2 : level === 2 ? 16 : 42);
    if (next.winner === 1) score += 1000;
    // Capture: sending back a pawn that had nearly got home hurts most.
    oppTokens.forEach((op, i) => {
      if (op >= 0 && (next.tokens[0]?.[i] ?? -1) === -1) {
        score += 68 + op * 0.9;
      }
    });
    if (after === 56) score += 85; // bring a pawn home
    // Bringing pawns out matters most while few are in play: a person
    // develops all four pawns instead of racing a single one.
    if (before === -1) {
      score += 38 + (outCount === 0 ? 22 : outCount === 1 ? 14 : outCount === 2 ? 7 : 0);
    }
    // A pawn in the home column is nearly home — walk it in.
    if (after >= 51 && after < 56) score += (after - 50) * 3;
    // A leading pawn close to home races for the finish.
    if (after >= 44 && after <= 50) score += (after - 43) * 1.2;
    if (before <= 50 && after >= 51 && after < 56) score += 30; // safe home column
    if (after >= 0 && after <= 50) {
      const abs = absIndex(1, after);
      if (SAFE.has(abs)) score += level >= 3 ? 22 : level === 2 ? 15 : 8;
      if (level >= 2) {
        // Don't step off a safe cell for nothing.
        if (before >= 0 && before <= 50 && SAFE.has(absIndex(1, before)) && !SAFE.has(abs)) {
          score -= level >= 3 ? 16 : 9;
        }
        // Defensive play: choose the move least likely to be captured.
        // Landing where the opponent can capture on the next roll is
        // penalized by how many attackers threaten the cell and how far
        // this pawn had got; stepping off a safe cell into danger costs
        // extra.
        // Landing beside an own pawn forms a block that cannot be
        // captured, and a pawn already in a block is not in danger.
        const formsBlock = myTokens.some(
          (p, i) => i !== idx && p >= 0 && p <= 50 && absIndex(1, p) === abs,
        );
        const danger = formsBlock ? 0 : dangerAt(abs);
        const inBlock =
          before >= 0 &&
          before <= 50 &&
          myTokens.some(
            (p, i) =>
              i !== idx && p >= 0 && p <= 50 && absIndex(1, p) === absIndex(1, before),
          );
        const beforeDanger =
          before >= 0 && before <= 50 && !inBlock ? dangerAt(absIndex(1, before)) : 0;
        if (danger > 0) {
          score -= Math.min(2, danger) * (level >= 3 ? 26 : 15) * (0.5 + after / 60);
          if (
            before >= 0 &&
            before <= 50 &&
            SAFE.has(absIndex(1, before))
          ) {
            score -= level >= 3 ? 10 : 6;
          }
        }
        // Pulling a threatened pawn out of danger — fully, or even just
        // reducing the number of attackers — is worth more the further
        // that pawn had got.
        if (beforeDanger > danger) {
          score +=
            (beforeDanger - danger) *
            (level >= 3 ? 20 : 11) *
            (0.5 + before / 60);
          if (danger === 0) score += level >= 3 ? 8 : 4;
        }
        // Rescue first: moving some other pawn while a threatened pawn
        // could have been saved leaves it to be captured.
        if (beforeDanger === 0) {
          let worstEndangered = -1;
          myTokens.forEach((p, i) => {
            if (i === idx || p < 0 || p > 50) return;
            const defended = myTokens.some(
              (q, j) =>
                j !== i && q >= 0 && q <= 50 && absIndex(1, q) === absIndex(1, p),
            );
            if (!defended && dangerAt(absIndex(1, p)) > 0) {
              worstEndangered = Math.max(worstEndangered, p);
            }
          });
          if (worstEndangered >= 0) {
            score -=
              (level >= 3 ? 1 : 0.55) *
              Math.min(18, 6 + worstEndangered * 0.18);
          }
        }
        // Chase: land 1-6 behind an opponent pawn to threaten it. A
        // two-pawn opponent block cannot be captured, so don't chase it.
        for (const op of oppTokens) {
          if (op < 0 || op > 50) continue;
          const oppAbs = absIndex(0, op);
          const oppBlock =
            oppTokens.filter(
              (q) => q >= 0 && q <= 50 && absIndex(0, q) === oppAbs,
            ).length >= 2;
          if (oppBlock) continue;
          const ahead = (oppAbs - abs + 52) % 52;
          if (ahead >= 1 && ahead <= 6 && !SAFE.has(oppAbs)) {
            score += level >= 3 ? 13 : 7;
          }
        }
        // Stacking two pawns forms a block that cannot be captured.
        if (formsBlock) score += SAFE.has(abs) ? 4 : 14;
      }
    }
    // Judge every pawn, not just the leader: a mild pull toward
    // advancing, plus catching up the pawn left furthest behind, so
    // the whole set develops together.
    score += after * 0.22;
    const outProgress = myTokens.filter((p) => p >= 0 && p < 56);
    if (before >= 0 && outProgress.length > 1) {
      const furthest = Math.max(...outProgress);
      score += Math.min(9, Math.max(0, furthest - after) * 0.18);
    }
    if (score > bestScore) {
      bestScore = score;
      best = idx;
    }
  }
  return best;
}

function tokenCoord(player: number, tokenIdx: number, progress: number): [number, number] {
  if (progress === -1) {
    // base slots: blue bottom-left, green top-right (centres land on the
    // coloured circles drawn inside each white base box)
    const baseRow = player === 0 ? 10.5 : 1.5;
    const baseCol = player === 0 ? 1.5 : 10.5;
    const dr = tokenIdx >= 2 ? 2 : 0;
    const dc = tokenIdx % 2 === 1 ? 2 : 0;
    return [baseRow + dr, baseCol + dc];
  }
  if (progress === 56) {
    return [7 + (tokenIdx % 2 === 0 ? -0.35 : 0.35), 7 + (tokenIdx < 2 ? -0.35 : 0.35)];
  }
  if (progress >= 51) {
    const cell = HOME_COLS[player]?.[progress - 51] ?? [7, 7];
    return [cell[0], cell[1]];
  }
  const cell = PATH[absIndex(player, progress)] ?? [7, 7];
  return [cell[0], cell[1]];
}

function cellColor(r: number, c: number): string {
  // base quadrants
  if (r < 6 && c < 6) return BOARD_RED;
  if (r < 6 && c > 8) return BOARD_GREEN;
  if (r > 8 && c > 8) return BOARD_YELLOW;
  if (r > 8 && c < 6) return BOARD_BLUE;
  // home columns — full-strength colour, like the screenshot
  if (r === 7 && c >= 1 && c <= 5) return BOARD_RED;
  if (c === 7 && r >= 1 && r <= 5) return BOARD_GREEN;
  if (r === 7 && c >= 9 && c <= 13) return BOARD_YELLOW;
  if (c === 7 && r >= 9 && r <= 13) return BOARD_BLUE;
  // start cells
  if (r === 6 && c === 1) return BOARD_RED;
  if (r === 1 && c === 8) return BOARD_GREEN;
  if (r === 8 && c === 13) return BOARD_YELLOW;
  if (r === 13 && c === 6) return BOARD_BLUE;
  return "#ffffff";
}

const STAR_CELLS = new Set(["2,6", "6,12", "12,8", "8,2"]);
// Direction arrows on the white entry cells, coloured per side.
const ARROW_CELLS: Record<string, { arrow: string; color: string }> = {
  "7,0": { arrow: "→", color: BOARD_RED },
  "0,7": { arrow: "↓", color: BOARD_GREEN },
  "7,14": { arrow: "←", color: "#d9a400" },
  "14,7": { arrow: "↑", color: BOARD_BLUE },
};

function DiceFace({ value, rolling }: { value: number | null; rolling: boolean }) {
  const pips: Record<number, number[]> = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8],
  };
  const active = value ? (pips[value] ?? []) : [];
  const isSix = value === 6 && !rolling;
  return (
    <div
      className={`grid h-full w-full grid-cols-3 grid-rows-3 rounded-[14px] p-[13%] ${
        rolling ? "dice-tumble" : ""
      } ${isSix ? "shadow-[0_0_26px_rgba(255,214,0,0.95)] ring-[3px] ring-[#ffd600]" : "shadow-[inset_0_-4px_8px_rgba(0,0,0,0.18),0_3px_8px_rgba(0,0,0,0.35)]"}`}
      style={{
        background: "linear-gradient(150deg, #ffffff 0%, #f2f2f2 55%, #cfcfcf 100%)",
      }}
      aria-label={value ? `Dice showing ${value}` : "Dice"}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className="flex items-center justify-center">
          {active.includes(i) && (
            <span
              className="h-[78%] w-[78%] rounded-full"
              style={{
                background: "radial-gradient(circle at 38% 32%, #555, #000 70%)",
                boxShadow: "inset 0 1px 2px rgba(0,0,0,0.8)",
              }}
            />
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * Map-pin pawn, like the screenshot: a silver-white pin with a coloured
 * centre, its point resting in a coloured ring.
 */
function PinPawn({ color, glow }: { color: string; glow: boolean }) {
  return (
    <svg
      viewBox="0 0 100 122"
      className="h-full w-full"
      style={{
        filter: glow
          ? "drop-shadow(0 0 7px rgba(255,214,0,0.95)) drop-shadow(0 3px 3px rgba(0,0,0,0.45))"
          : "drop-shadow(0 3px 3px rgba(0,0,0,0.45))",
      }}
      aria-hidden="true"
    >
      <ellipse cx="50" cy="110" rx="33" ry="9.5" fill="none" stroke={color} strokeWidth="7" />
      <path
        d="M50 112 C50 112 13 72 13 43 a37 37 0 1 1 74 0 C87 72 50 112 50 112 Z"
        fill="#f5f7fa"
        stroke="#7d8798"
        strokeWidth="3.5"
      />
      <circle cx="50" cy="43" r="22" fill={color} stroke="#ffffff" strokeWidth="3" />
      <ellipse cx="41" cy="34" rx="9" ry="6" fill="rgba(255,255,255,0.55)" transform="rotate(-24 41 34)" />
    </svg>
  );
}

/**
 * Dice tray from the screenshot: a blue segment holding the player's pin
 * joined to a pink dice box with a yellow outline. The opponent's tray
 * sits above the board on the right, mirrored; yours below on the left.
 */
function DiceTray({
  color,
  diceValue,
  rolling,
  active,
  mirrored,
  label,
  onRoll,
  canRoll,
}: {
  color: string;
  diceValue: number | null;
  rolling: boolean;
  active: boolean;
  mirrored: boolean;
  label: string;
  onRoll?: () => void;
  canRoll: boolean;
}) {
  const pinSegment = (
    <span
      className={`flex h-[62px] w-[54px] shrink-0 items-center justify-center border-[3px] border-[#ffd600] ${
        mirrored ? "rounded-r-xl border-l-0" : "rounded-l-xl border-r-0"
      }`}
      style={{
        background: "linear-gradient(120deg, #0d47a1 0%, #1565c0 55%, #42a5f5 130%)",
      }}
      aria-hidden="true"
    >
      <span className="block h-[46px] w-[38px]">
        <PinPawn color={color} glow={false} />
      </span>
    </span>
  );
  const diceBox = (
    <span
      className={`flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-2xl border-[3px] border-[#ffd600] p-[7px] ${
        active ? "shadow-[0_0_20px_rgba(255,214,0,0.75)]" : ""
      }`}
      style={{
        background: "linear-gradient(160deg, #f6d9d9 0%, #e8b4b8 55%, #d98e96 100%)",
      }}
    >
      {diceValue !== null ? (
        <DiceFace value={diceValue} rolling={rolling} />
      ) : (
        <span className="block h-full w-full rounded-[14px] bg-white/25" aria-hidden="true" />
      )}
    </span>
  );
  const inner = mirrored ? (
    <>
      {diceBox}
      {pinSegment}
    </>
  ) : (
    <>
      {pinSegment}
      {diceBox}
    </>
  );
  if (onRoll) {
    return (
      <button
        type="button"
        onClick={onRoll}
        disabled={!canRoll}
        aria-label={label}
        className="flex touch-manipulation items-center disabled:cursor-default"
      >
        {inner}
      </button>
    );
  }
  return (
    <div className="flex items-center" role="img" aria-label={label}>
      {inner}
    </div>
  );
}

// Faint rotated board-and-dice pattern over blue, like the screenshot's
// backdrop. Drawn as a repeating SVG tile — no image file needed.
const BG_PATTERN = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260' viewBox='0 0 260 260'>` +
    `<g transform='rotate(28 70 70)' opacity='0.5'>` +
    `<rect x='10' y='10' width='120' height='120' fill='rgba(10,50,110,0.35)' stroke='rgba(140,190,240,0.35)' stroke-width='3'/>` +
    `<rect x='34' y='34' width='72' height='72' fill='rgba(70,140,210,0.28)' stroke='rgba(160,205,250,0.3)' stroke-width='2'/>` +
    `<circle cx='52' cy='52' r='9' fill='rgba(8,45,100,0.55)'/><circle cx='88' cy='52' r='9' fill='rgba(8,45,100,0.55)'/>` +
    `<circle cx='52' cy='88' r='9' fill='rgba(8,45,100,0.55)'/><circle cx='88' cy='88' r='9' fill='rgba(8,45,100,0.55)'/>` +
    `</g>` +
    `<g transform='rotate(28 200 200)' opacity='0.42'>` +
    `<rect x='142' y='142' width='116' height='116' fill='rgba(16,70,140,0.3)' stroke='rgba(140,190,240,0.3)' stroke-width='3'/>` +
    `<rect x='164' y='164' width='72' height='72' fill='rgba(90,160,225,0.24)' stroke='rgba(160,205,250,0.26)' stroke-width='2'/>` +
    `<circle cx='182' cy='182' r='9' fill='rgba(8,45,100,0.5)'/><circle cx='218' cy='182' r='9' fill='rgba(8,45,100,0.5)'/>` +
    `<circle cx='182' cy='218' r='9' fill='rgba(8,45,100,0.5)'/><circle cx='218' cy='218' r='9' fill='rgba(8,45,100,0.5)'/>` +
    `</g></svg>`,
)}")`;

export function LudoGame({
  game,
  playerId,
  onExit,
}: {
  game: GameInfo;
  playerId: number;
  onExit: () => void;
}) {
  const queryClient = useQueryClient();
  const myIndex = game.player1Id === playerId ? 0 : 1;
  const [state, setState] = useState<LudoState>(() => parseState(game.state));
  const [rolling, setRolling] = useState(false);
  const rollingRef = useRef(false);
  // The dice spins round and round before the throw shows: while it
  // tumbles, the faces cycle quickly, and only when the spin lands
  // does the real roll appear in the tray. spinPlayer/spinFace drive
  // whichever tray is tumbling — mine, the opponent's, or the
  // computer's. Duration matches the dice-tumble animation.
  const [spinPlayer, setSpinPlayer] = useState<number | null>(null);
  const [spinFace, setSpinFace] = useState<number | null>(null);
  const spinTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const startDiceSpin = useCallback((player: number, onLand: () => void) => {
    spinTimersRef.current.forEach(clearTimeout);
    spinTimersRef.current = [];
    setSpinPlayer(player);
    let lastFace = 0;
    const cycleFace = () => {
      let next = 1 + Math.floor(Math.random() * 6);
      if (next === lastFace) next = (next % 6) + 1;
      lastFace = next;
      setSpinFace(next);
      spinTimersRef.current.push(setTimeout(cycleFace, 95));
    };
    cycleFace();
    spinTimersRef.current.push(
      setTimeout(() => {
        spinTimersRef.current.forEach(clearTimeout);
        spinTimersRef.current = [];
        setSpinPlayer(null);
        setSpinFace(null);
        onLand();
      }, 1050),
    );
  }, []);
  useEffect(
    () => () => {
      spinTimersRef.current.forEach(clearTimeout);
    },
    [],
  );
  const lastSaved = useRef(game.state);
  const lastDeadlineRef = useRef(0);
  const finishSent = useRef(false);

  // Pawns walk cell by cell instead of jumping straight to the
  // destination. displayTokens is what is drawn; whenever the shared
  // board state moves a pawn — my move, the opponent's move arriving
  // by poll, or the computer's move — the pawn steps through every
  // cell in between, pausing on each one, so both players watch the
  // same path. A captured pawn stays put until the capturing pawn
  // arrives on its cell, then returns to its base.
  const [displayTokens, setDisplayTokens] = useState<number[][]>(() =>
    state.tokens.map((row) => [...row]),
  );
  const [animating, setAnimating] = useState(false);
  const [stepping, setStepping] = useState<string[]>([]);
  const displayTokensRef = useRef(displayTokens);
  const animQueueRef = useRef<number[][][]>([]);
  const animatingRef = useRef(false);
  const animTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const lastTargetKeyRef = useRef(JSON.stringify(state.tokens));

  const processAnimQueue: () => void = useCallback(() => {
    if (animatingRef.current) return;
    const target = animQueueRef.current.shift();
    if (!target) {
      setAnimating(false);
      setStepping([]);
      return;
    }
    const from = displayTokensRef.current;
    const movers: { player: number; idx: number; from: number; to: number }[] = [];
    let captured = false;
    target.forEach((row, player) => {
      row.forEach((to, idx) => {
        const f = from[player]?.[idx] ?? to;
        if (to > f) movers.push({ player, idx, from: f, to });
        if (f >= 0 && to === -1) captured = true;
      });
    });
    if (movers.length === 0) {
      displayTokensRef.current = target;
      setDisplayTokens(target);
      processAnimQueue();
      return;
    }
    const working = from.map((row) => [...row]);
    const steps: number[][][] = [];
    for (const m of movers) {
      const row = working[m.player];
      if (!row) continue;
      if (m.from === -1) {
        row[m.idx] = 0;
        steps.push(working.map((r) => [...r]));
      } else {
        for (let pos = m.from + 1; pos <= m.to; pos++) {
          row[m.idx] = pos;
          steps.push(working.map((r) => [...r]));
        }
      }
    }
    // Final snapshot: the captured pawn (if any) returns to its base.
    steps.push(target);
    animatingRef.current = true;
    setAnimating(true);
    setStepping(movers.map((m) => `${m.player}-${m.idx}`));
    const stepMs = steps.length > 8 ? 150 : 270;
    steps.forEach((snap, i) => {
      const timer = setTimeout(
        () => {
          displayTokensRef.current = snap;
          setDisplayTokens(snap);
          if (i < steps.length - 1) playPawnStep();
          else if (captured) playCapture();
          if (i === steps.length - 1) {
            animatingRef.current = false;
            processAnimQueue();
          }
        },
        stepMs * (i + 1),
      );
      animTimersRef.current.push(timer);
    });
  }, []);

  useEffect(() => {
    const key = JSON.stringify(state.tokens);
    if (key === lastTargetKeyRef.current) return;
    lastTargetKeyRef.current = key;
    animQueueRef.current.push(state.tokens.map((row) => [...row]));
    processAnimQueue();
  }, [processAnimQueue, state.tokens]);

  useEffect(
    () => () => {
      animTimersRef.current.forEach(clearTimeout);
    },
    [],
  );

  const save = useMutation({
    mutationFn: (s: string) =>
      api.saveGameState({ playerId, gameId: game.id, state: s }),
    onError: () => undefined,
  });
  const finish = useMutation({
    mutationFn: (args: { winnerId: number; state: string }) =>
      api.finishGame({ playerId, gameId: game.id, ...args }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    // The match is over the moment there is a winner: if crediting the
    // prize fails (dropped connection), keep retrying until it lands.
    onError: (_e, args) => {
      setTimeout(() => finish.mutate(args), 2000);
    },
  });

  const commit = useCallback(
    (nextIn: LudoState) => {
      const next: LudoState = {
        ...nextIn,
        // Always a fresh deadline value, even if the device wall clock
        // stalls, so the countdown/turn timers restart every turn.
        turnDeadline:
          nextIn.winner !== null
            ? 0
            : Math.max(Date.now() + 10000, lastDeadlineRef.current + 1),
      };
      lastDeadlineRef.current = next.turnDeadline ?? 0;
      setState(next);
      const raw = JSON.stringify(next);
      lastSaved.current = raw;
      if (next.winner !== null) {
        if (!finishSent.current) {
          finishSent.current = true;
          const winnerId =
            next.winner === myIndex
              ? playerId
              : game.vsBot
                ? 0
                : myIndex === 0
                  ? game.player2Id
                  : game.player1Id;
          finish.mutate({ winnerId, state: raw });
        }
      } else {
        save.mutate(raw);
      }
    },
    [finish, game.player1Id, game.player2Id, game.vsBot, myIndex, playerId, save],
  );

  // Poll opponent moves in live matches. This is also the presence
  // heartbeat: disconnected for over 1 minute and the opponent wins.
  const polled = useQuery({
    queryKey: ["game", game.id],
    queryFn: () => api.getGame({ gameId: game.id, playerId }),
    refetchInterval: 1500,
  });
  const lastUpdatedAt = useRef(game.updatedAt ?? 0);
  useEffect(() => {
    const g = polled.data?.game;
    if (!g || !g.state) return;
    if (g.updatedAt <= lastUpdatedAt.current) return; // stale poll
    lastUpdatedAt.current = g.updatedAt;
    // Against the computer opponent the board is driven locally; only a
    // server-finished match (disconnect forfeit) is applied from polling.
    if (game.vsBot && g.status !== "finished") return;
    if (g.state !== lastSaved.current) {
      lastSaved.current = g.state;
      setState(parseState(g.state));
      if (g.status === "finished") finishSent.current = true;
    }
  }, [game.vsBot, polled.data]);

  const waitingForOpponent = !game.vsBot && game.player2Id === 0 && (polled.data?.game.player2Id ?? 0) === 0;
  const opponentName = game.vsBot
    ? game.botName || game.player2Name
    : myIndex === 0
      ? (polled.data?.game.player2Name ?? game.player2Name)
      : game.player1Name;
  const botLevel = game.botLevel || 2;

  // Back never leaves a live match by itself: it only opens the sheet
  // whose single option is Exit; pressing Exit ends the match and the
  // opponent wins the prize immediately.
  const { requestExit, exitSheet } = useExitMatch({
    gameId: game.id,
    playerId,
    opponentName,
    prize: game.prize,
    waiting: waitingForOpponent,
    finished: state.winner !== null,
    onExited: onExit,
  });

  const doRoll = useCallback(
    (current: LudoState) => {
      const dice = 1 + Math.floor(Math.random() * 6);
      if (dice === 6) playSix();
      commit(resolveLudoRoll(current, dice));
    },
    [commit],
  );

  const humanRoll = () => {
    if (state.turn !== myIndex || state.phase !== "roll" || state.winner !== null) return;
    if (waitingForOpponent || rollingRef.current || animatingRef.current) return;
    playDiceRoll();
    rollingRef.current = true;
    setRolling(true);
    // The dice tumbles round and round first; the throw is only
    // decided and shown when the spin lands.
    startDiceSpin(myIndex, () => {
      rollingRef.current = false;
      setRolling(false);
      doRoll(state);
    });
  };

  const humanMove = (tokenIdx: number) => {
    if (animatingRef.current) return;
    if (state.turn !== myIndex || state.phase !== "move" || state.dice === null) return;
    if (!movableTokens(state, myIndex, state.dice).includes(tokenIdx)) return;
    // Step/capture sounds play from the cell-by-cell animation.
    commit(applyMove(state, myIndex, tokenIdx));
  };

  // Latest commit/doRoll without making the bot timer depend on them:
  // the useMutation objects behind them get a new identity on every
  // render, and the turn-timer clock re-renders every 200ms — depending
  // on them here reset the bot's timer forever, so it never moved.
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const doRollRef = useRef(doRoll);
  doRollRef.current = doRoll;

  // Bot turns — human-like thinking time: a few seconds before rolling,
  // a few more deciding the move, so a full turn takes roughly 5-10
  // seconds like a person, never instant and never a fixed pattern. The
  // dice itself is the same fair random roll the player gets.
  useEffect(() => {
    // Wait for the pawn-walk animation to finish before acting, so the
    // player watches the whole move first.
    if (!game.vsBot || state.winner !== null || state.turn !== 1 || animating) return;
    let thinkMs =
      state.phase === "roll"
        ? 1800 + Math.random() * 2400
        : 3200 + Math.random() * 2600;
    if (state.turnDeadline) {
      const remainingMs = state.turnDeadline - Date.now();
      if (remainingMs > 0) {
        thinkMs = Math.max(900, Math.min(thinkMs, remainingMs - 1200));
      }
    }
    const t = setTimeout(() => {
      if (state.phase === "roll") {
        playDiceRoll();
        setRolling(true);
        // Same tumble the player gets: the computer's dice spins
        // round and round in its tray, then the throw lands.
        startDiceSpin(1, () => {
          setRolling(false);
          doRollRef.current(state);
        });
      } else if (state.dice !== null) {
        // Step/capture sounds play from the cell-by-cell animation.
        commitRef.current(applyMove(state, 1, botChoose(state, state.dice, botLevel)));
      }
    }, thinkMs);
    return () => {
      clearTimeout(t);
    };
  }, [animating, botLevel, game.vsBot, startDiceSpin, state]);


  const celebrated = useRef(false);
  useEffect(() => {
    // Let the winning pawn finish walking home before the fanfare.
    if (state.winner === null || animating || celebrated.current) return;
    celebrated.current = true;
    if (state.winner === myIndex) playWin();
    else playLose();
  }, [animating, myIndex, state.winner]);

  // When the human opponent's roll arrives, their dice tumbles round
  // and round on this phone too, and only then does the throw show —
  // the same spin they saw on their own phone. The six chime plays
  // when it lands, not when the spin starts.
  const lastSeenRollSeqRef = useRef(state.lastRoll?.seq ?? 0);
  useEffect(() => {
    const roll = state.lastRoll;
    if (!roll || roll.seq <= lastSeenRollSeqRef.current) return;
    lastSeenRollSeqRef.current = roll.seq;
    if (!game.vsBot && roll.player !== myIndex) {
      playDiceRoll();
      startDiceSpin(roll.player, () => {
        if (roll.dice === 6) playSix();
      });
    }
  }, [game.vsBot, myIndex, startDiceSpin, state.lastRoll]);

  const movable = useMemo(
    () =>
      !animating &&
      state.phase === "move" &&
      state.dice !== null &&
      state.turn === myIndex
        ? movableTokens(state, myIndex, state.dice)
        : [],
    [animating, myIndex, state],
  );

  // 10-second move timer. The deadline travels with the board state so
  // both phones count down together; the first turn starts locally.
  const now = useNow(200);
  const offlineSince = useOfflineSince();
  const [fallbackDeadline, setFallbackDeadline] = useState(0);
  useEffect(() => {
    if (!state.turnDeadline && state.winner === null && !waitingForOpponent) {
      const fallback = Math.max(Date.now() + 10000, lastDeadlineRef.current + 1);
      lastDeadlineRef.current = fallback;
      setFallbackDeadline(fallback);
    }
  }, [state.phase, state.turn, state.turnDeadline, state.winner, waitingForOpponent]);
  const deadline = state.turnDeadline && state.turnDeadline > 0
    ? state.turnDeadline
    : fallbackDeadline;
  const secondsLeft = useCountdownSeconds(deadline, 10);
  const timeoutHandledFor = useRef(0);
  const handleTurnTimeout = useCallback((force: boolean | "grace-expired" = false) => {
    if (state.winner !== null || waitingForOpponent || rollingRef.current) return;
    if (deadline <= 0) return;
    if (!force && Date.now() < deadline) return;
    if (timeoutHandledFor.current === deadline) return;
    const mine = state.turn === myIndex;
    // Give the opponent a few seconds past the deadline to act / skip
    // their own turn first (their phone, or the computer opponent); after
    // that, skip it from here so the match can never sit stuck. The
    // scheduled wake-ups below pass force=true, so progression does not
    // depend on the wall clock advancing.
    if (!mine && !force && Date.now() < deadline + 3000) return;
    // First scheduled wake-up is at the deadline: it skips only my own
    // turn. The opponent gets until the second wake-up (grace-expired,
    // 3.2s later) before their turn is skipped from here.
    if (!mine && force === true) return;
    timeoutHandledFor.current = deadline;
    commitRef.current(
      passLudoTurn(
        state,
        `${COLOR_NAMES[state.turn]} took too long — turn skipped. ${COLOR_NAMES[1 - state.turn]}'s turn.`,
      ),
    );
  }, [deadline, myIndex, state, waitingForOpponent]);
  const turnTimeoutRef = useRef(handleTurnTimeout);
  turnTimeoutRef.current = handleTurnTimeout;
  useEffect(() => {
    handleTurnTimeout();
  }, [handleTurnTimeout, now]);
  // Also wake up exactly at the deadline (and just after the opponent
  // grace period) instead of relying only on the countdown clock.
  useEffect(() => {
    if (deadline <= 0 || state.winner !== null || waitingForOpponent) return;
    const delay = Math.min(13000, Math.max(0, deadline - Date.now()));
    const timers = [
      setTimeout(() => turnTimeoutRef.current(true), delay),
      setTimeout(() => turnTimeoutRef.current("grace-expired"), delay + 3200),
    ];
    return () => timers.forEach(clearTimeout);
  }, [deadline, state.winner, waitingForOpponent]);

  const opponentLastSeen = game.vsBot
    ? 0
    : myIndex === 0
      ? (polled.data?.game.player2LastSeenAt ?? 0)
      : (polled.data?.game.player1LastSeenAt ?? 0);
  const opponentGoneFor =
    opponentLastSeen > 0 ? (now - opponentLastSeen) / 1000 : 0;
  // A successful poll proves the connection is back, whatever the
  // browser's online/offline events said.
  const connectionOk =
    polled.dataUpdatedAt > 0 && now - polled.dataUpdatedAt < 5000;
  const showOffline = offlineSince !== null && !connectionOk;

  // Group tokens sharing a cell for offsets. Positions come from
  // displayTokens so a moving pawn is drawn stepping cell by cell.
  const tokenPositions = useMemo(() => {
    const counts = new Map<string, number>();
    const result: { player: number; idx: number; row: number; col: number; slot: number; total: number }[] = [];
    displayTokens.forEach((row, player) => {
      row.forEach((progress, idx) => {
        const [r, c] = tokenCoord(player, idx, progress);
        const key = `${r},${c}`;
        const slot = counts.get(key) ?? 0;
        counts.set(key, slot + 1);
        result.push({ player, idx, row: r, col: c, slot, total: 1 });
      });
    });
    result.forEach((t) => {
      t.total = counts.get(`${t.row},${t.col}`) ?? 1;
    });
    return result;
  }, [displayTokens]);

  // The board is drawn as one SVG in a 1500-unit viewBox: the exact
  // same design, but vector-sharp at any screen resolution instead of
  // depending on how the browser rasterizes a grid of divs.
  const cells = [];
  for (let r = 0; r < 15; r++) {
    for (let c = 0; c < 15; c++) {
      const inCenter = r >= 6 && r <= 8 && c >= 6 && c <= 8;
      cells.push(
        <rect
          key={`${r}-${c}`}
          x={c * 100}
          y={r * 100}
          width={100}
          height={100}
          fill={inCenter ? "#ffffff" : cellColor(r, c)}
          stroke="rgba(0,0,0,0.4)"
          strokeWidth={3}
        />,
      );
      if (STAR_CELLS.has(`${r},${c}`)) {
        cells.push(
          <text
            key={`star-${r}-${c}`}
            x={c * 100 + 50}
            y={r * 100 + 54}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={76}
            fill="none"
            stroke="rgba(0,0,0,0.65)"
            strokeWidth={2}
          >
            ☆
          </text>,
        );
      }
      const arrowCell = ARROW_CELLS[`${r},${c}`];
      if (arrowCell) {
        cells.push(
          <text
            key={`arrow-${r}-${c}`}
            x={c * 100 + 50}
            y={r * 100 + 52}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={54}
            fontWeight={700}
            fill={arrowCell.color}
          >
            {arrowCell.arrow}
          </text>,
        );
      }
    }
  }

  // Every player sees themselves at the bottom-left on their own phone
  // and the opponent at the top: player 0 (Blue) already sits
  // bottom-left, so for player 1 (Green) the board is rotated 180°
  // and the dice trays swap seats.
  const topPlayer = 1 - myIndex;
  const canRoll =
    state.turn === myIndex &&
    state.phase === "roll" &&
    state.winner === null &&
    !rolling &&
    !animating &&
    !waitingForOpponent;
  const activePlayer = state.turn;
  // Each player's latest roll stays in their own dice tray, read from
  // the shared board state — so the other player always sees what was
  // rolled, even when the roll could not move a pawn or the pawn was
  // moved before their phone polled. It stays showing until the next
  // roll: then the dice tumbles round and round with its faces
  // cycling, and the new throw replaces it only when the spin lands.
  const trayDice = (playerIdx: number): number | null => {
    if (spinPlayer === playerIdx && spinFace !== null) return spinFace;
    const own = state.lastRolls?.[playerIdx] ?? null;
    if (own !== null) return own;
    if (state.lastRoll?.player === playerIdx) return state.lastRoll.dice;
    if (state.phase === "move" && playerIdx === state.turn) return state.dice;
    return null;
  };
  const rollArrow = (pointsLeft: boolean) => (
    <span
      aria-hidden="true"
      className="animate-pulse text-3xl leading-none text-[#ff9800] drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]"
    >
      {pointsLeft ? "◀" : "▶"}
    </span>
  );
  // The turn timer sits only beside the dice of the player whose turn
  // it is — nowhere else on the screen. It is a circular ring around
  // the seconds, and the ring drains as the time runs down.
  const timerFrac = Math.max(0, Math.min(1, secondsLeft / 10));
  const ringCircumference = 2 * Math.PI * 20;
  const turnTimer = (
    <span
      role="timer"
      aria-label={`${Math.ceil(secondsLeft)} seconds left`}
      className={`relative flex h-12 w-12 shrink-0 items-center justify-center ${
        secondsLeft <= 3 ? "animate-pulse" : ""
      }`}
    >
      <svg viewBox="0 0 48 48" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="24" cy="24" r="20" fill="rgba(5,41,94,0.9)" stroke="rgba(255,255,255,0.22)" strokeWidth="4" />
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          stroke={secondsLeft <= 3 ? "#ef4444" : "#ffd600"}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={ringCircumference}
          strokeDashoffset={ringCircumference * (1 - timerFrac)}
          style={{ transition: "stroke-dashoffset 200ms linear" }}
        />
      </svg>
      <span
        className={`font-display relative text-lg font-extrabold ${
          secondsLeft <= 3 ? "text-red-300" : "text-[#ffd600]"
        }`}
      >
        {Math.ceil(secondsLeft)}
      </span>
    </span>
  );
  const showTimerFor = (playerIdx: number) =>
    state.winner === null && !waitingForOpponent && state.turn === playerIdx;

  return (
    <div
      className="relative min-h-[100dvh] overflow-hidden text-white"
      style={{
        backgroundColor: "#14549e",
        backgroundImage: `${BG_PATTERN}, linear-gradient(165deg, #2a6db4 0%, #14549e 45%, #0a3a75 100%)`,
        backgroundSize: "260px 260px, cover",
      }}
    >
      <div className="relative mx-auto flex w-full max-w-[600px] flex-col items-center px-2 pb-8 pt-3">
        {/* Clean board screen: only the Exit button and
            Green's dice tray top-right, timer beside it on Green's turn */}
        <div className="flex w-[min(97vw,560px)] items-center justify-between gap-2">
          {state.winner === null ? (
            <button
              type="button"
              onClick={requestExit}
              aria-label="Exit match"
              className="flex items-center gap-1 rounded-full bg-red-900/60 px-3 py-2 text-xs font-semibold text-red-200 ring-1 ring-red-400/40"
            >
              <LogOut size={14} /> Exit
            </button>
          ) : (
            <span aria-hidden="true" />
          )}
          <div className="flex items-center gap-1.5">
            {showTimerFor(topPlayer) && turnTimer}
            <div
              key={state.lastRoll?.player === topPlayer ? state.lastRoll.seq : 0}
              className={state.lastRoll?.player === topPlayer ? "win-pop" : undefined}
            >
              <DiceTray
                color={COLORS[topPlayer] ?? BOARD_GREEN}
                diceValue={trayDice(topPlayer)}
                rolling={spinPlayer === topPlayer}
                active={activePlayer === topPlayer && state.winner === null}
                mirrored
                label={`${opponentName}'s dice${trayDice(topPlayer) ? ` showing ${trayDice(topPlayer)}` : ""}`}
                canRoll={false}
              />
            </div>
          </div>
        </div>

        {waitingForOpponent && (
          <div className="mt-3 w-[min(97vw,560px)] rounded-2xl bg-[#05295e]/90 p-4 text-center ring-1 ring-sky-300/40">
            <p className="font-display text-lg font-bold">Searching for opponent…</p>
            <p className="mt-1 text-sm text-sky-200">
              When another player taps this same amount, the match starts for both
              of you together. This screen updates live.
            </p>
          </div>
        )}

        {state.winner === null && showOffline && offlineSince !== null && (
          <div className="mt-3 w-[min(97vw,560px)] [&>div]:bg-[#05295e]/85">
            <DisconnectBanner who="you" secondsLeft={60 - (now - offlineSince) / 1000} />
          </div>
        )}
        {state.winner === null &&
          !showOffline &&
          !waitingForOpponent &&
          opponentGoneFor > 6 && (
            <div className="mt-3 w-[min(97vw,560px)] [&>div]:bg-[#05295e]/85">
              <DisconnectBanner who="opponent" secondsLeft={60 - opponentGoneFor} />
            </div>
          )}

        {/* The board, edge to edge and clean — no text on it. Rotated
            for player 1 so their own base is bottom-left on their phone. */}
        <div
          className={`relative mt-3 aspect-square w-[min(97vw,560px,calc(100dvh-215px))] overflow-hidden shadow-[0_18px_50px_rgba(0,20,60,0.65)] ring-2 ring-black/50 ${
            myIndex === 1 ? "rotate-180" : ""
          }`}
        >
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 1500 1500"
            preserveAspectRatio="none"
            shapeRendering="geometricPrecision"
            aria-hidden="true"
          >
            {cells}
            {/* white base boxes with their four coloured circles */}
            {[
              { x: 0, y: 0, color: BOARD_RED },
              { x: 900, y: 0, color: BOARD_GREEN },
              { x: 900, y: 900, color: BOARD_YELLOW },
              { x: 0, y: 900, color: BOARD_BLUE },
            ].map((base) => (
              <g key={`${base.x}-${base.y}`}>
                <rect
                  x={base.x + 99}
                  y={base.y + 99}
                  width={402}
                  height={402}
                  fill="#ffffff"
                  stroke="rgba(0,0,0,0.3)"
                  strokeWidth={3}
                />
                {[200, 400].map((dx) =>
                  [200, 400].map((dy) => (
                    <circle
                      key={`${dx}-${dy}`}
                      cx={base.x + dx}
                      cy={base.y + dy}
                      r={48}
                      fill={base.color}
                    />
                  )),
                )}
              </g>
            ))}
            {/* center triangles: green top, yellow right, blue bottom, red left */}
            <polygon points="600,600 900,600 750,750" fill={BOARD_GREEN} stroke="rgba(0,0,0,0.35)" strokeWidth={3} />
            <polygon points="900,600 900,900 750,750" fill={BOARD_YELLOW} stroke="rgba(0,0,0,0.35)" strokeWidth={3} />
            <polygon points="900,900 600,900 750,750" fill={BOARD_BLUE} stroke="rgba(0,0,0,0.35)" strokeWidth={3} />
            <polygon points="600,900 600,600 750,750" fill={BOARD_RED} stroke="rgba(0,0,0,0.35)" strokeWidth={3} />
          </svg>
          {tokenPositions.map((t) => {
            const isMovable = t.player === myIndex && movable.includes(t.idx);
            const isStepping = stepping.includes(`${t.player}-${t.idx}`);
            const offset = t.total > 1 ? (t.slot - (t.total - 1) / 2) * 1.7 : 0;
            // Wide tap target (the pin itself stays the same size, centred
            // inside) so a finger tap on a movable pawn always lands.
            const size = t.total > 1 ? 7.5 : 9.5;
            return (
              <button
                key={`${t.player}-${t.idx}`}
                type="button"
                aria-label={`${COLOR_NAMES[t.player]} pawn ${t.idx + 1}${isMovable ? " — tap to move" : ""}`}
                onClick={() => humanMove(t.idx)}
                disabled={!isMovable}
                className={`absolute flex touch-manipulation justify-center ${
                  isMovable
                    ? "pawn-movable z-20 cursor-pointer"
                    : isStepping
                      ? "z-30"
                      : "z-10"
                }`}
                style={{
                  left: `${((t.col + 0.5) / 15) * 100 + offset}%`,
                  top: `${((t.row + 0.5) / 15) * 100}%`,
                  width: `${size}%`,
                  transform: "translate(-50%, -64%)",
                  // Glide into each cell, then pause on it before the
                  // next step of the walk.
                  transition: "left 200ms ease-in-out, top 200ms ease-in-out",
                }}
              >
                <span
                  className={`block w-[58%] ${myIndex === 1 ? "rotate-180" : ""}`}
                  style={{ aspectRatio: "100 / 122" }}
                >
                  <PinPawn
                    color={COLORS[t.player] ?? BOARD_BLUE}
                    glow={isMovable || isStepping}
                  />
                </span>
              </button>
            );
          })}
        </div>

        {/* Your seat: your own dice tray bottom-left on your phone,
            with the circular timer beside it on your turn */}
        <div className="mt-3 flex w-[min(97vw,560px)] items-center gap-2">
          <div
            key={state.lastRoll?.player === myIndex ? state.lastRoll.seq : 0}
            className={state.lastRoll?.player === myIndex ? "win-pop" : undefined}
          >
            <DiceTray
              color={COLORS[myIndex] ?? BOARD_BLUE}
              diceValue={trayDice(myIndex)}
              rolling={spinPlayer === myIndex}
              active={activePlayer === myIndex && state.winner === null}
              mirrored={false}
              label={
                canRoll
                  ? "Roll dice"
                  : `Your dice${trayDice(myIndex) ? ` showing ${trayDice(myIndex)}` : ""}`
              }
              onRoll={humanRoll}
              canRoll={canRoll}
            />
          </div>
          {canRoll && rollArrow(true)}
          {showTimerFor(myIndex) && turnTimer}
        </div>

        {state.winner !== null && !animating && state.winner === myIndex && (
          <WinCelebration prize={game.prize} />
        )}
        {state.winner !== null && !animating && (
          <div className="mt-3 w-[min(97vw,560px)] rounded-3xl bg-[#05295e]/95 p-5 text-center ring-2 ring-[#ffd600]/70">
            <Trophy className="mx-auto text-[#ffd600]" size={40} />
            <p className="font-display mt-2 text-2xl font-extrabold">
              {state.winner === myIndex ? `You won ${taka(game.prize)}!` : "You lost this match"}
            </p>
            <p className="mt-1 text-sm text-sky-200">
              {state.winner === myIndex
                ? "Prize money has been added to your wallet instantly."
                : "Better luck next match."}
            </p>
            <button
              type="button"
              onClick={onExit}
              className="font-display mt-4 w-full rounded-2xl bg-[#ffd600] py-3 text-lg font-bold text-[#5d3500]"
            >
              Back to Home
            </button>
          </div>
        )}
        {exitSheet}
      </div>
    </div>
  );
}
