import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Ambang aging dari `GET /api/settings`. Semua pengguna login boleh membacanya. */
export const settingsQueryOptions = queryOptions({
  queryKey: queryKeys.settings.all,
  queryFn: () => unwrap(api.api.settings.$get()),
});
