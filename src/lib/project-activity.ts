// Riwayat perubahan dan komentar deal. Key berada di bawah detail project,
// jadi invalidasi data project ikut menyegarkan keduanya.
import type { ProjectCommentInput } from "@shared/schemas/project-comment";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

export const projectHistoryKey = (id: string) =>
  [...queryKeys.projects.detail(id), "history"] as const;
export const projectCommentsKey = (id: string) =>
  [...queryKeys.projects.detail(id), "comments"] as const;

export function projectHistoryQueryOptions(id: string) {
  return queryOptions({
    queryKey: projectHistoryKey(id),
    queryFn: () =>
      unwrap(api.api.projects[":id"].history.$get({ param: { id } })),
  });
}

export function projectCommentsQueryOptions(id: string) {
  return queryOptions({
    queryKey: projectCommentsKey(id),
    queryFn: () =>
      unwrap(api.api.projects[":id"].comments.$get({ param: { id } })),
  });
}

export function createComment(projectId: string, input: ProjectCommentInput) {
  return unwrap(
    api.api.projects[":id"].comments.$post({
      param: { id: projectId },
      json: input,
    }),
  );
}

export function updateComment(
  projectId: string,
  commentId: string,
  input: ProjectCommentInput,
) {
  return unwrap(
    api.api.projects[":id"].comments[":commentId"].$patch({
      param: { id: projectId, commentId },
      json: input,
    }),
  );
}

export function deleteComment(projectId: string, commentId: string) {
  return unwrap(
    api.api.projects[":id"].comments[":commentId"].$delete({
      param: { id: projectId, commentId },
    }),
  );
}

export const activityDateFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});
