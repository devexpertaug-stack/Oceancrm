import type { Property } from "./types";

export interface LeadRequirementsLike {
  purpose?: string | null;
  property_type?: string | null;
  preferred_location?: string | null;
  budget_min?: number | null;
  budget_max?: number | null;
  bedrooms?: string | null;
}

/** First whole number in "3", "3-4", "3 BHK" → 3. */
export function parseBedrooms(raw: string | null | undefined): number | null {
  const m = String(raw ?? "").match(/\d+/);
  return m ? Number(m[0]) : null;
}

const TYPE_ALIASES: Record<string, string> = {
  flat: "apartment",
  apartments: "apartment",
  condo: "apartment",
  builder_floor: "apartment",
  "builder floor": "apartment",
  house: "villa",
  bungalow: "villa",
  land: "plot",
  shop: "retail",
  commercial: "office",
};

function normalType(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return null;
  return TYPE_ALIASES[s] ?? s;
}

/**
 * Rank available listings against a lead's requirements. Higher is
 * better; listings that break a hard constraint (wrong sale/rent side,
 * not available, well over budget) are dropped.
 */
export function rankListings(lead: LeadRequirementsLike, listings: Property[], limit = 3): Property[] {
  const wantRent = lead.purpose === "rent";
  const wantType = normalType(lead.property_type);
  const beds = parseBedrooms(lead.bedrooms);
  const loc = String(lead.preferred_location ?? "").trim().toLowerCase();
  const locWords = loc.split(/[\s,/]+/).filter((w) => w.length > 2);
  const max = lead.budget_max ?? null;
  const min = lead.budget_min ?? null;

  const scored: { p: Property; score: number }[] = [];
  for (const p of listings) {
    if (p.status !== "available") continue;
    if (lead.purpose && lead.purpose !== "sell" && lead.purpose !== "lease_out") {
      if (wantRent !== (p.listing_type === "rent")) continue;
    }
    if (max != null && p.price != null && Number(p.price) > max * 1.15) continue;

    let score = 1;
    if (wantType && p.property_type === wantType) score += 3;
    if (beds != null && p.bedrooms != null) {
      if (p.bedrooms === beds) score += 2;
      else if (Math.abs(p.bedrooms - beds) === 1) score += 0.5;
    }
    if (locWords.length) {
      const hay = `${p.location ?? ""} ${p.city ?? ""} ${p.title}`.toLowerCase();
      if (locWords.some((w) => hay.includes(w))) score += 3;
    }
    if (max != null && p.price != null && Number(p.price) <= max) score += 1;
    if (min != null && p.price != null && Number(p.price) < min * 0.7) score -= 1;
    scored.push({ p, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.p);
}
