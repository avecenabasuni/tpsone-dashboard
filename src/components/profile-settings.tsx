import { externalToolsEnabled } from "@/lib/external-tools";
// Settings > Profil: profil milik user sendiri dalam satu halaman. Nama,
// nama panggilan, dan jabatan diubah sendiri; email, role, atasan, dan tim
// tetap diatur admin/manager (server menegakkan lewat PATCH /api/me/profile).

import { ROLE_LABELS } from "@shared/org";
import { worksWithDeals } from "@shared/tenant";
import type { MeResponse, PersonnelView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { GoogleConnectionCard } from "@/components/google-connection-card";
import { MemberCertifications } from "@/components/member-profile";
import { MyProductsCard } from "@/components/my-products-card";
import { QueryError } from "@/components/query-error";
import { SaveLabel } from "@/components/save-label";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { ApiError, toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";

type Draft = { full_name: string; short_name: string; title: string };

function draftOf(profile: PersonnelView): Draft {
  return {
    full_name: profile.full_name,
    short_name: profile.short_name,
    title: profile.title ?? "",
  };
}

export function ProfileSettings({ me }: { me: MeResponse }) {
  const {
    data: profile,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.ownProfile,
    queryFn: () => unwrap(api.api.me.profile.$get()),
  });

  if (isPending) {
    return (
      <LoadingBlock label="Memuat profil…">
        <Skeleton className="h-72 w-full" />
      </LoadingBlock>
    );
  }
  if (isError) {
    return <QueryError error={error} onRetry={() => void refetch()} />;
  }
  if (!profile) {
    return (
      <p className="text-muted-foreground text-sm">Profil tidak ditemukan.</p>
    );
  }
  return (
    <div className="flex w-full flex-col gap-6 *:max-w-none">
      <ProfileForm profile={profile} />
      {externalToolsEnabled && <GoogleConnectionCard />}
      {me.tenants.access.length > 0 ? (
        <Card className="@container/certs gap-2">
          <CardHeader>
            <CardTitle>Sertifikasi Saya</CardTitle>
          </CardHeader>
          <CardContent>
            <MemberCertifications personnelId={profile.id} compact />
          </CardContent>
        </Card>
      ) : null}
      {worksWithDeals(me.tenants.access) ? (
        <MyProductsCard me={me} profile={profile} />
      ) : null}
    </div>
  );
}

function ProfileForm({ profile }: { profile: PersonnelView }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => draftOf(profile));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const original = draftOf(profile);
  const changed = (Object.keys(draft) as (keyof Draft)[]).filter(
    (key) => draft[key].trim() !== original[key],
  );
  // Data profil bisa di-refetch (mis. setelah produk disimpan). Isian yang
  // sedang diketik tidak boleh tertimpa.
  const dirtyRef = useRef(false);
  dirtyRef.current = changed.length > 0;
  useEffect(() => {
    if (!dirtyRef.current) setDraft(draftOf(profile));
  }, [profile]);

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.me.profile.$patch({
          json: Object.fromEntries(
            changed.map((key) => [key, draft[key].trim()]),
          ),
        }),
      ),
    onSuccess: async (saved) => {
      setFieldErrors({});
      dirtyRef.current = false;
      setDraft(draftOf(saved));
      queryClient.setQueryData(queryKeys.ownProfile, saved);
      toast.success("Profil disimpan.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.me, exact: true }),
      ]);
      // Nama di topbar dan sidebar dibaca dari konteks route.
      await router.invalidate();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fields) {
        setFieldErrors(err.fields);
        return;
      }
      toastApiError(err);
    },
  });

  const field = (key: keyof Draft, label: string, max: number) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${id}-${key}`} className="font-medium text-sm">
        {label}
      </label>
      <Input
        id={`${id}-${key}`}
        name={key}
        readOnly={save.isPending}
        autoComplete={
          key === "full_name"
            ? "name"
            : key === "short_name"
              ? "nickname"
              : "organization-title"
        }
        value={draft[key]}
        maxLength={max}
        aria-invalid={fieldErrors[key] ? true : undefined}
        aria-describedby={fieldErrors[key] ? `${id}-${key}-error` : undefined}
        onChange={(event) =>
          setDraft((prev) => ({ ...prev, [key]: event.target.value }))
        }
      />
      {fieldErrors[key] ? (
        <p
          role="alert"
          id={`${id}-${key}-error`}
          className="text-destructive text-xs"
        >
          {fieldErrors[key]}
        </p>
      ) : null}
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <div className="grid min-w-0 gap-1">
          <CardTitle>Profil Saya</CardTitle>
          <p className="text-xs text-muted-foreground">
            Anda bisa mengubah nama dan jabatan. Admin atau manager mengatur
            email, peran, atasan, dan tim.
          </p>
        </div>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (changed.length > 0 && !save.isPending) save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {field("full_name", "Nama Lengkap", 120)}
            {field("short_name", "Nama Panggilan", 40)}
            <div className="sm:col-span-2">
              {field("title", "Jabatan", 120)}
            </div>
          </div>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-y-2 text-sm">
            <dt className="text-muted-foreground">Email</dt>
            <dd className="max-sm:mb-2 [overflow-wrap:anywhere]">
              {profile.email}
            </dd>
            <dt className="text-muted-foreground">Peran</dt>
            <dd>{ROLE_LABELS[profile.role]}</dd>
          </dl>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              type="submit"
              className="w-full sm:w-52"
              aria-busy={save.isPending}
              disabled={changed.length === 0 || save.isPending}
            >
              <SaveLabel
                pending={save.isPending}
                saved={save.isSuccess && changed.length === 0}
                label="Simpan profil"
              />
            </Button>
            {changed.length > 0 && !save.isPending ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setDraft(original);
                  setFieldErrors({});
                }}
              >
                Batal
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
