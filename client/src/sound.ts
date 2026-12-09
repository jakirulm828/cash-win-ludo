// Casino-style game sounds, synthesized with WebAudio — no audio files.
// Every call is best-effort: browsers only allow audio after a user tap,
// which is exactly when these fire (roll, shoot, move).

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(
  freq: number,
  start: number,
  dur: number,
  type: OscillatorType = "sine",
  vol = 0.16,
  slideTo?: number,
) {
  const ac = audio();
  if (!ac) return;
  const t0 = ac.currentTime + start;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(start: number, dur: number, vol = 0.12, freq = 1800) {
  const ac = audio();
  if (!ac) return;
  const t0 = ac.currentTime + start;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = freq;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start(t0);
}

/** Dice rattling while it tumbles round and round, then landing.
 *  Timed to the ~1.05s dice spin in LudoGame: rattles spread across
 *  the tumble, with the landing thud as the throw shows. */
export function playDiceRoll() {
  for (let i = 0; i < 11; i++) noise(i * 0.085, 0.05, 0.1, 1400 + Math.random() * 900);
  noise(0.98, 0.09, 0.16, 700);
  tone(180, 0.98, 0.12, "triangle", 0.12);
}

/** Excited chime when a 6 lands. */
export function playSix() {
  [880, 1108, 1318, 1760].forEach((f, i) => tone(f, i * 0.07, 0.22, "triangle", 0.16));
  noise(0, 0.25, 0.05, 5200);
}

/** Pawn hopping across the board. */
export function playPawnMove() {
  tone(520, 0, 0.09, "sine", 0.14, 780);
  tone(780, 0.09, 0.1, "sine", 0.12, 1040);
  noise(0, 0.05, 0.06, 2400);
}

/** One small hop as a pawn steps cell by cell across the board. */
export function playPawnStep() {
  tone(640, 0, 0.07, "sine", 0.1, 920);
  noise(0, 0.035, 0.045, 2600);
}

/** Capturing an opponent pawn. */
export function playCapture() {
  tone(220, 0, 0.16, "square", 0.1, 110);
  noise(0, 0.14, 0.14, 900);
  [660, 880].forEach((f, i) => tone(f, 0.1 + i * 0.07, 0.16, "triangle", 0.13));
}

/** Striker flicked. */
export function playShoot() {
  noise(0, 0.08, 0.16, 2600);
  tone(340, 0, 0.1, "triangle", 0.1, 620);
}

/** Coins clacking together; vol scales with impact. */
export function playCoinHit(strength = 0.5) {
  const v = Math.min(0.18, 0.04 + strength * 0.14);
  noise(0, 0.045, v, 3200 + Math.random() * 1200);
  tone(2100 + Math.random() * 500, 0, 0.05, "sine", v * 0.6);
}

/** Coin dropping into a pocket. */
export function playPocket(queen = false) {
  tone(queen ? 1180 : 880, 0, 0.14, "sine", 0.16, queen ? 1760 : 1320);
  noise(0.02, 0.1, 0.1, 1100);
  if (queen) [1318, 1568, 2093].forEach((f, i) => tone(f, 0.08 + i * 0.07, 0.2, "triangle", 0.14));
}

/** Opponent found — match starting. */
export function playMatchFound() {
  [587, 880, 1174].forEach((f, i) => tone(f, i * 0.09, 0.24, "triangle", 0.15));
}

/** Winner fanfare with coin sparkle. */
export function playWin() {
  const melody = [523, 659, 784, 1046, 784, 1046, 1318, 1568];
  melody.forEach((f, i) => tone(f, i * 0.13, 0.3, "triangle", 0.17));
  [1046, 1318, 1568, 2093].forEach((f) => tone(f, 1.05, 0.7, "sine", 0.1));
  for (let i = 0; i < 10; i++) {
    noise(0.15 + i * 0.11, 0.06, 0.05, 4800 + Math.random() * 2000);
    tone(2400 + Math.random() * 1400, 0.15 + i * 0.11, 0.08, "sine", 0.05);
  }
}

/** Gentle losing tone. */
export function playLose() {
  [392, 349, 311, 262].forEach((f, i) => tone(f, i * 0.16, 0.28, "sine", 0.12));
}
