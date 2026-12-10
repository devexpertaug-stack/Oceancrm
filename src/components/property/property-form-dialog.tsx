"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/property/native-select";
import {
  LISTING_TYPES,
  PROPERTY_STATUSES,
  PROPERTY_TYPES,
  type Property,
} from "@/lib/property/types";

type Draft = {
  title: string;
  reference: string;
  listing_type: string;
  property_type: string;
  status: string;
  price: string;
  location: string;
  city: string;
  bedrooms: string;
  bathrooms: string;
  area_sqft: string;
  description: string;
  image_url: string;
  listing_url: string;
  amenities: string;
};

function toDraft(p: Property | null): Draft {
  return {
    title: p?.title ?? "",
    reference: p?.reference ?? "",
    listing_type: p?.listing_type ?? "sale",
    property_type: p?.property_type ?? "apartment",
    status: p?.status ?? "available",
    price: p?.price != null ? String(p.price) : "",
    location: p?.location ?? "",
    city: p?.city ?? "",
    bedrooms: p?.bedrooms != null ? String(p.bedrooms) : "",
    bathrooms: p?.bathrooms != null ? String(p.bathrooms) : "",
    area_sqft: p?.area_sqft != null ? String(p.area_sqft) : "",
    description: p?.description ?? "",
    image_url: p?.image_url ?? "",
    listing_url: p?.listing_url ?? "",
    amenities: (p?.amenities ?? []).join(", "),
  };
}

function num(v: string): number | null {
  const n = Number(v.replace(/[, ]/g, ""));
  return v.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n;
}

function safeUrl(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function PropertyFormDialog({
  open,
  onOpenChange,
  property,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  property: Property | null;
  onSaved: () => void;
}) {
  const t = useTranslations("Property.listings");
  const tt = useTranslations("Property.types");
  const { accountId, defaultCurrency } = useAuth();
  const [draft, setDraft] = useState<Draft>(() => toDraft(property));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset/load on open, as elsewhere in the app
    if (open) setDraft(toDraft(property));
  }, [open, property]);

  const set = (k: keyof Draft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [k]: e.target.value }));

  async function save() {
    if (!accountId) return;
    if (!draft.title.trim()) {
      toast.error(t("titleRequired"));
      return;
    }
    setSaving(true);
    const row = {
      title: draft.title.trim().slice(0, 200),
      reference: draft.reference.trim() || null,
      listing_type: draft.listing_type,
      property_type: draft.property_type,
      status: draft.status,
      price: num(draft.price),
      location: draft.location.trim() || null,
      city: draft.city.trim() || null,
      bedrooms: num(draft.bedrooms),
      bathrooms: num(draft.bathrooms),
      area_sqft: num(draft.area_sqft),
      description: draft.description.trim() || null,
      image_url: safeUrl(draft.image_url),
      listing_url: safeUrl(draft.listing_url),
      amenities: draft.amenities
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean)
        .slice(0, 20),
    };
    const supabase = createClient();
    const { error } = property
      ? await supabase.from("properties").update(row).eq("id", property.id)
      : await supabase
          .from("properties")
          .insert({ ...row, account_id: accountId, currency: defaultCurrency });
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"), { description: error.message });
      return;
    }
    toast.success(property ? t("updated") : t("created"));
    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{property ? t("editTitle") : t("addTitle")}</DialogTitle>
          <DialogDescription>{t("formHint")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-6">
          <div className="grid gap-1.5 sm:col-span-4">
            <Label htmlFor="p-title">{t("fieldTitle")}</Label>
            <Input id="p-title" value={draft.title} onChange={set("title")} placeholder={t("titlePlaceholder")} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="p-ref">{t("fieldReference")}</Label>
            <Input id="p-ref" value={draft.reference} onChange={set("reference")} placeholder="OE-101" />
          </div>

          <div className="grid gap-1.5 sm:col-span-2">
            <Label>{t("fieldListingType")}</Label>
            <NativeSelect value={draft.listing_type} onChange={set("listing_type")}>
              {LISTING_TYPES.map((v) => (
                <option key={v} value={v}>
                  {t(`listing_${v}`)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label>{t("fieldPropertyType")}</Label>
            <NativeSelect value={draft.property_type} onChange={set("property_type")}>
              {PROPERTY_TYPES.map((v) => (
                <option key={v} value={v}>
                  {tt(v)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label>{t("fieldStatus")}</Label>
            <NativeSelect value={draft.status} onChange={set("status")}>
              {PROPERTY_STATUSES.map((v) => (
                <option key={v} value={v}>
                  {t(`status_${v}`)}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="p-price">
              {t("fieldPrice")} ({property?.currency ?? defaultCurrency})
            </Label>
            <Input id="p-price" inputMode="numeric" value={draft.price} onChange={set("price")} placeholder="32500000" />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="p-loc">{t("fieldLocation")}</Label>
            <Input id="p-loc" value={draft.location} onChange={set("location")} placeholder={t("locationPlaceholder")} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="p-city">{t("fieldCity")}</Label>
            <Input id="p-city" value={draft.city} onChange={set("city")} />
          </div>

          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="p-beds">{t("fieldBedrooms")}</Label>
            <Input id="p-beds" inputMode="numeric" value={draft.bedrooms} onChange={set("bedrooms")} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="p-baths">{t("fieldBathrooms")}</Label>
            <Input id="p-baths" inputMode="numeric" value={draft.bathrooms} onChange={set("bathrooms")} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="p-area">{t("fieldArea")}</Label>
            <Input id="p-area" inputMode="numeric" value={draft.area_sqft} onChange={set("area_sqft")} />
          </div>

          <div className="grid gap-1.5 sm:col-span-6">
            <Label htmlFor="p-amen">{t("fieldAmenities")}</Label>
            <Input id="p-amen" value={draft.amenities} onChange={set("amenities")} placeholder={t("amenitiesPlaceholder")} />
          </div>
          <div className="grid gap-1.5 sm:col-span-6">
            <Label htmlFor="p-desc">{t("fieldDescription")}</Label>
            <Textarea id="p-desc" rows={3} value={draft.description} onChange={set("description")} />
          </div>
          <div className="grid gap-1.5 sm:col-span-3">
            <Label htmlFor="p-img">{t("fieldImage")}</Label>
            <Input id="p-img" value={draft.image_url} onChange={set("image_url")} placeholder="https://" />
          </div>
          <div className="grid gap-1.5 sm:col-span-3">
            <Label htmlFor="p-url">{t("fieldListingUrl")}</Label>
            <Input id="p-url" value={draft.listing_url} onChange={set("listing_url")} placeholder="https://" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {t("cancel")}
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {property ? t("save") : t("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
