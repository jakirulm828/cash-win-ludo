# Cash Win Ludo — Ludo + Carrom

Export of the **Cash Win Ludo** app (exported from the Muse
artifact `ludo-carrom`, v18, 2026-12-09), with both games.

**What this repo is:** live 2-player Ludo and Carrom, player accounts, wallet,
deposit/withdraw requests, and fair bots. Nothing else.

**What is NOT in this repo, by design:**
- **No Admin panel.** `Admin.tsx` and every `admin*` server action were
  excluded. The admin panel is a **separate system** — see
  [`ADMIN-SEPARATE-SYSTEM.md`](ADMIN-SEPARATE-SYSTEM.md). There is no admin
  entry point, admin PIN, or admin API in this repo.
- **No binary artwork.** The GitHub snapshot push accepts UTF-8 text only,
  so these 5 binary files are NOT in this snapshot and must be re-added
  before building (same paths, same filenames):
  - `client/src/assets/ludo-art.webp` (Ludo card art)
  - `client/src/assets/carrom-art.webp` (Carrom card art)
  - `client/src/assets/bkash-logo.png`
  - `client/src/assets/nagad-logo.png`
  - `client/src/assets/rocket-logo.png`
- **No database, no `node_modules`, no build output.** `app.db`, `dist/`,
  `.space-build/`, `audits/` and `.tsbuildinfo` files were excluded.

## Status: code snapshot, typechecks clean, not runnable as-is

- `bun x tsc --noEmit -p client/tsconfig.json` — clean.
- `bun x tsc --noEmit -p server/tsconfig.json` — clean.
- It is **not** a runnable standalone app yet, for two reasons:
  1. The 5 binary artwork files above are missing (see above).
  2. The code runs on Muse's runtime: it imports `@hatch/space-sdk`
     (action client, `SafeAreaTopScrim`, `actionFields` macro, server
     `defineAction` / `Ctx` / `SpaceDb`) as a `file:` dependency, and the
     server uses Bun + SQLite via Drizzle (`drizzle/` migrations included).
     Hosting it outside Muse needs a replacement for the SDK adapter and a
     Bun/SQLite backend running the same migrations. A fresh database seeds
     the 5 Ludo and 5 Carrom table tiers (Practice Room ৳12 → Platinum Table ৳225) and
     25 fair bots.

## How it plays

- No room code / match code. Tapping a table amount searches 10 seconds for
  another player at the same amount; a second player tapping the same amount
  starts the match for both together.
- After a variable 2–4 unsuccessful searches, a fair bot joins instead.
  Bots are fair: same dice, same capture rules for both sides; level only
  changes how well the bot chooses moves and aims. At ৳10/৳12 tables the bot
  level rotates Easy → Medium → Hard per player; above ৳12 it is always Hard.
  Either side can win.
- Ludo rules (Ludo King style, 2 players): roll 6 to bring a token out,
  6 gives another turn, three 6s in a row cancel the turn, capturing sends
  the opponent token home and gives another turn, star squares and coloured
  starting squares are safe, two same-colour tokens together form a block
  that cannot be captured, exact roll needed to enter home, all four tokens
  home wins and the game ends there.
- Turn timer 10 seconds for Ludo, 15 seconds for a Carrom shot; disconnect over 1 minute forfeits and the opponent
  is declared winner. Exiting via the Exit button ends the match immediately
  and the opponent wins. Prize is credited to the winner immediately.
- Carrom rules (2 players): one player has white coins, the other black.
  Own coin +10 points, opponent's coin −10. After pocketing the red queen it
  must be covered by pocketing one of your own coins; a successful cover is
  +30 for the red, a failed cover returns the red to the centre. Most points
  when the coins finish wins. The striker is pulled down to shoot (more pull
  = more speed) and aims 360 degrees with its position fixed.
- Each table shows live counts above it: how many players are searching at
  that table and how many are playing (real counts, bots not counted).

## Money

- Deposit: player sends money to the admin's bKash / Nagad / Rocket number
  and submits amount + TrxID. The deposit is a request until the separate
  admin system approves it and credits the balance.
- Withdraw: only to the phone number used at registration. The amount is
  held from the balance when requested; approval leaves it deducted,
  rejection refunds it immediately.
- No payment gateway is integrated; approval happens in the admin system.

## Planned hosting (not set up yet)

- Main user site: **cashwinludo.page** — all user features (this repo).
- Admin website: **app.cashwinludo.page** — the separate admin system.
- The free-domain setup is **not** done. This repo is step 1 (code on
  GitHub); pointing the domains at a host is still to do.

## Files

- `client/src/App.tsx` — app shell: login/register, home with Ludo on one
  side and Carrom on the other, game tables, Add Cash, wallet, referrals,
  profile (no admin).
- `client/src/LudoGame.tsx`, `client/src/ludoRules.ts` — board, dice,
  tokens, bot move choice.
- `client/src/CarromGame.tsx`, `client/src/carromRules.ts`,
  `client/src/carromBot.ts` — Carrom board, striker, coins, scoring, and
  the fair human-like bot.
- `client/src/api.ts`, `client/src/shared.ts`, `client/src/sound.ts`,
  `client/src/matchTimer.tsx`, `client/src/exitMatch.tsx`,
  `client/src/Avatar.tsx`, `client/src/WinCelebration.tsx`,
  `client/src/theme.css`, `client/src/main.tsx`, `client/src/globals.d.ts`.
- `server/src/actions.ts` — player + game server actions only
  (`getState`, `registerPlayer`, `loginPlayer`, `requestPasswordReset`,
  `resetPassword`, `updateProfile`, `updateProfilePhoto`,
  `removeProfilePhoto`, `requestDeposit`, `requestWithdraw`, `createGame`,
  `joinGame`, `findMatch`, `assignBot`, `cancelGame`, `exitGame`,
  `getGame`, `saveGameState`, `finishGame`).
- `server/src/schema.ts` — players, settings, match_tables, transactions,
  notifications, games, bots (`game` is `"ludo"` or `"carrom"`).
- `drizzle/` — migrations 0001–0008 (game-agnostic schema history;
  migration 0006 is a historical no-op that mentions the old notice text).
- `package.json`, `bun.lock`, `bunfig.toml`, `tsconfig.base.json`,
  `client/tsconfig.json`, `server/tsconfig.json`, `client/build.mjs`,
  `client/index.html`, `space.json` (Muse artifact metadata, slug
  `cash-win-ludo`).
