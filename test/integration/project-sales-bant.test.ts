import { beforeAll, describe, expect, it } from "vitest";
import type { ProjectListResponse, ProjectView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  createCustomerFor,
  createOwnedProject,
  readDetail,
} from "../helpers/project-fixtures";
import { assignProducts, insertProduct } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

describe("sales wajib dan Priority serta POC Decision dari BANT", () => {
  it("POST /projects tanpa sales_person_id dibalas 400 dengan field sales_person_id", async () => {
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await assignProducts(staff.actor.personnelId, [productId]);
    const customerId = await createCustomerFor(staff, "Customer Tanpa Sales");

    const response = await api("POST", "/projects", {
      cookie: staff.cookie,
      body: { customer_id: customerId, product_ids: [productId] },
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("sales_person_id");
  });

  it("PATCH dengan sales_person_id null dibalas 400", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { sales_person_id: null },
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("sales_person_id");
  });

  it("BANT total 50 menghasilkan priority medium dan poc_decision review di detail dan list", async () => {
    const { staff, project } = await createOwnedProject({
      body: { bant_budget: 25, bant_need: 25 },
    });

    expect(project).toMatchObject({
      bant_total: 50,
      priority: "medium",
      poc_decision: "review",
    });

    const detail = await readDetail(staff, project.id);
    expect(detail).toMatchObject({
      priority: "medium",
      poc_decision: "review",
    });

    const list = await readJson<ProjectListResponse>(
      await api("GET", `/projects?tps=${staff.actor.personnelId}`, {
        cookie: staff.cookie,
      }),
    );
    const row = list.items.find((item: ProjectView) => item.id === project.id);
    expect(row).toMatchObject({ priority: "medium", poc_decision: "review" });
  });
});
