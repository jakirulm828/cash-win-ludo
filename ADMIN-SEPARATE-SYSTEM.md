# Admin panel — separate system (plan)

This file is a plan only. It contains **no admin code**. The admin panel is
NOT in the `cash-win-ludo` repo and must not be added to it.

## Where it lives

- **Admin website: `app.cashwinludo.page`** (separate site, separate
  deployment from the user site `cashwinludo.page`).
- **Suggested second repo: `cash-win-ludo-admin`** under the same GitHub
  account (`jakirulm828`). Do not create it inside the Ludo repo.

## What goes in the admin repo

Copied from the original full app (`ludo-carrom` artifact), not from this
Ludo-only repo:

- `client/src/Admin.tsx` — the whole admin panel UI (players, matches,
  transactions, bots, settings, notifications).
- The `admin*` server actions from the original `server/src/actions.ts`
  (lines 1738–2252): `adminSetupPin`, `adminLogin`, `adminData`,
  `adminIssuePasswordReset`, `adminUpdatePlayerPhone`, `adminSaveTable`,
  `adminDeleteTable`, `adminSetBanned`, `adminAdjustBalance`,
  `adminReviewTransaction`, `adminSendNotification`, `adminSaveSettings`,
  `adminSaveBot`, `adminDeleteBot`, `adminCancelGame`.
- Supporting pieces that were removed from the Ludo-only export and belong
  only to the admin system: the `requireAdmin()` helper, the `admin_pin`
  key in `DEFAULT_SETTINGS`, and the `adminPinSet` field in public settings.
- The shared `server/src/schema.ts` and `drizzle/` migrations (same tables).

## How the two systems connect

- **Same backend database.** Both systems read/write the same tables:
  `players`, `settings`, `match_tables`, `transactions`, `notifications`,
  `games`, `bots`. The admin system is the only writer of admin decisions
  (approvals, bans, balance adjustments, table edits, bot edits, settings).
- **The Ludo app already expects it.** Player-facing strings in this repo
  say "admin will approve", "banned by admin", "admin will send a reset
  code" — those actions happen in the admin system, not here.
- **Deposit / withdraw flow:** player submits a request in the Ludo app →
  it sits `pending` in `transactions` → admin approves/rejects in the admin
  system (`adminReviewTransaction`) → approval credits the deposit or
  confirms the withdrawal; rejection refunds the held withdrawal instantly.
- **Forgot password:** player requests with only their registered email →
  admin creates a one-time 30-minute code in the admin system and sends it
  to that email (`adminIssuePasswordReset`). No automatic email sending is
  configured yet — that is still an open decision.
- **Bots:** the admin system edits bot names, avatars, levels, enabled
  state and adds/deletes bots (`adminSaveBot`, `adminDeleteBot`). The Ludo
  app only picks from enabled bots; it never edits them.

## Security rules

- The admin PIN (`admin_pin` setting) lives only in the admin system and
  the shared database — never in the Ludo repo, never in the Ludo client.
- Every admin action checks the PIN server-side via `requireAdmin()`.
- The Ludo app has no admin entry point (no Admin button, no admin route).
  Do not add one back.
- The admin site (`app.cashwinludo.page`) should not be linked from the
  player site.

## Next steps (not done yet)

1. Create repo `cash-win-ludo-admin` (same GitHub account).
2. Copy `Admin.tsx` + the admin actions slice + `requireAdmin` /
   `admin_pin` / `adminPinSet` into it, with the shared schema and
   migrations.
3. Deploy it to `app.cashwinludo.page` pointed at the same database/backend
   as the Ludo app.
4. Decide the forgot-password email question (automatic sending service vs.
   admin sends the code manually).
5. Set the admin PIN there for the first time (`adminSetupPin` — refuses
   once a PIN exists).
