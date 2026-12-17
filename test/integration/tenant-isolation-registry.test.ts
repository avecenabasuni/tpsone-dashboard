// Penjaga kelengkapan suite anti bocor (Req 3.9, design.md multi-tenant
// "Suite anti bocor"). Setiap fungsi yang di-export modul per Tenant wajib
// punya kasus isolasi di `tenant-isolation.test.ts`, atau masuk daftar
// pengecualian bertulis alasan. Fungsi baru yang lupa diuji membuat test ini
// gagal.
/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import * as aiDbTools from "../../worker/ai/tools/db";
import * as aiGoogleTools from "../../worker/ai/tools/google";
import * as aiWriteTools from "../../worker/ai/tools/write";
import * as activities from "../../worker/services/activities";
import * as aiProviders from "../../worker/services/ai-providers";
import * as certifications from "../../worker/services/certifications";
import * as customers from "../../worker/services/customers";
import * as googleImport from "../../worker/services/google-import";
import * as insights from "../../worker/services/insights";
import * as personnel from "../../worker/services/personnel";
import * as products from "../../worker/services/products";
import * as projectAttachments from "../../worker/services/project-attachments";
import * as projectComments from "../../worker/services/project-comments";
import * as projectHistory from "../../worker/services/project-history";
import * as projectImport from "../../worker/services/project-import";
import * as projects from "../../worker/services/projects";
import * as recentChanges from "../../worker/services/recent-changes";
import * as reportAggregate from "../../worker/services/report-aggregate";
import * as reports from "../../worker/services/reports";
import * as salesPeople from "../../worker/services/sales-people";
import * as savedViews from "../../worker/services/saved-views";
import * as stageRules from "../../worker/services/stage-rules";
import * as stages from "../../worker/services/stages";
import * as suggestions from "../../worker/services/suggestions";
import * as targets from "../../worker/services/targets";
import * as team from "../../worker/services/team";
import * as tenantMembers from "../../worker/services/tenant-members";
import * as tenantSelectionStore from "../../worker/services/tenant-selection-store";
import * as tenants from "../../worker/services/tenants";

const isolationSource = Object.values(
  import.meta.glob<string>("./tenant-isolation.test.ts", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];

/**
 * `case`: judul `describe` di tenant-isolation.test.ts yang memuat kasusnya,
 * ditambah penanda (rute, nama fungsi, atau nama tool) yang harus muncul di
 * file itu. `except`: alasan fungsi tidak butuh kasus isolasi sendiri.
 */
type Entry = { case: string; marker: string } | { except: string };

const REGISTRY: Record<
  string,
  { module: Record<string, unknown>; entries: Record<string, Entry> }
> = {
  "services/projects.ts": {
    module: projects,
    entries: {
      listProjects: { case: "Anti bocor: projects.ts", marker: '"/projects"' },
      loadDivisionAccess: {
        except:
          "Membaca divisi untuk project yang sudah dimuat lewat projectVisible (cek izin edit), tidak mengembalikan data ke client.",
      },
      canEditLoadedProject: {
        except:
          "Cek izin untuk project yang sudah dimuat lewat loadActiveProject (scope), hasilnya boolean.",
      },
      getProject: {
        case: "Anti bocor: projects.ts",
        marker: "detail project B dibalas 404",
      },
      createProject: {
        case: "Anti bocor: projects.ts",
        marker: 'api("POST", "/projects"',
      },
      updateProject: {
        case: "Anti bocor: projects.ts",
        marker: "update project A ke owner atau produk B",
      },
      deleteProject: {
        case: "Anti bocor: projects.ts",
        marker: "dan project B dibalas 404",
      },
      listLinkCandidates: {
        except:
          "Pencarian pasangan deal sengaja lintas divisi (hanya ringkasan, tanpa nilai deal); dicakup shared-deals-sync.test.ts.",
      },
      leaveSharedProject: {
        except:
          "Memuat project lewat loadActiveProject (scope) dengan izin per divisi; 404/403/409 dicakup shared-deals-sync.test.ts.",
      },
      bulkUpdateProjects: {
        except:
          "Hanya memanggil updateProject per id (scope tenant, izin edit, validasi, audit); deal di luar jangkauan gagal per item tanpa menyentuh data. Dicakup project-bulk.test.ts.",
      },
      loadActiveProject: {
        except:
          "Helper by-id dalam scope; dipakai updateProject, deleteProject, dan stages.ts yang diuji 404 untuk project B.",
      },
      loadProjectStages: {
        except:
          "Hanya dipanggil sesudah project dimuat lewat scope (getProject, updateProject, stages.ts).",
      },
    },
  },
  "services/project-comments.ts": {
    module: projectComments,
    entries: {
      loadVisibleProject: {
        case: "Anti bocor: project-comments.ts dan project-history.ts",
        marker: "komentar dan riwayat project B dibalas 404",
      },
      listProjectComments: {
        case: "Anti bocor: project-comments.ts dan project-history.ts",
        marker: "komentar dan riwayat project B dibalas 404",
      },
      createProjectComment: {
        case: "Anti bocor: project-comments.ts dan project-history.ts",
        marker: "komentar dan riwayat project B dibalas 404",
      },
      updateProjectComment: {
        case: "Anti bocor: project-comments.ts dan project-history.ts",
        marker: "komentar dan riwayat project B dibalas 404",
      },
      deleteProjectComment: {
        case: "Anti bocor: project-comments.ts dan project-history.ts",
        marker: "komentar dan riwayat project B dibalas 404",
      },
    },
  },
  "services/project-attachments.ts": {
    module: projectAttachments,
    entries: {
      listProjectAttachments: {
        case: "Anti bocor: project-attachments.ts",
        marker: "lampiran project B dibalas 404",
      },
      uploadProjectAttachment: {
        case: "Anti bocor: project-attachments.ts",
        marker: "lampiran project B dibalas 404",
      },
      getProjectAttachmentFile: {
        case: "Anti bocor: project-attachments.ts",
        marker: "lampiran project B dibalas 404",
      },
      deleteProjectAttachment: {
        case: "Anti bocor: project-attachments.ts",
        marker: "lampiran project B dibalas 404",
      },
    },
  },
  "services/project-history.ts": {
    module: projectHistory,
    entries: {
      getProjectHistory: {
        case: "Anti bocor: project-comments.ts dan project-history.ts",
        marker: "komentar dan riwayat project B dibalas 404",
      },
    },
  },
  "services/saved-views.ts": {
    module: savedViews,
    entries: {
      listSavedViews: {
        except:
          "Data pribadi actor sendiri: query selalu difilter personnel_id dari session, bukan input client, dan tidak membaca data per Tenant. Dicakup saved-views.test.ts.",
      },
      createSavedView: {
        except:
          "Data pribadi actor sendiri: personnel_id diisi dari session, bukan input client. Dicakup saved-views.test.ts.",
      },
      updateSavedView: {
        except:
          "Data pribadi actor sendiri: id dimuat bersama personnel_id actor, view user lain dibalas 404. Dicakup saved-views.test.ts.",
      },
      deleteSavedView: {
        except:
          "Data pribadi actor sendiri: id dimuat bersama personnel_id actor, view user lain dibalas 404. Dicakup saved-views.test.ts.",
      },
    },
  },
  "services/project-import.ts": {
    module: projectImport,
    entries: {
      previewImport: {
        except:
          "Tenant tujuan lewat resolveWriteTenant (wajib anggota); semua lookup dan pencocokan difilter tenantId; tim asing ditolak 400 di project-import.test.ts.",
      },
      commitImport: {
        except:
          "Tenant tujuan lewat resolveWriteTenant dan penyimpanan lewat createProject/updateProject (sudah punya kasus isolasi); dicakup project-import.test.ts.",
      },
    },
  },
  "services/stages.ts": {
    module: stages,
    entries: {
      // Satu kasus memanggil POST, PATCH, dan DELETE stage project B, lalu
      // PATCH dan DELETE stage B lewat URL project A (crossEdit, crossDelete).
      addStage: {
        case: "Anti bocor: stages.ts",
        marker: "stage project B dibalas 404",
      },
      updateStageDate: {
        case: "Anti bocor: stages.ts",
        marker: "const crossEdit",
      },
      deleteStage: {
        case: "Anti bocor: stages.ts",
        marker: "const crossDelete",
      },
    },
  },
  "services/stage-rules.ts": {
    module: stageRules,
    entries: {
      assertCloseIsLast: { except: "Fungsi murni aturan stage, tanpa DB." },
      toStageConflict: { except: "Pemetaan error, tanpa DB." },
      projectCacheStatement: {
        except:
          "Pembuat statement dengan tenantId dari project yang sudah dimuat lewat scope (dipakai stages.ts dan projects.ts).",
      },
      stageSyncStatements: {
        except:
          "Pembuat statement dengan tenantId dari project yang sudah dimuat lewat scope (dipakai createProject dan updateProject).",
      },
    },
  },
  "services/activities.ts": {
    module: activities,
    entries: {
      listActivities: {
        case: "Anti bocor: activities.ts",
        marker: '"/activities"',
      },
      createActivity: {
        case: "Anti bocor: activities.ts",
        marker: "create dengan tenant_id atau personnel milik B",
      },
      updateActivity: {
        case: "Anti bocor: activities.ts",
        marker: "update dan delete aktivitas B",
      },
      deleteActivity: {
        case: "Anti bocor: activities.ts",
        marker: "update dan delete aktivitas B",
      },
    },
  },
  "services/products.ts": {
    module: products,
    entries: {
      listProducts: {
        case: "Anti bocor: products.ts",
        marker: "?tenant_id=B dibalas 404",
      },
      createProduct: {
        case: "Anti bocor: products.ts",
        marker: "create dengan tenant_id B",
      },
      updateProduct: {
        case: "Anti bocor: products.ts",
        marker: "update dan delete produk B",
      },
      deleteProduct: {
        case: "Anti bocor: products.ts",
        marker: "update dan delete produk B",
      },
      isProductInUse: {
        except:
          "Cek pemakaian global (penugasan, project, sertifikasi; Req 6.7), hanya dipanggil sesudah produk dimuat lewat scope.",
      },
      listProductNameSuggestions: {
        except:
          "Sengaja lintas tim: hanya nama dan warna produk aktif (tanpa id, tim, atau penugasan) untuk menyamakan ejaan produk antar divisi TPS dan PS.",
      },
    },
  },
  "services/personnel.ts": {
    module: personnel,
    entries: {
      listPersonnel: {
        case: "Anti bocor: personnel.ts",
        marker: "?tenant_id=B dibalas 404",
      },
      setPersonnelProducts: {
        case: "Anti bocor: personnel.ts",
        marker: "setPersonnelProducts dengan tenant_id B",
      },
      createPersonnel: {
        case: "Anti bocor: personnel.ts",
        marker: "createPersonnel dengan produk B",
      },
      updatePersonnel: {
        except:
          "Personnel bersifat global dan hanya diubah Admin_Global (profil, role, resign); resign dan role → staff per Tenant diuji di tenant-members.test.ts.",
      },
      getOwnProfile: {
        except:
          "Hanya membaca baris personnel actor sendiri (id dari session) di tim tempat actor menjadi anggota; tanpa input client.",
      },
      updateOwnProfile: {
        except:
          "Hanya mengubah baris personnel actor sendiri (nama, panggilan, jabatan); id dari session, bukan input client, dan tidak membaca data per Tenant.",
      },
    },
  },
  "services/team.ts": {
    module: team,
    entries: {
      loadTeam: { case: "Anti bocor: team.ts", marker: "loadTeam(" },
    },
  },
  "services/certifications.ts": {
    module: certifications,
    entries: {
      listCertifications: {
        case: "Anti bocor: certifications.ts",
        marker: '"/certifications"',
      },
      listExpiringCertifications: {
        case: "Anti bocor: certifications.ts",
        marker: "listExpiringCertifications(",
      },
      listIssuers: {
        case: "Anti bocor: certifications.ts",
        marker: '"/certifications/issuers"',
      },
      createCertification: {
        case: "Anti bocor: certifications.ts",
        marker: "create untuk staff B atau dengan produk B",
      },
      updateCertification: {
        case: "Anti bocor: certifications.ts",
        marker: "ubah dan hapus sertifikasi B",
      },
      deleteCertification: {
        case: "Anti bocor: certifications.ts",
        marker: "ubah dan hapus sertifikasi B",
      },
    },
  },
  "services/reports.ts": {
    module: reports,
    entries: {
      reportSummary: {
        case: "Anti bocor: reports.ts",
        marker: "ALL dan bulan sama dengan dataset A saja",
      },
    },
  },
  "services/report-aggregate.ts": {
    module: reportAggregate,
    entries: {
      aggregateReport: {
        except:
          "Fungsi murni tanpa DB; datanya sudah difilter reportSummary yang diuji di reports.ts.",
      },
      trendMonths: {
        except: "Fungsi murni penghitung label bulan; tidak membaca data.",
      },
    },
  },
  "services/recent-changes.ts": {
    module: recentChanges,
    entries: {
      summarizeRecentChanges: {
        case: "Anti bocor: recent-changes.ts",
        marker: "summarizeRecentChanges(",
      },
    },
  },
  "services/customers.ts": {
    module: customers,
    entries: {
      searchCustomers: {
        except:
          "Data_Bersama: pencarian global di semua Tenant (Req 5.1, 5.2), tanpa hitungan relasi.",
      },
      findOrCreateCustomer: {
        except: "Data_Bersama: find-or-create global (Req 5.2).",
      },
      loadCustomer: {
        except: "Data_Bersama: muat customer global by-id.",
      },
      toCustomerView: { except: "Pemetaan view murni, tanpa DB." },
      renameCustomer: {
        case: "Anti bocor: customers.ts dan sales-people.ts",
        marker: "rename dan merge oleh non Admin_Global",
      },
      mergeCustomer: {
        case: "Anti bocor: customers.ts dan sales-people.ts",
        marker: "merge customer dan sales dengan project di 2 Tenant",
      },
    },
  },
  "services/sales-people.ts": {
    module: salesPeople,
    entries: {
      searchSalesPeople: {
        except:
          "Data_Bersama: pencarian global di semua Tenant (Req 5.1, 5.2), tanpa hitungan relasi.",
      },
      findOrCreateSalesPerson: {
        except: "Data_Bersama: find-or-create global (Req 5.2).",
      },
      loadSalesPerson: {
        except: "Data_Bersama: muat sales global by-id.",
      },
      renameSalesPerson: {
        case: "Anti bocor: customers.ts dan sales-people.ts",
        marker: "rename dan merge oleh non Admin_Global",
      },
      mergeSalesPerson: {
        case: "Anti bocor: customers.ts dan sales-people.ts",
        marker: "merge customer dan sales dengan project di 2 Tenant",
      },
    },
  },
  "services/suggestions.ts": {
    module: suggestions,
    entries: {
      listSuggestions: {
        case: "Anti bocor: suggestions.ts",
        marker: "daftar dan ubah status saran oleh non admin",
      },
      updateSuggestionStatus: {
        case: "Anti bocor: suggestions.ts",
        marker: "daftar dan ubah status saran oleh non admin",
      },
      createSuggestion: {
        case: "Anti bocor: suggestions.ts",
        marker: "snapshot berisi Pilihan_Tenant pengirim",
      },
      listImplementedSuggestions: {
        except:
          "Daftar saran yang sudah diterapkan untuk changelog, global untuk semua user dan tanpa Data_Per_Tenant.",
      },
    },
  },
  "services/targets.ts": {
    module: targets,
    entries: {
      productKeyOf: { except: "Fungsi murni normalisasi nama, tanpa DB." },
      listTargets: {
        except:
          "Data global perusahaan (target per produk), bukan data per Tenant; semua user login boleh baca. Dicakup targets.test.ts.",
      },
      upsertTarget: {
        except:
          "Data global admin (target per produk), bukan data per Tenant; akses dibatasi admin di service. Dicakup targets.test.ts.",
      },
      deleteTarget: {
        except:
          "Data global admin (target per produk), bukan data per Tenant; akses dibatasi admin di service. Dicakup targets.test.ts.",
      },
    },
  },
  "services/insights.ts": {
    module: insights,
    entries: {
      quarterIn: {
        except: "Fungsi murni pemetaan tanggal ke kuartal, tanpa DB.",
      },
      getInsights: {
        except:
          "Membaca project lewat projectVisible (Pilihan_Tenant + jangkauan); kasus 'Pilihan_Tenant tanpa tim B' dan deal bersama di insights.test.ts.",
      },
    },
  },
  "services/tenant-selection-store.ts": {
    module: tenantSelectionStore,
    entries: {
      replaceTenantSelection: {
        case: "Anti bocor: tenant-selection-store.ts",
        marker: "PUT tenant-selection berisi Tenant B",
      },
    },
  },
  "services/tenant-members.ts": {
    module: tenantMembers,
    entries: {
      listTenantMembers: {
        case: "Anti bocor: tenant-members.ts",
        marker:
          "actor non Admin_Global dibalas 403 untuk daftar, tambah, dan ubah keanggotaan",
      },
      addTenantMember: {
        case: "Anti bocor: tenant-members.ts",
        marker:
          "actor non Admin_Global dibalas 403 untuk daftar, tambah, dan ubah keanggotaan",
      },
      updateTenantMember: {
        case: "Anti bocor: tenant-members.ts",
        marker:
          "actor non Admin_Global dibalas 403 untuk daftar, tambah, dan ubah keanggotaan",
      },
      membershipStamp: {
        except: "Ekspresi SQL `updated_at` keanggotaan, tanpa query sendiri.",
      },
      membershipStampValue: {
        except: "Fungsi murni penghitung stamp, tanpa DB.",
      },
      activeInOtherTenant: {
        except:
          "Guard SQL staff satu Tenant, dipakai di dalam batch fungsi yang sudah diuji; tanpa query sendiri.",
      },
      atMostOneActiveMembership: {
        except:
          "Guard SQL ubah role menjadi staff di updatePersonnel (Admin_Global); tanpa query sendiri.",
      },
      loadActiveTenantForMembership: {
        except:
          "Muat Tenant by-id untuk keanggotaan, hanya dipanggil fungsi Admin_Global (createPersonnel, addTenantMember) setelah cek izin.",
      },
      newMemberStatements: {
        except:
          "Statement keanggotaan personnel baru, dipakai createPersonnel (Admin_Global, kasus 'createPersonnel dengan produk B').",
      },
      deactivateMemberStatements: {
        except:
          "Statement nonaktifkan keanggotaan, dipakai updateTenantMember dan reactivateTenant (Admin_Global).",
      },
      loadMembershipsForResign: {
        except:
          "Baca keanggotaan satu personnel untuk resign, hanya dipanggil updatePersonnel (Admin_Global).",
      },
      resignMemberStatements: {
        except:
          "Statement resign, dipakai updatePersonnel (Admin_Global); diuji di tenant-members.test.ts.",
      },
      activeMembershipsInActiveTenants: {
        except:
          "Baca keanggotaan satu personnel untuk cek role → staff, hanya dipanggil updatePersonnel (Admin_Global).",
      },
      activeMembershipTenantIds: {
        except:
          "Baca semua keanggotaan aktif satu personnel (termasuk Tenant diarsip) untuk cek produk role → staff, hanya dipanggil updatePersonnel (Admin_Global).",
      },
    },
  },
  "services/tenants.ts": {
    module: tenants,
    entries: {
      listTenants: {
        case: "Anti bocor: tenants.ts",
        marker: "actor non Admin_Global dibalas 403 untuk daftar, buat, rename",
      },
      createTenant: {
        case: "Anti bocor: tenants.ts",
        marker: "actor non Admin_Global dibalas 403 untuk daftar, buat, rename",
      },
      renameTenant: {
        case: "Anti bocor: tenants.ts",
        marker: "actor non Admin_Global dibalas 403 untuk daftar, buat, rename",
      },
      archiveTenant: {
        case: "Anti bocor: tenants.ts",
        marker: "actor non Admin_Global dibalas 403 untuk daftar, buat, rename",
      },
      getReactivationPreview: {
        case: "Anti bocor: tenants.ts",
        marker: "/reactivation-preview`",
      },
      reactivateTenant: {
        case: "Anti bocor: tenants.ts",
        marker: "/reactivate`",
      },
      getDeletePreview: {
        case: "Anti bocor: tenants.ts",
        marker: "/delete-preview`",
      },
      deleteTenant: {
        case: "Anti bocor: tenants.ts",
        marker: '{ confirm_name: "Hapus Paksa" }',
      },
    },
  },
  "services/ai-providers.ts": {
    module: aiProviders,
    entries: {
      listAiProviders: {
        except:
          "Data global admin (provider AI), bukan data per Tenant; akses dibatasi admin di service.",
      },
      createAiProvider: {
        except:
          "Data global admin (provider AI), bukan data per Tenant; akses dibatasi admin di service.",
      },
      updateAiProvider: {
        except:
          "Data global admin (provider AI), bukan data per Tenant; akses dibatasi admin di service.",
      },
      deleteAiProvider: {
        except:
          "Data global admin (provider AI), bukan data per Tenant; akses dibatasi admin di service.",
      },
      setAiProviderChain: {
        except:
          "Data global admin (provider AI), bukan data per Tenant; akses dibatasi admin di service.",
      },
      testAiProvider: {
        except:
          "Data global admin (provider AI), bukan data per Tenant; akses dibatasi admin di service.",
      },
      loadProviderChain: {
        except:
          "Urutan failover global provider AI untuk chat semua pengguna; tidak membaca data per Tenant.",
      },
    },
  },
  "services/google-import.ts": {
    module: googleImport,
    entries: {
      scanGoogle: {
        except:
          "Data pribadi actor sendiri (kandidat import Google); service membatasi ke personnel actor dan sumber data lewat service biasa yang menegakkan scope.",
      },
      listImportBatches: {
        except:
          "Data pribadi actor sendiri (kandidat import Google); service membatasi ke personnel actor dan sumber data lewat service biasa yang menegakkan scope.",
      },
      getImportBatch: {
        except:
          "Data pribadi actor sendiri (kandidat import Google); service membatasi ke personnel actor dan sumber data lewat service biasa yang menegakkan scope.",
      },
      updateImportCandidate: {
        except:
          "Data pribadi actor sendiri (kandidat import Google); service membatasi ke personnel actor dan sumber data lewat service biasa yang menegakkan scope.",
      },
      commitImportCandidates: {
        except:
          "Data pribadi actor sendiri (kandidat import Google); service membatasi ke personnel actor dan sumber data lewat service biasa yang menegakkan scope.",
      },
      skipImportCandidates: {
        except:
          "Data pribadi actor sendiri (kandidat import Google); service membatasi ke personnel actor dan sumber data lewat service biasa yang menegakkan scope.",
      },
      ignoreImportSource: {
        except:
          "Data pribadi actor sendiri (kandidat import Google); service membatasi ke personnel actor dan sumber data lewat service biasa yang menegakkan scope.",
      },
    },
  },
  "ai/tools/db.ts": {
    module: aiDbTools,
    entries: {
      createDbTools: {
        case: "Anti bocor: ai/tools/db.ts",
        marker: "search_projects",
      },
    },
  },
  "ai/tools/write.ts": {
    module: aiWriteTools,
    entries: {
      createWriteTools: {
        case: "Anti bocor: ai/tools/write.ts",
        marker: "add_stage ke project B setelah approval",
      },
    },
  },
  "ai/tools/google.ts": {
    module: aiGoogleTools,
    entries: {
      createGoogleTools: {
        case: "Anti bocor: ai/tools/google.ts",
        marker: "list_events dan search_email dengan person_email staff B",
      },
    },
  },
};

describe("registry isolasi", () => {
  it("membaca isi tenant-isolation.test.ts", () => {
    expect(isolationSource).toBeTypeOf("string");
    expect(isolationSource?.length ?? 0).toBeGreaterThan(1000);
  });

  for (const [name, { module, entries }] of Object.entries(REGISTRY)) {
    it(`${name}: setiap fungsi yang di-export punya kasus isolasi atau pengecualian`, () => {
      const exported = Object.entries(module)
        .filter(([, value]) => typeof value === "function")
        .map(([key]) => key)
        .sort();
      expect(exported.length).toBeGreaterThan(0);
      const missing = exported.filter((fn) => !(fn in entries));
      expect(missing, `${name} belum terdaftar`).toEqual([]);
      const stale = Object.keys(entries).filter((fn) => !exported.includes(fn));
      expect(stale, `${name} terdaftar tapi tidak di-export`).toEqual([]);

      for (const [fn, entry] of Object.entries(entries)) {
        if ("except" in entry) {
          expect(entry.except.length, `${name} ${fn}`).toBeGreaterThan(10);
          continue;
        }
        expect(isolationSource, `${name} ${fn}: describe`).toContain(
          `describe("${entry.case}"`,
        );
        expect(isolationSource, `${name} ${fn}: penanda`).toContain(
          entry.marker,
        );
      }
    });
  }
});
