// Price formatting for listings and budgets. Indian rupees read in
// lakh / crore ("₹3.25 Cr", "₹98 L") because that is how buyers and
// agents in India talk about property prices; everything else uses a
// compact international form ("$1.2M", "AED 850k").

const SYMBOLS: Record<string, string> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  AED: "AED ",
  SAR: "SAR ",
  QAR: "QAR ",
};

function trimZeros(n: number, digits: number): string {
  return n.toFixed(digits).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

export function formatPrice(value: number | null | undefined, currency = "USD"): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const v = Number(value);
  const code = (currency || "USD").toUpperCase();
  const sym = SYMBOLS[code] ?? `${code} `;
  if (code === "INR") {
    if (v >= 1e7) return `${sym}${trimZeros(v / 1e7, 2)} Cr`;
    if (v >= 1e5) return `${sym}${trimZeros(v / 1e5, 2)} L`;
    return `${sym}${new Intl.NumberFormat("en-IN").format(v)}`;
  }
  if (v >= 1e9) return `${sym}${trimZeros(v / 1e9, 2)}B`;
  if (v >= 1e6) return `${sym}${trimZeros(v / 1e6, 2)}M`;
  if (v >= 1e4) return `${sym}${trimZeros(v / 1e3, 1)}k`;
  return `${sym}${new Intl.NumberFormat("en-US").format(v)}`;
}

/** "₹80 L – ₹1.2 Cr", "up to $900k", "from ₹50 L", or null when neither bound is set. */
export function formatBudget(
  min: number | null | undefined,
  max: number | null | undefined,
  currency = "USD",
): string | null {
  const hasMin = min !== null && min !== undefined;
  const hasMax = max !== null && max !== undefined;
  if (hasMin && hasMax) {
    return min === max
      ? formatPrice(max, currency)
      : `${formatPrice(min, currency)} – ${formatPrice(max, currency)}`;
  }
  if (hasMax) return `≤ ${formatPrice(max, currency)}`;
  if (hasMin) return `≥ ${formatPrice(min, currency)}`;
  return null;
}

/** "7m 05s", "45s", "1h 02m". */
export function formatCallDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s === 0) return "—";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return `${sec}s`;
}

/** WhatsApp-ready text for sharing a listing with a lead. */
export function propertyShareText(
  p: {
    title: string;
    reference?: string | null;
    listing_type: string;
    property_type: string;
    price: number | null;
    currency: string;
    location?: string | null;
    city?: string | null;
    bedrooms?: number | null;
    bathrooms?: number | null;
    area_sqft?: number | null;
    description?: string | null;
    amenities?: string[];
    listing_url?: string | null;
  },
  labels: { forSale: string; forRent: string; perMonth: string; beds: string; baths: string; sqft: string },
): string {
  const lines: string[] = [];
  lines.push(`*${p.title}*${p.reference ? ` (${p.reference})` : ""}`);
  const where = [p.location, p.city].filter(Boolean).join(", ");
  if (where) lines.push(`📍 ${where}`);
  if (p.price !== null && p.price !== undefined) {
    const price = formatPrice(p.price, p.currency);
    lines.push(`💰 ${price}${p.listing_type === "rent" ? ` ${labels.perMonth}` : ""} · ${p.listing_type === "rent" ? labels.forRent : labels.forSale}`);
  }
  const specs = [
    p.bedrooms ? `${p.bedrooms} ${labels.beds}` : null,
    p.bathrooms ? `${p.bathrooms} ${labels.baths}` : null,
    p.area_sqft ? `${new Intl.NumberFormat("en-US").format(p.area_sqft)} ${labels.sqft}` : null,
  ].filter(Boolean);
  if (specs.length) lines.push(`🏠 ${specs.join(" · ")}`);
  if (p.amenities && p.amenities.length) lines.push(`✨ ${p.amenities.slice(0, 6).join(", ")}`);
  if (p.description) lines.push("", p.description.trim());
  if (p.listing_url) lines.push("", p.listing_url);
  return lines.join("\n");
}
