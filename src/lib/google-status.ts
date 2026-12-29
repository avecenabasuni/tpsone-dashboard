import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Status koneksi Google Workspace milik pengguna yang login. */
export const googleStatusQueryOptions = queryOptions({
  queryKey: queryKeys.google.status,
  queryFn: () => unwrap(api.api.google.status.$get()),
  staleTime: 5 * 60_000,
});
