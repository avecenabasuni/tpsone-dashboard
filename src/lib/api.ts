import type { GoogleStatus } from "@shared/google";
import type {
  activityCreateSchema,
  activityListQuerySchema,
  activityTypeNameSchema,
  activityUpdateSchema,
} from "@shared/schemas/activity";
import type {
  aiProviderChainSchema,
  aiProviderCreateSchema,
  aiProviderUpdateSchema,
} from "@shared/schemas/ai-provider";
import type {
  certificationCreateSchema,
  certificationListQuerySchema,
  certificationUpdateSchema,
} from "@shared/schemas/certification";
import type { aiUsageQuerySchema } from "@shared/schemas/chat";
import type {
  customerNameSchema,
  masterSearchQuerySchema,
  mergeSchema,
} from "@shared/schemas/customer";
import type {
  divisionCreateSchema,
  divisionUpdateSchema,
} from "@shared/schemas/division";
import type {
  importAutoSchema,
  importCandidateUpdateSchema,
  importIdsSchema,
  importIgnoreSchema,
  importScanSchema,
} from "@shared/schemas/google-import";
import type * as I from "@shared/schemas/intelligence";
import type {
  kpiImportSchema,
  kpiListQuerySchema,
  kpiPeopleUpdateSchema,
  kpiResultSchema,
  kpiUpdateSchema,
} from "@shared/schemas/kpi";
import type {
  nextStepDismissSchema,
  nextStepSaveSchema,
} from "@shared/schemas/next-step";
import type {
  automationRunSchema,
  automationUpdateSchema,
  notificationListQuerySchema,
  notificationPreferencesSchema,
  notificationReadSchema,
  notificationSnoozeSchema,
} from "@shared/schemas/notification";
import type {
  ownProfileUpdateSchema,
  personnelCreateSchema,
  personnelListQuerySchema,
  personnelProductsSchema,
  personnelUpdateSchema,
} from "@shared/schemas/personnel";
import type {
  productCreateSchema,
  productListQuerySchema,
  productUpdateSchema,
} from "@shared/schemas/product";
import type {
  linkCandidatesQuerySchema,
  partnerOptionsQuerySchema,
  projectCreateSchema,
  projectListQuerySchema,
  projectUpdateSchema,
  suggestionDecisionSchema,
} from "@shared/schemas/project";
import type {
  projectCommentCreateSchema,
  projectCommentUpdateSchema,
} from "@shared/schemas/project-comment";
import type {
  importCommitSchema,
  importPreviewSchema,
} from "@shared/schemas/project-import";
import type { reportSummaryQuerySchema } from "@shared/schemas/report";
import type {
  salesPersonCreateSchema,
  salesPersonRenameSchema,
  salesSearchQuerySchema,
} from "@shared/schemas/sales-person";
import type {
  projectBulkUpdateSchema,
  savedViewCreateSchema,
  savedViewListQuerySchema,
  savedViewUpdateSchema,
} from "@shared/schemas/saved-views";
import type { settingsUpdateSchema } from "@shared/schemas/settings";
import type {
  stageCreateSchema,
  stageDateUpdateSchema,
} from "@shared/schemas/stage";
import type {
  suggestionCreateSchema,
  suggestionListQuerySchema,
  suggestionStatusUpdateSchema,
} from "@shared/schemas/suggestion";
import type {
  dashboardReportQuerySchema,
  insightsQuerySchema,
  productSyncSchema,
  targetImportSchema,
  targetListQuerySchema,
  targetRateSchema,
  targetSaveSchema,
} from "@shared/schemas/targets";
import type {
  teamBodySchema,
  tenantDeleteBodySchema,
  tenantMemberAddSchema,
  tenantMemberUpdateSchema,
  tenantSelectionBodySchema,
} from "@shared/schemas/tenant";
import type * as T from "@shared/types";
import type { z } from "zod";
import { endpoint } from "./api-request";
import type { ChatThreadDetail } from "./chat";

type Id = { id: string };
export type SmtpView = {
  source: "server" | "database" | "none";
  enabled: boolean;
  host: string;
  port: number;
  security: "tls" | "starttls" | "none";
  username: string;
  hasPassword: boolean;
  from: string;
  revision: number;
};
type JsonBody<T> = z.ZodType<T, T>;
type SmtpDraft = Pick<
  SmtpView,
  "host" | "port" | "username" | "from" | "revision"
> & {
  enabled: true;
  security: "tls" | "starttls";
  password?: string;
};
type Items<Item> = { items: Item[] };
type AiModelOption = {
  id: string;
  name: string;
  context_length: number;
  prompt_usd_per_mtok: number;
  completion_usd_per_mtok: number;
};
type AiUsage = {
  turns: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
};
type AiUsageSummary = {
  month: string;
  rows: (AiUsage & { personnel_id: string; full_name: string })[];
  total: AiUsage;
};
type GoogleTestResult = {
  emails: {
    gmailId: string;
    threadId: string;
    messageIdHeader: string | null;
    from: string;
    to: string;
    cc: string;
    subject: string;
    date: number;
    snippet: string;
    link: string | null;
  }[];
  events: {
    eventId: string;
    calendarId: string;
    summary: string;
    start: string;
    end: string;
    location: string | null;
    organizer: string | null;
    attendees: string[];
    htmlLink: string;
    link: string;
  }[];
};

/**
 * Kontrak HTTP JSON SPA. Tipe input dari schema bersama dan tipe respons
 * tetap tersedia tanpa mengimpor implementasi server. Streaming chat,
 * autentikasi dan transfer file memakai transport masing-masing.
 */
export const api = {
  api: {
    me: {
      $get: endpoint("GET", "/me")<T.MeResponse>(),
      "tenant-selection": {
        $put: endpoint("PUT", "/me/tenant-selection")<
          { selected: string[] },
          typeof tenantSelectionBodySchema
        >(),
      },
      profile: {
        $get: endpoint("GET", "/me/profile")<T.PersonnelView>(),
        $patch: endpoint("PATCH", "/me/profile")<
          T.PersonnelView,
          typeof ownProfileUpdateSchema
        >(),
      },
    },
    notifications: {
      $get: endpoint("GET", "/notifications")<
        T.NotificationList,
        typeof notificationListQuerySchema
      >(),
      count: {
        $get: endpoint("GET", "/notifications/count")<{ unread: number }>(),
      },
      read: {
        $post: endpoint("POST", "/notifications/read")<
          { updated: number },
          typeof notificationReadSchema
        >(),
      },
      preferences: {
        $get: endpoint(
          "GET",
          "/notifications/preferences",
        )<T.NotificationPreferences>(),
        $put: endpoint("PUT", "/notifications/preferences")<
          T.NotificationPreferences,
          typeof notificationPreferencesSchema
        >(),
      },
      ":key": {
        snooze: {
          $post: endpoint("POST", "/notifications/:key/snooze")<
            { snoozed_until: number | null },
            typeof notificationSnoozeSchema
          >(),
        },
      },
    },
    automation: {
      smtp: {
        $get: endpoint("GET", "/automation/smtp")<SmtpView>(),
        $post: endpoint("POST", "/automation/smtp")<
          SmtpView,
          JsonBody<SmtpDraft | { enabled: false; revision: number }>
        >(),
        test: endpoint("POST", "/automation/smtp/test")<
          { ok: true },
          JsonBody<SmtpDraft | Record<string, never>>
        >(),
      },
      $get: endpoint("GET", "/automation")<T.AutomationView>(),
      $patch: endpoint("PATCH", "/automation")<
        T.AutomationView,
        typeof automationUpdateSchema
      >(),
      run: {
        $post: endpoint("POST", "/automation/run")<
          { job: T.AutomationView["jobs"][number]["name"]; created: number },
          typeof automationRunSchema
        >(),
      },
      "test-email": {
        $post: endpoint("POST", "/automation/test-email")<{ sent: true }>(),
      },
    },
    personnel: {
      $get: endpoint("GET", "/personnel")<
        T.PersonnelView[],
        typeof personnelListQuerySchema
      >(),
      $post: endpoint("POST", "/personnel")<
        T.PersonnelView,
        typeof personnelCreateSchema
      >(),
      ":id": {
        $patch: endpoint("PATCH", "/personnel/:id")<
          T.PersonnelView,
          typeof personnelUpdateSchema
        >(),
        products: {
          $put: endpoint("PUT", "/personnel/:id/products")<
            T.PersonnelView,
            typeof personnelProductsSchema
          >(),
        },
      },
    },
    products: {
      $get: endpoint("GET", "/products")<
        T.ProductView[],
        typeof productListQuerySchema
      >(),
      $post: endpoint("POST", "/products")<
        T.ProductView,
        typeof productCreateSchema
      >(),
      suggestions: {
        $get: endpoint("GET", "/products/suggestions")<
          Pick<T.ProductView, "name" | "color">[]
        >(),
      },
      ":id": {
        $patch: endpoint("PATCH", "/products/:id")<
          T.ProductView,
          typeof productUpdateSchema
        >(),
        $delete: endpoint("DELETE", "/products/:id")<Id>(),
      },
    },
    divisions: {
      $get: endpoint("GET", "/divisions")<T.DivisionView[]>(),
      $post: endpoint("POST", "/divisions")<
        T.DivisionView,
        typeof divisionCreateSchema
      >(),
      ":id": {
        $patch: endpoint("PATCH", "/divisions/:id")<
          T.DivisionView,
          typeof divisionUpdateSchema
        >(),
      },
    },
    customers: {
      $get: endpoint("GET", "/customers")<
        T.CustomerView[],
        typeof masterSearchQuerySchema
      >(),
      $post: endpoint("POST", "/customers")<
        T.FindOrCreateResult<T.CustomerView>,
        typeof customerNameSchema
      >(),
      ":id": {
        $patch: endpoint("PATCH", "/customers/:id")<
          T.CustomerView,
          typeof customerNameSchema
        >(),
        merge: {
          $post: endpoint("POST", "/customers/:id/merge")<
            T.CustomerView,
            typeof mergeSchema
          >(),
        },
      },
    },
    "sales-people": {
      $get: endpoint("GET", "/sales-people")<
        T.SalesPersonView[],
        typeof salesSearchQuerySchema
      >(),
      $post: endpoint("POST", "/sales-people")<
        T.FindOrCreateResult<T.SalesPersonView>,
        typeof salesPersonCreateSchema
      >(),
      ":id": {
        $patch: endpoint("PATCH", "/sales-people/:id")<
          T.SalesPersonView,
          typeof salesPersonRenameSchema
        >(),
        merge: {
          $post: endpoint("POST", "/sales-people/:id/merge")<
            T.SalesPersonView,
            typeof mergeSchema
          >(),
        },
      },
    },
    projects: {
      $get: endpoint("GET", "/projects")<
        T.ProjectListResponse,
        typeof projectListQuerySchema
      >(),
      $post: endpoint("POST", "/projects")<
        T.ProjectCreateResponse,
        typeof projectCreateSchema
      >(),
      participants: {
        $get: endpoint("GET", "/projects/participants")<
          (Pick<T.ProjectDivisionView["owner"], "id" | "short_name"> &
            Pick<T.ProjectDivisionView, "division">)[]
        >(),
      },
      summary: {
        $get: endpoint("GET", "/projects/summary")<
          T.FunnelSummary,
          typeof projectListQuerySchema
        >(),
      },
      bulk: {
        $post: endpoint("POST", "/projects/bulk")<
          Items<T.BulkResultItem>,
          typeof projectBulkUpdateSchema
        >(),
      },
      import: {
        preview: {
          $post: endpoint("POST", "/projects/import/preview")<
            T.ImportPreviewResponse,
            typeof importPreviewSchema
          >(),
        },
        commit: {
          $post: endpoint("POST", "/projects/import/commit")<
            T.ImportCommitResponse,
            typeof importCommitSchema
          >(),
        },
      },
      "partner-options": {
        $get: endpoint("GET", "/projects/partner-options")<
          T.ProjectPartnerOption[],
          typeof partnerOptionsQuerySchema
        >(),
      },
      "link-candidates": {
        $get: endpoint("GET", "/projects/link-candidates")<
          T.ProjectLinkCandidate[],
          typeof linkCandidatesQuerySchema
        >(),
      },
      ":id": {
        $get: endpoint("GET", "/projects/:id")<T.ProjectDetailView>(),
        $patch: endpoint("PATCH", "/projects/:id")<
          T.ProjectView,
          typeof projectUpdateSchema
        >(),
        $delete: endpoint("DELETE", "/projects/:id")<Id>(),
        suggestions: {
          $get: endpoint(
            "GET",
            "/projects/:id/suggestions",
          )<T.ProjectSuggestions>(),
          ":kind": {
            $put: endpoint("PUT", "/projects/:id/suggestions/:kind")<
              T.ProjectSuggestions,
              typeof suggestionDecisionSchema
            >(),
          },
        },
        "next-steps": {
          $get: endpoint("GET", "/projects/:id/next-steps")<T.NextSteps>(),
          $post: endpoint("POST", "/projects/:id/next-steps")<T.NextSteps>(),
        },
        history: {
          $get: endpoint("GET", "/projects/:id/history")<
            Items<T.ProjectHistoryEntry>
          >(),
        },
        comments: {
          $get: endpoint("GET", "/projects/:id/comments")<
            Items<T.ProjectCommentView>
          >(),
          $post: endpoint("POST", "/projects/:id/comments")<
            T.ProjectCommentView,
            typeof projectCommentCreateSchema
          >(),
          ":commentId": {
            $patch: endpoint("PATCH", "/projects/:id/comments/:commentId")<
              T.ProjectCommentView,
              typeof projectCommentUpdateSchema
            >(),
            $delete: endpoint(
              "DELETE",
              "/projects/:id/comments/:commentId",
            )<Id>(),
          },
        },
        attachments: {
          $get: endpoint("GET", "/projects/:id/attachments")<
            Items<T.ProjectAttachmentView>
          >(),
          ":attachmentId": {
            $delete: endpoint(
              "DELETE",
              "/projects/:id/attachments/:attachmentId",
            )<Id>(),
          },
        },
        stages: {
          $post: endpoint("POST", "/projects/:id/stages")<
            T.ProjectDetailView,
            typeof stageCreateSchema
          >(),
          ":stageId": {
            $patch: endpoint("PATCH", "/projects/:id/stages/:stageId")<
              T.ProjectDetailView,
              typeof stageDateUpdateSchema
            >(),
            $delete: endpoint(
              "DELETE",
              "/projects/:id/stages/:stageId",
            )<T.ProjectDetailView>(),
          },
        },
      },
    },
    "next-steps": {
      $get: endpoint("GET", "/next-steps")<
        T.NextSteps,
        typeof projectListQuerySchema
      >(),
      $post: endpoint("POST", "/next-steps")<
        T.NextSteps,
        typeof projectListQuerySchema
      >(),
      ":id": {
        $put: endpoint("PUT", "/next-steps/:id")<
          { dismissed: boolean },
          typeof nextStepDismissSchema
        >(),
        save: {
          $post: endpoint("POST", "/next-steps/:id/save")<
            { id: string },
            typeof nextStepSaveSchema
          >(),
        },
      },
    },
    activities: {
      $get: endpoint("GET", "/activities")<
        T.ActivityListResponse,
        typeof activityListQuerySchema
      >(),
      $post: endpoint("POST", "/activities")<
        T.ActivityView,
        typeof activityCreateSchema
      >(),
      ":id": {
        $patch: endpoint("PATCH", "/activities/:id")<
          T.ActivityView,
          typeof activityUpdateSchema
        >(),
        $delete: endpoint("DELETE", "/activities/:id")<Id>(),
      },
    },
    "activity-types": {
      $get: endpoint("GET", "/activity-types")<
        T.ActivityTypeView[],
        typeof masterSearchQuerySchema
      >(),
      $post: endpoint("POST", "/activity-types")<
        T.FindOrCreateResult<T.ActivityTypeView>,
        typeof activityTypeNameSchema
      >(),
    },
    certifications: {
      $get: endpoint("GET", "/certifications")<
        T.CertificationListResponse,
        typeof certificationListQuerySchema
      >(),
      issuers: {
        $get: endpoint("GET", "/certifications/issuers")<string[]>(),
      },
      $post: endpoint("POST", "/certifications")<
        T.CertificationView,
        typeof certificationCreateSchema
      >(),
      ":id": {
        $patch: endpoint("PATCH", "/certifications/:id")<
          T.CertificationView,
          typeof certificationUpdateSchema
        >(),
        $delete: endpoint("DELETE", "/certifications/:id")<Id>(),
      },
    },
    reports: {
      summary: {
        $get: endpoint("GET", "/reports/summary")<
          T.ReportSummary,
          typeof reportSummaryQuerySchema
        >(),
      },
      insights: {
        $get: endpoint("GET", "/reports/insights")<
          T.InsightsResponse,
          typeof insightsQuerySchema
        >(),
      },
      commercial: {
        $get: endpoint("GET", "/reports/commercial")<
          T.CommercialReport,
          typeof dashboardReportQuerySchema
        >(),
      },
      technical: {
        $get: endpoint("GET", "/reports/technical")<
          T.TechnicalReport,
          typeof dashboardReportQuerySchema
        >(),
      },
      "monthly-won": {
        $get: endpoint("GET", "/reports/monthly-won")<
          T.MonthlyWonResponse,
          typeof targetListQuerySchema
        >(),
      },
    },
    "saved-views": {
      $get: endpoint("GET", "/saved-views")<
        Items<T.SavedViewView>,
        typeof savedViewListQuerySchema
      >(),
      $post: endpoint("POST", "/saved-views")<
        T.SavedViewView,
        typeof savedViewCreateSchema
      >(),
      ":id": {
        $patch: endpoint("PATCH", "/saved-views/:id")<
          T.SavedViewView,
          typeof savedViewUpdateSchema
        >(),
        $delete: endpoint("DELETE", "/saved-views/:id")<Id>(),
      },
    },
    targets: {
      $get: endpoint("GET", "/targets")<
        T.TargetsResponse,
        typeof targetListQuerySchema
      >(),
      $put: endpoint("PUT", "/targets")<
        T.TargetView,
        typeof targetSaveSchema
      >(),
      rate: {
        $put: endpoint("PUT", "/targets/rate")<
          { year: number; usd_idr_rate: number | null },
          typeof targetRateSchema
        >(),
      },
      products: {
        $get: endpoint("GET", "/targets/products")<
          T.ProductSyncResponse,
          typeof targetListQuerySchema
        >(),
        $post: endpoint("POST", "/targets/products")<
          { year: number; created: number },
          typeof productSyncSchema
        >(),
      },
      import: {
        $post: endpoint("POST", "/targets/import")<
          { year: number; saved: number },
          typeof targetImportSchema
        >(),
      },
      ":id": {
        $delete: endpoint("DELETE", "/targets/:id")<Id>(),
      },
    },
    kpis: {
      $get: endpoint("GET", "/kpis")<
        T.KpisResponse,
        typeof kpiListQuerySchema
      >(),
      import: {
        $post: endpoint("POST", "/kpis/import")<
          { year: number; saved: number },
          typeof kpiImportSchema
        >(),
      },
      people: {
        $put: endpoint("PUT", "/kpis/people")<
          { year: number; updated: number },
          typeof kpiPeopleUpdateSchema
        >(),
      },
      ":id": {
        $put: endpoint("PUT", "/kpis/:id")<T.KpiView, typeof kpiUpdateSchema>(),
        $delete: endpoint("DELETE", "/kpis/:id")<Id>(),
        results: {
          ":month": {
            $put: endpoint("PUT", "/kpis/:id/results/:month")<
              T.KpiView,
              typeof kpiResultSchema
            >(),
          },
        },
      },
    },
    settings: {
      system: endpoint("GET", "/settings/system")<{
        checkedAt: number;
        googleConfigured: boolean;
        postgres: boolean;
        backup: T.AutomationView["backup"];
        datadog: {
          reachable: boolean | null;
          lastFailure: number | null;
          url: string | null;
        };
      }>(),
      audit: endpoint("GET", "/settings/integration-audit")<
        {
          more: boolean;
          entries: {
            id: string;
            at: number;
            actor: string;
            action: string;
            service: "ai" | "smtp" | "whatsapp";
            ok: boolean | null;
            provider: string | null;
          }[];
        },
        JsonBody<{ service: string; page: string }>
      >(),
      $get: endpoint("GET", "/settings")<
        T.SettingsView | T.PublicSettingsView
      >(),
      "ai-models": {
        $get: endpoint("GET", "/settings/ai-models")<AiModelOption[]>(),
      },
      "ai-usage": {
        $get: endpoint("GET", "/settings/ai-usage")<
          AiUsageSummary,
          typeof aiUsageQuerySchema
        >(),
      },
      $patch: endpoint("PATCH", "/settings")<
        T.SettingsView,
        typeof settingsUpdateSchema
      >(),
    },
    "ai-providers": {
      $get: endpoint("GET", "/ai-providers")<T.AiProvidersResponse>(),
      $post: endpoint("POST", "/ai-providers")<
        T.AiProviderView,
        typeof aiProviderCreateSchema
      >(),
      chain: {
        $put: endpoint("PUT", "/ai-providers/chain")<
          T.AiProvidersResponse,
          typeof aiProviderChainSchema
        >(),
      },
      ":id": {
        $patch: endpoint("PATCH", "/ai-providers/:id")<
          T.AiProviderView,
          typeof aiProviderUpdateSchema
        >(),
        $delete: endpoint("DELETE", "/ai-providers/:id")<Id>(),
        test: {
          $post: endpoint(
            "POST",
            "/ai-providers/:id/test",
          )<T.AiProviderTestResult>(),
        },
      },
    },
    tenants: {
      $get: endpoint("GET", "/tenants")<T.TeamView[]>(),
      $post: endpoint("POST", "/tenants")<T.TeamView, typeof teamBodySchema>(),
      ":id": {
        $patch: endpoint("PATCH", "/tenants/:id")<
          T.TeamView,
          typeof teamBodySchema
        >(),
        archive: {
          $post: endpoint("POST", "/tenants/:id/archive")<T.TeamView>(),
        },
        "reactivation-preview": {
          $get: endpoint(
            "GET",
            "/tenants/:id/reactivation-preview",
          )<T.ReactivationPreview>(),
        },
        reactivate: {
          $post: endpoint("POST", "/tenants/:id/reactivate")<T.TeamView>(),
        },
        "delete-preview": {
          $get: endpoint(
            "GET",
            "/tenants/:id/delete-preview",
          )<T.TenantDeletePreview>(),
        },
        $delete: endpoint("DELETE", "/tenants/:id")<
          Id,
          typeof tenantDeleteBodySchema
        >(),
        members: {
          $get: endpoint("GET", "/tenants/:id/members")<T.TenantMemberView[]>(),
          $post: endpoint("POST", "/tenants/:id/members")<
            T.TenantMemberView,
            typeof tenantMemberAddSchema
          >(),
          ":personnelId": {
            $patch: endpoint("PATCH", "/tenants/:id/members/:personnelId")<
              T.TenantMemberView,
              typeof tenantMemberUpdateSchema
            >(),
          },
        },
      },
    },
    google: {
      status: {
        $get: endpoint("GET", "/google/status")<{ status: GoogleStatus }>(),
      },
      test: {
        $post: endpoint("POST", "/google/test")<GoogleTestResult>(),
      },
    },
    intelligence: {
      $get: endpoint("GET", "/intelligence")<
        I.IntelligenceView,
        typeof I.intelligenceQuery
      >(),
      manual: endpoint("POST", "/intelligence/manual")<
        { ok: true },
        typeof I.manualUpdate
      >(),
      review: endpoint("POST", "/intelligence/:id/review")<
        { status: I.Proposal["status"] },
        typeof I.reviewUpdate
      >(),
      record: endpoint("POST", "/intelligence/records/:id")<
        { ok: true },
        typeof I.editRecord
      >(),
      google: endpoint("POST", "/intelligence/google/:id")<
        { ok: true },
        typeof I.googleExtraction
      >(),
      whatsapp: {
        $get: endpoint("GET", "/intelligence/whatsapp")<I.WhatsAppView>(),
        $post: endpoint("POST", "/intelligence/whatsapp")<
          { ok: true },
          typeof I.whatsappAction
        >(),
        gateway: endpoint("POST", "/intelligence/whatsapp/gateway")<
          I.GatewayView,
          typeof I.gatewayAction
        >(),
        import: endpoint("POST", "/intelligence/whatsapp/import")<
          {
            accepted: number;
            replayed: number;
            corrected: number;
            withdrawn: number;
            stale: number;
          },
          typeof I.whatsappImport
        >(),
      },
    },
    "google-import": {
      auto: {
        $get: endpoint("GET", "/google-import/auto")<T.GoogleAutoScan>(),
        $put: endpoint("PUT", "/google-import/auto")<
          T.GoogleAutoScan,
          typeof importAutoSchema
        >(),
      },
      scan: {
        $post: endpoint("POST", "/google-import/scan")<
          T.ImportBatchDetail,
          typeof importScanSchema
        >(),
      },
      batches: {
        $get: endpoint("GET", "/google-import/batches")<
          Items<T.ImportBatchView>
        >(),
        ":id": {
          $get: endpoint(
            "GET",
            "/google-import/batches/:id",
          )<T.ImportBatchDetail>(),
        },
      },
      candidates: {
        ":id": {
          $patch: endpoint("PATCH", "/google-import/candidates/:id")<
            T.ImportCandidateView,
            typeof importCandidateUpdateSchema
          >(),
        },
      },
      commit: {
        $post: endpoint("POST", "/google-import/commit")<
          Items<T.ImportCandidateView>,
          typeof importIdsSchema
        >(),
      },
      skip: {
        $post: endpoint("POST", "/google-import/skip")<
          { skipped: number },
          typeof importIdsSchema
        >(),
      },
      ignore: {
        $post: endpoint("POST", "/google-import/ignore")<
          { value: string },
          typeof importIgnoreSchema
        >(),
      },
    },
    chat: {
      threads: {
        $get: endpoint("GET", "/chat/threads")<
          Omit<ChatThreadDetail, "messages">[]
        >(),
        ":id": {
          $get: endpoint("GET", "/chat/threads/:id")<ChatThreadDetail>(),
          $delete: endpoint("DELETE", "/chat/threads/:id")<{ ok: true }>(),
        },
      },
    },
    suggestions: {
      $get: endpoint("GET", "/suggestions")<
        T.SuggestionView[],
        typeof suggestionListQuerySchema
      >(),
      $post: endpoint("POST", "/suggestions")<
        Id,
        typeof suggestionCreateSchema
      >(),
      implemented: {
        $get: endpoint("GET", "/suggestions/implemented")<
          T.ImplementedSuggestionView[]
        >(),
      },
      ":id": {
        $patch: endpoint("PATCH", "/suggestions/:id")<
          T.SuggestionView,
          typeof suggestionStatusUpdateSchema
        >(),
      },
    },
  },
};
