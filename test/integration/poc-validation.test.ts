import { beforeAll, describe, expect, it } from "vitest";
import type { ProjectView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  createCustomerFor,
  createOwnedProject,
  createSalesFor,
} from "../helpers/project-fixtures";
import { assignProducts, insertProduct } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

describe("validasi tanggal POC", () => {
  it("create dengan poc_end lebih awal dari poc_start dibalas 400 di field poc_end", async () => {
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await assignProducts(staff.actor.personnelId, [productId]);
    const customerId = await createCustomerFor(staff, "Customer POC");
    const salesPersonId = await createSalesFor(staff);

    const response = await api("POST", "/projects", {
      cookie: staff.cookie,
      body: {
        customer_id: customerId,
        product_ids: [productId],
        sales_person_id: salesPersonId,
        poc_start: "2026-05-10",
        poc_end: "2026-05-01",
      },
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("poc_end");
  });

  it("create dengan poc_end sama dengan poc_start diterima", async () => {
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await assignProducts(staff.actor.personnelId, [productId]);
    const customerId = await createCustomerFor(staff, "Customer POC Sama");
    const salesPersonId = await createSalesFor(staff);

    const response = await api("POST", "/projects", {
      cookie: staff.cookie,
      body: {
        customer_id: customerId,
        product_ids: [productId],
        sales_person_id: salesPersonId,
        poc_start: "2026-05-10",
        poc_end: "2026-05-10",
      },
    });

    expect(response.status).toBe(201);
  });

  it("PATCH yang hanya mengirim poc_end, lebih awal dari poc_start tersimpan, dibalas 400", async () => {
    const { staff, project } = await createOwnedProject({
      body: { poc_start: "2026-05-10", poc_end: "2026-05-20" },
    });

    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { poc_end: "2026-05-01" },
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "poc_end",
    );
  });

  it("PATCH yang hanya mengirim poc_start, melewati poc_end tersimpan, dibalas 400", async () => {
    const { staff, project } = await createOwnedProject({
      body: { poc_start: "2026-05-10", poc_end: "2026-05-20" },
    });

    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { poc_start: "2026-05-25" },
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "poc_end",
    );
  });

  it("PATCH yang menghapus poc_end tidak memicu validasi", async () => {
    const { staff, project } = await createOwnedProject({
      body: { poc_start: "2026-05-10", poc_end: "2026-05-20" },
    });

    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { poc_end: null },
    });

    expect(response.status).toBe(200);
    expect((await readJson<ProjectView>(response)).poc_end).toBeNull();
  });
});
