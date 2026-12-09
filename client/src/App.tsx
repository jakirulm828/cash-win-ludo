import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
ArrowDownToLine,
ArrowLeft,
ArrowUpFromLine,
Bell,
Camera,
Copy,
Home,
LogOut,
Lock,
Megaphone,
Play,
Plus,
Send,
Trash2,
Trophy,
Users,
Wallet,
} from "lucide-react";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { methodLabel, taka, takaShort, type GameInfo, type MatchTable } from "./shared";
import { LudoGame, initialLudoState } from "./LudoGame";
import { CarromGame, initialCarromState } from "./CarromGame";
import { playMatchFound } from "./sound";
import { Avatar } from "./Avatar";
import ludoArt from "./assets/ludo-art.webp";
import carromArt from "./assets/carrom-art.webp";
import bkashLogo from "./assets/bkash-logo.png";
import nagadLogo from "./assets/nagad-logo.png";
import rocketLogo from "./assets/rocket-logo.png";

const FIELDS = actionFields<typeof Actions>();

type View =
  | { name: "home" }
  | { name: "tables"; game: "ludo" | "carrom" }
  | { name: "addcash" }
  | { name: "wallet" }
  | { name: "referrals" }
  | { name: "profile" }
  | { name: "notifications" }
  | { name: "searching"; game: GameInfo }
  | { name: "play"; game: GameInfo };

const inputCls =
  "w-full rounded-xl bg-[#1b0533] px-3 py-2.5 text-sm text-white outline-none ring-1 ring-[var(--border)] focus:ring-[var(--accent)]";
const labelCls = "mb-1 block text-xs font-semibold text-[var(--dim)]";

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>({ name: "home" });
  const [playerId, setPlayerId] = useState(() =>
    Number(localStorage.getItem("player-id") ?? 0),
  );
  const [toast, setToast] = useState("");

  const state = useQuery({
    queryKey: ["state", playerId],
    queryFn: () => api.getState({ playerId }),
    enabled: playerId > 0,
    // Poll every 5 seconds on home and on the tables screen so each
    // table's live searching/playing counts stay current.
    refetchInterval: view.name === "home" || view.name === "tables" ? 5000 : false,
  });
  const data = state.data;

  useEffect(() => {
    if (data && data.player.id !== playerId) {
      setPlayerId(data.player.id);
      localStorage.setItem("player-id", String(data.player.id));
    }
  }, [data, playerId]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), msg.length > 60 ? 7000 : 4000);
  };
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["state"] });
  };

  if (playerId <= 0) {
    return (
      <AuthView
        onLogin={(id) => {
          localStorage.setItem("player-id", String(id));
          setPlayerId(id);
          setView({ name: "home" });
        }}
      />
    );
  }
  if (state.isPending || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <div className="text-center">
          <div className="font-display text-3xl font-extrabold">
            <span className="text-[var(--accent)]">Cash Win</span> Ludo
          </div>
          <p className="mt-2 animate-pulse text-sm text-[var(--dim)]">Loading…</p>
        </div>
      </div>
    );
  }
  if (state.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6 text-center">
        <div>
          <p className="font-display text-xl font-bold">Could not load the app</p>
          <button
            type="button"
            onClick={() => void state.refetch()}
            className="mt-4 rounded-2xl bg-[var(--accent)] px-6 py-3 font-bold text-[var(--on-accent)]"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => {
              localStorage.removeItem("player-id");
              setPlayerId(0);
            }}
            className="mt-3 block w-full rounded-2xl bg-[var(--surface2)] px-6 py-3 font-bold"
          >
            Back to login
          </button>
        </div>
      </div>
    );
  }

  const player = data.player;
  const inGame = view.name === "play" || view.name === "searching";

  return (
    <div className="min-h-screen bg-[var(--bg)] text-white">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      {toast && (
        <div
          role="status"
          className="fixed left-1/2 top-14 z-50 w-[92%] max-w-md -translate-x-1/2 rounded-2xl bg-[var(--surface2)] px-4 py-3 text-center text-sm font-semibold shadow-2xl ring-1 ring-[var(--accent)]"
        >
          {toast}
        </div>
      )}

      {!inGame && (
        <header className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 pb-2 pt-4">
          <button
            type="button"
            onClick={() => setView({ name: "profile" })}
            aria-label="Open profile"
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <Avatar
              name={player.name}
              seed={[...player.name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)}
              size={48}
              photoUrl={player.photoUrl}
            />
            <span className="min-w-0">
              <span className="block truncate font-display text-lg font-bold leading-tight">
                {player.name}
              </span>
              <span className="block text-sm font-semibold text-orange-300">
                Profile <Play size={11} className="inline" />
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setView({ name: "notifications" })}
            aria-label="Notifications"
            className="relative flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)]"
          >
            <Bell size={20} />
            {data.notifications.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold">
                {data.notifications.length}
              </span>
            )}
          </button>
          <div className="flex items-center overflow-hidden rounded-full bg-[#00a651] shadow-lg">
            <button
              type="button"
              onClick={() => setView({ name: "wallet" })}
              aria-label={`Balance ${taka(player.balance)}, open wallet`}
              className="flex items-center gap-1.5 px-3 py-2.5 font-display font-extrabold"
            >
              <Wallet size={17} /> {(player.balance / 100).toFixed(2)}
            </button>
            <button
              type="button"
              onClick={() => setView({ name: "addcash" })}
              aria-label="Add cash"
              className="border-l border-white/30 px-2.5 py-2.5"
            >
              <Plus size={18} />
            </button>
          </div>
        </header>
      )}

      {player.banned && !inGame && (
        <p className="mx-auto mt-2 w-[94%] max-w-3xl rounded-2xl bg-red-900/70 px-4 py-3 text-center text-sm font-semibold text-red-100">
          Your account is banned by admin. You cannot play, deposit or withdraw.
        </p>
      )}

      <main>
        {view.name === "home" && (
          <HomeView
            data={data}
            onPlay={(game) => setView({ name: "tables", game })}
            onResume={(game) =>
              setView(
                game.status === "waiting"
                  ? { name: "searching", game }
                  : { name: "play", game },
              )
            }
            onCancel={(game) => cancelGame(game)}
            flash={flash}
            refresh={refresh}
          />
        )}
        {view.name === "tables" && (
          <TablesView
            game={view.game}
            tables={data.tables.filter((t) => t.game === view.game && t.active)}
            balance={player.balance}
            onBack={() => setView({ name: "home" })}
            onFindMatch={(table) => findMatch(table)}
          />
        )}
        {view.name === "addcash" && (
          <AddCashView data={data} flash={flash} refresh={refresh} />
        )}
        {view.name === "wallet" && (
          <WalletView
            data={data}
            flash={flash}
            refresh={refresh}
            onAddCash={() => setView({ name: "addcash" })}
          />
        )}
        {view.name === "referrals" && <ReferralsView data={data} flash={flash} />}
        {view.name === "profile" && (
          <ProfileView
            data={data}
            flash={flash}
            refresh={refresh}
            onLogout={() => {
              localStorage.removeItem("player-id");
              setPlayerId(0);
              setView({ name: "home" });
            }}
          />
        )}
        {view.name === "notifications" && (
          <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-2">
            <h2 className="font-display text-2xl font-extrabold">Notifications</h2>
            <div className="mt-3 space-y-2">
              {data.notifications.map((n) => (
                <div key={n.id} className="rounded-3xl bg-[var(--surface)] p-4">
                  <p className="font-display font-bold">{n.title}</p>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">{n.body}</p>
                  <p className="mt-1 text-xs text-[var(--dim)]">
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
              ))}
              {data.notifications.length === 0 && (
                <p className="rounded-3xl bg-[var(--surface)] p-5 text-center text-sm text-[var(--dim)]">
                  No notifications yet.
                </p>
              )}
            </div>
          </div>
        )}
        {view.name === "searching" && (
          <SearchingView
            game={view.game}
            playerId={player.id}
            playerName={player.name}
            playerPhotoUrl={player.photoUrl}
            onMatched={(game) => {
              refresh();
              setView({ name: "play", game });
            }}
            onCancel={() => {
              refresh();
              setView({ name: "home" });
            }}
            flash={flash}
          />
        )}
        {view.name === "play" &&
          (view.game.game === "carrom" ? (
            <CarromGame
              game={view.game}
              playerId={player.id}
              onExit={() => {
                refresh();
                setView({ name: "home" });
              }}
            />
          ) : (
            <LudoGame
              game={view.game}
              playerId={player.id}
              onExit={() => {
                refresh();
                setView({ name: "home" });
              }}
            />
          ))}
      </main>

      {!inGame && (
        <nav className="fixed inset-x-0 bottom-0 z-40 bg-[#240745]/95 pb-safe backdrop-blur">
          <div className="mx-auto grid max-w-3xl grid-cols-4">
            {(
              [
                { id: "home", label: "Home", icon: <Home size={22} /> },
                { id: "addcash", label: "Add Cash", icon: <Plus size={22} /> },
                { id: "referrals", label: "Referrals", icon: <Megaphone size={22} /> },
                { id: "wallet", label: "Wallet", icon: <Wallet size={22} /> },
              ] as const
            ).map((item) => {
              const active =
                view.name === item.id || (item.id === "home" && view.name === "tables");
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={item.label}
                  onClick={() => setView({ name: item.id } as View)}
                  className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold ${
                    active ? "text-white" : "text-[var(--dim)]"
                  }`}
                >
                  <span
                    className={`flex items-center justify-center rounded-2xl px-4 py-1 ${
                      active ? "bg-[var(--surface2)]" : ""
                    }`}
                  >
                    {item.icon}
                  </span>
                  {item.label}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );

  // Tap a table amount -> auto matchmaking. No room code, no match code:
  // if another player is already searching at this amount the match starts
  // at once, otherwise the 10-second searching screen waits for their tap.
  function findMatch(table: MatchTable) {
    api
      .findMatch({
        playerId: player.id,
        tableId: table.id,
        initialState: table.game === "carrom" ? initialCarromState() : initialLudoState(),
      })
      .then((res) => {
        refresh();
        if (res.matched) {
          playMatchFound();
          if (res.game.tableId !== table.id) {
            // A previous match is still live, so tapping another table
            // brings the player back into that match instead of starting
            // a new one — say so plainly instead of silently landing
            // them in the old game. Exit that match to play another.
            flash(
              `আপনার আগের লুডু ম্যাচটা এখনো চলছে, তাই সেটাতেই ঢোকানো হলো। অন্য খেলা খেলতে আগে ওই ম্যাচ থেকে Exit করুন।`,
            );
          } else {
            flash("Opponent found! Match starting…");
          }
          setView({ name: "play", game: res.game });
        } else {
          setView({ name: "searching", game: res.game });
        }
      })
      .catch((e: unknown) =>
        flash(e instanceof Error ? e.message : "Could not start searching"),
      );
  }

  function cancelGame(game: GameInfo) {
    api
      .cancelGame({ playerId: player.id, gameId: game.id })
      .then(() => {
        refresh();
        flash("Match cancelled. Entry fee refunded.");
      })
      .catch((e: unknown) => flash(e instanceof Error ? e.message : "Could not cancel"));
  }
}

type Data = import("./shared").StateData;


/**
 * Login / registration gate shown when the app opens. Registration uses
 * username, phone number, email, password and confirm password. A player
 * who forgets the password starts recovery with only the registered email,
 * then enters the code sent to that email with a new password twice.
 */
function AuthView({ onLogin }: { onLogin: (playerId: number) => void }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [forgotStage, setForgotStage] = useState<"request" | "reset">("request");
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  const switchMode = (next: "login" | "register" | "forgot") => {
    setMode(next);
    setError("");
    setSuccess("");
    setPassword("");
    setConfirmPassword("");
    setResetCode("");
    if (next === "forgot") setForgotStage("request");
  };

  const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

  const submit = () => {
    setError("");
    setSuccess("");

    if (mode === "register") {
      if (!/^[\p{L}\p{N}._-]{3,30}$/u.test(username.trim()) || /^\d+$/.test(username.trim())) {
        setError("Username must be 3-30 characters using letters, numbers, dots, underscores or hyphens.");
        return;
      }
      if (phone.replace(/[\s()-]/g, "").length < 6) {
        setError("Please enter your phone number.");
        return;
      }
      if (!validEmail(email)) {
        setError("Please enter a valid email address.");
        return;
      }
    }
    if (mode === "login" && identifier.trim().length < 3) {
      setError("Please enter your username, phone number or email.");
      return;
    }
    if (mode === "forgot" && !validEmail(email)) {
      setError("Please enter your registered email address.");
      return;
    }
    if (mode !== "forgot" || forgotStage === "reset") {
      if (password.length < 4) {
        setError("Password must be at least 4 characters.");
        return;
      }
    }
    if ((mode === "register" || (mode === "forgot" && forgotStage === "reset")) && password !== confirmPassword) {
      setError("Password and confirm password do not match.");
      return;
    }
    if (mode === "forgot" && forgotStage === "reset" && !/^\d{6}$/.test(resetCode.trim())) {
      setError("Please enter the 6-digit reset code sent to your email.");
      return;
    }

    setBusy(true);
    const call =
      mode === "register"
        ? api.registerPlayer({
            username: username.trim(),
            phone: phone.trim(),
            email: email.trim(),
            password,
            confirmPassword,
            referralCode,
          })
        : mode === "login"
          ? api.loginPlayer({ identifier: identifier.trim(), password })
          : forgotStage === "request"
            ? api.requestPasswordReset({ email: email.trim() })
            : api.resetPassword({
                email: email.trim(),
                code: resetCode.trim(),
                password,
                confirmPassword,
              });

    call
      .then((res) => {
        if ("player" in res) {
          onLogin(res.player.id);
          return;
        }
        if (mode === "forgot" && forgotStage === "request") {
          setForgotStage("reset");
          setSuccess(
            "If this email is registered, admin will send a 6-digit reset code to it. Enter the code and your new password below.",
          );
          return;
        }
        setIdentifier(email.trim());
        setPassword("");
        setConfirmPassword("");
        setResetCode("");
        setMode("login");
        setSuccess(res.message);
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "Something went wrong. Try again."),
      )
      .finally(() => setBusy(false));
  };

  const submitLabel = busy
    ? "Please wait…"
    : mode === "register"
      ? "Create account & Play"
      : mode === "login"
        ? "Login & Play"
        : forgotStage === "request"
          ? "Request reset code"
          : "Reset password";

  return (
    <div className="min-h-screen bg-[var(--bg)] text-white">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div className="mx-auto w-full max-w-md px-4 pb-10 pt-6">
        <div className="grid grid-cols-1 gap-3">
          <img src={ludoArt} alt="Ludo board with colorful pawns and a dice" className="aspect-[4/3] w-full rounded-3xl object-cover ring-1 ring-[var(--border)]" />
        </div>
        <h1 className="font-display mt-4 text-center text-3xl font-extrabold">
          <span className="text-[var(--accent)]">Cash Win</span> Ludo
        </h1>
        <p className="mt-1 text-center text-sm text-[var(--dim)]">
          ইউজারনেম, ফোন নম্বর ও ইমেইল দিয়ে অ্যাকাউন্ট খুলুন। পাসওয়ার্ড ভুলে গেলে
          শুধু রেজিস্টার করা ইমেইল দিলেই অ্যাডমিন ওই ইমেইলে রিসেট কোড পাঠাবেন।
        </p>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-2xl bg-[var(--surface)] p-1" role="tablist" aria-label="Login or register">
          {(
            [
              { id: "login", label: "Login" },
              { id: "register", label: "Register" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={mode === t.id}
              onClick={() => switchMode(t.id)}
              className={`font-display rounded-xl py-2.5 font-extrabold ${
                mode === t.id ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form
          className="mt-4 rounded-3xl bg-[var(--surface)] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {mode === "forgot" && (
            <div className="mb-4">
              <h2 className="font-display text-xl font-extrabold">Forgot password?</h2>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {forgotStage === "request"
                  ? "শুধু আপনার রেজিস্টার করা ইমেইলটি দিন। অ্যাডমিন ওই ইমেইলে ৬ ডিজিটের রিসেট কোড পাঠাবেন।"
                  : "ইমেইলে পাওয়া কোডটি দিয়ে নতুন পাসওয়ার্ড সেট করুন।"}
              </p>
            </div>
          )}

          <div className="space-y-3">
            {mode === "register" && (
              <>
                <div>
                  <label className={labelCls} htmlFor="auth-username">Username</label>
                  <input {...FIELDS.registerPlayer.username} id="auth-username" value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} placeholder="Choose a username" autoComplete="username" />
                </div>
                <div>
                  <label className={labelCls} htmlFor="auth-phone">Phone number</label>
                  <input {...FIELDS.registerPlayer.phone} id="auth-phone" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} placeholder="01XXXXXXXXX" inputMode="tel" autoComplete="tel" />
                </div>
                <div>
                  <label className={labelCls} htmlFor="auth-email">Email</label>
                  <input {...FIELDS.registerPlayer.email} id="auth-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="you@example.com" autoComplete="email" />
                </div>
              </>
            )}

            {mode === "login" && (
              <div>
                <label className={labelCls} htmlFor="auth-identifier">Username, phone number or email</label>
                <input {...FIELDS.loginPlayer.identifier} id="auth-identifier" value={identifier} onChange={(e) => setIdentifier(e.target.value)} className={inputCls} placeholder="Username / 01XXXXXXXXX / email" autoComplete="username" />
              </div>
            )}

            {mode === "forgot" && (
              <div>
                <label className={labelCls} htmlFor="auth-reset-email">Registered email</label>
                <input {...FIELDS.requestPasswordReset.email} id="auth-reset-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="you@example.com" autoComplete="email" />
              </div>
            )}

            {mode === "forgot" && forgotStage === "reset" && (
              <div>
                <label className={labelCls} htmlFor="auth-reset-code">Reset code from email</label>
                <input {...FIELDS.resetPassword.code} id="auth-reset-code" value={resetCode} onChange={(e) => setResetCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className={`${inputCls} text-center text-xl font-bold tracking-[0.35em]`} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" />
              </div>
            )}

            {(mode !== "forgot" || forgotStage === "reset") && (
              <div>
                <label className={labelCls} htmlFor="auth-password">
                  {mode === "forgot" ? "New password" : "Password"}
                </label>
                <input {...FIELDS.loginPlayer.password} id="auth-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} placeholder="••••••" autoComplete={mode === "login" ? "current-password" : "new-password"} />
              </div>
            )}

            {(mode === "register" || (mode === "forgot" && forgotStage === "reset")) && (
              <div>
                <label className={labelCls} htmlFor="auth-confirm-password">Confirm password</label>
                <input {...FIELDS.registerPlayer.confirmPassword} id="auth-confirm-password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inputCls} placeholder="••••••" autoComplete="new-password" />
              </div>
            )}

            {mode === "register" && (
              <div>
                <label className={labelCls} htmlFor="auth-ref">Referral code (optional)</label>
                <input {...FIELDS.registerPlayer.referralCode} id="auth-ref" value={referralCode} onChange={(e) => setReferralCode(e.target.value)} className={inputCls} placeholder="Friend's code" />
              </div>
            )}

            {mode === "login" && (
              <div className="text-right">
                <button type="button" onClick={() => switchMode("forgot")} className="text-sm font-bold text-[var(--accent)]">
                  Forgot password?
                </button>
              </div>
            )}

            {success && (
              <p className="rounded-2xl bg-green-900/60 px-3 py-2.5 text-sm font-semibold text-green-100" role="status">
                {success}
              </p>
            )}
            {error && (
              <p className="rounded-2xl bg-red-900/60 px-3 py-2.5 text-sm font-semibold text-red-100" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="font-display w-full rounded-2xl bg-gradient-to-r from-[#ffd600] to-[#ff9800] py-3.5 text-lg font-extrabold text-[#2a1500] disabled:opacity-40"
            >
              {submitLabel}
            </button>

            <p className="text-center text-xs text-[var(--dim)]">
              {mode === "login" ? (
                <>
                  New here?{" "}
                  <button type="button" onClick={() => switchMode("register")} className="font-bold text-[var(--accent)]">
                    Register an account
                  </button>
                </>
              ) : mode === "register" ? (
                <>
                  Already have an account?{" "}
                  <button type="button" onClick={() => switchMode("login")} className="font-bold text-[var(--accent)]">
                    Login
                  </button>
                </>
              ) : forgotStage === "request" ? (
                <>
                  Already have a reset code?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setForgotStage("reset");
                      setError("");
                      setSuccess("");
                    }}
                    className="font-bold text-[var(--accent)]"
                  >
                    Enter code
                  </button>
                  {" · "}
                  <button type="button" onClick={() => switchMode("login")} className="font-bold text-[var(--accent)]">
                    Back to login
                  </button>
                </>
              ) : (
                <>
                  Need another code?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setForgotStage("request");
                      setResetCode("");
                      setPassword("");
                      setConfirmPassword("");
                      setError("");
                      setSuccess("");
                    }}
                    className="font-bold text-[var(--accent)]"
                  >
                    Request again
                  </button>
                  {" · "}
                  <button type="button" onClick={() => switchMode("login")} className="font-bold text-[var(--accent)]">
                    Back to login
                  </button>
                </>
              )}
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Auto-matchmaking screen: searches for an opponent at the same table
 * amount in 10-second rounds (two, three or four rounds — a different
 * count each time, never the same as the previous search). If no human player
 * is found by then, an opponent joins and the match starts — the screen
 * never says anything more than that. No codes anywhere.
 */
function SearchingView({
  game,
  playerId,
  playerName,
  playerPhotoUrl,
  onMatched,
  onCancel,
  flash,
}: {
  game: GameInfo;
  playerId: number;
  playerName: string;
  playerPhotoUrl: string;
  onMatched: (game: GameInfo) => void;
  onCancel: () => void;
  flash: (m: string) => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(10);
  const [round, setRound] = useState(1);
  const [foundName, setFoundName] = useState("");
  const [foundAvatarSeed, setFoundAvatarSeed] = useState(0);
  const [foundPhotoUrl, setFoundPhotoUrl] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const doneRef = useState(() => ({ done: false }))[0];
  // Two, three or four search rounds before an opponent is found for
  // you — picked fresh each search and never the same count as the
  // previous search, so it is not always exactly two.
  const roundsNeeded = useState(() => {
    let last = 0;
    try {
      last = Number(localStorage.getItem("last-search-rounds") ?? 0) || 0;
    } catch {
      /* storage unavailable: plain random pick */
    }
    const options = [2, 3, 4].filter((n) => n !== last);
    const pick = options[Math.floor(Math.random() * options.length)] ?? 3;
    try {
      localStorage.setItem("last-search-rounds", String(pick));
    } catch {
      /* ignore */
    }
    return pick;
  })[0];

  const showFound = (matched: GameInfo) => {
    doneRef.done = true;
    const oppName =
      matched.player1Id === playerId ? matched.player2Name : matched.player1Name;
    setFoundName(oppName);
    setFoundAvatarSeed(
      matched.vsBot
        ? matched.botAvatarSeed
        : [...oppName].reduce((sum, ch) => sum + ch.charCodeAt(0), 0),
    );
    setFoundPhotoUrl(
      matched.player1Id === playerId
        ? matched.player2PhotoUrl
        : matched.player1PhotoUrl,
    );
    playMatchFound();
    setTimeout(() => onMatched(matched), 1300);
  };

  // Poll: the moment the other player taps the same amount, we match.
  // Timeout chain rather than setInterval, which some phone webviews stall.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      api
        .getGame({ gameId: game.id, playerId })
        .then((res) => {
          if (!alive || doneRef.done) return;
          if (res.game.status === "active") {
            showFound(res.game);
          } else if (res.game.status === "cancelled") {
            doneRef.done = true;
            flash("Search ended. Entry fee refunded.");
            onCancel();
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive && !doneRef.done) timer = setTimeout(check, 1200);
        });
    };
    check();
    return () => {
      alive = false;
      if (timer !== undefined) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneRef, flash, game.id, onCancel, onMatched, playerId]);

  // 10-second search rounds for a human. Still nobody after the last
  // round -> an opponent joins and the match starts. If no opponent is
  // available, searching simply continues.
  useEffect(() => {
    if (foundName) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (!alive) return;
      timer = setTimeout(tick, 1000);
      setSecondsLeft((sec) => {
        if (sec > 1) return sec - 1;
        if (round >= roundsNeeded) {
          api
            .assignBot({ playerId, gameId: game.id })
            .then((res) => {
              if (doneRef.done) return;
              if (res.matched) {
                showFound(res.game);
              } else {
                // No opponent available yet: keep searching.
                void api
                  .findMatch({
                    playerId,
                    tableId: game.tableId,
                    initialState: game.game === "carrom" ? initialCarromState() : initialLudoState(),
                  })
                  .then((r) => {
                    if (!doneRef.done && r.matched) showFound(r.game);
                  })
                  .catch(() => undefined);
                setRound((r) => r + 1);
              }
            })
            .catch(() => undefined);
          return 10;
        }
        // Round over: search again (free, no extra entry fee).
        api
          .findMatch({
            playerId,
            tableId: game.tableId,
            initialState: game.game === "carrom" ? initialCarromState() : initialLudoState(),
          })
          .then((res) => {
            if (!doneRef.done && res.matched) showFound(res.game);
          })
          .catch(() => undefined);
        setRound((r) => r + 1);
        return 10;
      });
    };
    timer = setTimeout(tick, 1000);
    return () => {
      alive = false;
      if (timer !== undefined) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneRef, foundName, game.game, game.id, game.tableId, playerId, round, roundsNeeded]);

  const cancel = () => {
    if (cancelling || foundName) return;
    setCancelling(true);
    doneRef.done = true;
    api
      .cancelGame({ playerId, gameId: game.id })
      .then(() => {
        flash("Search cancelled. Entry fee refunded to your wallet.");
        onCancel();
      })
      .catch((e: unknown) => {
        doneRef.done = false;
        setCancelling(false);
        flash(e instanceof Error ? e.message : "Could not cancel search");
      });
  };

  return (
    <div className="mx-auto flex min-h-[92vh] w-full max-w-xl flex-col items-center px-4 pb-10 pt-8 text-center">
      <p className="rounded-full bg-red-600 px-3 py-1 text-xs font-extrabold tracking-widest">
        ● LIVE LUDO
      </p>
      <h2 className="font-display mt-3 text-3xl font-extrabold">
        {foundName ? "Opponent found!" : "Searching for player…"}
      </h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Prize <span className="font-bold text-[var(--accent)]">{taka(game.prize)}</span> ·
        Entry {taka(game.entryFee)} · 2 Players
      </p>

      <div className="relative mt-10 flex h-56 w-56 items-center justify-center">
        {!foundName &&
          [0, 1, 2].map((i) => (
            <span
              key={i}
              className="radar-ring absolute inset-0 rounded-full border-2 border-[var(--accent)]/70"
              style={{ animationDelay: `${i * 0.6}s` }}
            />
          ))}
        <span className="absolute inset-6 rounded-full bg-[var(--surface)] ring-1 ring-[var(--border)]" />
        <img
          src={ludoArt}
          alt=""
          className="relative h-32 w-32 rounded-full object-cover ring-4 ring-[var(--accent)]"
        />
        <span className="font-display absolute -bottom-2 rounded-full bg-[var(--accent)] px-4 py-1 text-lg font-extrabold text-[var(--on-accent)] shadow-lg">
          {foundName ? "VS" : `${secondsLeft}s`}
        </span>
      </div>

      <div className="mt-10 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3">
        <div className="rounded-3xl bg-[var(--surface2)] px-3 py-4 ring-2 ring-[var(--accent)]">
          <div className="mb-1.5 flex justify-center">
            <Avatar name={playerName} seed={[...playerName].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)} size={52} photoUrl={playerPhotoUrl} />
          </div>
          <p className="truncate font-display text-lg font-bold">{playerName}</p>
          <p className="text-xs font-semibold text-[var(--accent)]">YOU · READY</p>
        </div>
        <span className="font-display text-2xl font-extrabold text-[var(--accent)]">VS</span>
        <div
          className={`rounded-3xl px-3 py-4 ${foundName ? "bg-[var(--surface2)] ring-2 ring-green-400" : "bg-[var(--surface)]"}`}
        >
          {foundName && (
            <div className="mb-1.5 flex justify-center">
              <Avatar name={foundName} seed={foundAvatarSeed} size={52} photoUrl={foundPhotoUrl} />
            </div>
          )}
          <p className="truncate font-display text-lg font-bold">
            {foundName || "Searching…"}
          </p>
          <p className="text-xs font-semibold text-[var(--dim)]">
            {foundName ? "PLAYER 2 · READY" : "WAITING FOR PLAYER 2"}
          </p>
        </div>
      </div>

      {!foundName && (
        <>
          <div className="mt-6 h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface)]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#ffd600] to-[#ff9800] transition-all duration-1000 ease-linear"
              style={{ width: `${(secondsLeft / 10) * 100}%` }}
            />
          </div>
          <p className="mt-3 text-sm text-[var(--dim)]" role="status">
            Searching for a player at this amount… Stay on this screen — your
            match starts as soon as your opponent is found.
          </p>
          <button
            type="button"
            onClick={cancel}
            disabled={cancelling}
            className="font-display mt-6 w-full rounded-2xl bg-red-900/70 py-3.5 text-lg font-bold text-red-100 disabled:opacity-40"
          >
            {cancelling ? "Cancelling…" : "Cancel search (entry refunded)"}
          </button>
        </>
      )}
      {foundName && (
        <p className="mt-6 text-sm font-semibold text-green-300" role="status">
          Match starting for both players…
        </p>
      )}
    </div>
  );
}

function HomeView({
  data,
  onPlay,
  onResume,
  onCancel,
  flash,
}: {
  data: Data;
  onPlay: (game: "ludo" | "carrom") => void;
  onResume: (game: GameInfo) => void;
  onCancel: (game: GameInfo) => void;
  flash: (m: string) => void;
  refresh: () => void;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-2">
      <h1 className="font-display mb-3 text-center text-3xl font-extrabold tracking-tight">
        <span className="text-[var(--accent)]">Cash Win</span> Ludo
      </h1>
      {data.settings.notice && (
        <p className="mb-3 rounded-2xl bg-[var(--surface)] px-4 py-2.5 text-center text-[13px] text-[var(--dim)]">
          {data.settings.notice}
        </p>
      )}

      {/* Ludo one side, Carrom the other */}
      <div className="grid grid-cols-2 gap-3">
        <GameCard
          title="LUDO"
          subtitle="Play with friends, win real cash"
          art={ludoArt}
          alt="Ludo board with colorful pawns and a dice"
          onPlay={() => onPlay("ludo")}
        />
        <GameCard
          title="CARROM"
          subtitle="Strike, pocket & win real cash"
          art={carromArt}
          alt="Carrom board with coins and striker"
          onPlay={() => onPlay("carrom")}
        />
      </div>

      {data.settings.telegramLink && (
        <a
          href={data.settings.telegramLink}
          target="_blank"
          rel="noreferrer"
          className="mt-4 flex items-center gap-3 rounded-3xl bg-[#1d9bd8] p-4"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/25">
            <Send size={24} />
          </span>
          <span className="flex-1">
            <span className="block font-display text-lg font-bold leading-tight">Join Telegram</span>
            <span className="block text-sm text-white/85">To get all the latest news</span>
          </span>
          <span className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-[#1d9bd8]">
            Join now
          </span>
        </a>
      )}

      {data.myGames.length > 0 && (
        <section className="mt-6">
          <h3 className="font-display text-lg font-bold">Your live matches</h3>
          <div className="mt-2 space-y-2">
            {data.myGames.map((g) => (
              <div
                key={g.id}
                className="flex items-center gap-3 rounded-3xl bg-[var(--surface)] p-4"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface2)]">
                  <Trophy size={20} className="text-[var(--accent)]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display font-bold capitalize">
                    {g.game} · Prize {taka(g.prize)}
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    {g.status === "waiting"
                      ? "Searching for opponent…"
                      : `vs ${g.player1Id === data.player.id ? g.player2Name : g.player1Name}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onResume(g)}
                  className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)]"
                >
                  {g.status === "waiting" ? "Searching…" : "Resume"}
                </button>
                {g.status === "waiting" && (
                  <button
                    type="button"
                    aria-label={`Cancel ${g.game} search`}
                    onClick={() => onCancel(g)}
                    className="rounded-xl bg-red-900/60 px-3 py-2 text-sm font-bold text-red-200"
                  >
                    Cancel
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mt-6 rounded-3xl bg-gradient-to-br from-[#3b1470] to-[#2a0a4a] p-4 ring-1 ring-[var(--accent)]/50">
        <h3 className="font-display text-lg font-bold">
          Live 2-player match{" "}
          <span className="ml-1 rounded-full bg-red-600 px-2 py-0.5 align-middle text-[11px] font-extrabold">
            LIVE
          </span>
        </h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          No room code, no match code. Just tap the amount you want to play for —
          we search for another player at the same amount, and the match starts
          for both of you together.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onPlay("ludo")}
            className="font-display rounded-2xl bg-gradient-to-r from-[#ffd600] to-[#ff9800] py-3 font-extrabold text-[#2a1500]"
          >
            Play Ludo Live
          </button>
          <button
            type="button"
            onClick={() => onPlay("carrom")}
            className="font-display rounded-2xl bg-gradient-to-r from-[#ffd600] to-[#ff9800] py-3 font-extrabold text-[#2a1500]"
          >
            Play Carrom Live
          </button>
        </div>
      </section>

      <section className="mt-6 rounded-3xl bg-[var(--surface)] p-4">
        <h3 className="font-display font-bold">How to play</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-[var(--dim)]">
          <li>Add cash via bKash / Rocket / Nagad from the Add Cash tab.</li>
          <li>Choose Ludo, then tap the amount you want to play for.</li>
          <li>We search for another player at the same amount — no code needed.</li>
          <li>When a second player taps the same amount, the match starts for both together.</li>
          <li>The winner's prize goes into their wallet instantly. Withdraw anytime.</li>
        </ol>
        <button
          type="button"
          onClick={() => flash("Deposit, pick a table, and play live against a second player.")}
          className="mt-3 rounded-full bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold"
        >
          Need help?
        </button>
      </section>
    </div>
  );
}

function GameCard({
  title,
  subtitle,
  art,
  alt,
  onPlay,
}: {
  title: string;
  subtitle: string;
  art: string;
  alt: string;
  onPlay: () => void;
}) {
  return (
    <div className="overflow-hidden rounded-[26px] bg-[var(--surface)] ring-1 ring-[var(--border)]">
      <div className="relative">
        <img src={art} alt={alt} className="aspect-[4/3] w-full object-cover" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#1b0533] to-transparent px-3 pb-1 pt-10 text-center">
          <p
            className="font-display text-3xl font-extrabold tracking-wide text-[#ffb800] sm:text-4xl"
            style={{ textShadow: "0 2px 0 #b25f00, 0 4px 14px rgba(0,0,0,0.6)" }}
          >
            {title}
          </p>
        </div>
      </div>
      <p className="px-3 pt-2 text-center text-[13px] text-[var(--dim)]">{subtitle}</p>
      <div className="p-3">
        <button
          type="button"
          aria-label={`Play ${title} now`}
          onClick={onPlay}
          className="font-display flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#ffd600] to-[#ff9800] py-3 text-lg font-extrabold text-[#2a1500] shadow-lg"
        >
          Play Now <Play size={18} fill="currentColor" />
        </button>
      </div>
    </div>
  );
}

function bengaliNumber(n: number): string {
  return String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)] ?? d);
}

function TablesView({
  game,
  tables,
  balance,
  onBack,
  onFindMatch,
}: {
  game: "ludo" | "carrom";
  tables: MatchTable[];
  balance: number;
  onBack: () => void;
  onFindMatch: (table: MatchTable) => void;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-2">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to home"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface2)]"
        >
          <ArrowLeft size={20} />
        </button>
        <img
          src={ludoArt}
          alt=""
          className="h-12 w-12 rounded-2xl object-cover"
        />
        <div>
          <h2 className="font-display text-xl font-bold leading-tight capitalize">
            {game} Table
          </h2>
          <p className="text-sm text-[var(--dim)]">Battle &amp; Tournament</p>
        </div>
        <span className="ml-auto rounded-full bg-[#00a651] px-3 py-1.5 font-display text-sm font-extrabold">
          {taka(balance)}
        </span>
      </div>

      <p className="mt-4 rounded-2xl bg-[var(--surface)] px-4 py-3 text-center text-sm text-[var(--dim)]">
        Tap the amount you want to play for. We search for another player at
        the same amount — no code needed.
        <br />
        প্রতিটা টেবিলের উপরে এখন কতজন সার্চ করছে আর কতজন খেলছে, লাইভ দেখাচ্ছে।
      </p>

      <div className="mt-6 space-y-5">
        {tables.map((t) => {
          const gold = t.name.toLowerCase().includes("gold");
          const afford = balance >= t.entryFee;
          return (
            <div key={t.id}>
              {/* Above every table, always shown: the real live counts
                  of players searching at this table and playing at it
                  right now (refreshed every few seconds). */}
              <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
                <span className="rounded-full bg-gradient-to-r from-red-600 to-red-500 px-3.5 py-1 text-[13px] font-bold shadow-lg ring-1 ring-white/40">
                  {t.name}
                </span>
                <span
                  className="ml-auto flex items-center gap-1.5 rounded-full bg-[#00a651] px-3 py-1 text-[13px] font-bold shadow-lg ring-1 ring-white/40"
                  aria-label={`${t.searchingPlayers} players searching and ${t.playingPlayers} players playing at this table now`}
                >
                  <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                  <Users size={14} />
                  সার্চ করছে {bengaliNumber(t.searchingPlayers)} জন · খেলছে{" "}
                  {bengaliNumber(t.playingPlayers)} জন
                </span>
              </div>
              <div
                className={`overflow-hidden rounded-3xl p-4 ${
                  gold
                    ? "bg-gradient-to-br from-[#8a6d00] to-[#b8860b] ring-2 ring-[#ffd600]"
                    : "bg-gradient-to-br from-[#3b1470] to-[#2a0a4a] ring-1 ring-[var(--border)]"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-medium text-orange-200">1st Prize</p>
                    <p
                      className="font-display text-4xl font-extrabold leading-tight"
                      style={{ textShadow: "0 2px 0 rgba(0,0,0,0.35)" }}
                    >
                      {takaShort(t.prize)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Play live ${t.name} for ${taka(t.entryFee)} — search for opponent`}
                    onClick={() => onFindMatch(t)}
                    className="rounded-2xl bg-gradient-to-b from-white to-[#ffe9a8] px-6 py-3 font-display text-lg font-extrabold text-[#1b0533] shadow-[0_4px_18px_rgba(255,184,0,0.45)] ring-2 ring-[var(--accent)] active:scale-95"
                  >
                    {takaShort(t.entryFee)}
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <Users size={16} /> 2 Players
                    <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold">
                      LIVE
                    </span>
                  </span>
                  <span className="text-sm font-medium text-orange-200">{t.tagline}</span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Find live opponent at ${t.name}`}
                    onClick={() => onFindMatch(t)}
                    className="font-display flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#ffd600] to-[#ff9800] py-2.5 font-extrabold text-[#2a1500] active:scale-[0.98]"
                  >
                    <Play size={17} fill="currentColor" /> Play Live — Find Player
                  </button>
                </div>
                {!afford && (
                  <p className="mt-2 text-xs font-semibold text-red-200">
                    Balance is low for this table — deposit from Add Cash first.
                  </p>
                )}
              </div>
            </div>
          );
        })}
        {tables.length === 0 && (
          <p className="rounded-3xl bg-[var(--surface)] p-5 text-center text-sm text-[var(--dim)]">
            No tables available right now.
          </p>
        )}
      </div>
    </div>
  );
}

function MethodPicker({
  method,
  setMethod,
  settings,
}: {
  method: "bkash" | "rocket" | "nagad";
  setMethod: (m: "bkash" | "rocket" | "nagad") => void;
  settings: Data["settings"];
}) {
  const methods = [
    { id: "bkash" as const, label: "bKash", logo: bkashLogo, number: settings.bkashNumber },
    { id: "nagad" as const, label: "Nagad", logo: nagadLogo, number: settings.nagadNumber },
    { id: "rocket" as const, label: "Rocket", logo: rocketLogo, number: settings.rocketNumber },
  ];
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Select payment method">
      {methods.map((m) => (
        <button
          key={m.id}
          type="button"
          aria-label={`Select ${m.label}`}
          aria-pressed={method === m.id}
          onClick={() => setMethod(m.id)}
          className={`flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl bg-white px-2 py-3 text-[#24103f] transition ${
            method === m.id
              ? "ring-4 ring-[var(--accent)]"
              : "opacity-75 ring-1 ring-white/20"
          }`}
        >
          <img
            src={m.logo}
            alt={`${m.label} logo`}
            className="h-11 w-full object-contain"
          />
          <span className="font-display text-sm font-extrabold">{m.label}</span>
        </button>
      ))}
    </div>
  );
}

function AddCashView({
  data,
  flash,
  refresh,
}: {
  data: Data;
  flash: (m: string) => void;
  refresh: () => void;
}) {
  const [method, setMethod] = useState<"bkash" | "rocket" | "nagad">("bkash");
  const [amount, setAmount] = useState("");
  const [sender, setSender] = useState(data.player.phone);
  const [trxId, setTrxId] = useState("");
  const number =
    method === "bkash"
      ? data.settings.bkashNumber
      : method === "rocket"
        ? data.settings.rocketNumber
        : data.settings.nagadNumber;
  const copyNumber = async () => {
    if (!number) return;
    try {
      await navigator.clipboard.writeText(number);
      flash(`${methodLabel(method)} number copied.`);
    } catch {
      flash("Copy failed. Please long-press the number to copy it.");
    }
  };
  const submit = useMutation({
    mutationFn: () =>
      api.requestDeposit({
        playerId: data.player.id,
        amountTaka: Number(amount),
        method,
        accountNumber: sender,
        trxId,
      }),
    onSuccess: () => {
      refresh();
      setAmount("");
      setTrxId("");
      flash("Deposit request sent! Admin will approve and add the money.");
    },
    onError: (e) => flash(e instanceof Error ? e.message : "Deposit failed"),
  });
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-2">
      <h2 className="font-display text-2xl font-extrabold">Add Cash</h2>
      <p className="text-sm text-[var(--dim)]">
        Minimum deposit {taka(data.settings.minDeposit * 100)} · Balance {taka(data.player.balance)}
      </p>
      <div className="mt-4 rounded-3xl bg-[var(--surface)] p-4">
        <h3 className="font-display text-lg font-bold">কিভাবে ডিপোজিট করবেন</h3>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-[var(--dim)]">
          <li>প্রথমে <span className="font-semibold text-white">bKash / Nagad / Rocket</span> সিলেক্ট করুন।</li>
          <li>নিচের <span className="font-semibold text-white">Send Money</span> নম্বরটি কপি বাটনে চাপ দিয়ে কপি করুন।</li>
          <li>যেকোনো নম্বর থেকে ওই নম্বরে <span className="font-semibold text-white">Send Money</span> করুন।</li>
          <li>ডিপোজিটের পরিমাণ ও <span className="font-semibold text-white">Transaction ID (TrxID)</span> লিখুন। সেন্ডার নম্বর দেওয়া বাধ্যতামূলক নয়।</li>
          <li><span className="font-semibold text-white">Submit Deposit</span> চাপুন — রিকোয়েস্ট অ্যাডমিনের কাছে যাবে, অ্যাডমিন অ্যাপ্রুভ করলেই টাকা ব্যালেন্সে যোগ হবে।</li>
        </ol>
        <div className="mt-4">
          <MethodPicker method={method} setMethod={setMethod} settings={data.settings} />
        </div>
        <div className="mt-4 rounded-2xl bg-[#1b0533] p-4 text-center">
          <p className="text-xs text-[var(--dim)]">
            Send money to this {methodLabel(method)} number (Personal)
          </p>
          {number ? (
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <span className="font-display text-2xl font-extrabold tracking-wide">{number}</span>
              <button
                type="button"
                aria-label={`Copy ${methodLabel(method)} send money number`}
                onClick={() => void copyNumber()}
                className="flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 text-sm font-extrabold text-[var(--on-accent)]"
              >
                <Copy size={16} /> Copy number
              </button>
            </div>
          ) : (
            <p className="mt-1 text-sm font-semibold text-orange-300">
              Admin has not set the {methodLabel(method)} number yet. Please contact admin.
            </p>
          )}
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2">
          {[50, 100, 200, 500].map((v) => (
            <button
              key={v}
              type="button"
              aria-label={`Deposit ${v} taka`}
              onClick={() => setAmount(String(v))}
              className={`rounded-xl py-2.5 font-display font-bold ${
                amount === String(v) ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--surface2)]"
              }`}
            >
              ৳{v}
            </button>
          ))}
        </div>
        <div className="mt-4 space-y-3">
          <div>
            <label className={labelCls} htmlFor="dep-amount">Amount ৳</label>
            <input {...FIELDS.requestDeposit.amountTaka} id="dep-amount" type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} placeholder="100" />
          </div>
          <div>
            <label className={labelCls} htmlFor="dep-sender">Sender number (optional — any number)</label>
            <input {...FIELDS.requestDeposit.accountNumber} id="dep-sender" value={sender} onChange={(e) => setSender(e.target.value)} className={inputCls} placeholder="Any number you sent from" inputMode="tel" autoComplete="tel" />
          </div>
          <div>
            <label className={labelCls} htmlFor="dep-trx">Transaction ID (TrxID)</label>
            <input {...FIELDS.requestDeposit.trxId} id="dep-trx" value={trxId} onChange={(e) => setTrxId(e.target.value)} className={inputCls} placeholder="e.g. 9HX7K2LMNP" />
          </div>
          <button
            type="button"
            disabled={!amount || !trxId || !number || submit.isPending}
            onClick={() => submit.mutate()}
            className="font-display flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#ffd600] to-[#ff9800] py-3.5 text-lg font-extrabold text-[#2a1500] disabled:opacity-40"
          >
            <ArrowDownToLine size={20} /> Submit Deposit
          </button>
          <p className="text-center text-xs text-[var(--dim)]">
            Deposit can be sent from any number. Just submit the amount and TrxID — admin will check and approve it.
          </p>
        </div>
      </div>
    </div>
  );
}

function WalletView({
  data,
  flash,
  refresh,
  onAddCash,
}: {
  data: Data;
  flash: (m: string) => void;
  refresh: () => void;
  onAddCash: () => void;
}) {
  const [method, setMethod] = useState<"bkash" | "rocket" | "nagad">("bkash");
  const [amount, setAmount] = useState("");
  const submit = useMutation({
    mutationFn: () =>
      api.requestWithdraw({
        playerId: data.player.id,
        amountTaka: Number(amount),
        method,
      }),
    onSuccess: () => {
      refresh();
      setAmount("");
      flash("Withdraw request sent! The amount has been held from your balance.");
    },
    onError: (e) => flash(e instanceof Error ? e.message : "Withdraw failed"),
  });
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-2">
      <h2 className="font-display text-2xl font-extrabold">Wallet</h2>
      <div className="mt-3 rounded-[28px] bg-gradient-to-br from-[#3b1470] to-[#5e35b1] p-5">
        <p className="text-sm text-[var(--dim)]">Current balance</p>
        <p className="font-display text-5xl font-extrabold">{taka(data.player.balance)}</p>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Wins {data.player.wins} · Losses {data.player.losses}
        </p>
        <button
          type="button"
          onClick={onAddCash}
          className="font-display mt-4 rounded-2xl bg-[var(--accent)] px-5 py-2.5 font-bold text-[var(--on-accent)]"
        >
          + Add Cash
        </button>
      </div>

      <div className="mt-4 rounded-3xl bg-[var(--surface)] p-4">
        <h3 className="font-display text-lg font-bold">Withdraw money</h3>
        <p className="text-xs text-[var(--dim)]">
          Minimum withdraw {taka(data.settings.minWithdraw * 100)}
        </p>
        <h4 className="font-display mt-4 font-bold">কিভাবে উইথড্র করবেন</h4>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-[var(--dim)]">
          <li>কত টাকা উইথড্র করবেন, সেই <span className="font-semibold text-white">পরিমাণ</span> লিখুন।</li>
          <li><span className="font-semibold text-white">bKash / Nagad / Rocket</span> সিলেক্ট করুন।</li>
          <li>টাকা শুধু আপনার <span className="font-semibold text-white">রেজিস্ট্রেশন করা নম্বরেই</span> যাবে — অন্য কোনো নম্বরে উইথড্র হবে না।</li>
          <li><span className="font-semibold text-white">Request Withdraw</span> চাপ দিলেই টাকাটা সাথে সাথে অ্যাকাউন্ট থেকে কেটে <span className="font-semibold text-white">হোল্ড</span> হয়ে যাবে।</li>
          <li>অ্যাডমিন অ্যাপ্রুভ করলে টাকাটা কাটাই থাকবে এবং রেজিস্ট্রেশন করা নম্বরে পাঠানো হবে। অ্যাডমিন রিজেক্ট করলে হোল্ড করা টাকা সাথে সাথে আপনার অ্যাকাউন্টে ফেরত যাবে।</li>
        </ol>
        <div className="mt-3">
          <MethodPicker method={method} setMethod={setMethod} settings={data.settings} />
        </div>
        <div className="mt-3 space-y-3">
          <div>
            <label className={labelCls} htmlFor="wd-amount">Amount ৳</label>
            <input {...FIELDS.requestWithdraw.amountTaka} id="wd-amount" type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} placeholder="100" />
          </div>
          <div className="rounded-2xl bg-[#1b0533] p-3.5 ring-1 ring-[var(--border)]">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--dim)]">
              <Lock size={14} className="text-[var(--accent)]" />
              Registered {methodLabel(method)} number (locked)
            </p>
            <p className="font-display mt-1 text-xl font-extrabold tracking-wide">
              {data.player.phone || "No registered number"}
            </p>
            <p className="mt-1 text-xs text-[var(--dim)]">
              Withdraw money will be sent only to this registration number.
            </p>
          </div>
          <button
            type="button"
            disabled={!amount || !data.player.phone || submit.isPending}
            onClick={() => submit.mutate()}
            className="font-display flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#ffd600] to-[#ff9800] py-3.5 text-lg font-extrabold text-[#2a1500] disabled:opacity-40"
          >
            <ArrowUpFromLine size={20} /> Request Withdraw
          </button>
        </div>
      </div>

      <h3 className="font-display mt-6 text-lg font-bold">Transaction history</h3>
      <div className="mt-2 space-y-2">
        {data.transactions.map((t) => (
          <div key={t.id} className="flex items-center gap-3 rounded-3xl bg-[var(--surface)] p-4">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                t.type === "deposit" || t.type === "win" || t.type === "refund"
                  ? "bg-green-900/70 text-green-300"
                  : "bg-orange-900/70 text-orange-300"
              }`}
            >
              {t.type === "withdraw" || t.type === "entry" ? (
                <ArrowUpFromLine size={18} />
              ) : (
                <ArrowDownToLine size={18} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display font-bold capitalize">
                {t.type}
                {t.method ? ` · ${methodLabel(t.method)}` : ""}
              </p>
              <p className="truncate text-xs text-[var(--dim)]">
                {t.note || t.accountNumber}
                {t.trxId ? ` · TrxID ${t.trxId}` : ""} · {new Date(t.createdAt).toLocaleString()}
              </p>
            </div>
            <div className="text-right">
              <p className="font-display font-extrabold">{taka(Math.abs(t.amount))}</p>
              <p
                className={`text-[11px] font-bold uppercase ${
                  t.status === "approved"
                    ? "text-green-400"
                    : t.status === "pending"
                      ? "text-orange-300"
                      : "text-red-400"
                }`}
              >
                {t.status}
              </p>
            </div>
          </div>
        ))}
        {data.transactions.length === 0 && (
          <p className="rounded-3xl bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
            No transactions yet. Deposit to start playing.
          </p>
        )}
      </div>
    </div>
  );
}

function ReferralsView({ data, flash }: { data: Data; flash: (m: string) => void }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-2">
      <h2 className="font-display text-2xl font-extrabold">Referrals</h2>
      <div className="mt-3 rounded-[28px] bg-gradient-to-br from-[#3b1470] to-[#5e35b1] p-5 text-center">
        <Megaphone className="mx-auto text-[var(--accent)]" size={40} />
        <p className="mt-2 text-sm text-[var(--dim)]">
          Invite friends! Both of you get{" "}
          <span className="font-bold text-white">{taka(data.settings.referralBonus * 100)}</span>{" "}
          bonus when they register with your code.
        </p>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-[var(--dim)]">
          Your referral code
        </p>
        <div className="mt-1 flex items-center justify-center gap-2">
          <span className="font-display text-4xl font-extrabold tracking-widest text-[var(--accent)]">
            {data.player.referralCode}
          </span>
          <button
            type="button"
            aria-label="Copy referral code"
            onClick={() => {
              void navigator.clipboard?.writeText(data.player.referralCode);
              flash("Referral code copied.");
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface2)]"
          >
            <Copy size={17} />
          </button>
        </div>
      </div>
      <p className="mt-4 rounded-3xl bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
        Share this code with your friends. When they register and enter your code,
        the bonus is added to both wallets instantly.
      </p>
    </div>
  );
}

function ProfileView({
  data,
  flash,
  refresh,
  onLogout,
}: {
  data: Data;
  flash: (m: string) => void;
  refresh: () => void;
  onLogout: () => void;
}) {
  const [username, setUsername] = useState(data.player.username || data.player.name);
  const [phone, setPhone] = useState(data.player.phone);
  const [email, setEmail] = useState(data.player.email);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);

  // Pick a photo from the phone, centre-crop it square and shrink it
  // before uploading so it loads fast everywhere it is shown.
  const onPhotoChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      flash("Please choose a photo (image file).");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      flash("That photo is too large. Please choose a smaller photo.");
      return;
    }
    setPhotoBusy(true);
    const previewUrl = URL.createObjectURL(file);
    setPhotoPreview(previewUrl);
    try {
      const bitmap = await createImageBitmap(file);
      const side = Math.min(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) throw new Error("no canvas");
      ctx2d.drawImage(
        bitmap,
        (bitmap.width - side) / 2,
        (bitmap.height - side) / 2,
        side,
        side,
        0,
        0,
        512,
        512,
      );
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.85),
      );
      if (!blob) throw new Error("no blob");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      await api.updateProfilePhoto({
        playerId: data.player.id,
        dataBase64: btoa(binary),
        mimeType: "image/jpeg",
      });
      refresh();
      flash("Profile photo updated.");
    } catch (err) {
      flash(
        err instanceof Error && err.message && !["no canvas", "no blob"].includes(err.message)
          ? err.message
          : "That photo could not be used. Please choose another photo.",
      );
    } finally {
      setPhotoBusy(false);
      setPhotoPreview("");
      URL.revokeObjectURL(previewUrl);
    }
  };

  const removePhoto = useMutation({
    mutationFn: () => api.removeProfilePhoto({ playerId: data.player.id }),
    onSuccess: () => {
      refresh();
      flash("Profile photo removed.");
    },
    onError: (e) => flash(e instanceof Error ? e.message : "Could not remove photo"),
  });
  const save = useMutation({
    mutationFn: () =>
      api.updateProfile({ playerId: data.player.id, username, phone, email }),
    onSuccess: () => {
      refresh();
      flash("Profile saved.");
    },
    onError: (e) => flash(e instanceof Error ? e.message : "Could not save profile"),
  });
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-2">
      <h2 className="font-display text-2xl font-extrabold">Profile</h2>
      <div className="mt-3 rounded-3xl bg-[var(--surface)] p-4">
        <div className="flex items-center gap-3">
          <div className="relative shrink-0">
            <Avatar
              name={data.player.name}
              seed={[...data.player.name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)}
              size={72}
              photoUrl={photoPreview || data.player.photoUrl}
            />
            <button
              type="button"
              aria-label={data.player.photoUrl ? "Change profile photo" : "Add profile photo"}
              disabled={photoBusy}
              onClick={() => photoInputRef.current?.click()}
              className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] shadow-lg ring-2 ring-[var(--surface)] disabled:opacity-50"
            >
              <Camera size={16} />
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              aria-label="Choose profile photo"
              className="hidden"
              onChange={(e) => void onPhotoChosen(e)}
            />
          </div>
          <div className="min-w-0">
            <p className="truncate font-display text-xl font-bold">{data.player.name}</p>
            <p className="text-sm text-[var(--dim)]">
              Balance {taka(data.player.balance)} · Wins {data.player.wins} · Losses{" "}
              {data.player.losses}
            </p>
            <p className="text-sm text-[var(--dim)]">
              {data.player.username ? `@${data.player.username} · ` : ""}Referral code: {data.player.referralCode}
            </p>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            disabled={photoBusy}
            onClick={() => photoInputRef.current?.click()}
            className="font-display flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--surface2)] py-2.5 font-bold disabled:opacity-50"
          >
            <Camera size={17} className="text-[var(--accent)]" />
            {photoBusy
              ? "Uploading photo…"
              : data.player.photoUrl
                ? "Change photo"
                : "Add profile photo"}
          </button>
          {data.player.photoUrl && (
            <button
              type="button"
              disabled={photoBusy || removePhoto.isPending}
              onClick={() => removePhoto.mutate()}
              className="font-display flex items-center justify-center gap-2 rounded-2xl bg-red-900/70 px-4 py-2.5 font-bold text-red-100 disabled:opacity-50"
            >
              <Trash2 size={16} /> Remove
            </button>
          )}
        </div>
        <div className="mt-4 space-y-3">
          <div>
            <label className={labelCls} htmlFor="prof-username">Username</label>
            <input {...FIELDS.updateProfile.username} id="prof-username" value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} placeholder="Choose a username" autoComplete="username" />
          </div>
          <div>
            <label className={labelCls} htmlFor="prof-phone">Registered phone number (withdrawals go here)</label>
            <input {...FIELDS.updateProfile.phone} id="prof-phone" value={phone} onChange={(e) => setPhone(e.target.value)} readOnly={Boolean(data.player.phone)} className={`${inputCls} ${data.player.phone ? "opacity-70" : ""}`} placeholder="01XXXXXXXXX" inputMode="tel" autoComplete="tel" />
            {data.player.phone && (
              <p className="mt-1 text-xs text-[var(--dim)]">
                This number is locked because withdrawals are sent only to your registration number. Contact admin if you lost it.
              </p>
            )}
          </div>
          <div>
            <label className={labelCls} htmlFor="prof-email">Email (for forgot password)</label>
            <input {...FIELDS.updateProfile.email} id="prof-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="you@example.com" autoComplete="email" />
          </div>
          <button
            type="button"
            disabled={!username.trim() || !phone.trim() || !email.trim() || save.isPending}
            onClick={() => save.mutate()}
            className="font-display w-full rounded-2xl bg-[var(--accent)] py-3 font-bold text-[var(--on-accent)] disabled:opacity-40"
          >
            Save profile
          </button>
        </div>
      </div>


      <div className="mt-4 rounded-3xl bg-[var(--surface)] p-4">
        <h3 className="font-display text-lg font-bold">Your account</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Username: <span className="font-semibold text-white">{data.player.username || "—"}</span>
          {" · "}Phone: <span className="font-semibold text-white">{data.player.phone || "—"}</span>
          {" · "}Email: <span className="font-semibold text-white">{data.player.email || "—"}</span>
        </p>
        <p className="mt-1 text-xs text-[var(--dim)]">
          Logging out does not delete anything — your balance, wins and losses stay
          saved in this account. Log in again with your username, phone number or
          email and password. If you forget the password, use only your registered
          email on the login screen to request a reset code.
        </p>
        <button
          type="button"
          onClick={onLogout}
          className="font-display mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-red-900/70 py-3 font-bold text-red-100"
        >
          <LogOut size={18} /> Logout
        </button>
      </div>
    </div>
  );
}
