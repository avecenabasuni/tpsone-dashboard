/**
 * Garis aliran dekoratif di deck dashboard: dua berkas kurva tipis yang
 * menyilang seperti pita, statis (gerak di deck hanya milik data). Hanya
 * dekorasi: tersembunyi dari pembaca layar, tidak menangkap klik, dan tidak
 * tampil di layar sempit (kurva jadi terlalu rapat).
 */
const LINES_PER_RIBBON = 12;

function ribbon(baseY: number, lift: number, spread: number): string[] {
  return Array.from({ length: LINES_PER_RIBBON }, (_, index) => {
    const t = index / (LINES_PER_RIBBON - 1);
    const y = baseY + t * spread;
    const crest = y - lift * (1 - t * 0.55);
    const trough = y + lift * 0.7 * (0.4 + t * 0.6);
    return `M0 ${y.toFixed(1)}C260 ${crest.toFixed(1)} 520 ${trough.toFixed(1)} 760 ${(y - lift * 0.25).toFixed(1)}S1080 ${(crest + spread * 0.4).toFixed(1)} 1200 ${(y - lift * 0.5).toFixed(1)}`;
  });
}

const RIBBON_A = ribbon(250, 150, 60);
const RIBBON_B = ribbon(300, -110, 44);

export function FlowLines() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 400"
      preserveAspectRatio="none"
      className="deck-flow pointer-events-none absolute inset-0 -z-10 hidden size-full sm:block"
    >
      <g className="deck-flow-a">
        {RIBBON_A.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g className="deck-flow-b">
        {RIBBON_B.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}
