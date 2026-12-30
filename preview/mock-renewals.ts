import { addDays, todayJakarta } from "../shared/dates";
import type { ProjectDetailView } from "../shared/types";
import type { ContractDetail, Register } from "../src/lib/renewals";

// The standalone preview only reads fictional projects. It never submits a deal.
export function previewRenewals(
  projects: ProjectDetailView[],
  ids: string[],
  url: URL,
) {
  const today = todayJakarta();
  const rows = projects
    .filter(
      (p) =>
        p.funnel_status === "won" &&
        p.divisions.some((d) => ids.includes(d.tenant.id)),
    )
    .slice(0, 6)
    .map((p, i): ContractDetail => {
      const ps = p.divisions.find((d) => d.division === "ps");
      const tps = p.divisions.find((d) => d.division === "tps");
      const end = addDays(today, 18 + i * 32);
      return {
        id: `contract-${p.id}`,
        customer: p.customer.name,
        product: p.products[0]?.name ?? "Dukungan jaringan",
        kind:
          (
            [
              "subscription",
              "license",
              "principal",
              "jsl",
              "managed_services",
              "other",
            ] as const
          )[i] ?? "other",
        project_name: p.project_name,
        product_color: p.products[0]?.color,
        product_active: p.products[0]?.active,
        updated_at: Date.now(),
        owner: ps?.owner.full_name ?? p.owner.full_name,
        owner_id: ps?.owner.id ?? p.owner.id,
        source_id: p.id,
        technical_owner: tps?.owner.full_name,
        technical_owner_id: tps?.owner.id,
        starts_on: i === 2 ? null : addDays(end, -364),
        ends_on: end,
        next_reminder:
          [120, 90, 60, 30]
            .map((n) => addDays(end, -n))
            .find((date) => date >= today) ?? null,
        next_end: null,
        next_start: null,
        status: "pending",
        can_edit: false,
        ...(ps && ids.includes(ps.tenant.id)
          ? {
              team: ps.tenant.name,
              notes: i === 0 ? "Termasuk 100 lisensi pengguna." : null,
              sales_division: p.sales_division?.code,
              currency: p.deal_currency,
              amount: p.deal_value,
              sales_person: p.sales_person?.name,
              sales_person_id: p.sales_person?.id,
              contract_number: `DEMO-${i + 1}`,
              history: [
                {
                  actor: ps.owner.full_name,
                  actor_id: ps.owner.id,
                  action: "created",
                  at: Date.now() - 86400000,
                  revision: 1,
                  detail: { ends_on: end },
                },
              ],
            }
          : {}),
      };
    });
  const id = url.pathname.split("/")[3];
  if (id === "report") {
    const year = Number(url.searchParams.get("year"));
    return Response.json({
      year,
      items: rows
        .filter((r) => r.ends_on.startsWith(String(year)))
        .map(
          ({
            id,
            customer,
            product,
            kind,
            owner,
            owner_id,
            ends_on,
            status,
            currency,
            amount,
            contract_number,
          }) => ({
            id,
            customer,
            product,
            kind,
            owner,
            owner_id,
            ends_on,
            status,
            currency,
            amount,
            contract_number,
          }),
        ),
    });
  }
  if (id) {
    const item = rows.find((row) => row.id === id);
    return item
      ? Response.json(item)
      : Response.json(
          { error: { message: "Kontrak tidak ditemukan." } },
          { status: 404 },
        );
  }
  const q = url.searchParams;
  const upcoming = (row: ContractDetail) =>
    row.status !== "stopped" &&
    row.ends_on >= today &&
    row.ends_on <= addDays(today, 90);
  const items = rows.filter(
    (r) =>
      (!q.has("q") ||
        [r.customer, r.product, r.owner, r.project_name, r.contract_number]
          .join(" ")
          .toLowerCase()
          .includes((q.get("q") ?? "").toLowerCase())) &&
      (!q.has("kind") || q.get("kind") === r.kind) &&
      (!q.has("owner_id") || q.get("owner_id") === r.owner_id) &&
      (!q.has("month") || q.get("month") === r.ends_on.slice(0, 7)) &&
      (!q.has("status") ||
        q.get("status") === "active" ||
        (q.get("status") === "expired" &&
          r.status !== "stopped" &&
          r.ends_on < today) ||
        q.get("status") === r.status ||
        (q.get("status") === "upcoming" && upcoming(r))),
  );
  if (q.get("sort") === "latest") {
    items.sort(
      (a, b) => b.ends_on.localeCompare(a.ends_on) || a.id.localeCompare(b.id),
    );
  }
  return Response.json({
    read_only: true,
    items: items.map(({ notes, history, ...row }) => row),
    total: items.length,
    page: 1,
    limit: 20,
    owners: Array.from(
      new Map(rows.map((r) => [r.owner_id, r.owner])),
      ([id, name]) => ({ id, name }),
    ),
    summary: {
      active: rows.length,
      upcoming: rows.filter(upcoming).length,
      renewed: 0,
      in_progress: 0,
      amounts: rows.flatMap((r) =>
        r.currency
          ? [
              {
                currency: r.currency,
                amount: r.amount ?? null,
                kind: r.kind,
                unknown: 0,
              },
            ]
          : [],
      ),
    },
  } satisfies Register);
}
