"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  BedDouble,
  Bath,
  Building2,
  Copy,
  ExternalLink,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Ruler,
  Search,
  Trash2,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NativeSelect } from "@/components/property/native-select";
import { PropertyFormDialog } from "@/components/property/property-form-dialog";
import { formatPrice, propertyShareText } from "@/lib/property/format";
import { PROPERTY_STATUSES, PROPERTY_TYPES, type Property, type PropertyStatus } from "@/lib/property/types";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<PropertyStatus, string> = {
  available: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
  reserved: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
  sold: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-500/20 dark:text-slate-300 dark:ring-slate-500/30",
  rented: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-500/20 dark:text-slate-300 dark:ring-slate-500/30",
  off_market: "bg-slate-100 text-slate-500 ring-slate-200 dark:bg-slate-500/20 dark:text-slate-400 dark:ring-slate-500/30",
};

export default function PropertiesPage() {
  return (
    <Suspense fallback={null}>
      <PropertiesInner />
    </Suspense>
  );
}

function PropertiesInner() {
  const t = useTranslations("Property.listings");
  const tt = useTranslations("Property.types");
  const tShare = useTranslations("Property.share");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { accountId, accountRole } = useAuth();
  const canEdit = accountRole === "owner" || accountRole === "admin" || accountRole === "agent";
  const canDelete = accountRole === "owner" || accountRole === "admin";

  const [rows, setRows] = useState<Property[] | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>("active");
  const [listing, setListing] = useState<string>("all");
  const [ptype, setPtype] = useState<string>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Property | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    const { data, error } = await createClient()
      .from("properties")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) {
      toast.error(t("loadFailed"), { description: error.message });
      setRows([]);
      return;
    }
    setRows((data ?? []) as Property[]);
  }, [accountId, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
    void load();
  }, [load]);

  // /properties?new=1 (from the dashboard "New" menu) opens the form.
  useEffect(() => {
    if (searchParams.get("new") === "1" && canEdit) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
      setEditing(null);
      setFormOpen(true);
      router.replace("/properties");
    }
  }, [searchParams, canEdit, router]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? []).filter((p) => {
      if (status === "active" && !(p.status === "available" || p.status === "reserved")) return false;
      if (status !== "active" && status !== "all" && p.status !== status) return false;
      if (listing !== "all" && p.listing_type !== listing) return false;
      if (ptype !== "all" && p.property_type !== ptype) return false;
      if (!q) return true;
      return [p.title, p.reference, p.location, p.city, p.description]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [rows, query, status, listing, ptype]);

  const stats = useMemo(() => {
    const all = rows ?? [];
    return {
      available: all.filter((p) => p.status === "available").length,
      reserved: all.filter((p) => p.status === "reserved").length,
      closed: all.filter((p) => p.status === "sold" || p.status === "rented").length,
    };
  }, [rows]);

  async function copyShare(p: Property) {
    const text = propertyShareText(p, {
      forSale: tShare("forSale"),
      forRent: tShare("forRent"),
      perMonth: tShare("perMonth"),
      beds: tShare("beds"),
      baths: tShare("baths"),
      sqft: tShare("sqft"),
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  async function remove(p: Property) {
    const { error } = await createClient().from("properties").delete().eq("id", p.id);
    if (error) {
      toast.error(t("deleteFailed"), { description: error.message });
      return;
    }
    toast.success(t("deleted"));
    void load();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <StatChip label={t("statAvailable")} value={stats.available} tone="emerald" />
          <StatChip label={t("statReserved")} value={stats.reserved} tone="amber" />
          <StatChip label={t("statClosed")} value={stats.closed} tone="slate" />
        </div>
        {canEdit && (
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="size-4" />
            {t("add")}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-xs">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="pl-9"
          />
        </div>
        <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} className="w-48" aria-label={t("fieldStatus")}>
          <option value="active">{t("filterActive")}</option>
          <option value="all">{t("filterAllStatuses")}</option>
          {PROPERTY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`status_${s}`)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect value={listing} onChange={(e) => setListing(e.target.value)} className="w-36" aria-label={t("fieldListingType")}>
          <option value="all">{t("filterSaleAndRent")}</option>
          <option value="sale">{t("listing_sale")}</option>
          <option value="rent">{t("listing_rent")}</option>
        </NativeSelect>
        <NativeSelect value={ptype} onChange={(e) => setPtype(e.target.value)} className="w-48" aria-label={t("fieldPropertyType")}>
          <option value="all">{t("filterAllTypes")}</option>
          {PROPERTY_TYPES.map((v) => (
            <option key={v} value={v}>
              {tt(v)}
            </option>
          ))}
        </NativeSelect>
      </div>

      {rows === null ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-72 animate-pulse rounded-xl border border-border bg-muted/50" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card py-16 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Building2 className="size-6" />
          </div>
          <div>
            <p className="font-semibold text-foreground">{rows.length === 0 ? t("emptyTitle") : t("noMatches")}</p>
            <p className="mt-1 text-sm text-muted-foreground">{rows.length === 0 ? t("emptyBody") : t("noMatchesBody")}</p>
          </div>
          {rows.length === 0 && canEdit && (
            <Button onClick={() => setFormOpen(true)}>
              <Plus className="size-4" />
              {t("add")}
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((p) => (
            <article
              key={p.id}
              className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs transition-shadow hover:shadow-md"
            >
              <div className="relative aspect-[16/9] bg-gradient-to-br from-[oklch(0.36_0.085_258)] to-[oklch(0.5_0.09_230)]">
                {p.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center text-white/30">
                    <Building2 className="size-14" strokeWidth={1.25} />
                  </div>
                )}
                <div className="absolute left-3 top-3 flex gap-1.5">
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1", STATUS_STYLES[p.status])}>
                    {t(`status_${p.status}`)}
                  </span>
                  <span className="rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-slate-800 ring-1 ring-white/60">
                    {t(`listing_${p.listing_type}`)}
                  </span>
                </div>
                {p.reference && (
                  <span className="absolute right-3 top-3 rounded-md bg-black/45 px-1.5 py-0.5 font-mono text-[11px] text-white">
                    {p.reference}
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-lg font-semibold tracking-tight text-foreground">
                      {formatPrice(p.price, p.currency)}
                      {p.listing_type === "rent" && p.price != null && (
                        <span className="ml-1 text-sm font-normal text-muted-foreground">{tShare("perMonth")}</span>
                      )}
                    </p>
                    <h3 className="truncate text-sm font-medium text-foreground" title={p.title}>
                      {p.title}
                    </h3>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button variant="ghost" size="icon-sm" aria-label={t("actions")}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => copyShare(p)}>
                        <Copy className="size-4" />
                        {t("copyWhatsApp")}
                      </DropdownMenuItem>
                      {p.listing_url && (
                        <DropdownMenuItem onClick={() => window.open(p.listing_url!, "_blank", "noopener,noreferrer")}>
                          <ExternalLink className="size-4" />
                          {t("openListing")}
                        </DropdownMenuItem>
                      )}
                      {canEdit && (
                        <DropdownMenuItem
                          onClick={() => {
                            setEditing(p);
                            setFormOpen(true);
                          }}
                        >
                          <Pencil className="size-4" />
                          {t("edit")}
                        </DropdownMenuItem>
                      )}
                      {canDelete && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => remove(p)}>
                            <Trash2 className="size-4" />
                            {t("delete")}
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {(p.location || p.city) && (
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="size-3.5 shrink-0" />
                    <span className="truncate">{[p.location, p.city].filter(Boolean).join(", ")}</span>
                  </p>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{tt(p.property_type)}</span>
                  {p.bedrooms != null && (
                    <span className="flex items-center gap-1">
                      <BedDouble className="size-3.5" />
                      {p.bedrooms}
                    </span>
                  )}
                  {p.bathrooms != null && (
                    <span className="flex items-center gap-1">
                      <Bath className="size-3.5" />
                      {p.bathrooms}
                    </span>
                  )}
                  {p.area_sqft != null && (
                    <span className="flex items-center gap-1">
                      <Ruler className="size-3.5" />
                      {new Intl.NumberFormat("en-US").format(Number(p.area_sqft))} {tShare("sqft")}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => copyShare(p)}
                    className="ml-auto inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  >
                    <Copy className="size-3.5" />
                    {t("share")}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <PropertyFormDialog open={formOpen} onOpenChange={setFormOpen} property={editing} onSaved={load} />
    </div>
  );
}

function StatChip({ label, value, tone }: { label: string; value: number; tone: "emerald" | "amber" | "slate" }) {
  const dot = { emerald: "bg-emerald-500", amber: "bg-amber-500", slate: "bg-slate-400" }[tone];
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-sm shadow-xs">
      <span className={cn("size-2 rounded-full", dot)} />
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
      <span className="text-muted-foreground">{label}</span>
    </span>
  );
}
