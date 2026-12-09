// Opponent shot planning for Carrom.
//
// The bot picks a target coin and a pocket the way a good player does:
// for every own coin and every pocket it works out the ghost-ball
// contact point, where the striker should sit on the baseline so its
// path lines up with the coin-to-pocket line, and scores the shot by
// distances, cut angle and whether other coins block the striker's path
// or the coin's path to the pocket. Level then decides how well it
// executes: every level takes the best calculated shot, but a hard bot
// executes it with a small aim error, a medium bot with a middling
// error, and an easy bot with a large error. Nothing is
// guaranteed — the same fair physics decides whether the coin drops.
// Scoring awareness: the red is only targeted while a black coin
// remains to cover it with on the next shot, and a white coin blocking
// a path counts extra, because pocketing it costs −10 points.

export type BotCoin = {
  id: number;
  type: "white" | "black" | "queen";
  x: number;
  y: number;
  pocketed: boolean;
};

const SIZE = 640;
const FRAME = 46;
const COIN_R = 15;
const STRIKER_R = 19;
const POCKETS: [number, number][] = [
  [FRAME, FRAME],
  [SIZE - FRAME, FRAME],
  [FRAME, SIZE - FRAME],
  [SIZE - FRAME, SIZE - FRAME],
];

function clampStrikerX(x: number): number {
  return Math.min(SIZE - 170, Math.max(170, x));
}

// Roughly bell-shaped noise in [-1, 1], std ≈ 0.33.
function gauss(): number {
  return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
}

function segmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

type Candidate = {
  coin: BotCoin;
  pocket: [number, number];
  ghostX: number;
  ghostY: number;
  sx: number;
  alignment: number; // cos of cut angle, 1 = dead straight
  coinDist: number;
  strikerDist: number;
  score: number; // lower is better
  obstruction: number;
};

// Coins worth aiming at: black coins, plus the red only while a black
// coin remains to cover it with after pocketing it.
function botTargets(coins: BotCoin[]): BotCoin[] {
  const blackLeft = coins.some((c) => !c.pocketed && c.type === "black");
  return coins.filter(
    (c) => !c.pocketed && (c.type === "black" || (c.type === "queen" && blackLeft)),
  );
}

function buildCandidates(coins: BotCoin[], baseY: number): Candidate[] {
  const own = botTargets(coins);
  const others = coins.filter((c) => !c.pocketed);
  const candidates: Candidate[] = [];
  for (const coin of own) {
    for (const pocket of POCKETS) {
      const dx = pocket[0] - coin.x;
      const dy = pocket[1] - coin.y;
      const coinDist = Math.hypot(dx, dy) || 1;
      const dirX = dx / coinDist;
      const dirY = dy / coinDist;
      // Ghost-ball contact point: striker center at impact.
      const ghostX = coin.x - dirX * (COIN_R + STRIKER_R - 1);
      const ghostY = coin.y - dirY * (COIN_R + STRIKER_R - 1);
      if (
        ghostX < FRAME ||
        ghostX > SIZE - FRAME ||
        ghostY < FRAME ||
        ghostY > SIZE - FRAME
      ) {
        continue;
      }
      // Sit the striker so its path to the ghost point runs along the
      // coin-to-pocket line (a straight, full-power contact).
      const sxAligned =
        dirY > 0.15 ? ghostX - (dirX * (ghostY - baseY)) / dirY : ghostX;
      const sx = clampStrikerX(sxAligned);
      const pathX = ghostX - sx;
      const pathY = ghostY - baseY;
      const strikerDist = Math.hypot(pathX, pathY) || 1;
      const alignment = (pathX / strikerDist) * dirX + (pathY / strikerDist) * dirY;
      if (alignment < 0.3) continue; // too thin a cut, or backwards
      let obstruction = 0;
      for (const other of others) {
        if (other.id === coin.id) continue;
        // A white coin in the way is worse than a black one: pocketing
        // it costs −10 points instead of scoring.
        const weight = other.type === "white" ? 1.7 : 1;
        // A coin sitting on the striker's path gets hit first.
        const dStriker = segmentDistance(other.x, other.y, sx, baseY, ghostX, ghostY);
        if (dStriker < COIN_R + STRIKER_R + 2) {
          obstruction += (COIN_R + STRIKER_R + 2 - dStriker) * 14 * weight;
        }
        // A coin sitting on the target's path to the pocket blocks it.
        const dCoin = segmentDistance(other.x, other.y, coin.x, coin.y, pocket[0], pocket[1]);
        if (dCoin < COIN_R * 2 + 2) {
          obstruction += (COIN_R * 2 + 2 - dCoin) * 14 * weight;
        }
      }
      const score =
        coinDist +
        strikerDist * 0.35 +
        (1 - alignment) * 300 +
        obstruction -
        (coin.type === "queen" ? 55 : 0);
      candidates.push({
        coin,
        pocket,
        ghostX,
        ghostY,
        sx,
        alignment,
        coinDist,
        strikerDist,
        score,
        obstruction,
      });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  return candidates;
}

export function planBotShot(
  coins: BotCoin[],
  botLevel: number,
  baseY: number,
): { sx: number; angle: number; power: number } | null {
  const candidates = buildCandidates(coins, baseY);
  if (candidates.length === 0) {
    // No clean pocket line. If a target coin exists at all, shoot
    // straight at the nearest one rather than passing; with no black
    // coin left there is nothing worth pocketing, so return null and
    // let the turn pass.
    const targets = botTargets(coins);
    if (targets.length === 0) return null;
    const nearest = [...targets].sort(
      (a, b) =>
        Math.hypot(a.x - SIZE / 2, a.y - baseY) - Math.hypot(b.x - SIZE / 2, b.y - baseY),
    )[0];
    if (!nearest) return null;
    const sx = clampStrikerX(nearest.x);
    return {
      sx,
      angle: Math.atan2(nearest.y - baseY, nearest.x - sx),
      power: 58,
    };
  }

  // Every level makes the same correct calculation and takes the best
  // shot on the board — pocket, coin and striker angle all worked out.
  // Level only changes how much execution error creeps in below: hard
  // barely errs, medium errs a middling amount, easy errs a lot. The
  // aim itself is never random.
  const chosen: Candidate | undefined = candidates[0];
  if (!chosen) return null;

  // Clustered board (e.g. nobody has broken yet): every pocket line is
  // blocked, so a soft aimed shot just dies in the pack. A person would
  // smash the cluster open — do that instead, at the pack's center.
  const remaining = coins.filter((c) => !c.pocketed);
  const best = candidates[0];
  if (best && best.obstruction > 150 && remaining.length >= 9) {
    const cx = remaining.reduce((s, c) => s + c.x, 0) / remaining.length;
    const cy = remaining.reduce((s, c) => s + c.y, 0) / remaining.length;
    const sxNoise = botLevel >= 3 ? 6 : botLevel === 2 ? 16 : 34;
    const sx = clampStrikerX(cx + (Math.random() - 0.5) * 2 * sxNoise);
    const angleSigma = botLevel >= 3 ? 0.02 : botLevel === 2 ? 0.06 : 0.13;
    const angle = Math.atan2(cy - baseY, cx - sx) + gauss() * angleSigma;
    const power =
      botLevel >= 3
        ? 80 + Math.random() * 14
        : botLevel === 2
          ? 72 + Math.random() * 16
          : 62 + Math.random() * 28;
    return { sx, angle, power };
  }

  // Placement and aim error by level. The angle is taken from the actual
  // (noisy) striker position to the ghost point, plus angular error:
  // hard is a steady hand, easy sprays.
  const sxNoise = botLevel >= 3 ? 4 : botLevel === 2 ? 14 : 30;
  const sx = clampStrikerX(chosen.sx + (Math.random() - 0.5) * 2 * sxNoise);
  const angleSigma = botLevel >= 3 ? 0.02 : botLevel === 2 ? 0.09 : 0.21;
  const angle =
    Math.atan2(chosen.ghostY - baseY, chosen.ghostX - sx) + gauss() * angleSigma;

  // Power from the distances, not a fixed smash: friction bleeds about
  // 0.012 speed per pixel travelled, and the coin leaves the collision
  // at roughly 1.21 × impact speed × alignment. Aim to arrive at the
  // pocket still rolling, then add level-based power noise.
  const coinSpeedNeeded = 0.012 * chosen.coinDist + 3.4;
  const impactSpeedNeeded = coinSpeedNeeded / (1.21 * Math.max(0.35, chosen.alignment));
  let launchSpeed = impactSpeedNeeded + 0.012 * chosen.strikerDist;
  const powerNoise = botLevel >= 3 ? 0.05 : botLevel === 2 ? 0.14 : 0.28;
  launchSpeed *= 1 + gauss() * powerNoise;
  launchSpeed = Math.min(17.5, Math.max(7.6, launchSpeed));
  const power = Math.min(96, Math.max(16, ((launchSpeed - 6) / 20) * 100));

  return { sx, angle, power };
}
