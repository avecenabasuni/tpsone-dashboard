// Riwayat perubahan dan komentar deal. Key berada di bawah detail project,
// jadi invalidasi data project ikut menyegarkan keduanya.
import type { ProjectCommentInput } from "@shared/schemas/project-comment";
import type { ProjectAttachmentView } from "@shared/types";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";
import { tenantFetch } from "./tenant-selection";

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

export const projectAttachmentsKey = (id: string) =>
  [...queryKeys.projects.detail(id), "attachments"] as const;

export function projectAttachmentsQueryOptions(id: string) {
  return queryOptions({
    queryKey: projectAttachmentsKey(id),
    queryFn: () =>
      unwrap(api.api.projects[":id"].attachments.$get({ param: { id } })),
  });
}

const attachmentsPath = (projectId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/attachments`;

/** Unggah satu file (multipart). Galat server dilempar sebagai ApiError. */
export function uploadAttachment(
  projectId: string,
  file: File,
): Promise<ProjectAttachmentView> {
  const body = new FormData();
  body.append("file", file);
  return unwrap<ProjectAttachmentView>(
    tenantFetch(attachmentsPath(projectId), { method: "POST", body }),
  );
}

export function deleteAttachment(projectId: string, attachmentId: string) {
  return unwrap(
    api.api.projects[":id"].attachments[":attachmentId"].$delete({
      param: { id: projectId, attachmentId },
    }),
  );
}

/** Unduh lewat fetch (membawa pilihan tim) lalu simpan sebagai file. */
export async function downloadAttachment(
  projectId: string,
  attachment: ProjectAttachmentView,
): Promise<void> {
  const response = await tenantFetch(
    `${attachmentsPath(projectId)}/${encodeURIComponent(attachment.id)}/download`,
  );
  if (!response.ok) {
    await unwrap(response);
    return;
  }
  const url = URL.createObjectURL(await response.blob());
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = attachment.file_name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
