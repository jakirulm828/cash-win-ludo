import { defineAction, z, type ActionsModule, type Ctx, type SpaceDb } from "@hatch/space-sdk";
import { and, asc, desc, eq, or } from "drizzle-orm";
import * as schema from "./schema";

type Db = SpaceDb<typeof schema>;

const TIERS = [
  { name: "Practice Room", prize: 2000, entryFee: 1200, tagline: "Learn & Earn" },
  { name: "Bronze Arena", prize: 5000, entryFee: 2800, tagline: "Almost Double" },
  { name: "Silver Table", prize: 10000, entryFee: 5500, tagline: "Double Shot" },
  { name: "Gold Zone", prize: 22500, entryFee: 12500, tagline: "Big Win" },
  { name: "Platinum Table", prize: 41500, entryFee: 22500, tagline: "High Stakes" },
];

const DEFAULT_SETTINGS: Record<string, string> = {
  bkash_number: "",
  rocket_number: "",
  nagad_number: "",
  telegram_link: "",
  notice: "Welcome to Cash Win Ludo! Deposit via bKash / Nagad / Rocket and play live.",
  min_deposit: "50",
  min_withdraw: "100",
  referral_bonus: "10",
};


// 25 fair bots with human-like Bangladeshi names and mixed skill levels.
// The separate admin system can rename / enable / disable / re-level / add more.
// Dice and physics stay fair for everyone: skill only changes how well a
// bot chooses its moves, so sometimes the player wins, sometimes the bot.
const BOT_SEED: { name: string; level: number }[] = [
  { name: "Ariful Islam", level: 2 },
  { name: "Tanvir Hasan", level: 3 },
  { name: "Rakibul Islam", level: 1 },
  { name: "Mehedi Hasan", level: 2 },
  { name: "Shakil Khan", level: 3 },
  { name: "Nayeem Rahman", level: 1 },
  { name: "Fardin Ahmed", level: 2 },
  { name: "Imran Hossain", level: 2 },
  { name: "Sabbir Rahman", level: 3 },
  { name: "Rifat Chowdhury", level: 1 },
  { name: "Sumon Ali", level: 2 },
  { name: "Jewel Rana", level: 1 },
  { name: "Parvez Mia", level: 3 },
  { name: "Ashikur Rahman", level: 2 },
  { name: "Fahim Shahriar", level: 3 },
  { name: "Rubel Hossain", level: 1 },
  { name: "Mamun Khan", level: 2 },
  { name: "Sohel Rana", level: 2 },
  { name: "Kamrul Hasan", level: 1 },
  { name: "Nazmul Islam", level: 3 },
  { name: "Arman Sheikh", level: 2 },
  { name: "Touhidul Islam", level: 1 },
  { name: "Mahmudul Hasan", level: 3 },
  { name: "Shanto Das", level: 2 },
  { name: "Bayezid Khan", level: 1 },
];

async function hashPassword(password: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = [...saltBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}:${password}`),
  );
  const hash = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${salt}:${hash}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}:${password}`),
  );
  const hash = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hash === expected;
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizePhone(phone: string): string {
  const compact = phone.trim().replace(/[\s()-]/g, "");
  if (compact.startsWith("+880") && compact.length === 14) {
    return `0${compact.slice(4)}`;
  }
  if (compact.startsWith("880") && compact.length === 13) {
    return `0${compact.slice(3)}`;
  }
  if (/^1\d{9}$/.test(compact)) return `0${compact}`;
  return compact;
}

async function findPlayerBy(
  db: Db,
  column: "username" | "phone" | "email",
  value: string,
) {
  if (!value) return null;
  const field =
    column === "username"
      ? schema.players.username
      : column === "phone"
        ? schema.players.phone
        : schema.players.email;
  const rows = await db.select().from(schema.players).where(eq(field, value)).limit(1);
  if (rows[0]) return rows[0];
  if (column === "phone") {
    // Older accounts may have saved +880… or spaced numbers before phone
    // normalization existed; match those to the same registered number.
    const all = await db
      .select({ id: schema.players.id, phone: schema.players.phone })
      .from(schema.players);
    const match = all.find((p) => normalizePhone(p.phone) === value);
    if (match) return getPlayer(db, match.id);
  }
  return null;
}

async function assertIdentityAvailable(
  db: Db,
  identity: { username: string; phone: string; email: string },
  exceptPlayerId = 0,
) {
  const checks = [
    {
      column: "username" as const,
      value: identity.username,
      message: "This username is already taken. Please choose another username.",
    },
    {
      column: "phone" as const,
      value: identity.phone,
      message: "This phone number is already registered. Please log in.",
    },
    {
      column: "email" as const,
      value: identity.email,
      message: "This email is already registered. Please log in or reset your password.",
    },
  ];
  for (const check of checks) {
    const existing = await findPlayerBy(db, check.column, check.value);
    if (existing && existing.id !== exceptPlayerId) throw new Error(check.message);
  }
}

async function ensureSeed(db: Db) {
  const tables = await db.select().from(schema.matchTables).limit(1);
  if (tables.length === 0) {
    for (const game of ["ludo", "carrom"] as const) {
      for (let i = 0; i < TIERS.length; i++) {
        const t = TIERS[i];
        if (!t) continue;
        await db.insert(schema.matchTables).values({
          game,
          name: t.name,
          prize: t.prize,
          entryFee: t.entryFee,
          tagline: t.tagline,
          active: 1,
          sortOrder: i,
        });
      }
    }
  }
  const players = await db.select().from(schema.players).limit(1);
  if (players.length === 0) {
    await db.insert(schema.players).values({
      name: "jakirul Islam",
      phone: "",
      balance: 996,
      referralCode: "JAKIRUL",
    });
  }
  const botRows = await db.select().from(schema.bots).limit(1);
  if (botRows.length === 0) {
    for (let i = 0; i < BOT_SEED.length; i++) {
      const b = BOT_SEED[i];
      if (!b) continue;
      await db.insert(schema.bots).values({
        name: b.name,
        level: b.level,
        avatarSeed: i * 37 + 11,
        enabled: 1,
      });
    }
  }
  const rows = await db.select().from(schema.settings);
  const have = new Set(rows.map((r) => r.key));
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!have.has(key)) await db.insert(schema.settings).values({ key, value });
  }
}

async function settingsMap(db: Db): Promise<Record<string, string>> {
  const rows = await db.select().from(schema.settings);
  const map: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const r of rows) map[r.key] = r.value;
  return map;
}


async function getPlayer(db: Db, id: number) {
  const rows = await db
    .select()
    .from(schema.players)
    .where(eq(schema.players.id, id))
    .limit(1);
  return rows[0] ?? null;
}

function assertNotBanned(p: { banned: number } | null) {
  if (!p) throw new Error("Player not found");
  if (p.banned) throw new Error("Your account is banned. Contact admin.");
}

const playerView = z.object({
  id: z.number(),
  name: z.string(),
  username: z.string(),
  phone: z.string(),
  email: z.string(),
  balance: z.number(),
  banned: z.boolean(),
  referralCode: z.string(),
  photoUrl: z.string(),
  wins: z.number(),
  losses: z.number(),
  createdAt: z.string(),
});
type PlayerRow = typeof schema.players.$inferSelect;
async function photoUrlFor(ctx: Ctx, p: PlayerRow | null): Promise<string> {
  if (!p?.photoBlobKey) return "";
  return ctx.blobs.getUrl(p.photoBlobKey);
}
async function toPlayer(ctx: Ctx, p: PlayerRow): Promise<z.infer<typeof playerView>> {
  return {
    id: p.id,
    name: p.name,
    username: p.username,
    phone: p.phone,
    email: p.email,
    balance: p.balance,
    banned: p.banned === 1,
    referralCode: p.referralCode,
    photoUrl: await photoUrlFor(ctx, p),
    wins: p.wins,
    losses: p.losses,
    createdAt: p.createdAt.toISOString(),
  };
}

const tableView = z.object({
  id: z.number(),
  game: z.string(),
  name: z.string(),
  prize: z.number(),
  entryFee: z.number(),
  tagline: z.string(),
  active: z.boolean(),
  sortOrder: z.number(),
  // Real human players currently searching or playing at this table
  // (live counts shown above every table card; 0 outside getState).
  activePlayers: z.number(),
  searchingPlayers: z.number(),
  playingPlayers: z.number(),
});
type TableRow = typeof schema.matchTables.$inferSelect;
function toTable(
  t: TableRow,
  counts: { searching: number; playing: number; active: number } = {
    searching: 0,
    playing: 0,
    active: 0,
  },
): z.infer<typeof tableView> {
  return {
    id: t.id,
    game: t.game,
    name: t.name,
    prize: t.prize,
    entryFee: t.entryFee,
    tagline: t.tagline,
    active: t.active === 1,
    sortOrder: t.sortOrder,
    activePlayers: counts.active,
    searchingPlayers: counts.searching,
    playingPlayers: counts.playing,
  };
}

const txView = z.object({
  id: z.number(),
  playerId: z.number(),
  playerName: z.string(),
  type: z.string(),
  amount: z.number(),
  method: z.string(),
  accountNumber: z.string(),
  trxId: z.string(),
  status: z.string(),
  note: z.string(),
  createdAt: z.string(),
});
type TxRow = typeof schema.transactions.$inferSelect;
function toTx(t: TxRow, playerName: string): z.infer<typeof txView> {
  return {
    id: t.id,
    playerId: t.playerId,
    playerName,
    type: t.type,
    amount: t.amount,
    method: t.method,
    accountNumber: t.accountNumber,
    trxId: t.trxId,
    status: t.status,
    note: t.note,
    createdAt: t.createdAt.toISOString(),
  };
}


type BotRow = typeof schema.bots.$inferSelect;

// Bot level follows the table's entry fee (paisa): at the ৳10/৳12 tables
// the level rotates Easy → Medium → Hard → Easy… per player, and at every
// table above ৳12 the bot is always Hard. Only an enabled bot of exactly
// that level is picked — if the separate admin system has turned them all off, no bot
// joins and the human search simply continues.
const LOW_TABLE_MAX_ENTRY = 1200; // ৳12 in paisa

function botLevelForMatch(player: PlayerRow, entryFee: number): number {
  if (entryFee > LOW_TABLE_MAX_ENTRY) return 3;
  return (player.lowTableBotMatches % 3) + 1;
}

async function pickBotForMatch(
  db: Db,
  player: PlayerRow,
  entryFee: number,
): Promise<BotRow | null> {
  const level = botLevelForMatch(player, entryFee);
  const rows = await db
    .select()
    .from(schema.bots)
    .where(eq(schema.bots.enabled, 1));
  const ofLevel = rows.filter((b) => b.level === level);
  if (ofLevel.length === 0) return null;
  // Rotate opponents: never give this player the same bot twice in a row,
  // and avoid their last few bots too when other bots of this level are
  // available, so every match feels like a different opponent.
  const recent = await db
    .select({ botId: schema.games.botId })
    .from(schema.games)
    .where(
      and(eq(schema.games.player1Id, player.id), eq(schema.games.vsBot, 1)),
    )
    .orderBy(desc(schema.games.id))
    .limit(3);
  const recentBotIds = recent
    .map((r) => r.botId)
    .filter((id): id is number => id !== null);
  let pool = ofLevel.filter((b) => !recentBotIds.includes(b.id));
  if (pool.length === 0 && recentBotIds.length > 0) {
    // Only recent bots are enabled at this level: at least avoid the
    // very last one so it is never the same bot back-to-back.
    pool = ofLevel.filter((b) => b.id !== recentBotIds[0]);
  }
  if (pool.length === 0) pool = ofLevel;
  return pool[Math.floor(Math.random() * pool.length)] ?? null;
}

// Advance the Easy → Medium → Hard rotation after a bot actually joins a
// ৳10/৳12 match, so the player's next low-table bot is the next level.
async function recordLowTableBotMatch(
  db: Db,
  player: PlayerRow,
  entryFee: number,
): Promise<void> {
  if (entryFee > LOW_TABLE_MAX_ENTRY) return;
  await db
    .update(schema.players)
    .set({ lowTableBotMatches: player.lowTableBotMatches + 1 })
    .where(eq(schema.players.id, player.id));
}

async function getBot(db: Db, id: number | null): Promise<BotRow | null> {
  if (!id) return null;
  const rows = await db
    .select()
    .from(schema.bots)
    .where(eq(schema.bots.id, id))
    .limit(1);
  return rows[0] ?? null;
}

const gameView = z.object({
  id: z.number(),
  tableId: z.number(),
  game: z.string(),
  player1Id: z.number(),
  player1Name: z.string(),
  player1PhotoUrl: z.string(),
  player2Id: z.number(),
  player2Name: z.string(),
  player2PhotoUrl: z.string(),
  vsBot: z.boolean(),
  botId: z.number(),
  botName: z.string(),
  botLevel: z.number(),
  botAvatarSeed: z.number(),
  status: z.string(),
  state: z.string(),
  winnerId: z.number(),
  prize: z.number(),
  entryFee: z.number(),
  code: z.string(),
  createdAt: z.string(),
  updatedAt: z.number(),
  player1LastSeenAt: z.number(),
  player2LastSeenAt: z.number(),
});
type GameRow = typeof schema.games.$inferSelect;
async function toGame(ctx: Ctx, db: Db, g: GameRow): Promise<z.infer<typeof gameView>> {
  const p1 = await getPlayer(db, g.player1Id);
  const p2 = g.player2Id ? await getPlayer(db, g.player2Id) : null;
  const bot = g.vsBot ? await getBot(db, g.botId) : null;
  return {
    id: g.id,
    tableId: g.tableId,
    game: g.game,
    player1Id: g.player1Id,
    player1Name: p1?.name ?? "Player",
    player1PhotoUrl: await photoUrlFor(ctx, p1),
    player2Id: g.player2Id ?? 0,
    player2Name: g.vsBot ? (bot?.name ?? "Player") : (p2?.name ?? "Waiting…"),
    player2PhotoUrl: g.vsBot ? "" : await photoUrlFor(ctx, p2),
    vsBot: g.vsBot === 1,
    botId: bot?.id ?? 0,
    botName: bot?.name ?? "",
    botLevel: bot?.level ?? 2,
    botAvatarSeed: bot?.avatarSeed ?? 0,
    status: g.status,
    state: g.state,
    winnerId: g.winnerId ?? 0,
    prize: g.prize,
    entryFee: g.entryFee,
    code: g.code,
    createdAt: g.createdAt.toISOString(),
    updatedAt: g.updatedAt.getTime(),
    player1LastSeenAt: g.player1LastSeenAt?.getTime() ?? 0,
    player2LastSeenAt: g.player2LastSeenAt?.getTime() ?? 0,
  };
}

// Settle a finished match exactly once: mark finished, credit the prize to
// the winner instantly, update win/loss records (winnerId 0 = the bot side).
async function settleGame(
  db: Db,
  game: GameRow,
  winnerId: number,
  stateRaw: string,
): Promise<void> {
  if (game.status === "finished" || game.status === "cancelled") return;
  await db
    .update(schema.games)
    .set({
      status: "finished",
      winnerId: winnerId === 0 ? null : winnerId,
      state: stateRaw || game.state,
      updatedAt: new Date(),
    })
    .where(eq(schema.games.id, game.id));
  for (const pid of [game.player1Id, game.player2Id]) {
    if (!pid) continue;
    const pl = await getPlayer(db, pid);
    if (!pl) continue;
    const won = pid === winnerId;
    await db
      .update(schema.players)
      .set({
        balance: won ? pl.balance + game.prize : pl.balance,
        wins: won ? pl.wins + 1 : pl.wins,
        losses: won ? pl.losses : pl.losses + 1,
      })
      .where(eq(schema.players.id, pid));
    if (won) {
      await db.insert(schema.transactions).values({
        playerId: pid,
        type: "win",
        amount: game.prize,
        status: "approved",
        note: `${game.game} match prize`,
      });
    }
  }
  if (game.vsBot && game.botId) {
    const bot = await getBot(db, game.botId);
    if (bot) {
      const botWon = winnerId === 0;
      await db
        .update(schema.bots)
        .set({
          wins: botWon ? bot.wins + 1 : bot.wins,
          losses: botWon ? bot.losses : bot.losses + 1,
        })
        .where(eq(schema.bots.id, bot.id));
    }
  }
}

// A player who stays disconnected for over a minute loses: the opponent is
// declared winner and the prize is credited right away. The board state is
// stamped with the winner so both phones show the result.
async function forfeitForDisconnect(
  db: Db,
  game: GameRow,
  winnerId: number,
  message?: string,
): Promise<GameRow> {
  const winnerIndex = winnerId === game.player1Id ? 0 : 1;
  const winnerPlayer = winnerId ? await getPlayer(db, winnerId) : null;
  const bot = game.vsBot ? await getBot(db, game.botId) : null;
  const winnerName = winnerPlayer?.name ?? bot?.name ?? "Opponent";
  let stateRaw = game.state;
  try {
    const parsed = JSON.parse(game.state) as Record<string, unknown>;
    parsed["winner"] = winnerIndex;
    parsed["turnDeadline"] = 0;
    parsed["message"] =
      message ??
      `${winnerName} wins — opponent disconnected for over 1 minute.`;
    stateRaw = JSON.stringify(parsed);
  } catch {
    /* keep the stored state as-is */
  }
  await settleGame(db, game, winnerId, stateRaw);
  const rows = await db
    .select()
    .from(schema.games)
    .where(eq(schema.games.id, game.id))
    .limit(1);
  return rows[0] ?? { ...game, status: "finished" as const, state: stateRaw };
}

const publicSettings = z.object({
  bkashNumber: z.string(),
  rocketNumber: z.string(),
  nagadNumber: z.string(),
  telegramLink: z.string(),
  notice: z.string(),
  minDeposit: z.number(),
  minWithdraw: z.number(),
  referralBonus: z.number(),
});
function toPublicSettings(map: Record<string, string>) {
  return {
    bkashNumber: map["bkash_number"] ?? "",
    rocketNumber: map["rocket_number"] ?? "",
    nagadNumber: map["nagad_number"] ?? "",
    telegramLink: map["telegram_link"] ?? "",
    notice: map["notice"] ?? "",
    minDeposit: Number(map["min_deposit"] ?? 50) || 0,
    minWithdraw: Number(map["min_withdraw"] ?? 100) || 0,
    referralBonus: Number(map["referral_bonus"] ?? 10) || 0,
  };
}

const okResponse = z.object({ ok: z.boolean() });

export const Actions = {
  getState: defineAction({
    description: "Loads the player, match tables (each with live counts of human players currently searching at that table and currently playing at that table), settings, notifications and open matches for the home screen.",
    request: z.object({ playerId: z.number().int().min(0).default(0) }),
    response: z.object({
      player: playerView,
      tables: z.array(tableView),
      settings: publicSettings,
      notifications: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          body: z.string(),
          createdAt: z.string(),
        }),
      ),
      transactions: z.array(txView),
      openGames: z.array(gameView),
      myGames: z.array(gameView),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(db);
      const player = args.playerId ? await getPlayer(db, args.playerId) : null;
      if (!player) throw new Error("Please log in first");
      const tables = await db
        .select()
        .from(schema.matchTables)
        .orderBy(asc(schema.matchTables.sortOrder), asc(schema.matchTables.id));
      // Live counts per table, split searching vs playing: distinct
      // human players in a waiting (searching) match and in an active
      // (playing) match at that table, seen within the last 90
      // seconds (searching and game screens heartbeat, so a
      // stale/abandoned match drops out of the counts on its own).
      // The computer opponent is never counted — only real players.
      const liveGames = await db
        .select()
        .from(schema.games)
        .where(
          or(eq(schema.games.status, "waiting"), eq(schema.games.status, "active")),
        );
      const seenSince = Date.now() - 90000;
      const searchingByTable = new Map<number, Set<number>>();
      const playingByTable = new Map<number, Set<number>>();
      const countPlayer = (
        byTable: Map<number, Set<number>>,
        tableId: number,
        playerId: number | null,
        lastSeen: Date | null,
      ) => {
        if (!playerId || !lastSeen || lastSeen.getTime() < seenSince) return;
        const set = byTable.get(tableId) ?? new Set<number>();
        set.add(playerId);
        byTable.set(tableId, set);
      };
      for (const g of liveGames) {
        const byTable = g.status === "waiting" ? searchingByTable : playingByTable;
        countPlayer(byTable, g.tableId, g.player1Id, g.player1LastSeenAt);
        if (!g.vsBot) countPlayer(byTable, g.tableId, g.player2Id, g.player2LastSeenAt);
      }
      const map = await settingsMap(db);
      const notifRows = await db
        .select()
        .from(schema.notifications)
        .orderBy(desc(schema.notifications.id))
        .limit(30);
      const notifications = notifRows
        .filter((n) => n.playerId === null || n.playerId === player.id)
        .slice(0, 20)
        .map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          createdAt: n.createdAt.toISOString(),
        }));
      const txRows = await db
        .select()
        .from(schema.transactions)
        .where(eq(schema.transactions.playerId, player.id))
        .orderBy(desc(schema.transactions.id))
        .limit(50);
      const gameRows = await db
        .select()
        .from(schema.games)
        .orderBy(desc(schema.games.id))
        .limit(60);
      const openGames: z.infer<typeof gameView>[] = [];
      const myGames: z.infer<typeof gameView>[] = [];
      for (const g of gameRows) {
        if (g.status === "waiting" && !g.vsBot && g.player1Id !== player.id) {
          openGames.push(await toGame(ctx, db, g));
        }
        if (
          (g.status === "waiting" || g.status === "active") &&
          (g.player1Id === player.id || g.player2Id === player.id)
        ) {
          myGames.push(await toGame(ctx, db, g));
        }
      }
      return {
        player: await toPlayer(ctx, player),
        tables: tables.map((t) => {
          const searching = searchingByTable.get(t.id) ?? new Set<number>();
          const playing = playingByTable.get(t.id) ?? new Set<number>();
          return toTable(t, {
            searching: searching.size,
            playing: playing.size,
            active: new Set([...searching, ...playing]).size,
          });
        }),
        settings: toPublicSettings(map),
        notifications,
        transactions: txRows.map((t) => toTx(t, player.name)),
        openGames: openGames.slice(0, 20),
        myGames: myGames.slice(0, 10),
      };
    },
  }),

  registerPlayer: defineAction({
    description: "Registers a player account with username, phone number, email, password and confirm password; the account, balance and match record stay saved for later logins.",
    request: z.object({
      username: z
        .string()
        .trim()
        .min(3)
        .max(30)
        .regex(/^[\p{L}\p{N}._-]+$/u, "Username can use letters, numbers, dots, underscores and hyphens")
        .refine((value) => /[^\d]/.test(value), "Username cannot be only numbers"),
      phone: z.string().trim().min(6).max(20),
      email: z.string().trim().email().max(120),
      password: z.string().min(4).max(60),
      confirmPassword: z.string().min(4).max(60),
      referralCode: z.string().trim().max(30).default(""),
    }),
    response: z.object({ player: playerView }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(db);
      if (args.password !== args.confirmPassword) {
        throw new Error("Password and confirm password do not match.");
      }
      const identity = {
        username: normalizeUsername(args.username),
        phone: normalizePhone(args.phone),
        email: normalizeEmail(args.email),
      };
      if (identity.phone.length < 6) throw new Error("Please enter a valid phone number.");

      const existingByPhone = await findPlayerBy(db, "phone", identity.phone);
      if (existingByPhone?.passwordHash) {
        throw new Error("This phone number is already registered. Please log in.");
      }

      // Accounts created before passwords existed can be claimed so their
      // balance and record are preserved. The original seeded account has no
      // phone yet, so the first registration claims that one.
      let claim = existingByPhone;
      if (!claim) {
        const legacy = await db
          .select()
          .from(schema.players)
          .where(eq(schema.players.phone, ""))
          .orderBy(asc(schema.players.id))
          .limit(1);
        claim = legacy[0] && !legacy[0].passwordHash ? legacy[0] : null;
      }
      await assertIdentityAvailable(db, identity, claim?.id ?? 0);
      if (claim) assertNotBanned(claim);

      const passwordHash = await hashPassword(args.password);
      const account = {
        name: args.username.trim(),
        username: identity.username,
        phone: identity.phone,
        email: identity.email,
        passwordHash,
        passwordResetCodeHash: "",
        passwordResetExpiresAt: null,
        passwordResetRequestedAt: null,
        passwordResetAttempts: 0,
      };
      let player: PlayerRow | null = null;
      if (claim) {
        await db
          .update(schema.players)
          .set(account)
          .where(eq(schema.players.id, claim.id));
        player = { ...claim, ...account };
      } else {
        const code =
          identity.username.replace(/[^a-zA-Z]/g, "").slice(0, 6).toUpperCase() +
          Math.floor(100 + Math.random() * 900).toString();
        const inserted = await db
          .insert(schema.players)
          .values({ ...account, referralCode: code || "PLAYER100" })
          .returning();
        player = inserted[0] ?? null;
      }
      if (!player) throw new Error("Could not create account");
      if (args.referralCode) {
        const map = await settingsMap(db);
        const bonus = Math.round((Number(map["referral_bonus"] ?? 10) || 0) * 100);
        const referrers = await db
          .select()
          .from(schema.players)
          .where(eq(schema.players.referralCode, args.referralCode.toUpperCase()))
          .limit(1);
        const referrer = referrers[0];
        if (referrer && referrer.id !== player.id && bonus > 0) {
          await db
            .update(schema.players)
            .set({ balance: player.balance + bonus })
            .where(eq(schema.players.id, player.id));
          await db
            .update(schema.players)
            .set({ balance: referrer.balance + bonus })
            .where(eq(schema.players.id, referrer.id));
          await db.insert(schema.transactions).values([
            {
              playerId: player.id,
              type: "admin",
              amount: bonus,
              status: "approved",
              note: "Referral bonus",
            },
            {
              playerId: referrer.id,
              type: "admin",
              amount: bonus,
              status: "approved",
              note: "Referral bonus",
            },
          ]);
          player.balance += bonus;
        }
      }
      ctx.invalidateQueries();
      return { player: await toPlayer(ctx, player) };
    },
  }),

  loginPlayer: defineAction({
    description: "Logs a player in with username, phone number or email plus password, returning their saved account with balance and record.",
    request: z.object({
      identifier: z.string().trim().min(3).max(120),
      password: z.string().min(1).max(60),
    }),
    response: z.object({ player: playerView }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(db);
      const identifier = args.identifier.trim();
      const player = identifier.includes("@")
        ? await findPlayerBy(db, "email", normalizeEmail(identifier))
        : /^\+?[\d\s()-]+$/.test(identifier)
          ? await findPlayerBy(db, "phone", normalizePhone(identifier))
          : await findPlayerBy(db, "username", normalizeUsername(identifier));
      if (!player || !player.passwordHash) {
        throw new Error("No account found with this username, phone or email. Please register first.");
      }
      const ok = await verifyPassword(args.password, player.passwordHash);
      if (!ok) throw new Error("Wrong password. Try again.");
      assertNotBanned(player);
      return { player: await toPlayer(ctx, player) };
    },
  }),

  requestPasswordReset: defineAction({
    description: "Starts forgot-password recovery using only the registered email address; admin then sends a short-lived reset code to that email.",
    request: z.object({
      email: z.string().trim().email().max(120),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(db);
      const player = await findPlayerBy(db, "email", normalizeEmail(args.email));
      const now = Date.now();
      if (player && player.passwordHash && !player.banned) {
        const lastRequest = player.passwordResetRequestedAt?.getTime() ?? 0;
        // Keep an already-created request/code valid for a short window so
        // repeated taps (or someone else entering the email) cannot cancel it.
        if (!lastRequest || now - lastRequest > 10 * 60 * 1000) {
          await db
            .update(schema.players)
            .set({
              passwordResetCodeHash: "",
              passwordResetExpiresAt: null,
              passwordResetRequestedAt: new Date(now),
              passwordResetAttempts: 0,
            })
            .where(eq(schema.players.id, player.id));
          ctx.invalidateQueries();
        }
      }
      return {
        ok: true,
        message:
          "If this email is registered, admin will send a password reset code to it. Enter the code below with your new password.",
      };
    },
  }),

  resetPassword: defineAction({
    description: "Sets a new password after the player enters their registered email, the reset code sent to that email, and the new password twice.",
    request: z.object({
      email: z.string().trim().email().max(120),
      code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit reset code"),
      password: z.string().min(4).max(60),
      confirmPassword: z.string().min(4).max(60),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(db);
      if (args.password !== args.confirmPassword) {
        throw new Error("New password and confirm password do not match.");
      }
      const player = await findPlayerBy(db, "email", normalizeEmail(args.email));
      const expiresAt = player?.passwordResetExpiresAt?.getTime() ?? 0;
      if (
        !player ||
        !player.passwordResetCodeHash ||
        !expiresAt ||
        expiresAt < Date.now() ||
        player.passwordResetAttempts >= 5
      ) {
        throw new Error("Reset code is invalid or expired. Please request a new code with your email.");
      }
      assertNotBanned(player);
      const codeOk = await verifyPassword(args.code, player.passwordResetCodeHash);
      if (!codeOk) {
        const attempts = player.passwordResetAttempts + 1;
        await db
          .update(schema.players)
          .set({
            passwordResetAttempts: attempts,
            ...(attempts >= 5
              ? { passwordResetCodeHash: "", passwordResetExpiresAt: null }
              : {}),
          })
          .where(eq(schema.players.id, player.id));
        throw new Error(
          attempts >= 5
            ? "Too many wrong codes. Please request a new reset code."
            : "Wrong reset code. Check your email and try again.",
        );
      }
      await db
        .update(schema.players)
        .set({
          passwordHash: await hashPassword(args.password),
          passwordResetCodeHash: "",
          passwordResetExpiresAt: null,
          passwordResetRequestedAt: null,
          passwordResetAttempts: 0,
        })
        .where(eq(schema.players.id, player.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Password changed. Please log in with your new password." };
    },
  }),

  updateProfile: defineAction({
    description: "Updates the player's username, phone number and email used for login and password recovery.",
    request: z.object({
      playerId: z.number().int().positive(),
      username: z
        .string()
        .trim()
        .min(3)
        .max(30)
        .regex(/^[\p{L}\p{N}._-]+$/u, "Username can use letters, numbers, dots, underscores and hyphens")
        .refine((value) => /[^\d]/.test(value), "Username cannot be only numbers"),
      phone: z.string().trim().min(6).max(20),
      email: z.string().trim().email().max(120),
    }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const player = await getPlayer(db, args.playerId);
      assertNotBanned(player);
      const identity = {
        username: normalizeUsername(args.username),
        phone: normalizePhone(args.phone),
        email: normalizeEmail(args.email),
      };
      if (identity.phone.length < 6) throw new Error("Please enter a valid phone number.");
      if (player?.phone && normalizePhone(player.phone) !== identity.phone) {
        throw new Error(
          "Registered phone number cannot be changed here because withdrawals are sent only to that number. Contact admin if you lost this number.",
        );
      }
      await assertIdentityAvailable(db, identity, args.playerId);
      await db
        .update(schema.players)
        .set({ name: args.username.trim(), ...identity })
        .where(eq(schema.players.id, args.playerId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateProfilePhoto: defineAction({
    description: "Uploads or changes the player's profile photo; it shows beside their username on the home screen, in their profile, and to their opponent in a match.",
    request: z.object({
      playerId: z.number().int().positive(),
      dataBase64: z.string().min(1).max(4_000_000),
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    }),
    response: z.object({ ok: z.boolean(), photoUrl: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const player = await getPlayer(db, args.playerId);
      assertNotBanned(player);
      if (!player) throw new Error("Player not found");
      let bytes: Uint8Array;
      try {
        const binary = atob(args.dataBase64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      } catch {
        throw new Error("That photo could not be read. Please choose another photo.");
      }
      if (bytes.length === 0 || bytes.length > 2_500_000) {
        throw new Error("That photo is too large. Please choose a smaller photo.");
      }
      const ext = args.mimeType === "image/png" ? "png" : args.mimeType === "image/webp" ? "webp" : "jpg";
      const key = `player-photo-${player.id}-${Date.now()}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const oldKey = player.photoBlobKey;
      await db
        .update(schema.players)
        .set({ photoBlobKey: key })
        .where(eq(schema.players.id, player.id));
      if (oldKey && oldKey !== key) {
        await ctx.blobs.delete(oldKey).catch(() => undefined);
      }
      ctx.invalidateQueries();
      return { ok: true, photoUrl: await ctx.blobs.getUrl(key) };
    },
  }),

  removeProfilePhoto: defineAction({
    description: "Removes the player's profile photo, returning to the default coloured avatar.",
    request: z.object({ playerId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const player = await getPlayer(db, args.playerId);
      assertNotBanned(player);
      if (!player) throw new Error("Player not found");
      const oldKey = player.photoBlobKey;
      await db
        .update(schema.players)
        .set({ photoBlobKey: "" })
        .where(eq(schema.players.id, player.id));
      if (oldKey) await ctx.blobs.delete(oldKey).catch(() => undefined);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  requestDeposit: defineAction({
    description: "Submits a deposit request to admin with the selected bKash/Nagad/Rocket method, amount and transaction ID; the sender may use any number, and admin approval credits the balance.",
    request: z.object({
      playerId: z.number().int().positive(),
      amountTaka: z.number().positive().max(1000000),
      method: z.enum(["bkash", "rocket", "nagad"]),
      accountNumber: z.string().trim().max(20).default(""),
      trxId: z.string().trim().min(4).max(40),
    }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const player = await getPlayer(db, args.playerId);
      assertNotBanned(player);
      const map = await settingsMap(db);
      const receivingNumber =
        args.method === "bkash"
          ? map["bkash_number"]
          : args.method === "rocket"
            ? map["rocket_number"]
            : map["nagad_number"];
      if (!receivingNumber?.trim()) {
        throw new Error(
          `Admin has not set the ${args.method === "bkash" ? "bKash" : args.method === "rocket" ? "Rocket" : "Nagad"} deposit number yet.`,
        );
      }
      const min = Number(map["min_deposit"] ?? 50) || 0;
      if (args.amountTaka < min) throw new Error(`Minimum deposit is ৳${min}`);
      const trxId = args.trxId.trim().replace(/\s+/g, "").toUpperCase();
      const duplicates = await db
        .select()
        .from(schema.transactions)
        .where(eq(schema.transactions.trxId, trxId))
        .limit(10);
      if (
        duplicates.some(
          (tx) =>
            tx.type === "deposit" &&
            tx.method === args.method &&
            tx.status !== "rejected",
        )
      ) {
        throw new Error("This Transaction ID has already been submitted.");
      }
      const senderNumber = args.accountNumber
        ? normalizePhone(args.accountNumber)
        : "";
      if (senderNumber && senderNumber.length < 6) {
        throw new Error("Please enter a valid sender number, or leave it blank.");
      }
      await db.insert(schema.transactions).values({
        playerId: args.playerId,
        type: "deposit",
        amount: Math.round(args.amountTaka * 100),
        method: args.method,
        accountNumber: senderNumber,
        trxId,
        status: "pending",
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  requestWithdraw: defineAction({
    description: "Submits a withdraw request only to the phone number used at registration; the amount is held from the balance until admin approves and sends the money or rejects and refunds it.",
    request: z.object({
      playerId: z.number().int().positive(),
      amountTaka: z.number().positive().max(1000000),
      method: z.enum(["bkash", "rocket", "nagad"]),
    }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const player = await getPlayer(db, args.playerId);
      assertNotBanned(player);
      if (!player) throw new Error("Player not found");
      const registeredNumber = normalizePhone(player.phone);
      if (!registeredNumber) {
        throw new Error("Add your registered phone number in Profile before withdrawing.");
      }
      const map = await settingsMap(db);
      const min = Number(map["min_withdraw"] ?? 100) || 0;
      if (args.amountTaka < min) throw new Error(`Minimum withdraw is ৳${min}`);
      const amount = Math.round(args.amountTaka * 100);
      if (player.balance < amount) throw new Error("Insufficient balance");
      await db
        .update(schema.players)
        .set({ balance: player.balance - amount })
        .where(eq(schema.players.id, player.id));
      await db.insert(schema.transactions).values({
        playerId: args.playerId,
        type: "withdraw",
        amount,
        method: args.method,
        accountNumber: registeredNumber,
        status: "pending",
        note: "Withdraw to registered number",
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createGame: defineAction({
    description: "Creates a match at a table, deducting the entry fee; vsBot starts immediately, otherwise waits for a second player.",
    request: z.object({
      playerId: z.number().int().positive(),
      tableId: z.number().int().positive(),
      vsBot: z.boolean(),
      initialState: z.string().max(20000).default(""),
    }),
    response: z.object({ game: gameView }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const player = await getPlayer(db, args.playerId);
      assertNotBanned(player);
      if (!player) throw new Error("Player not found");
      const tableRows = await db
        .select()
        .from(schema.matchTables)
        .where(eq(schema.matchTables.id, args.tableId))
        .limit(1);
      const table = tableRows[0];
      if (!table || !table.active) throw new Error("Table not available");
      if (player.balance < table.entryFee) {
        throw new Error("Insufficient balance. Please deposit first.");
      }
      await ensureSeed(db);
      const bot = args.vsBot
        ? await pickBotForMatch(db, player, table.entryFee)
        : null;
      if (args.vsBot && !bot) {
        throw new Error("No opponent is available right now. Please try live matchmaking.");
      }
      await db
        .update(schema.players)
        .set({ balance: player.balance - table.entryFee })
        .where(eq(schema.players.id, player.id));
      await db.insert(schema.transactions).values({
        playerId: player.id,
        type: "entry",
        amount: table.entryFee,
        status: "approved",
        note: `${table.game} ${table.name} entry`,
      });
      const inserted = await db
        .insert(schema.games)
        .values({
          tableId: table.id,
          game: table.game,
          player1Id: player.id,
          vsBot: args.vsBot ? 1 : 0,
          botId: bot?.id ?? null,
          status: args.vsBot ? "active" : "waiting",
          player1LastSeenAt: new Date(),
          state: args.initialState,
          prize: table.prize,
          entryFee: table.entryFee,
          code: "",
        })
        .returning();
      const game = inserted[0];
      if (!game) throw new Error("Could not create match");
      if (bot) await recordLowTableBotMatch(db, player, table.entryFee);
      ctx.invalidateQueries();
      return { game: await toGame(ctx, db, game) };
    },
  }),

  joinGame: defineAction({
    description: "Joins a waiting match as the second player, deducting the entry fee.",
    request: z.object({
      playerId: z.number().int().positive(),
      gameId: z.number().int().positive(),
    }),
    response: z.object({ game: gameView }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const player = await getPlayer(db, args.playerId);
      assertNotBanned(player);
      if (!player) throw new Error("Player not found");
      const rows = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, args.gameId))
        .limit(1);
      const game = rows[0];
      if (!game || game.status !== "waiting" || game.vsBot) {
        throw new Error("Match is no longer open");
      }
      if (game.player1Id === player.id) throw new Error("You created this match");
      if (player.balance < game.entryFee) {
        throw new Error("Insufficient balance. Please deposit first.");
      }
      await db
        .update(schema.players)
        .set({ balance: player.balance - game.entryFee })
        .where(eq(schema.players.id, player.id));
      await db.insert(schema.transactions).values({
        playerId: player.id,
        type: "entry",
        amount: game.entryFee,
        status: "approved",
        note: `${game.game} match entry`,
      });
      await db
        .update(schema.games)
        .set({ player2Id: player.id, status: "active", player2LastSeenAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.games.id, game.id));
      const updated = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, game.id))
        .limit(1);
      ctx.invalidateQueries();
      const g = updated[0];
      if (!g) throw new Error("Match not found");
      return { game: await toGame(ctx, db, g) };
    },
  }),

  findMatch: defineAction({
    description:
      "Auto matchmaking with no room code: tapping a table amount either joins a player already searching at that same table or starts a 10-second search that the other player's tap completes; re-calling it while searching is a free re-search/heartbeat and never charges the entry fee twice.",
    request: z.object({
      playerId: z.number().int().positive(),
      tableId: z.number().int().positive(),
      initialState: z.string().max(20000).default(""),
    }),
    response: z.object({ game: gameView, matched: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(db);
      const player = await getPlayer(db, args.playerId);
      assertNotBanned(player);
      if (!player) throw new Error("Player not found");
      const tableRows = await db
        .select()
        .from(schema.matchTables)
        .where(eq(schema.matchTables.id, args.tableId))
        .limit(1);
      const table = tableRows[0];
      if (!table || !table.active) throw new Error("Table not available");

      const refundAndCancel = async (g: GameRow) => {
        for (const pid of [g.player1Id, g.player2Id]) {
          if (!pid) continue;
          const p = await getPlayer(db, pid);
          if (!p) continue;
          await db
            .update(schema.players)
            .set({ balance: p.balance + g.entryFee })
            .where(eq(schema.players.id, pid));
          await db.insert(schema.transactions).values({
            playerId: pid,
            type: "refund",
            amount: g.entryFee,
            status: "approved",
            note: "Search cancelled refund",
          });
        }
        await db
          .update(schema.games)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(schema.games.id, g.id));
      };

      // Already in a live match or already searching? Never charge twice.
      const mine = await db
        .select()
        .from(schema.games)
        .orderBy(desc(schema.games.id))
        .limit(80);
      for (const g of mine) {
        if (g.status !== "waiting" && g.status !== "active") continue;
        if (g.player1Id !== player.id && g.player2Id !== player.id) continue;
        if (g.status === "active") {
          return { game: await toGame(ctx, db, g), matched: true };
        }
        if (g.tableId === table.id) {
          // Still searching at this table: heartbeat so the search stays
          // alive across 10-second rounds, then report current state.
          await db
            .update(schema.games)
            .set(
              g.player1Id === player.id
                ? { updatedAt: new Date(), player1LastSeenAt: new Date() }
                : { updatedAt: new Date(), player2LastSeenAt: new Date() },
            )
            .where(eq(schema.games.id, g.id));
          const fresh = await db
            .select()
            .from(schema.games)
            .where(eq(schema.games.id, g.id))
            .limit(1);
          const fg = fresh[0] ?? g;
          return { game: await toGame(ctx, db, fg), matched: fg.status === "active" };
        }
        // Searching at a different amount: refund that search first.
        await refundAndCancel(g);
      }

      // Someone already searching at this exact table? Join them instantly.
      // Searches whose heartbeat stopped (>45s) are stale: refund + skip.
      const waiting = mine
        .filter(
          (g) =>
            g.status === "waiting" &&
            !g.vsBot &&
            g.tableId === table.id &&
            g.player1Id !== player.id,
        )
        .sort((a, b) => a.id - b.id);
      let opponent: GameRow | null = null;
      for (const g of waiting) {
        if (Date.now() - g.updatedAt.getTime() > 45000) {
          await refundAndCancel(g);
        } else {
          opponent = g;
          break;
        }
      }

      const freshPlayer = (await getPlayer(db, player.id)) ?? player;
      if (freshPlayer.balance < table.entryFee) {
        throw new Error("Insufficient balance. Please deposit first.");
      }
      await db
        .update(schema.players)
        .set({ balance: freshPlayer.balance - table.entryFee })
        .where(eq(schema.players.id, player.id));
      await db.insert(schema.transactions).values({
        playerId: player.id,
        type: "entry",
        amount: table.entryFee,
        status: "approved",
        note: `${table.game} ${table.name} entry`,
      });

      if (opponent) {
        await db
          .update(schema.games)
          .set({ player2Id: player.id, status: "active", player2LastSeenAt: new Date(), updatedAt: new Date() })
          .where(eq(schema.games.id, opponent.id));
        const joined = await db
          .select()
          .from(schema.games)
          .where(eq(schema.games.id, opponent.id))
          .limit(1);
        const g = joined[0];
        if (!g) throw new Error("Match not found");
        ctx.invalidateQueries();
        return { game: await toGame(ctx, db, g), matched: true };
      }

      const inserted = await db
        .insert(schema.games)
        .values({
          tableId: table.id,
          game: table.game,
          player1Id: player.id,
          vsBot: 0,
          status: "waiting",
          player1LastSeenAt: new Date(),
          state: args.initialState,
          prize: table.prize,
          entryFee: table.entryFee,
          code: "",
        })
        .returning();
      const game = inserted[0];
      if (!game) throw new Error("Could not start search");
      ctx.invalidateQueries();
      return { game: await toGame(ctx, db, game), matched: false };
    },
  }),

  assignBot: defineAction({
    description:
      "After two, three or four 10-second searches (a different count each time) with no human opponent, starts the waiting match against a fair bot (human-like name and avatar): at ৳10/৳12 entry tables the level rotates Easy, Medium, Hard per player, and above ৳12 it is always Hard. Returns matched=false when no enabled bot of that level exists, so searching continues. Nothing in the player UI reveals this.",
    request: z.object({
      playerId: z.number().int().positive(),
      gameId: z.number().int().positive(),
    }),
    response: z.object({ game: gameView, matched: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(db);
      const rows = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, args.gameId))
        .limit(1);
      const game = rows[0];
      if (!game) throw new Error("Match not found");
      if (game.player1Id !== args.playerId) {
        throw new Error("You are not in this match");
      }
      if (game.status === "active") {
        return { game: await toGame(ctx, db, game), matched: true };
      }
      if (game.status !== "waiting") {
        return { game: await toGame(ctx, db, game), matched: false };
      }
      const player = await getPlayer(db, args.playerId);
      if (!player) throw new Error("Player not found");
      const bot = await pickBotForMatch(db, player, game.entryFee);
      if (!bot) return { game: await toGame(ctx, db, game), matched: false };
      await db
        .update(schema.games)
        .set({ vsBot: 1, botId: bot.id, status: "active", player1LastSeenAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.games.id, game.id));
      await recordLowTableBotMatch(db, player, game.entryFee);
      const updated = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, game.id))
        .limit(1);
      const g = updated[0] ?? game;
      ctx.invalidateQueries();
      return { game: await toGame(ctx, db, g), matched: true };
    },
  }),

  cancelGame: defineAction({
    description: "Cancels a waiting match created by the player and refunds the entry fee.",
    request: z.object({
      playerId: z.number().int().positive(),
      gameId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, args.gameId))
        .limit(1);
      const game = rows[0];
      if (!game || game.player1Id !== args.playerId || game.status !== "waiting") {
        throw new Error("Only a waiting match you created can be cancelled");
      }
      const player = await getPlayer(db, args.playerId);
      if (player) {
        await db
          .update(schema.players)
          .set({ balance: player.balance + game.entryFee })
          .where(eq(schema.players.id, player.id));
        await db.insert(schema.transactions).values({
          playerId: player.id,
          type: "refund",
          amount: game.entryFee,
          status: "approved",
          note: "Match cancelled refund",
        });
      }
      await db
        .update(schema.games)
        .set({ status: "cancelled", updatedAt: new Date() })
        .where(eq(schema.games.id, game.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  exitGame: defineAction({
    description:
      "Exits a match from the Exit option: in a live match the opponent is declared winner immediately and the prize is credited to their account; exiting while still searching (no opponent yet) cancels the search and refunds the entry fee. An exited match is finished for good and cannot be re-entered.",
    request: z.object({
      playerId: z.number().int().positive(),
      gameId: z.number().int().positive(),
    }),
    response: z.object({
      ok: z.boolean(),
      outcome: z.enum(["forfeited", "cancelled", "already_finished"]),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, args.gameId))
        .limit(1);
      const game = rows[0];
      if (!game) throw new Error("Match not found");
      if (game.player1Id !== args.playerId && game.player2Id !== args.playerId) {
        throw new Error("You are not in this match");
      }
      if (game.status === "finished" || game.status === "cancelled") {
        return { ok: true, outcome: "already_finished" as const };
      }
      if (game.status === "waiting") {
        // No opponent yet: exiting just cancels the search, entry refunded.
        for (const pid of [game.player1Id, game.player2Id]) {
          if (!pid) continue;
          const p = await getPlayer(db, pid);
          if (!p) continue;
          await db
            .update(schema.players)
            .set({ balance: p.balance + game.entryFee })
            .where(eq(schema.players.id, p.id));
          await db.insert(schema.transactions).values({
            playerId: p.id,
            type: "refund",
            amount: game.entryFee,
            status: "approved",
            note: "Exited search refund",
          });
        }
        await db
          .update(schema.games)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(schema.games.id, game.id));
        ctx.invalidateQueries();
        return { ok: true, outcome: "cancelled" as const };
      }
      // Live match: whoever exits loses on the spot — the opponent is
      // declared winner immediately and the prize lands in their account.
      const winnerId = game.vsBot
        ? 0
        : game.player1Id === args.playerId
          ? (game.player2Id ?? 0)
          : game.player1Id;
      const exiter = await getPlayer(db, args.playerId);
      const winnerPlayer = winnerId ? await getPlayer(db, winnerId) : null;
      const bot = game.vsBot ? await getBot(db, game.botId) : null;
      const winnerName = winnerPlayer?.name ?? bot?.name ?? "Opponent";
      await forfeitForDisconnect(
        db,
        game,
        winnerId,
        `${exiter?.name ?? "Player"} exited the match. ${winnerName} wins!`,
      );
      ctx.invalidateQueries();
      return { ok: true, outcome: "forfeited" as const };
    },
  }),

  getGame: defineAction({
    description:
      "Loads one match with its live state for polling during play. When playerId is a participant this is also the presence heartbeat: a player disconnected for over 1 minute loses and the opponent is declared winner with the prize credited instantly.",
    request: z.object({
      gameId: z.number().int().positive(),
      playerId: z.number().int().min(0).default(0),
    }),
    response: z.object({ game: gameView }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, args.gameId))
        .limit(1);
      let game = rows[0];
      if (!game) throw new Error("Match not found");
      const isP1 = args.playerId > 0 && game.player1Id === args.playerId;
      const isP2 = args.playerId > 0 && game.player2Id === args.playerId;
      if (isP1 || isP2) {
        const now = Date.now();
        const myPrev = (isP1 ? game.player1LastSeenAt : game.player2LastSeenAt)?.getTime() ?? 0;
        const oppPrev = game.vsBot
          ? 0
          : ((isP1 ? game.player2LastSeenAt : game.player1LastSeenAt)?.getTime() ?? 0);
        const opponentId = game.vsBot ? 0 : isP1 ? (game.player2Id ?? 0) : game.player1Id;
        if (game.status === "active" && !game.vsBot && oppPrev > 0 && now - oppPrev > 60000) {
          // Opponent has been gone over a minute: I win.
          game = await forfeitForDisconnect(db, game, args.playerId);
          ctx.invalidateQueries();
        } else if (game.status === "active" && myPrev > 0 && now - myPrev > 60000) {
          // I was disconnected over a minute: opponent wins.
          game = await forfeitForDisconnect(db, game, opponentId);
          ctx.invalidateQueries();
        }
        await db
          .update(schema.games)
          .set(isP1 ? { player1LastSeenAt: new Date() } : { player2LastSeenAt: new Date() })
          .where(eq(schema.games.id, game.id));
        const fresh = await db
          .select()
          .from(schema.games)
          .where(eq(schema.games.id, game.id))
          .limit(1);
        game = fresh[0] ?? game;
      }
      return { game: await toGame(ctx, db, game) };
    },
  }),

  saveGameState: defineAction({
    description: "Saves the live board state of a match so the opponent sees the move.",
    request: z.object({
      playerId: z.number().int().positive(),
      gameId: z.number().int().positive(),
      state: z.string().max(20000),
    }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, args.gameId))
        .limit(1);
      const game = rows[0];
      if (!game) throw new Error("Match not found");
      if (game.player1Id !== args.playerId && game.player2Id !== args.playerId) {
        throw new Error("You are not in this match");
      }
      if (game.status === "finished" || game.status === "cancelled") {
        throw new Error("Match already finished");
      }
      await db
        .update(schema.games)
        .set(
          game.player1Id === args.playerId
            ? { state: args.state, updatedAt: new Date(), player1LastSeenAt: new Date() }
            : { state: args.state, updatedAt: new Date(), player2LastSeenAt: new Date() },
        )
        .where(eq(schema.games.id, game.id));
      return { ok: true };
    },
  }),

  finishGame: defineAction({
    description: "Finishes a match and credits the prize to the winner (winnerId 0 means the bot won).",
    request: z.object({
      playerId: z.number().int().positive(),
      gameId: z.number().int().positive(),
      winnerId: z.number().int().min(0),
      state: z.string().max(20000).default(""),
    }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.games)
        .where(eq(schema.games.id, args.gameId))
        .limit(1);
      const game = rows[0];
      if (!game) throw new Error("Match not found");
      if (game.player1Id !== args.playerId && game.player2Id !== args.playerId) {
        throw new Error("You are not in this match");
      }
      if (game.status === "finished" || game.status === "cancelled") {
        return { ok: true };
      }
      const winnerValid =
        args.winnerId === 0 ||
        args.winnerId === game.player1Id ||
        args.winnerId === game.player2Id;
      if (!winnerValid) throw new Error("Invalid winner");
      await settleGame(db, game, args.winnerId, args.state || game.state);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
