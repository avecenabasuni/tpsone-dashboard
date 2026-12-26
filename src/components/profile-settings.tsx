// Settings > Profil: profil milik user sendiri dalam satu halaman. Nama,
// nama panggilan, dan jabatan diubah sendiri; email, role, atasan, dan tim
// tetap diatur admin/manager (server menegakkan lewat PATCH /api/me/profile).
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
import { roleLabel } from "@/components/topbar";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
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
    return <Skeleton className="h-72 max-w-2xl" />;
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
    <div className="flex max-w-2xl flex-col gap-6 *:max-w-none">
      <ProfileForm profile={profile} />
      {me.tenants.access.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Sertifikasi saya</CardTitle>
          </CardHeader>
          <CardContent>
            <MemberCertifications personnelId={profile.id} />
          </CardContent>
        </Card>
      ) : null}
      {worksWithDeals(me.tenants.access) ? (
        <MyProductsCard me={me} profile={profile} />
      ) : null}
      <GoogleConnectionCard />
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
        value={draft[key]}
        maxLength={max}
        aria-invalid={fieldErrors[key] ? true : undefined}
        aria-describedby={fieldErrors[key] ? `${id}-${key}-error` : undefined}
        onChange={(event) =>
          setDraft((prev) => ({ ...prev, [key]: event.target.value }))
        }
      />
      {fieldErrors[key] ? (
        <p id={`${id}-${key}-error`} className="text-destructive text-xs">
          {fieldErrors[key]}
        </p>
      ) : null}
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profil saya</CardTitle>
        <CardDescription>
          Nama dan jabatan bisa Anda ubah sendiri. Email, role, atasan, dan tim
          diatur admin atau manager.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (changed.length > 0) save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {field("full_name", "Nama lengkap", 120)}
            {field("short_name", "Nama panggilan", 40)}
            <div className="sm:col-span-2">
              {field("title", "Jabatan", 120)}
            </div>
          </div>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 rounded-xl bg-raised p-4 text-sm">
            <dt className="text-muted-foreground">Email</dt>
            <dd className="break-all">{profile.email}</dd>
            <dt className="text-muted-foreground">Role</dt>
            <dd>{roleLabel(profile.role)}</dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={changed.length === 0 || save.isPending}
            >
              {save.isPending ? "Menyimpan..." : "Simpan profil"}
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
