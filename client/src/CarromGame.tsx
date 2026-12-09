import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, LogOut, MoveHorizontal, Trophy } from "lucide-react";
import { api } from "./api";
import { taka, type GameInfo } from "./shared";
import { playCoinHit, playLose, playPocket, playShoot, playWin } from "./sound";
import { WinCelebration } from "./WinCelebration";
import { Avatar } from "./Avatar";
import { DisconnectBanner, TurnTimerBar, useCountdownSeconds, useNow, useOfflineSince } from "./matchTimer";
import { planBotShot } from "./carromBot";
import { useExitMatch } from "./exitMatch";
import {
  CARROM_BOARD_SIZE,
  passCarromTurn,
  resolveCarromShot,
  type CarromState,
  type Coin,
} from "./carromRules";

const SIZE = CARROM_BOARD_SIZE;
const FRAME = 46;
const POCKET_R = 27;
const COIN_R = 15;
const STRIKER_R = 19;
const BASE_Y = [SIZE - 118, 118]; // player 0 bottom, player 1 top
const POCKETS: [number, number][] = [
  [FRAME, FRAME],
  [SIZE - FRAME, FRAME],
  [FRAME, SIZE - FRAME],
  [SIZE - FRAME, SIZE - FRAME],
];

export function initialCarromState(): string {
  const coins: Coin[] = [{ id: 0, type: "queen", x: SIZE / 2, y: SIZE / 2, pocketed: false }];
  let id = 1;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    coins.push({
      id: id++,
      type: i % 2 === 0 ? "white" : "black",
      x: SIZE / 2 + Math.cos(a) * 33,
      y: SIZE / 2 + Math.sin(a) * 33,
      pocketed: false,
    });
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    coins.push({
      id: id++,
      type: i % 2 === 0 ? "black" : "white",
      x: SIZE / 2 + Math.cos(a) * 64,
      y: SIZE / 2 + Math.sin(a) * 64,
      pocketed: false,
    });
  }
  const s: CarromState = {
    coins,
    scores: [0, 0],
    turn: 0,
    winner: null,
    queenPending: null,
    turnDeadline: 0,
    message:
      "White to play. Own coin +10, opponent's coin −10, cover the red for +30!",
  };
  return JSON.stringify(s);
}

function parseState(raw: string): CarromState {
  try {
    const s = JSON.parse(raw) as CarromState;
    if (Array.isArray(s.coins) && s.coins.length > 0) {
      return {
        ...s,
        scores: [s.scores?.[0] ?? 0, s.scores?.[1] ?? 0],
        queenPending: s.queenPending ?? null,
      };
    }
  } catch {
    /* fall through */
  }
  return JSON.parse(initialCarromState()) as CarromState;
}

type Body = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  mass: number;
  coinId: number; // -1 striker
  pocketed: boolean;
};

// High-resolution rendering, same design: the board is drawn in a fixed
// 640-unit logical space, but the canvas backing store is scaled up
// (2×–3×, following the device pixel ratio) so the board, coins and
// lines stay sharp instead of being upscaled from a 640px bitmap.
function boardContext(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null {
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const scale = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
  const px = Math.round(SIZE * scale);
  if (canvas.width !== px || canvas.height !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  ctx.setTransform(px / SIZE, 0, 0, px / SIZE, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

function drawBoard(
  ctx: CanvasRenderingContext2D,
  coins: Coin[],
  striker: { x: number; y: number } | null,
  aim: { angle: number; power: number; pullX?: number; pullY?: number } | null,
  moving: Body[] | null,
) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  // frame
  const frameGrad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  frameGrad.addColorStop(0, "#6d3b16");
  frameGrad.addColorStop(0.5, "#8a5222");
  frameGrad.addColorStop(1, "#5a2f10");
  ctx.fillStyle = frameGrad;
  ctx.beginPath();
  ctx.roundRect(0, 0, SIZE, SIZE, 28);
  ctx.fill();
  // casino gold trim
  ctx.strokeStyle = "#ffd600";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(5, 5, SIZE - 10, SIZE - 10, 24);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,214,0,0.45)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(FRAME - 20, FRAME - 20, SIZE - 2 * (FRAME - 20), SIZE - 2 * (FRAME - 20), 10);
  ctx.stroke();
  // playing surface
  const surf = ctx.createRadialGradient(SIZE / 2, SIZE / 2, 60, SIZE / 2, SIZE / 2, SIZE / 1.4);
  surf.addColorStop(0, "#f3d9a4");
  surf.addColorStop(1, "#e3ba7d");
  ctx.fillStyle = surf;
  ctx.fillRect(FRAME - 14, FRAME - 14, SIZE - 2 * (FRAME - 14), SIZE - 2 * (FRAME - 14));

  ctx.strokeStyle = "#7a4a1e";
  ctx.lineWidth = 2;
  // center circles
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, 78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, 26, 0, Math.PI * 2);
  ctx.strokeStyle = "#c62828";
  ctx.stroke();
  // diagonals to pockets
  ctx.strokeStyle = "#7a4a1e88";
  ctx.lineWidth = 1.5;
  for (const [px, py] of POCKETS) {
    ctx.beginPath();
    ctx.moveTo(px + (px < SIZE / 2 ? 30 : -30), py + (py < SIZE / 2 ? 30 : -30));
    ctx.lineTo(SIZE / 2 + (px < SIZE / 2 ? -78 : 78) * 0.72, SIZE / 2 + (py < SIZE / 2 ? -78 : 78) * 0.72);
    ctx.stroke();
  }
  // baselines
  for (const y of BASE_Y) {
    ctx.strokeStyle = "#7a4a1e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(150, y);
    ctx.lineTo(SIZE - 150, y);
    ctx.stroke();
    for (const x of [150, SIZE - 150]) {
      ctx.beginPath();
      ctx.arc(x, y, 21, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#c62828";
      ctx.fill();
    }
  }
  // pockets
  for (const [px, py] of POCKETS) {
    const g = ctx.createRadialGradient(px, py, 2, px, py, POCKET_R);
    g.addColorStop(0, "#000000");
    g.addColorStop(0.8, "#1a0d02");
    g.addColorStop(1, "#b8860b");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, POCKET_R, 0, Math.PI * 2);
    ctx.fill();
  }

  const drawCoin = (x: number, y: number, r: number, fill: string, ring: string) => {
    ctx.beginPath();
    ctx.arc(x + 2, y + 3, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fill();
    const g = ctx.createRadialGradient(x - r / 3, y - r / 3, r / 4, x, y, r);
    g.addColorStop(0, "#ffffffcc");
    g.addColorStop(0.35, fill);
    g.addColorStop(1, fill);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    // polished gold rim, casino-chip style
    ctx.strokeStyle = "#d9a441";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, r - 1.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = ring;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    // gem center
    const gem = ctx.createRadialGradient(x - r * 0.14, y - r * 0.16, 1, x, y, r * 0.34);
    gem.addColorStop(0, "#fff8e1");
    gem.addColorStop(0.55, "#ffd600");
    gem.addColorStop(1, "#b8860b");
    ctx.fillStyle = gem;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(122,82,0,0.7)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.32, 0, Math.PI * 2);
    ctx.stroke();
    // shine
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.beginPath();
    ctx.ellipse(x - r * 0.36, y - r * 0.44, r * 0.3, r * 0.16, -0.7, 0, Math.PI * 2);
    ctx.fill();
  };

  if (moving) {
    for (const b of moving) {
      if (b.pocketed) continue;
      if (b.coinId === -1) {
        drawCoin(b.x, b.y, STRIKER_R, "#1565c0", "#bbdefb");
      } else {
        const coin = coins.find((c) => c.id === b.coinId);
        if (!coin) continue;
        drawCoin(
          b.x,
          b.y,
          COIN_R,
          coin.type === "white" ? "#faf3e3" : coin.type === "black" ? "#263238" : "#d32f2f",
          coin.type === "white" ? "#b08948" : coin.type === "black" ? "#78909c" : "#ffcdd2",
        );
      }
    }
  } else {
    for (const coin of coins) {
      if (coin.pocketed) continue;
      drawCoin(
        coin.x,
        coin.y,
        COIN_R,
        coin.type === "white" ? "#faf3e3" : coin.type === "black" ? "#263238" : "#d32f2f",
        coin.type === "white" ? "#b08948" : coin.type === "black" ? "#78909c" : "#ffcdd2",
      );
    }
    if (striker) {
      if (aim) {
        // pull line from the striker to the finger
        if (aim.pullX !== undefined && aim.pullY !== undefined) {
          ctx.strokeStyle = "rgba(21,101,192,0.55)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(striker.x, striker.y);
          ctx.lineTo(aim.pullX, aim.pullY);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(aim.pullX, aim.pullY, 9, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(21,101,192,0.75)";
          ctx.fill();
        }
        // 360° ring around the fixed striker: the aim arrow can rotate
        // all the way around it while the striker itself never moves.
        ctx.strokeStyle = "rgba(255,184,0,0.55)";
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(striker.x, striker.y, STRIKER_R + 17, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // aim guide: longer pull = longer guide = faster shot
        const len = 60 + aim.power * 1.9;
        const tipX = striker.x + Math.cos(aim.angle) * len;
        const tipY = striker.y + Math.sin(aim.angle) * len;
        ctx.strokeStyle = "rgba(255,152,0,0.95)";
        ctx.lineWidth = 3.5;
        ctx.setLineDash([8, 7]);
        ctx.beginPath();
        ctx.moveTo(striker.x, striker.y);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(255,152,0,0.95)";
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(
          tipX - Math.cos(aim.angle - 0.42) * 16,
          tipY - Math.sin(aim.angle - 0.42) * 16,
        );
        ctx.lineTo(
          tipX - Math.cos(aim.angle + 0.42) * 16,
          tipY - Math.sin(aim.angle + 0.42) * 16,
        );
        ctx.closePath();
        ctx.fill();
        // glow ring grows with the pull
        ctx.strokeStyle = "rgba(255,184,0,0.9)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(striker.x, striker.y, STRIKER_R + 4 + aim.power / 9, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawCoin(striker.x, striker.y, STRIKER_R, "#1565c0", "#bbdefb");
    }
  }
}

// Human-like opponent shot choreography: the striker visibly slides
// along the baseline, pauses, tries an aim, repositions, eases the pull
// off and pulls again before releasing — the way a person plays, never a
// teleport-and-shoot. `aim` is the pull strength as a fraction of the
// final power (0 = no aim guide shown), `angleOff` is how far the aim
// guide sits from the final angle while the player is still lining up.
type BotKeyframe = { t: number; x: number; aim: number; angleOff: number };

function randBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clampStrikerX(x: number): number {
  return Math.min(SIZE - 170, Math.max(170, x));
}

// style 0 = quick shot, 1 = normal, 2 = slow/thinking with re-aims.
function botShotTimeline(sx: number, style: number): BotKeyframe[] {
  const center = SIZE / 2;
  const side = Math.random() < 0.5 ? -1 : 1;
  const consider = clampStrikerX(sx + side * randBetween(70, 150));
  const considerOther = clampStrikerX(sx - side * randBetween(50, 120));
  const near = clampStrikerX(sx + randBetween(-38, 38));
  const micro = clampStrikerX(sx + randBetween(-7, 7));
  const off = side * randBetween(0.09, 0.17);
  if (style === 0) {
    return [
      { t: 0, x: center, aim: 0, angleOff: 0 },
      { t: 0.22, x: near, aim: 0, angleOff: 0 },
      { t: 0.38, x: sx, aim: 0.4, angleOff: off * 0.7 },
      { t: 0.62, x: micro, aim: 0.78, angleOff: -off * 0.35 },
      { t: 0.84, x: sx, aim: 1, angleOff: 0 },
      { t: 1, x: sx, aim: 1, angleOff: 0 },
    ];
  }
  if (style === 1) {
    return [
      { t: 0, x: center, aim: 0, angleOff: 0 },
      { t: 0.16, x: consider, aim: 0, angleOff: 0 },
      { t: 0.3, x: consider, aim: 0.28, angleOff: off },
      { t: 0.42, x: near, aim: 0, angleOff: off * 0.5 },
      { t: 0.58, x: sx, aim: 0.45, angleOff: off * 0.55 },
      { t: 0.74, x: micro, aim: 0.82, angleOff: -off * 0.3 },
      { t: 0.86, x: sx, aim: 0.62, angleOff: off * 0.12 },
      { t: 0.95, x: sx, aim: 1, angleOff: 0 },
      { t: 1, x: sx, aim: 1, angleOff: 0 },
    ];
  }
  return [
    { t: 0, x: center, aim: 0, angleOff: 0 },
    { t: 0.12, x: consider, aim: 0, angleOff: 0 },
    { t: 0.24, x: consider, aim: 0.35, angleOff: off },
    { t: 0.34, x: considerOther, aim: 0, angleOff: off * 0.4 },
    { t: 0.46, x: considerOther, aim: 0.3, angleOff: -off * 0.8 },
    { t: 0.56, x: near, aim: 0, angleOff: 0 },
    { t: 0.68, x: sx, aim: 0.5, angleOff: off * 0.5 },
    { t: 0.8, x: micro, aim: 0.85, angleOff: -off * 0.25 },
    { t: 0.88, x: sx, aim: 0.6, angleOff: off * 0.1 },
    { t: 0.96, x: sx, aim: 1, angleOff: 0 },
    { t: 1, x: sx, aim: 1, angleOff: 0 },
  ];
}

export function CarromGame({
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
  const [state, setState] = useState<CarromState>(() => parseState(game.state));
  const [strikerX, setStrikerX] = useState(SIZE / 2);
  const [aim, setAim] = useState<{
    angle: number;
    power: number;
    pullX: number;
    pullY: number;
    pullLen: number;
  } | null>(null);
  // The aim arrow's resting angle for this turn. It can point any of the
  // full 360° around the striker; the striker's position stays fixed
  // while the arrow rotates.
  const [aimAngle, setAimAngle] = useState(-Math.PI / 2);
  const dragRef = useRef<number | null>(null);
  // What the opponent is visibly doing right now (sliding the striker /
  // lining up the aim), shown as status text under the board.
  const [opponentPhase, setOpponentPhase] = useState<"" | "moving" | "aiming">("");
  const [shooting, setShooting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bodiesRef = useRef<Body[] | null>(null);
  const lastSaved = useRef(game.state);
  const lastDeadlineRef = useRef(0);
  const finishSent = useRef(false);
  const lastHitAt = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const save = useMutation({
    mutationFn: (s: string) => api.saveGameState({ playerId, gameId: game.id, state: s }),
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
    (nextIn: CarromState) => {
      const next: CarromState = {
        ...nextIn,
        // Always a fresh deadline value, even if the device wall clock
        // stalls, so the countdown/turn timers restart every turn.
        turnDeadline:
          nextIn.winner !== null
            ? 0
            : Math.max(Date.now() + 15000, lastDeadlineRef.current + 1),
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

  // Polling is also the presence heartbeat: disconnected for over
  // 1 minute and the opponent is declared winner.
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
    if (game.vsBot && g.status !== "finished") return;
    if (g.state !== lastSaved.current) {
      lastSaved.current = g.state;
      setState(parseState(g.state));
      if (g.status === "finished") finishSent.current = true;
    }
  }, [game.vsBot, polled.data]);

  const waitingForOpponent =
    !game.vsBot && game.player2Id === 0 && (polled.data?.game.player2Id ?? 0) === 0;
  const opponentName = game.vsBot
    ? game.botName || game.player2Name
    : myIndex === 0
      ? (polled.data?.game.player2Name ?? game.player2Name)
      : game.player1Name;
  const botLevel = game.botLevel || 2;
  const myName = myIndex === 0 ? game.player1Name : game.player2Name;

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
  const myTurn = state.turn === myIndex && state.winner === null && !waitingForOpponent;
  const turnBaseY = BASE_Y[state.turn] ?? BASE_Y[0] ?? SIZE - 118;

  // reset striker when the turn comes to me
  useEffect(() => {
    if (myTurn) {
      setStrikerX(SIZE / 2);
      setAim(null);
      setAimAngle(myIndex === 0 ? -Math.PI / 2 : Math.PI / 2);
      dragRef.current = null;
    }
  }, [myIndex, myTurn, state.turn]);

  // render loop (static redraw on state/aim change; animation handled in shoot)
  useEffect(() => {
    if (shooting) return;
    const ctx = boardContext(canvasRef.current);
    if (!ctx) return;
    const showStriker = state.winner === null && !waitingForOpponent;
    // The striker's position stays fixed on the baseline while aiming —
    // only the aim arrow rotates around it, a full 360°, the way the
    // opponent's aim is seen to turn. Before any drag, the resting
    // arrow (with its 360° ring) is shown so the rotation is visible.
    const strikerPos = { x: myTurn ? strikerX : SIZE / 2, y: turnBaseY };
    drawBoard(
      ctx,
      state.coins,
      showStriker ? strikerPos : null,
      myTurn ? (aim ?? { angle: aimAngle, power: 30 }) : null,
      null,
    );
  }, [
    aim,
    aimAngle,
    myTurn,
    shooting,
    state,
    strikerX,
    turnBaseY,
    waitingForOpponent,
  ]);

  const shoot = useCallback(
    (sx: number, angleRad: number, powerVal: number) => {
      const current = stateRef.current;
      if (current.winner !== null || shooting) return;
      const shooter = current.turn;
      const speed = 6 + (powerVal / 100) * 20;
      const bodies: Body[] = [
        {
          x: sx,
          y: BASE_Y[shooter] ?? SIZE - 118,
          vx: Math.cos(angleRad) * speed,
          vy: Math.sin(angleRad) * speed,
          r: STRIKER_R,
          mass: 1.7,
          coinId: -1,
          pocketed: false,
        },
        ...current.coins
          .filter((c) => !c.pocketed)
          .map((c) => ({
            x: c.x,
            y: c.y,
            vx: 0,
            vy: 0,
            r: COIN_R,
            mass: 1,
            coinId: c.id,
            pocketed: false,
          })),
      ];
      bodiesRef.current = bodies;
      setAim(null);
      dragRef.current = null;
      playShoot();
      setShooting(true);

      const step = () => {
        const bs = bodiesRef.current;
        if (!bs) return;
        // substeps
        for (let s = 0; s < 3; s++) {
          for (const b of bs) {
            if (b.pocketed) continue;
            b.x += b.vx / 3;
            b.y += b.vy / 3;
            // pockets
            for (const [px, py] of POCKETS) {
              if (!b.pocketed && Math.hypot(b.x - px, b.y - py) < POCKET_R - 2) {
                b.pocketed = true;
                if (b.coinId >= 0) {
                  const coin = current.coins.find((c) => c.id === b.coinId);
                  playPocket(coin?.type === "queen");
                }
              }
            }
            if (b.pocketed) continue;
            const min = FRAME - 14 + b.r;
            const max = SIZE - FRAME + 14 - b.r;
            if (b.x < min) { b.x = min; b.vx = Math.abs(b.vx) * 0.72; }
            if (b.x > max) { b.x = max; b.vx = -Math.abs(b.vx) * 0.72; }
            if (b.y < min) { b.y = min; b.vy = Math.abs(b.vy) * 0.72; }
            if (b.y > max) { b.y = max; b.vy = -Math.abs(b.vy) * 0.72; }
          }
          // collisions
          for (let i = 0; i < bs.length; i++) {
            for (let j = i + 1; j < bs.length; j++) {
              const a = bs[i];
              const b = bs[j];
              if (!a || !b || a.pocketed || b.pocketed) continue;
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const dist = Math.hypot(dx, dy);
              const minDist = a.r + b.r;
              if (dist > 0 && dist < minDist) {
                const nx = dx / dist;
                const ny = dy / dist;
                const overlap = (minDist - dist) / 2;
                a.x -= nx * overlap;
                a.y -= ny * overlap;
                b.x += nx * overlap;
                b.y += ny * overlap;
                const dvx = b.vx - a.vx;
                const dvy = b.vy - a.vy;
                const dot = dvx * nx + dvy * ny;
                if (dot < 0) {
                  if (dot < -1.2 && Date.now() - lastHitAt.current > 80) {
                    lastHitAt.current = Date.now();
                    playCoinHit(Math.min(1, -dot / 14));
                  }
                  const impulse = (-(1 + 0.92) * dot) / (1 / a.mass + 1 / b.mass);
                  a.vx -= (impulse / a.mass) * nx;
                  a.vy -= (impulse / a.mass) * ny;
                  b.vx += (impulse / b.mass) * nx;
                  b.vy += (impulse / b.mass) * ny;
                }
              }
            }
          }
        }
        let moving = false;
        for (const b of bs) {
          if (b.pocketed) continue;
          b.vx *= 0.988;
          b.vy *= 0.988;
          if (Math.hypot(b.vx, b.vy) < 0.09) {
            b.vx = 0;
            b.vy = 0;
          } else {
            moving = true;
          }
        }
        const ctx = boardContext(canvasRef.current);
        if (ctx) drawBoard(ctx, current.coins, null, null, bs);
        if (moving) {
          requestAnimationFrame(step);
          return;
        }
        // settle: compute result
        bodiesRef.current = null;
        setShooting(false);
        const strikerBody = bs.find((b) => b.coinId === -1);
        const foul = strikerBody?.pocketed ?? false;
        const coins = current.coins.map((c) => {
          const body = bs.find((b) => b.coinId === c.id);
          if (!body) return c;
          return { ...c, x: body.x, y: body.y, pocketed: body.pocketed };
        });
        // Scoring: own coin +10, opponent's coin −10, red must be
        // covered by an own coin for +30, most points at the end wins
        // (see carromRules.ts).
        commit(resolveCarromShot(current, coins, foul));
      };
      requestAnimationFrame(step);
    },
    [commit, shooting],
  );

  // Latest shoot() without making the bot timer depend on it: the
  // useMutation objects behind commit/shoot get a new identity on every
  // render, and the turn-timer clock re-renders every 200ms — depending
  // on shoot here reset the bot's timer forever, so it never shot.
  const shootRef = useRef(shoot);
  shootRef.current = shoot;
  const commitRef = useRef(commit);
  commitRef.current = commit;

  // Bot shots — fair physics for everyone; level only changes how well
  // the bot aims (ghost-ball line to a pocket vs rough direction) and how
  // much human-like error it makes. Sometimes the player wins, sometimes
  // the bot.
  //
  // The shot is played out live on the board, exactly as the opponent
  // would see a person play: the striker slides along the baseline,
  // pauses, lines up an aim (guide + pull showing the speed building),
  // sometimes repositions and re-aims, eases off, pulls again — and only
  // then releases. Never a sudden teleport-and-shoot. Timing varies like
  // a person: sometimes ~4-6s, often 6-10s, sometimes 10s up to almost
  // the 15-second shot limit, never a fixed 5/7/10 pattern.
  //
  // The animation draws straight to the canvas each frame; it must not
  // depend on anything that changes identity per render (the turn-timer
  // clock re-renders every 200ms), or the shot would restart forever and
  // never fire — that was the old "bot never shoots" bug.
  useEffect(() => {
    if (!game.vsBot || state.winner !== null || state.turn !== 1 || shooting) return;
    const current = stateRef.current;
    const baseY = BASE_Y[1] ?? 118;
    // Pick the best coin/pocket and line up the shot (see carromBot.ts):
    // hard aims well and pockets most shots, medium sometimes, easy
    // often misses — always through the same fair physics. The red is
    // only targeted while a black coin remains to cover it with.
    const plan = planBotShot(current.coins, botLevel, baseY);
    if (!plan) {
      // No black coin left to pocket (or to cover the red with):
      // shooting could only pocket a white coin for −10, so the turn
      // passes back after a short human-like pause instead of stalling.
      const timer = window.setTimeout(() => {
        const latest = stateRef.current;
        if (latest.winner !== null || latest.turn !== 1) return;
        commitRef.current(
          passCarromTurn(
            latest,
            latest.queenPending === 1
              ? "Black could not cover the red — it returns to the center. White to play."
              : "Black has no black coin left to pocket — turn passes to White.",
          ),
        );
      }, randBetween(2600, 4600));
      return () => window.clearTimeout(timer);
    }
    const { sx, angle, power: powerVal } = plan;

    // Human timing: quick, normal, or slow-and-thinking — always
    // releasing before the 15-second shot deadline runs out.
    const roll = Math.random();
    const style = roll < 0.25 ? 0 : roll < 0.7 ? 1 : 2;
    let durationMs =
      style === 0
        ? randBetween(3800, 5800)
        : style === 1
          ? randBetween(6000, 10200)
          : randBetween(10400, 14400);
    if (state.turnDeadline) {
      const remainingMs = state.turnDeadline - Date.now();
      durationMs =
        remainingMs > 0
          ? Math.max(1500, Math.min(durationMs, remainingMs - 450))
          : Math.min(durationMs, randBetween(1800, 3200));
    }
    const frames = botShotTimeline(sx, style);
    let raf = 0;
    let cancelled = false;
    let phase: "" | "moving" | "aiming" = "";
    const start = performance.now();
    const tick = (nowMs: number) => {
      if (cancelled) return;
      const elapsed = nowMs - start;
      const t = Math.min(1, elapsed / durationMs);
      if (t >= 1) {
        setOpponentPhase("");
        const latest = stateRef.current;
        if (latest.winner === null && latest.turn === 1) {
          shootRef.current(sx, angle, powerVal);
        }
        return;
      }
      let i = 0;
      while (i < frames.length - 2 && (frames[i + 1]?.t ?? 1) < t) i++;
      const a = frames[i];
      const b = frames[i + 1];
      if (!a || !b) return;
      const span = Math.max(0.0001, b.t - a.t);
      const rawU = Math.min(1, Math.max(0, (t - a.t) / span));
      const u = rawU * rawU * (3 - 2 * rawU); // smoothstep: ease in/out
      const x = a.x + (b.x - a.x) * u;
      const aimFactor = a.aim + (b.aim - a.aim) * u;
      const angleOff = a.angleOff + (b.angleOff - a.angleOff) * u;
      const nextPhase = aimFactor > 0.04 ? "aiming" : "moving";
      if (nextPhase !== phase) {
        phase = nextPhase;
        setOpponentPhase(nextPhase);
      }
      const ctx = boardContext(canvasRef.current);
      if (ctx) {
        let aimDraw: {
          angle: number;
          power: number;
          pullX: number;
          pullY: number;
        } | null = null;
        if (aimFactor > 0.04) {
          // Slight hand tremor while lining up; the pull length and the
          // aim guide grow with the speed being built, like a real drag.
          const angleNow =
            angle + angleOff + Math.sin(elapsed / 85) * 0.0035 * aimFactor;
          const powerNow = Math.max(8, powerVal * aimFactor);
          const pullLen = 26 + (powerNow / 100) * 95;
          aimDraw = {
            angle: angleNow,
            power: powerNow,
            pullX: Math.min(
              SIZE - 14,
              Math.max(14, x - Math.cos(angleNow) * pullLen),
            ),
            pullY: Math.min(
              SIZE - 14,
              Math.max(14, baseY - Math.sin(angleNow) * pullLen),
            ),
          };
        }
        const xDraw = x + (aimFactor > 0.04 ? Math.sin(elapsed / 160) * 0.8 : 0);
        drawBoard(ctx, stateRef.current.coins, { x: xDraw, y: baseY }, aimDraw, null);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      setOpponentPhase("");
    };
  }, [botLevel, game.vsBot, shooting, state]);


  // Rotate the aim a full 360° around the fixed striker, like the
  // opponent is seen doing: press on the striker and drag around it —
  // the striker never moves from its spot, only the aim arrow turns.
  // It is a slingshot: pull opposite the way you want to shoot (pull
  // down to shoot up, pull up to shoot back down, pull left to shoot
  // right…), the longer the pull the faster the shot, and release to
  // shoot. The pull keeps tracking even past the board's edge, so a
  // long downward pull still builds full speed.
  const boardPosFromClient = (
    clientX: number,
    clientY: number,
    rect: DOMRect,
  ) => ({
    x: ((clientX - rect.left) / rect.width) * SIZE,
    y: ((clientY - rect.top) / rect.height) * SIZE,
  });
  const computeAim = (pos: { x: number; y: number }) => {
    const dx = pos.x - strikerX;
    const dy = pos.y - turnBaseY;
    const pullLen = Math.hypot(dx, dy);
    if (pullLen < 10) return null;
    // Slingshot with no angle limit: the shot goes exactly opposite the
    // pull, so dragging the finger all the way around the fixed
    // striker rotates the aim through the full 360° — forward, sideways
    // or even back toward your own pockets.
    return {
      angle: Math.atan2(-dy, -dx),
      power: Math.min(100, Math.max(14, 12 + (pullLen / 220) * 88)),
      pullX: pos.x,
      pullY: pos.y,
      pullLen,
    };
  };
  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanupRef.current?.(), []);
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!myTurn || shooting || dragRef.current !== null) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = boardPosFromClient(e.clientX, e.clientY, rect);
    // The gesture must start on (or right next to) the striker itself.
    if (Math.hypot(pos.x - strikerX, pos.y - turnBaseY) > 84) return;
    const pointerId = e.pointerId;
    dragRef.current = pointerId;
    try {
      e.currentTarget.setPointerCapture(pointerId);
    } catch {
      /* window listeners below still track the pull */
    }
    setAim(computeAim(pos));
    // Track on the window, not just the canvas: pulling the striker
    // downward takes the finger past the board's bottom edge, and the
    // pull (and its growing speed) must survive that until release.
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      setAim(computeAim(boardPosFromClient(ev.clientX, ev.clientY, rect)));
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      dragCleanupRef.current = null;
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      dragRef.current = null;
      const finalAim = computeAim(
        boardPosFromClient(ev.clientX, ev.clientY, rect),
      );
      setAim(null);
      const current = stateRef.current;
      if (current.turn !== myIndex || current.winner !== null) return;
      if (!finalAim || finalAim.pullLen < 24) {
        // A short drag only turns the aim arrow — it stays pointing
        // that way (any of the 360°) until the next pull.
        if (finalAim) setAimAngle(finalAim.angle);
        return;
      }
      shoot(strikerX, finalAim.angle, finalAim.power);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      dragRef.current = null;
      setAim(null);
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  // 15-second shot timer. The deadline travels with the board state so
  // both phones count down together; the first turn starts locally.
  const now = useNow(200);
  const offlineSince = useOfflineSince();
  const [fallbackDeadline, setFallbackDeadline] = useState(0);
  useEffect(() => {
    if (!state.turnDeadline && state.winner === null && !waitingForOpponent) {
      const fallback = Math.max(Date.now() + 15000, lastDeadlineRef.current + 1);
      lastDeadlineRef.current = fallback;
      setFallbackDeadline(fallback);
    }
  }, [state.turn, state.turnDeadline, state.winner, waitingForOpponent]);
  const deadline =
    state.turnDeadline && state.turnDeadline > 0
      ? state.turnDeadline
      : fallbackDeadline;
  const secondsLeft = useCountdownSeconds(deadline, 15);
  const timeoutHandledFor = useRef(0);
  useEffect(() => {
    if (state.winner !== null || waitingForOpponent || shooting) return;
    if (deadline <= 0 || now < deadline) return;
    if (timeoutHandledFor.current === deadline) return;
    const mine = state.turn === myIndex;
    // A human opponent's own phone skips their turn at 15s; from here
    // wait a little longer so a shot already flying is never
    // overwritten. Against the computer opponent this phone is the one
    // that must skip, so it does so right at the deadline.
    if (!mine && !game.vsBot && now < deadline + 8000) return;
    timeoutHandledFor.current = deadline;
    dragRef.current = null;
    setAim(null);
    const names = ["White", "Black"];
    // Running out of time on the cover shot loses the red: it returns
    // to the center (passCarromTurn handles that).
    commit(
      passCarromTurn(
        state,
        state.queenPending === state.turn
          ? `${names[state.turn]} could not cover the red in time — it returns to the center. ${names[1 - state.turn]} to play.`
          : `${names[state.turn]} took too long — turn skipped. ${names[1 - state.turn]} to play.`,
      ),
    );
  }, [commit, deadline, game.vsBot, myIndex, now, shooting, state, waitingForOpponent]);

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

  const celebrated = useRef(false);
  useEffect(() => {
    if (state.winner === null || celebrated.current) return;
    celebrated.current = true;
    if (state.winner === myIndex) playWin();
    else playLose();
  }, [myIndex, state.winner]);

  const whiteLeft = state.coins.filter((c) => c.type === "white" && !c.pocketed).length;
  const blackLeft = state.coins.filter((c) => c.type === "black" && !c.pocketed).length;

  return (
    <div className="mx-auto w-full max-w-xl px-3 pb-28 pt-3">
      <div className="mb-3 flex items-center gap-3">
        <button
          type="button"
          onClick={requestExit}
          aria-label="Back"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface2)]"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-bold leading-tight">Carrom Match</h2>
          <p className="text-xs text-[var(--dim)]">
            Prize {taka(game.prize)} · Entry {taka(game.entryFee)} · 2 Players Live
          </p>
        </div>
        {state.winner === null && (
          <button
            type="button"
            onClick={requestExit}
            aria-label="Exit match"
            className="flex items-center gap-1 rounded-full bg-red-900/60 px-3 py-2 text-xs font-semibold text-red-200"
          >
            <LogOut size={14} /> Exit
          </button>
        )}
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2">
        {[
          {
            name: myName,
            idx: myIndex,
            label: myIndex === 0 ? "You · White" : "You · Black",
            seed: [...myName].reduce((sum, ch) => sum + ch.charCodeAt(0), 0),
            photoUrl: myIndex === 0 ? game.player1PhotoUrl : game.player2PhotoUrl,
          },
          {
            name: opponentName,
            idx: 1 - myIndex,
            label: `Opponent · ${myIndex === 0 ? "Black" : "White"}`,
            seed: game.vsBot
              ? game.botAvatarSeed
              : [...opponentName].reduce((sum, ch) => sum + ch.charCodeAt(0), 0),
            photoUrl: myIndex === 0 ? game.player2PhotoUrl : game.player1PhotoUrl,
          },
        ].map((p) => (
          <div
            key={p.label}
            className={`rounded-2xl px-3 py-2 ${state.turn === p.idx && state.winner === null ? "bg-[var(--surface2)] ring-2 ring-[var(--accent)]" : "bg-[var(--surface)]"}`}
          >
            <div className="flex items-center gap-2">
              <Avatar name={p.name} seed={p.seed} size={34} photoUrl={p.photoUrl} />
              <p className="truncate font-display font-bold">{p.name}</p>
            </div>
            <p className="text-xs text-[var(--dim)]">
              {p.label} · Score {state.scores[p.idx] ?? 0} · Coins left{" "}
              {p.idx === 0 ? whiteLeft : blackLeft}
              {state.queenPending === p.idx && (
                <span className="font-semibold text-red-300"> · লাল কভার বাকি</span>
              )}
            </p>
          </div>
        ))}
      </div>

      {waitingForOpponent && (
        <div className="mb-3 rounded-2xl bg-[var(--surface2)] p-4 text-center">
          <p className="font-display text-lg font-bold">Searching for opponent…</p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            When another player taps this same amount, the match starts for both
            of you together. This screen updates live.
          </p>
        </div>
      )}

      {state.winner === null && showOffline && offlineSince !== null && (
        <DisconnectBanner who="you" secondsLeft={60 - (now - offlineSince) / 1000} />
      )}
      {state.winner === null &&
        !showOffline &&
        !waitingForOpponent &&
        opponentGoneFor > 6 && (
          <DisconnectBanner who="opponent" secondsLeft={60 - opponentGoneFor} />
        )}
      {state.winner === null && !waitingForOpponent && (
        <TurnTimerBar
          secondsLeft={secondsLeft}
          totalSeconds={15}
          label={
            shooting
              ? "Striker moving…"
              : myTurn
                ? "Your shot — 15 seconds"
                : `${opponentName}'s shot (15 seconds)`
          }
        />
      )}

      <canvas
        ref={canvasRef}
        width={SIZE * 2}
        height={SIZE * 2}
        aria-label="Carrom board. The striker stays in place: press on it and drag around it to rotate the aim a full 360 degrees, pull opposite the shot direction, and release to shoot. The longer the pull, the faster the shot."
        className="mx-auto aspect-square w-full max-w-[520px] cursor-grab touch-none rounded-[28px] shadow-2xl active:cursor-grabbing"
        onPointerDown={onPointerDown}
      />

      <p className="mt-3 min-h-6 text-center text-sm font-medium" role="status">
        {state.message}
      </p>

      {state.winner !== null && state.winner === myIndex && (
        <WinCelebration prize={game.prize} />
      )}
      {state.winner !== null ? (
        <div className="mt-2 rounded-3xl bg-[var(--surface2)] p-5 text-center">
          <Trophy className="mx-auto text-[var(--accent)]" size={40} />
          <p className="font-display mt-2 text-2xl font-extrabold">
            {state.winner === myIndex ? `You won ${taka(game.prize)}!` : "You lost this match"}
          </p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Final score {state.scores[0] ?? 0}–{state.scores[1] ?? 0}.{" "}
            {state.winner === myIndex
              ? "Prize money has been added to your wallet instantly."
              : "Better luck next match."}
          </p>
          <button
            type="button"
            onClick={onExit}
            className="font-display mt-4 w-full rounded-2xl bg-[var(--accent)] py-3 text-lg font-bold text-[var(--on-accent)]"
          >
            Back to Home
          </button>
        </div>
      ) : (
        <div className="mt-1 rounded-3xl bg-[var(--surface)] p-4">
          <label className="block text-sm font-bold">
            <span className="flex items-center gap-1.5">
              <MoveHorizontal size={17} className="text-[var(--accent)]" />
              Striker সরান (move striker)
            </span>
            <input
              aria-label="Move striker left or right"
              type="range"
              min={170}
              max={SIZE - 170}
              value={strikerX}
              disabled={!myTurn || shooting || aim !== null}
              onChange={(e) => setStrikerX(Number(e.target.value))}
              className="mt-2 w-full accent-[#ffb800]"
            />
          </label>
          <p className="mt-2 text-center text-sm font-medium" role="status">
            {shooting
              ? "Striker moving…"
              : myTurn && aim
                ? `নিশানা ${Math.round(((aim.angle * 180) / Math.PI + 360) % 360)}° · স্পিড ${Math.round(aim.power)}% — ছেড়ে দিলে শট হবে।`
                : myTurn
                  ? "গুটি জায়গাতেই থাকবে — গুটির চারদিকে আঙুল ঘুরিয়ে নিশানা ৩৬০° ঘোরান। যেদিকে মারতে চান তার উল্টো দিকে টেনে ছেড়ে দিন; যত বেশি টানবেন, স্পিড তত বাড়বে।"
                  : opponentPhase === "aiming"
                  ? `${opponentName} নিশানা ঠিক করছে…`
                  : opponentPhase === "moving"
                    ? `${opponentName} গুটি সরাচ্ছে…`
                    : `${opponentName}'s turn — অপেক্ষা করুন।`}
          </p>
          <p className="mt-1 text-center text-xs leading-relaxed text-[var(--dim)]">
            নিজের গুটি ফেললে +১০ পয়েন্ট · অপরের গুটি ফেললে −১০ পয়েন্ট ·
            লাল গুটি ফেলার পর পরের শটে নিজের গুটি ফেলে কভার করলে লালের
            জন্য +৩০ পয়েন্ট (কভারের গুটির +১০ আলাদা); কভার না হলে লাল
            মাঝখানে ফিরে যাবে · সব সাদা-কালো গুটি শেষ হলে যার পয়েন্ট
            বেশি, সে-ই জিতবে।
            <br />
            Own coin +10 · Opponent&apos;s coin −10 · Cover the red with
            your own coin on the next shot for +30 (cover coin +10
            separately); no cover, the red returns · Most points when all
            white/black coins are gone wins.
          </p>
        </div>
      )}
      {exitSheet}
    </div>
  );
}
