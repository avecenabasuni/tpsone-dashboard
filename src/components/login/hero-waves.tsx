/**
 * Gelombang dekoratif di panel login. Tiap lapis berisi dua periode identik
 * selebar 200%, digeser -50% dalam loop, jadi sambungannya tidak terlihat.
 */
const WAVES = [
  {
    d: "M0 190C240 130 480 130 720 190S1200 250 1440 190S1920 130 2160 190S2640 250 2880 190V320H0Z",
    className: "login-wave login-wave-fill-1 [--wave-duration:38s]",
  },
  {
    d: "M0 220C240 170 480 170 720 220S1200 270 1440 220S1920 170 2160 220S2640 270 2880 220V320H0Z",
    className: "login-wave login-wave-fill-2 [--wave-duration:27s]",
  },
  {
    d: "M0 250C240 215 480 215 720 250S1200 285 1440 250S1920 215 2160 250S2640 285 2880 250V320H0Z",
    className: "login-wave login-wave-fill-3 [--wave-duration:19s]",
  },
];

const LINES = [
  {
    d: "M0 150C240 100 480 100 720 150S1200 200 1440 150S1920 100 2160 150S2640 200 2880 150",
    className: "login-wave login-wave-line [--wave-duration:46s]",
  },
  {
    d: "M0 120C240 160 480 160 720 120S1200 80 1440 120S1920 160 2160 120S2640 80 2880 120",
    className: "login-wave login-wave-line [--wave-duration:58s]",
  },
];

export function HeroWaves() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[clamp(120px,32%,340px)] overflow-hidden"
    >
      {[...LINES, ...WAVES].map((wave) => (
        <svg
          key={wave.d}
          aria-hidden="true"
          viewBox="0 0 2880 320"
          preserveAspectRatio="none"
          className={`absolute inset-y-0 left-0 h-full w-[200%] ${wave.className}`}
        >
          <path d={wave.d} />
        </svg>
      ))}
    </div>
  );
}
