const GRADIENTS: [string, string][] = [
  ["#e53935", "#8e0000"],
  ["#1e88e5", "#0d2a6b"],
  ["#43a047", "#14532d"],
  ["#fb8c00", "#7c2d12"],
  ["#8e24aa", "#3b0764"],
  ["#00acc1", "#164e63"],
  ["#d81b60", "#500724"],
  ["#3949ab", "#111827"],
  ["#00897b", "#042f2e"],
  ["#c0ca33", "#3f6212"],
  ["#6d4c41", "#292524"],
  ["#5e35b1", "#1e1b4b"],
];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + second).toUpperCase();
}

/** Profile picture: the player's uploaded photo when they have one,
 * otherwise a colorful gradient disc with their initials. */
export function Avatar({
  name,
  seed,
  size = 44,
  photoUrl = "",
}: {
  name: string;
  seed: number;
  size?: number;
  photoUrl?: string;
}) {
  if (photoUrl) {
    return (
      <span
        className="relative inline-flex shrink-0 overflow-hidden rounded-full ring-2 ring-white/40"
        style={{ width: size, height: size }}
      >
        <img src={photoUrl} alt="" className="h-full w-full object-cover" />
        <span className="absolute bottom-0 right-0 h-[26%] w-[26%] rounded-full border-2 border-[#1b0533] bg-green-500" />
      </span>
    );
  }
  const pair = GRADIENTS[Math.abs(seed) % GRADIENTS.length] ?? GRADIENTS[0];
  const [from, to] = pair ?? ["#5e35b1", "#1e1b4b"];
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-display font-extrabold text-white ring-2 ring-white/40"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(11, Math.round(size * 0.36)),
        background: `radial-gradient(circle at 32% 26%, rgba(255,255,255,0.55), transparent 46%), linear-gradient(145deg, ${from}, ${to})`,
        textShadow: "0 1px 3px rgba(0,0,0,0.55)",
      }}
    >
      {initials(name)}
      <span className="absolute bottom-0 right-0 h-[26%] w-[26%] rounded-full border-2 border-[#1b0533] bg-green-500" />
    </span>
  );
}
