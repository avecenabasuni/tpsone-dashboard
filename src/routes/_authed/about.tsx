import { APP_FULL_NAME } from "@shared/brand";
import { APP_VERSION } from "@shared/version";
import { createFileRoute } from "@tanstack/react-router";
import { BrandMark } from "@/components/brand-mark";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/_authed/about")({
  component: AboutPage,
});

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

function AboutPage() {
  return (
    <div className="page-stack mx-auto w-full max-w-4xl">
      <PageHeader title="Tentang RADAR" />
      <Card className="gap-0 py-0">
        <div className="space-y-4 border-b bg-primary/[0.035] p-5 sm:p-8 rounded-t-[inherit]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <BrandMark />
            <span className="text-sm text-muted-foreground tabular-nums">
              Versi {APP_VERSION}
            </span>
          </div>
          <div className="space-y-2">
            <h2 className="font-semibold text-xl">{APP_FULL_NAME}</h2>
            <p className="max-w-prose leading-relaxed">
              Dulu, tim TPS dan PS mencatat aktivitas dan memantau project di
              aplikasi terpisah. Kini, kedua tim menggunakan RADAR untuk
              mengikuti perkembangan project, mencatat aktivitas harian, dan
              memantau pencapaian target bersama.
            </p>
          </div>
        </div>
        <section className="px-5 pt-6 sm:px-8 sm:pt-8">
          <h2 className="text-xl font-semibold">Di Balik RADAR</h2>
          <div className="divide-y">
            {contributors.map(({ title, description, names }) => (
              <section
                key={title}
                className="grid gap-4 py-6 md:grid-cols-2 md:gap-10"
              >
                <div className="space-y-1">
                  <h3 className="font-semibold text-base">{title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {description}
                  </p>
                </div>
                <ul className="space-y-3">
                  {names.map((name) => (
                    <li
                      key={name}
                      className="flex items-center gap-3 font-medium"
                    >
                      <span
                        aria-hidden="true"
                        className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary text-sm font-semibold"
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
        <footer className="border-t px-5 py-6 sm:px-8">
          <h2 className="font-semibold text-lg">Terima Kasih</h2>
          <p className="mt-1 max-w-prose text-muted-foreground leading-relaxed">
            Terima kasih kepada seluruh rekan TPS dan PS yang berbagi
            pengalaman, melaporkan kendala, dan mengusulkan perbaikan untuk
            RADAR.
          </p>
        </footer>
      </Card>
    </div>
  );
}
