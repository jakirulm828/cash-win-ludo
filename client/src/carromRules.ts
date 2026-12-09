// Carrom scoring rules, kept pure so they can be tested headlessly.
//
// - Pocket your own coin: +10 points, and you play again.
// - Pocket the opponent's coin: −10 points for the shooter (the coin
//   stays pocketed; the opponent gains nothing).
// - Pocket the red (queen): no points yet. On the next shot the same
//   player must pocket one of their own coins to cover it. A covered
//   red is worth +30 (the cover coin scores its own +10 as usual).
//   Pocketing red and an own coin in the same shot also counts as
//   covered. If the cover shot pockets no own coin, the red returns
//   to the center and the turn passes.
// - Striker pocketed is a foul: −10, one own coin returns to the
//   center, and a red pocketed/awaiting cover on that shot returns too.
// - The match ends when every white and black coin is pocketed; the
//   player with more points wins. A red that was never covered by then
//   gives no points. Equal points: the player who pocketed the last
//   coin wins the tie-break.

export type CoinType = "white" | "black" | "queen";
export type Coin = {
  id: number;
  type: CoinType;
  x: number;
  y: number;
  pocketed: boolean;
};

export type CarromState = {
  coins: Coin[];
  scores: number[];
  turn: number;
  winner: number | null;
  message: string;
  // Player index who pocketed the red and must cover it with an own
  // coin on their next shot; null when no cover is owed.
  queenPending?: number | null;
  turnDeadline?: number; // epoch ms; 15 seconds per shot
};

export const CARROM_BOARD_SIZE = 640;
export const OWN_COIN_POINTS = 10;
export const OPPONENT_COIN_PENALTY = 10;
export const QUEEN_COVER_POINTS = 30;
export const FOUL_PENALTY = 10;

const CENTER = CARROM_BOARD_SIZE / 2;
const NAMES = ["White", "Black"] as const;

// A free spot at (or near) the center for a coin returning to the board,
// so it does not land exactly on top of a coin already sitting there.
function freeCenterSpot(coins: Coin[], returningId: number): { x: number; y: number } {
  const offsets: { x: number; y: number }[] = [{ x: 0, y: 0 }];
  for (const radius of [34, 68, 102]) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      offsets.push({ x: Math.cos(a) * radius, y: Math.sin(a) * radius });
    }
  }
  for (const off of offsets) {
    const x = CENTER + off.x;
    const y = CENTER + off.y;
    const blocked = coins.some(
      (c) => c.id !== returningId && !c.pocketed && Math.hypot(c.x - x, c.y - y) < 32,
    );
    if (!blocked) return { x, y };
  }
  return { x: CENTER, y: CENTER };
}

export function returnCoinToCenter(coins: Coin[], coinId: number): Coin[] {
  const coin = coins.find((c) => c.id === coinId);
  if (!coin || !coin.pocketed) return coins;
  const spot = freeCenterSpot(coins, coinId);
  return coins.map((c) =>
    c.id === coinId ? { ...c, pocketed: false, x: spot.x, y: spot.y } : c,
  );
}

function returnQueenToCenter(coins: Coin[]): Coin[] {
  const queen = coins.find((c) => c.type === "queen");
  return queen ? returnCoinToCenter(coins, queen.id) : coins;
}

// Resolve one finished shot. `settledCoins` is the board after physics
// stopped; coins pocketed by this shot are found by comparing with the
// board before the shot.
export function resolveCarromShot(
  current: CarromState,
  settledCoins: Coin[],
  foul: boolean,
): CarromState {
  const shooter = current.turn;
  const myType: CoinType = shooter === 0 ? "white" : "black";
  const oppType: CoinType = shooter === 0 ? "black" : "white";
  const newlyPocketed = settledCoins.filter(
    (c) => c.pocketed && !current.coins.find((o) => o.id === c.id)?.pocketed,
  );
  const pocketedOwn = newlyPocketed.filter((c) => c.type === myType).length;
  const pocketedOpp = newlyPocketed.filter((c) => c.type === oppType).length;
  const pocketedQueen = newlyPocketed.some((c) => c.type === "queen");
  const pending = current.queenPending ?? null;
  const wasPending = pending === shooter;
  const stalePending = pending !== null && pending !== shooter;

  const scores = [current.scores[0] ?? 0, current.scores[1] ?? 0];
  scores[shooter] =
    (scores[shooter] ?? 0) +
    pocketedOwn * OWN_COIN_POINTS -
    pocketedOpp * OPPONENT_COIN_PENALTY;

  let finalCoins = settledCoins;
  let queenPending: number | null = null;
  let queenCovered = false;
  let queenReturned = false;
  let ownCoinReturned = false;

  if (foul) {
    scores[shooter] = (scores[shooter] ?? 0) - FOUL_PENALTY;
    // One own coin comes back to the center (prefer one pocketed by
    // this very shot, so a foul cover coin does not stay down).
    const back =
      newlyPocketed.find((c) => c.type === myType) ??
      finalCoins.find((c) => c.pocketed && c.type === myType);
    if (back) {
      finalCoins = returnCoinToCenter(finalCoins, back.id);
      ownCoinReturned = true;
    }
    if (pocketedQueen || wasPending || stalePending) {
      finalCoins = returnQueenToCenter(finalCoins);
      queenReturned = true;
    }
  } else if ((pocketedQueen || wasPending) && pocketedOwn > 0) {
    // Covered: red pocketed and an own coin pocketed to cover it —
    // either in the same shot or on the cover shot right after.
    queenCovered = true;
    scores[shooter] = (scores[shooter] ?? 0) + QUEEN_COVER_POINTS;
    if (stalePending) {
      finalCoins = returnQueenToCenter(finalCoins);
      queenReturned = true;
    }
  } else if (pocketedQueen) {
    queenPending = shooter;
  } else if (wasPending || stalePending) {
    finalCoins = returnQueenToCenter(finalCoins);
    queenReturned = true;
  }

  const whiteLeft = finalCoins.filter((c) => c.type === "white" && !c.pocketed).length;
  const blackLeft = finalCoins.filter((c) => c.type === "black" && !c.pocketed).length;
  const gameOver = whiteLeft === 0 && blackLeft === 0;
  let winner: number | null = null;
  if (gameOver) {
    // A red still awaiting cover when the last coin falls was never
    // covered, so it gives no points.
    queenPending = null;
    winner =
      (scores[0] ?? 0) === (scores[1] ?? 0)
        ? shooter
        : (scores[0] ?? 0) > (scores[1] ?? 0)
          ? 0
          : 1;
  }
  const keepTurn = !foul && (pocketedOwn > 0 || pocketedQueen);
  const nextTurn = winner !== null ? shooter : keepTurn ? shooter : 1 - shooter;

  const parts: string[] = [];
  if (foul) parts.push(`Foul! Striker pocketed (−${FOUL_PENALTY}).`);
  if (pocketedOpp > 0) {
    parts.push(
      pocketedOpp === 1
        ? `Opponent's coin pocketed (−${OPPONENT_COIN_PENALTY}).`
        : `Opponent's ${pocketedOpp} coins pocketed (−${pocketedOpp * OPPONENT_COIN_PENALTY}).`,
    );
  }
  if (queenCovered) {
    parts.push(`Red covered (+${QUEEN_COVER_POINTS})!`);
  } else if (pocketedQueen && !foul && !gameOver) {
    parts.push(
      `Red pocketed — pocket your own ${myType} coin on the next shot to cover it.`,
    );
  } else if (queenReturned) {
    parts.push(
      wasPending || stalePending
        ? "Cover failed — red returns to the center."
        : "Red returns to the center.",
    );
  }
  if (ownCoinReturned) {
    parts.push(`One ${myType} coin returns to the center.`);
  } else if (pocketedOwn > 0 && !queenCovered) {
    parts.push(
      pocketedOwn === 1
        ? `${NAMES[shooter]} pocketed an own coin (+${OWN_COIN_POINTS}).`
        : `${NAMES[shooter]} pocketed ${pocketedOwn} own coins (+${pocketedOwn * OWN_COIN_POINTS}).`,
    );
  }
  if (winner !== null) {
    if ((scores[0] ?? 0) === (scores[1] ?? 0)) {
      parts.push(
        `Points equal ${scores[0] ?? 0}–${scores[1] ?? 0} — ${NAMES[shooter]} pocketed the last coin and wins the tie-break.`,
      );
    } else {
      parts.push(
        `${NAMES[winner]} wins ${scores[winner] ?? 0}–${scores[1 - winner] ?? 0} on points!`,
      );
    }
  } else {
    parts.push(keepTurn ? `${NAMES[shooter]} plays again.` : `${NAMES[nextTurn]} to play.`);
  }

  return {
    coins: finalCoins,
    scores,
    turn: nextTurn,
    winner,
    message: parts.join(" "),
    queenPending,
  };
}

// Pass the turn without a shot (shot timer ran out, or the opponent has
// no coin of their own left to pocket). A red awaiting cover is lost:
// it returns to the center.
export function passCarromTurn(current: CarromState, message?: string): CarromState {
  const pending = current.queenPending ?? null;
  const coins = pending !== null ? returnQueenToCenter(current.coins) : current.coins;
  return {
    ...current,
    coins,
    queenPending: null,
    turn: 1 - current.turn,
    message:
      message ??
      (pending !== null
        ? `Cover failed — red returns to the center. ${NAMES[1 - current.turn]} to play.`
        : `${NAMES[1 - current.turn]} to play.`),
  };
}
