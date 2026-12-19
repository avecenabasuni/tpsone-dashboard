import { expect, it } from "vitest";
import expected from "../../backend/src/reports/reference.json";
import {
  aggregateReport,
  type ReportProjectRow,
  type ReportRows,
} from "../../worker/services/report-aggregate";

// Same visible rows as reports_respect_selected_teams_and_reach in Rust.
// A shared deal counts once globally, with both owners credited.
const won: ReportProjectRow = {
  id: "won",
  tenantId: "a",
  ownerId: "o",
  customerName: "Customer",
  isClosed: true,
  currentStage: "close_won",
  dealValue: 400,
  dealCurrency: "IDR",
  pocStart: null,
  pocEnd: null,
  createdAt: 0,
  productCount: 2,
};
const open: ReportProjectRow = {
  ...won,
  id: "open",
  isClosed: false,
  currentStage: null,
  dealValue: 100,
  dealCurrency: "USD",
  createdAt: 1767200400000,
  productCount: 1,
};
const activeMembers = [
  { tenantId: "a", personnelId: "o" },
  { tenantId: "b", personnelId: "p" },
];
const rows: ReportRows = {
  projects: [
    won,
    { ...won, tenantId: "b", ownerId: "p" },
    open,
    {
      ...open,
      id: "old",
      createdAt: open.createdAt - 1,
      dealValue: 500,
      dealCurrency: "IDR",
      productCount: 0,
    },
  ],
  stages: [{ projectId: "won", stage: "close_won", date: "2026-01-02" }],
  activities: [{ ...activeMembers[0], date: "2026-01-04" }],
  certs: [
    {
      id: "cert",
      personnelId: "x",
      name: "Cert",
      kind: "certification",
      status: "pass",
      date: "2026-01-07",
      expiry: "2026-05-01",
    },
  ],
  personnel: [
    {
      id: "o",
      shortName: "O",
      fullName: "Origin",
      active: true,
      role: "staff",
    },
    {
      id: "p",
      shortName: "P",
      fullName: "Partner",
      active: true,
      role: "staff",
    },
    {
      id: "x",
      shortName: "X",
      fullName: "Former",
      active: false,
      role: "staff",
    },
  ],
  activeMembers,
  certOwnerTenants: [...activeMembers, { tenantId: "b", personnelId: "x" }],
};
function reference() {
  return aggregateReport(rows, "2026-01", {
    today: "2026-01-31",
    staleDays: 14,
    pocWarnDays: 30,
    scopeTps: null,
    tenants: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ],
    divisions: { a: "tps", b: "ps" },
  });
}
it("matches the PostgreSQL report fixture against the original Worker", () => {
  expect(reference()).toEqual(expected);
});
