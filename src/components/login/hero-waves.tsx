/** Gelombang statis pada panel login. */
const WAVES = [
  {
    d: "M0 190C240 130 480 130 720 190S1200 250 1440 190V320H0Z",
    className: "login-wave-fill-1",
  },
  {
    d: "M0 220C240 170 480 170 720 220S1200 270 1440 220V320H0Z",
    className: "login-wave-fill-2",
  },
  {
    d: "M0 250C240 215 480 215 720 250S1200 285 1440 250V320H0Z",
    className: "login-wave-fill-3",
  },
];

const LINES = [
  {
    d: "M0 150C240 100 480 100 720 150S1200 200 1440 150",
    className: "login-wave-line",
  },
  {
    d: "M0 120C240 160 480 160 720 120S1200 80 1440 120",
    className: "login-wave-line",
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
          viewBox="0 0 1440 320"
          preserveAspectRatio="none"
          className={`absolute inset-y-0 left-0 h-full w-full ${wave.className}`}
        >
          <path d={wave.d} />
        </svg>
      ))}
    </div>
  );
}
