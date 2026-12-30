import type { MeResponse } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { dealAssignment } from "@/lib/deal-assignment";
import { personnelQueryOptions, productsQueryOptions } from "@/lib/master-data";
import { canAssignTo } from "@/lib/me";
import { creatableTenants } from "@/lib/tenant-create";

/**
 * Produk aktif tim deal, dipisah antara yang sudah dipegang pemilik dan yang
 * belum. Yang belum dipegang ditambahkan server saat deal disimpan.
 */
export function useDealProducts(
  me: MeResponse,
  ownerId: string,
  selection: readonly string[],
  fixedTeam?: string,
  enabled = true,
  initial?: { ownerId: string; productId: string; tenantId: string },
) {
  const query = useQuery({ ...productsQueryOptions(true), enabled });
  const personnelQuery = useQuery({
    ...personnelQueryOptions(false, fixedTeam),
    // A shared project may originate outside the current team's scope.
    // Its existing PIC is available on the project itself.
    enabled: enabled && (!fixedTeam || me.tenants.selected.includes(fixedTeam)),
  });
  const [choice, choose] = useState<{ ownerId: string; id: string }>();

  useEffect(() => {
    if (!enabled) choose(undefined);
  }, [enabled]);
  const staff = (personnelQuery.data ?? []).filter(
    (p) => p.active && p.role === "staff" && canAssignTo(me, p.id),
  );
  const products = query.data ?? [];
  const assignment = dealAssignment(
    creatableTenants(me, "deals"),
    products,
    staff,
    ownerId,
    selection,
    choice?.ownerId === ownerId
      ? choice.id
      : initial &&
          initial.ownerId === ownerId &&
          selection.length === 1 &&
          selection[0] === initial.productId
        ? initial.tenantId
        : undefined,
  );
  // Edit dan renewal tetap menggunakan ID yang tersimpan, termasuk produk lama.
  const team = fixedTeam
    ? products.filter((p) => p.tenant.id === fixedTeam)
    : assignment.choices;
  const tenantId = fixedTeam ?? assignment.team?.id;
  const owner = staff.find((person) => person.id === ownerId);
  const heldIds = new Set(owner?.product_ids);
  const productIds = fixedTeam ? [...selection] : assignment.productIds;
  const added = products.filter(
    (p) => productIds.includes(p.id) && !heldIds.has(p.id),
  );
  return {
    personnelQuery,
    tenantId,
    productIds,
    added,
    staff: fixedTeam
      ? staff.map((p) => ({ id: p.id, caption: p.full_name }))
      : assignment.staff.map((p) => ({
          id: p.id,
          caption: `${p.full_name} (${p.options.map((t) => t.name).join(", ")})`,
        })),
    options: fixedTeam || !selection.length ? [] : assignment.options,
    assignments: assignment.staff.flatMap((person) =>
      person.options.map((team) => ({
        ownerId: person.id,
        teamId: team.id,
        division: team.division,
        caption:
          person.options.length > 1
            ? `${person.full_name} (${team.name})`
            : person.full_name,
      })),
    ),
    chooseTeam: (id: string, nextOwnerId = ownerId) =>
      choose({ ownerId: nextOwnerId, id }),
    incompatible:
      !fixedTeam && !!selection.length && !assignment.compatible.length,
    ownerValid: !!fixedTeam || !!assignment.owner,
    query,
    team,
    mine: fixedTeam ? team.filter((product) => heldIds.has(product.id)) : [],
    others: fixedTeam
      ? team.filter((product) => !heldIds.has(product.id))
      : team,
  };
}
