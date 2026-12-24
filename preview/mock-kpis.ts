// Synthetic Marketing plan for the standalone UI preview.
import type { KpisResponse, KpiView, TenantAccessView } from "../shared/types";

export const marketingTeam: TenantAccessView = {
  id: "demo-team-marketing",
  name: "Marketing",
  division: "marketing",
  role: "tenant_admin",
  manage_records: true,
  manage_products: true,
  add_products: true,
  can_create: true,
};

const people = [
  { id: "demo-marketing-1", full_name: "Robin Example", short_name: "Robin" },
  { id: "demo-marketing-2", full_name: "Sam Example", short_name: "Sam" },
  { id: "demo-marketing-3", full_name: "Kim Example", short_name: "Kim" },
];

type Seed = {
  code: string;
  parent?: string;
  category?: string;
  title: string;
  unit: string;
  /** Urutan di `people`; 3 = belum punya akun. */
  pic: number;
  months: number[];
  /** Bagian target yang tercapai tiap bulan, atau `null` bila belum diisi. */
  done: number | null;
};

const monthly = (value: number) => Array.from({ length: 12 }, () => value);
const quarterly = (value: number) =>
  Array.from({ length: 12 }, (_, i) => (i % 3 === 2 ? value : 0));

const SEEDS: Seed[] = [
  {
    code: "F.1.1.1",
    category: "Financial",
    title: "Generate example leads from events and digital campaigns",
    unit: "Leads",
    pic: 0,
    months: quarterly(40),
    done: 1.1,
  },
  {
    code: "F.1.1.1.1",
    parent: "F.1.1.1",
    category: "Financial",
    title: "Collect leads at example roadshows",
    unit: "Leads",
    pic: 1,
    months: quarterly(25),
    done: 0.7,
  },
  {
    code: "F.1.1.1.2",
    parent: "F.1.1.1",
    category: "Financial",
    title: "Collect leads from example landing pages",
    unit: "Leads",
    pic: 2,
    months: quarterly(25),
    done: 1,
  },
  {
    code: "C.1.1.1",
    title:
      "Publish example posts on social media to introduce new solutions, share customer stories, and keep the audience informed about upcoming activities",
    unit: "Post",
    pic: 0,
    months: monthly(10),
    done: 1,
  },
  {
    code: "C.1.1.1.1",
    parent: "C.1.1.1",
    title: "Write the example posts",
    unit: "Post",
    pic: 1,
    months: monthly(10),
    done: 1,
  },
  {
    code: "C.1.1.1.2",
    parent: "C.1.1.1",
    title: "Design the example posts",
    unit: "Post",
    pic: 3,
    months: monthly(10),
    done: null,
  },
  {
    code: "C.1.2.1",
    title: "Grow example followers",
    unit: "Followers",
    pic: 0,
    months: monthly(150.5),
    done: 0.6,
  },
  {
    code: "C.2.1.1",
    title: "Hold example customer gatherings",
    unit: "Event",
    pic: 0,
    months: quarterly(1),
    done: 1,
  },
  {
    code: "C.2.1.1.1",
    parent: "C.2.1.1",
    title: "Prepare example case studies",
    unit: "IDR Juta",
    pic: 2,
    months: quarterly(1),
    done: 1,
  },
  {
    code: "C.2.2.1",
    title: "Publish the example yearly report",
    unit: "Report",
    pic: 0,
    months: Array.from({ length: 12 }, (_, i) => (i === 11 ? 1 : 0)),
    done: null,
  },
];

export function kpis(year: number, now: Date): KpisResponse {
  const thisYear = now.getFullYear();
  const done = year < thisYear ? 12 : year > thisYear ? 0 : now.getMonth();
  const items = SEEDS.map((seed, position): KpiView => {
    const person = people[seed.pic];
    return {
      id: `kpi-${year}-${seed.code}`,
      tenant_id: marketingTeam.id,
      year,
      code: seed.code,
      parent_code: seed.parent ?? seed.code.split(".").slice(0, 3).join("."),
      position,
      category: seed.category ?? "Customer",
      objective: "Example objective for the marketing division",
      goal: "Example goal",
      title: seed.title,
      measurement:
        "Counted from the example report.\nAttach the link of every activity.",
      unit: seed.unit,
      pic: {
        name: person?.full_name ?? "Lee Example",
        id: person?.id ?? null,
        full_name: person?.full_name ?? null,
        short_name: person?.short_name ?? null,
      },
      months: seed.months,
      results: seed.months.flatMap((target, index) =>
        seed.done === null || target === 0 || index >= done
          ? []
          : [
              {
                month: index + 1,
                value: Math.round(target * seed.done * 100) / 100,
                note: index % 4 === 0 ? "Example note for this month." : "",
                evidence:
                  index % 2 === 0
                    ? ["https://example.invalid/marketing/post"]
                    : [],
                updated_at: now.getTime(),
                updated_by: person?.full_name ?? null,
              },
            ],
      ),
      editable: true,
    };
  });
  return {
    years: [thisYear, thisYear + 1],
    teams: [{ id: marketingTeam.id, name: marketingTeam.name, people }],
    items: year < thisYear ? [] : items,
  };
}
