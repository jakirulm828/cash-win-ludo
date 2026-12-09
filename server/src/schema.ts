import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const players = sqliteTable("players", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  username: text("username").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  balance: integer("balance").notNull().default(0), // paisa
  banned: integer("banned").notNull().default(0),
  referralCode: text("referral_code").notNull().default(""),
  // Profile photo the player uploads from their profile; bytes live in
  // ctx.blobs, only the key is stored here ("" = no photo yet).
  photoBlobKey: text("photo_blob_key").notNull().default(""),
  passwordHash: text("password_hash").notNull().default(""),
  passwordResetCodeHash: text("password_reset_code_hash").notNull().default(""),
  passwordResetExpiresAt: integer("password_reset_expires_at", {
    mode: "timestamp_ms",
  }),
  passwordResetRequestedAt: integer("password_reset_requested_at", {
    mode: "timestamp_ms",
  }),
  passwordResetAttempts: integer("password_reset_attempts").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  losses: integer("losses").notNull().default(0),
  // Bot matches played at the ৳10/৳12 tables; drives the Easy → Medium →
  // Hard rotation for the next bot match at those tables.
  lowTableBotMatches: integer("low_table_bot_matches").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});

export const matchTables = sqliteTable("match_tables", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  game: text("game", { enum: ["ludo", "carrom"] }).notNull(),
  name: text("name").notNull(),
  prize: integer("prize").notNull(), // paisa
  entryFee: integer("entry_fee").notNull(), // paisa
  tagline: text("tagline").notNull().default(""),
  active: integer("active").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playerId: integer("player_id").notNull(),
  type: text("type", {
    enum: ["deposit", "withdraw", "win", "entry", "refund", "admin"],
  }).notNull(),
  amount: integer("amount").notNull(), // paisa, signed for admin adjustments
  method: text("method").notNull().default(""),
  accountNumber: text("account_number").notNull().default(""),
  trxId: text("trx_id").notNull().default(""),
  status: text("status", { enum: ["pending", "approved", "rejected"] })
    .notNull()
    .default("pending"),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playerId: integer("player_id"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const games = sqliteTable("games", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tableId: integer("table_id").notNull(),
  game: text("game", { enum: ["ludo", "carrom"] }).notNull(),
  player1Id: integer("player1_id").notNull(),
  player2Id: integer("player2_id"),
  vsBot: integer("vs_bot").notNull().default(0),
  botId: integer("bot_id"),
  status: text("status", {
    enum: ["waiting", "active", "finished", "cancelled"],
  })
    .notNull()
    .default("waiting"),
  state: text("state").notNull().default(""),
  winnerId: integer("winner_id"),
  prize: integer("prize").notNull(),
  entryFee: integer("entry_fee").notNull(),
  code: text("code").notNull().default(""),
  player1LastSeenAt: integer("player1_last_seen_at", { mode: "timestamp_ms" }),
  player2LastSeenAt: integer("player2_last_seen_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bots = sqliteTable("bots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  avatarSeed: integer("avatar_seed").notNull().default(0),
  level: integer("level").notNull().default(2), // 1 easy, 2 medium, 3 hard
  enabled: integer("enabled").notNull().default(1),
  wins: integer("wins").notNull().default(0),
  losses: integer("losses").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
