import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** `GET /api/ai-providers` (khusus admin). */
export const aiProvidersQueryOptions = queryOptions({
  queryKey: queryKeys.aiProviders,
  queryFn: () => unwrap(api.api["ai-providers"].$get()),
});
