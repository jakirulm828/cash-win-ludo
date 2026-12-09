import { useMemo } from "react";
import { Trophy } from "lucide-react";
import { taka } from "./shared";

const COLORS = ["#ffb800", "#ffd600", "#e53935", "#43a047", "#1e88e5", "#ff4081", "#ffffff"];

/** Casino winner celebration: confetti + falling gold coins over the result. */
export function WinCelebration({ prize }: { prize: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => {
        const rand = (seed: number) => {
          const x = Math.sin(seed * 999 + i * 131) * 10000;
          return x - Math.floor(x);
        };
        return {
          left: rand(1) * 100,
          delay: rand(2) * 1.6,
          duration: 2.4 + rand(3) * 1.8,
          size: 6 + rand(4) * 8,
          color: COLORS[i % COLORS.length] ?? "#ffb800",
          round: i % 3 === 0,
          drift: (rand(5) - 0.5) * 90,
        };
      }),
    [],
  );
  const coins = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => {
        const rand = (seed: number) => {
          const x = Math.sin(seed * 777 + i * 57) * 10000;
          return x - Math.floor(x);
        };
        return {
          left: 4 + rand(1) * 92,
          delay: rand(2) * 1.2,
          duration: 1.8 + rand(3) * 1.2,
          size: 18 + rand(4) * 16,
        };
      }),
    [],
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden="true">
      {pieces.map((p, i) => (
        <span
          key={`c${i}`}
          className="confetti-piece"
          style={
            {
              left: `${p.left}%`,
              width: p.size,
              height: p.round ? p.size : p.size * 0.45,
              background: p.color,
              borderRadius: p.round ? "50%" : 2,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              "--drift": `${p.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
      {coins.map((c, i) => (
        <span
          key={`coin${i}`}
          className="coin-piece"
          style={{
            left: `${c.left}%`,
            width: c.size,
            height: c.size,
            animationDelay: `${c.delay}s`,
            animationDuration: `${c.duration}s`,
          }}
        >
          ৳
        </span>
      ))}
      <div className="absolute inset-x-0 top-[16%] flex flex-col items-center px-6 text-center">
        <span className="win-pop flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-b from-[#ffe082] to-[#ff9800] shadow-[0_0_60px_rgba(255,184,0,0.85)] ring-4 ring-white/70">
          <Trophy size={52} className="text-[#5d3500]" />
        </span>
        <p
          className="win-pop font-display mt-4 text-5xl font-extrabold tracking-wide text-[#ffd600]"
          style={{ textShadow: "0 3px 0 #b25f00, 0 8px 28px rgba(0,0,0,0.7)", animationDelay: "0.12s" }}
        >
          YOU WIN!
        </p>
        <p
          className="win-pop font-display mt-1 text-3xl font-extrabold text-white"
          style={{ textShadow: "0 2px 14px rgba(0,0,0,0.8)", animationDelay: "0.24s" }}
        >
          {taka(prize)}
        </p>
        <p className="win-pop mt-1 text-sm font-semibold text-white/90" style={{ animationDelay: "0.36s" }}>
          Prize added to your wallet instantly
        </p>
      </div>
    </div>
  );
}
