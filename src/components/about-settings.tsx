import { APP_FULL_NAME } from "@shared/brand";
import { APP_VERSION } from "@shared/version";
import { BrandMark } from "@/components/brand-mark";
import { Card } from "@/components/ui/card";

const contributors = [
  {
    title: "Tim Pengembang",
    description:
      "Mengembangkan RADAR dan menyempurnakan fitur yang digunakan tim sehari-hari.",
    names: ["Walid Badeges", "Avecena Basuni"],
  },
  {
    title: "Perintis Aplikasi",
    description: "Membangun aplikasi terpisah yang mendahului RADAR.",
    names: ["Dodi Irwan", "Rizky Roihan Soeharto"],
  },
  {
    title: "Dukungan dan Persetujuan",
    description: "Memberikan persetujuan untuk pengembangan RADAR.",
    names: ["Nur Akbar Dibyohusodo", "Rizki Ardiansyah", "Ibrahim Asyari"],
  },
];

const bearings = Array.from({ length: 120 }, (_, i) => i * 3);

function RadarArt() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 right-0 h-full w-full overflow-hidden [mask-image:linear-gradient(to_left,black,transparent_48%)] @2xl:[mask-image:linear-gradient(to_left,black_30%,transparent_56%)]"
    >
      <div className="absolute top-12 left-[98%] size-72 -translate-1/2 rounded-full bg-[radial-gradient(circle,#337aff38,transparent_70%)] text-blue-600 opacity-45 @2xl:top-1/2 @2xl:left-[80%] @2xl:size-[480px] @2xl:opacity-100 dark:text-blue-400">
        <div className="absolute inset-[9%] rounded-full bg-[conic-gradient(from_-35deg,transparent,#286dff45_55deg,#459aff99_86deg,transparent_86.4deg)]" />
        <svg
          aria-hidden="true"
          viewBox="-240 -240 480 480"
          fill="none"
          stroke="currentColor"
          className="relative size-full"
        >
          {[42, 82, 122, 162, 197, 230].map((r) => (
            <circle key={r} r={r} opacity=".24" />
          ))}
          <circle r="142" strokeDasharray="1 5" opacity=".55" />
          {bearings.map((angle) => (
            <path
              key={angle}
              transform={`rotate(${angle})`}
              d={angle % 15 === 0 ? "M0 -195v12" : "M0 -195v4"}
              opacity=".55"
            />
          ))}
          <path
            d="M-230 0H230M0 -230V230M-162 -162L162 162M-162 162L162 -162"
            opacity=".16"
          />
          <path
            d="M0 0L153 -124"
            strokeWidth="1.5"
            className="dark:stroke-sky-200"
          />
          {[
            [0, 0],
            [90, -73],
            [-64, -51],
            [57, 62],
            [-132, 32],
            [134, 64],
            [-36, 112],
          ].map(([x, y]) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <circle r="15" fill="currentColor" opacity=".12" />
              <circle r="8" opacity=".65" />
              <circle
                r="3.5"
                fill="currentColor"
                className="dark:fill-sky-100"
              />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

export function AboutSettings() {
  return (
    <Card className="@container w-full min-w-0 overflow-hidden pt-0">
      <header className="relative bg-linear-to-b from-blue-500/10 to-transparent px-(--panel-space) pt-(--panel-space) pb-4 @3xl:px-10 @3xl:py-9">
        <div className="absolute inset-0 [mask-image:linear-gradient(black_70%,transparent)]">
          <RadarArt />
        </div>
        <div className="relative @2xl:w-[55%]">
          <h2 className="sr-only">Tentang RADAR</h2>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 @lg:[&_img]:size-14 @lg:[&_svg]:w-44">
            <BrandMark />
            <span className="text-sm text-muted-foreground tabular-nums">
              Versi {APP_VERSION}
            </span>
          </div>
          <p className="mt-6 text-balance text-2xl font-semibold tracking-tight @3xl:text-3xl">
            {APP_FULL_NAME}
          </p>
          <p className="mt-3 max-w-prose text-sm leading-6 text-muted-foreground">
            Dulu, tim TPS dan PS menggunakan dua aplikasi terpisah. Kini, kedua
            tim mencatat aktivitas harian, mengikuti perkembangan project, dan
            memantau pencapaian target bersama di RADAR.
          </p>
        </div>
      </header>
      <section className="px-(--panel-space) @3xl:px-10">
        <h3 className="text-xl font-semibold tracking-tight">Di Balik RADAR</h3>
        <div className="mt-5 grid gap-7 @3xl:grid-cols-3">
          {contributors.map(({ title, description, names }) => (
            <section
              key={title}
              className="grid content-start gap-4 @lg:grid-cols-2 @3xl:grid-cols-1 @3xl:grid-rows-subgrid @3xl:row-span-2"
            >
              <div>
                <h4 className="font-semibold text-base text-link">{title}</h4>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {description}
                </p>
              </div>
              <ul className="space-y-3">
                {names.map((name) => (
                  <li
                    key={name}
                    className="flex items-center gap-3 text-sm font-medium"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-10 shrink-0 place-items-center rounded-full bg-linear-to-br from-blue-500/20 to-sky-400/5 text-link ring-1 ring-inset ring-blue-400/25 text-sm font-semibold"
                    >
                      {name[0]}
                      {name.split(" ").at(-1)?.[0]}
                    </span>
                    {name}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>
      <footer className="px-(--panel-space) pt-2 @3xl:px-10 @3xl:pb-3">
        <h3 className="font-semibold text-base">Terima Kasih</h3>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground leading-relaxed">
          Terima kasih kepada seluruh rekan TPS dan PS yang berbagi pengalaman,
          melaporkan kendala, dan mengusulkan perbaikan untuk RADAR.
        </p>
      </footer>
    </Card>
  );
}
