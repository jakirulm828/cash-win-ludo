// Two-player Ludo rules, kept pure so they can be tested headlessly.
// Traditional rules, as in Ludo King:
//
// - A pawn leaves its base only on a roll of 6, landing on its start cell.
// - Rolling a 6 gives another roll; three 6s in a row forfeit that roll
//   and the turn passes (the pawns moved by the first two 6s stay moved).
// - Landing on a single opponent pawn captures it: that pawn returns to
//   its base and the capturer rolls again.
// - Star cells and the coloured start cells are safe: no capture there.
// - Two or more pawns of one colour on the same cell form a block that
//   cannot be captured.
// - Bringing a pawn into the centre (exact roll needed) gives another
//   roll. The first player to bring all four pawns home wins, and the
//   match ends at that moment.

export type LudoState = {
  tokens: number[][]; // [player][token] progress: -1 base, 0..50 path, 51..55 home col, 56 finished
  turn: number;
  dice: number | null;
  phase: "roll" | "move";
  winner: number | null;
  message: string;
  // Consecutive 6s already played in the current turn chain. The third
  // consecutive 6 is forfeited, so this never needs to exceed 2.
  sixStreak?: number;
  turnDeadline?: number; // epoch ms; 10 seconds to roll / move
  // The most recent dice roll, kept in the shared board state so the
  // other player can always see what was rolled — even when the roll
  // could not move a pawn, or the pawn was moved before their phone
  // polled the intermediate state. `seq` grows on every roll so the
  // client can flash the new roll even if the value repeats.
  lastRoll?: { player: number; dice: number; seq: number } | null;
  // Each player's own latest roll, shown in their dice tray.
  lastRolls?: (number | null)[];
};

export function initialLudoState(): string {
  const s: LudoState = {
    tokens: [
      [-1, -1, -1, -1],
      [-1, -1, -1, -1],
    ],
    turn: 0,
    dice: null,
    phase: "roll",
    winner: null,
    sixStreak: 0,
    turnDeadline: 0,
    lastRoll: null,
    lastRolls: [null, null],
    message: "Roll the dice to start. You need a 6 to bring a pawn out.",
  };
  return JSON.stringify(s);
}

// 52-cell main path as [row, col] on a 15x15 board
export const LUDO_PATH: [number, number][] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0],
  [6, 0],
];
// Board layout: Player 1 is Blue in the bottom-left base, Player 2 is
// Green in the top-right base (Red top-left and Yellow bottom-right
// bases stay empty, as in a 2-player game).
const STARTS = [39, 13]; // blue [13,6], green [1,8]
export const LUDO_HOME_COLS: [number, number][][] = [
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]], // blue, up the bottom column
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]], // green, down the top column
];
// Safe cells: the four star cells (8, 21, 34, 47) and the four coloured
// start cells (0, 13, 26, 39). Pawns standing here cannot be captured.
export const LUDO_SAFE_CELLS = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
export const LUDO_COLOR_NAMES = ["Blue", "Green"] as const;

function colorName(player: number): string {
  return LUDO_COLOR_NAMES[player] ?? "Player";
}

export function absIndex(player: number, progress: number): number {
  return ((STARTS[player] ?? 0) + progress) % 52;
}

export function movableTokens(state: LudoState, player: number, dice: number): number[] {
  if (state.winner !== null) return [];
  const out: number[] = [];
  const tokens = state.tokens[player] ?? [];
  tokens.forEach((p, i) => {
    if (p === -1 && dice === 6) out.push(i);
    else if (p >= 0 && p < 56 && p + dice <= 56) out.push(i);
  });
  return out;
}

/**
 * Resolve one dice roll for the player whose turn it is: either the
 * player must now move a pawn (phase "move"), or the roll cannot move
 * anything / is a third consecutive 6 and the turn is settled here.
 */
export function resolveLudoRoll(state: LudoState, dice: number): LudoState {
  if (state.winner !== null || dice < 1 || dice > 6) return state;
  const player = state.turn;
  const streak = state.sixStreak ?? 0;
  const lastRoll = { player, dice, seq: (state.lastRoll?.seq ?? 0) + 1 };
  const lastRolls: (number | null)[] = [
    state.lastRolls?.[0] ?? null,
    state.lastRolls?.[1] ?? null,
  ];
  lastRolls[player] = dice;
  if (dice === 6 && streak >= 2) {
    return {
      ...state,
      dice,
      lastRoll,
      lastRolls,
      phase: "roll",
      turn: 1 - player,
      sixStreak: 0,
      message: `${colorName(player)} rolled three 6s in a row — turn skipped. ${colorName(1 - player)}'s turn.`,
    };
  }
  const options = movableTokens(state, player, dice);
  if (options.length === 0) {
    return {
      ...state,
      dice,
      lastRoll,
      lastRolls,
      phase: "roll",
      turn: dice === 6 ? player : 1 - player,
      sixStreak: dice === 6 ? streak + 1 : 0,
      message:
        dice === 6
          ? `${colorName(player)} rolled 6 but cannot move. Roll again.`
          : `${colorName(player)} rolled ${dice} — no move. ${colorName(1 - player)}'s turn.`,
    };
  }
  return {
    ...state,
    dice,
    lastRoll,
    lastRolls,
    phase: "move",
    message: `${colorName(player)} rolled ${dice}. Tap a glowing pawn.`,
  };
}

/** Pass the turn without a move (turn timer ran out). */
export function passLudoTurn(state: LudoState, message: string): LudoState {
  return {
    ...state,
    dice: null,
    phase: "roll",
    turn: 1 - state.turn,
    sixStreak: 0,
    message,
  };
}

export function applyMove(state: LudoState, player: number, tokenIdx: number): LudoState {
  const dice = state.dice ?? 0;
  if (
    state.winner !== null ||
    state.turn !== player ||
    state.phase !== "move" ||
    !movableTokens(state, player, dice).includes(tokenIdx)
  ) {
    return state;
  }
  const tokens = state.tokens.map((row) => [...row]);
  const mine = tokens[player];
  if (!mine) return state;
  const from = mine[tokenIdx] ?? -1;
  const to = from === -1 ? 0 : from + dice;
  mine[tokenIdx] = to;
  let captured = false;
  let blocked = false;
  if (to >= 0 && to <= 50) {
    const abs = absIndex(player, to);
    if (!LUDO_SAFE_CELLS.has(abs)) {
      const opp = tokens[1 - player] ?? [];
      const victims: number[] = [];
      opp.forEach((p, i) => {
        if (p >= 0 && p <= 50 && absIndex(1 - player, p) === abs) {
          victims.push(i);
        }
      });
      if (victims.length === 1) {
        const victim = victims[0];
        if (victim !== undefined) opp[victim] = -1;
        captured = true;
      } else if (victims.length >= 2) {
        // Two pawns of one colour together form a block: it cannot be
        // captured, so both stay where they are.
        blocked = true;
      }
    }
  }
  const finishedToken = to === 56;
  const won = mine.every((p) => p === 56);
  const extra = dice === 6 || captured || finishedToken;
  return {
    tokens,
    turn: won || extra ? player : 1 - player,
    dice: null,
    phase: "roll",
    winner: won ? player : null,
    // Only a played 6 extends the streak; an extra roll earned by a
    // capture or a home pawn with any other number starts it over.
    sixStreak: !won && extra && dice === 6 ? (state.sixStreak ?? 0) + 1 : 0,
    // The roll that produced this move stays visible to both players.
    lastRoll: state.lastRoll ?? { player, dice, seq: 1 },
    lastRolls: state.lastRolls ?? [null, null],
    message: won
      ? `${colorName(player)} wins the match!`
      : captured
        ? `${colorName(player)} captured a pawn! Roll again.`
        : finishedToken
          ? `${colorName(player)} brought a pawn home! Roll again.`
          : dice === 6
            ? `${colorName(player)} rolled a 6 — roll again.`
            : blocked
              ? `Two pawns together cannot be captured. ${colorName(1 - player)}'s turn.`
              : `${colorName(1 - player)}'s turn.`,
  };
}
