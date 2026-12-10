// ============================================================
// Lead signals for a real-estate WhatsApp inbox — pure, no I/O.
//
// Two jobs:
//   1. `scoreLeadFromText` — a keyword/regex fallback scorer so every
//      lead still gets a Hot / Warm / Cold tag (and a reason) when no
//      AI key is configured or the provider is down.
//   2. `parseAiLeadAnalysis` — read the model's JSON verdict, tolerant
//      of code fences and chatter around it.
//
// Both return the same `LeadAnalysis` shape, so the caller persists
// one thing regardless of which path produced it.
// ============================================================

export type LeadScore = "hot" | "warm" | "cold";
export type LeadPurpose = "buy" | "rent" | "invest" | "sell" | "lease_out";

export interface LeadRequirements {
  purpose: LeadPurpose | null;
  property_type: string | null;
  preferred_location: string | null;
  budget_min: number | null;
  budget_max: number | null;
  bedrooms: string | null;
  timeline: string | null;
}

export interface LeadAnalysis {
  score: LeadScore;
  /** One short sentence an agent can read at a glance. */
  reason: string;
  requirements: LeadRequirements;
  /** Which path produced this verdict. */
  source: "ai" | "rules";
}

export const EMPTY_REQUIREMENTS: LeadRequirements = {
  purpose: null,
  property_type: null,
  preferred_location: null,
  budget_min: null,
  budget_max: null,
  bedrooms: null,
  timeline: null,
};

interface Signal {
  re: RegExp;
  label: string;
}

// Strong buying intent: wants to see it, book it, pay for it, or move fast.
const HOT_SIGNALS: Signal[] = [
  { re: /\b(site|property|house|flat|apartment|villa)?\s*visits?\b|\bview(ing)?\b|\bsee (it|the (property|flat|apartment|villa|place|unit))\b|\bshow me (the|this|it)\b/i, label: "wants a site visit" },
  { re: /\b(book(ing)?|reserve|reservation|token (amount|money)|block (it|the unit))\b/i, label: "asked to book or reserve" },
  { re: /\b(down ?payment|advance|deposit|pay(ment)? plan|emi|mortgage|home ?loan|loan (is )?approved|pre-?approved)\b/i, label: "discussing payment or financing" },
  { re: /\b(final (price|offer)|best price|negotiat|make (an|my) offer|ready to (buy|move|pay|close|sign)|let'?s (close|proceed|go ahead)|go ahead|confirm(ed)?)\b/i, label: "ready to negotiate or close" },
  { re: /\b(today|tomorrow|this (week|weekend)|asap|urgent(ly)?|immediately|right away)\b/i, label: "urgent timeline" },
  { re: /\b(agreement|contract|paperwork|documents? (needed|required)|registration)\b/i, label: "asking about paperwork" },
  { re: /\bcall me\b|\bcan (you|we) (call|talk|meet)\b|\bmeet(ing)? (at|in|on)\b/i, label: "asked for a call or meeting" },
];

// Interested, exploring: requirements, prices, details.
const WARM_SIGNALS: Signal[] = [
  { re: /\b(price|pricing|cost|rate|how much|budget|quote)\b/i, label: "asked about price" },
  { re: /\b(\d\s*(bhk|bed(room)?s?|br)|studio|penthouse|villa|townhouse|apartment|flat|plot|land|office|shop|retail|warehouse|duplex)\b/i, label: "shared what they're looking for" },
  { re: /\b(available|availability|vacant|ready to move|under construction|possession|handover)\b/i, label: "asked about availability" },
  { re: /\b(brochure|floor ?plan|photos?|pictures?|video|layout|details|more info(rmation)?|specs?)\b/i, label: "requested details" },
  { re: /\b(location|area|near|neighbou?rhood|community|amenities|parking|sq\.?\s?ft|square (feet|meters?)|sqm)\b/i, label: "asked about location or amenities" },
  { re: /\b(rent(al)?|lease|buy|purchase|invest(ment)?|roi|yield)\b/i, label: "stated buy / rent intent" },
];

// Disengaged or explicitly not interested.
const COLD_SIGNALS: Signal[] = [
  { re: /\bnot (interested|looking|now|anymore|for now)\b|\bno,? thanks?\b|\bno thank you\b/i, label: "said not interested" },
  { re: /\b(just (looking|browsing|checking)|maybe later|some ?time later|next year|in a few months|not (sure|ready))\b/i, label: "just browsing / later" },
  { re: /\b(stop|unsubscribe|don'?t (message|text|contact) me|remove me|wrong number)\b/i, label: "asked to stop" },
  { re: /\b(too (expensive|costly|high)|out of (my )?budget|can'?t afford)\b/i, label: "price is out of budget" },
];

function matchSignals(text: string, signals: Signal[]): string[] {
  const hits: string[] = [];
  for (const s of signals) {
    if (s.re.test(text)) hits.push(s.label);
  }
  return hits;
}

const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  l: 1e5,
  lac: 1e5,
  lakh: 1e5,
  lakhs: 1e5,
  lacs: 1e5,
  m: 1e6,
  mn: 1e6,
  mil: 1e6,
  million: 1e6,
  cr: 1e7,
  crore: 1e7,
  crores: 1e7,
};

const MONEY_RE =
  /(?:\b(?:usd|aed|inr|rs\.?|eur|gbp|sar|qar)\s*|[$€£₹])?\s*(\d{1,3}(?:[,\s]\d{3})+|\d+(?:\.\d+)?)\s*(k|thousand|l|lacs?|lakhs?|m|mn|mil|million|cr|crores?)?\b/gi;

/**
 * Pull money-like amounts out of free text. Only counts numbers that
 * look like a budget: a currency marker, a magnitude word (k, lakh,
 * million, crore …), or a plain figure of at least 10,000.
 */
export function extractAmounts(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(MONEY_RE)) {
    const whole = m[0];
    const raw = m[1].replace(/[,\s]/g, "");
    const unit = m[2]?.toLowerCase();
    const hasCurrency = /usd|aed|inr|rs|eur|gbp|sar|qar|[$€£₹]/i.test(whole);
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    const value = unit ? n * (MULTIPLIERS[unit] ?? 1) : n;
    if (!unit && !hasCurrency && value < 10_000) continue;
    // Skip things that are obviously phone numbers / years.
    if (!unit && !hasCurrency && raw.length >= 9) continue;
    out.push(Math.round(value));
  }
  return out;
}

const PROPERTY_TYPES: [RegExp, string][] = [
  [/\bpenthouses?\b/i, "penthouse"],
  [/\bvillas?\b/i, "villa"],
  [/\btown ?houses?\b/i, "townhouse"],
  [/\b(apartments?|flats?|condos?|\d\s*bhk|studios?)\b/i, "apartment"],
  [/\b(plots?|land)\b/i, "plot"],
  [/\boffices?\b/i, "office"],
  [/\b(shops?|retail|showrooms?)\b/i, "retail"],
  [/\bwarehouses?\b/i, "warehouse"],
];

function extractRequirements(text: string): LeadRequirements {
  const req: LeadRequirements = { ...EMPTY_REQUIREMENTS };

  if (/\b(rent|rental|lease|tenant)\b/i.test(text)) req.purpose = "rent";
  if (/\b(buy|purchase|own|for sale)\b/i.test(text)) req.purpose = "buy";
  if (/\b(invest(ment|or)?|roi|rental yield|yield)\b/i.test(text)) req.purpose = "invest";
  if (/\b(sell (my|our)|list (my|our)|want to sell)\b/i.test(text)) req.purpose = "sell";

  for (const [re, type] of PROPERTY_TYPES) {
    if (re.test(text)) {
      req.property_type = type;
      break;
    }
  }

  const beds = text.match(/\b(\d)\s*(?:bhk|bed(?:room)?s?|br)\b/i);
  if (beds) req.bedrooms = beds[1];
  else if (/\bstudio\b/i.test(text)) req.bedrooms = "studio";

  const amounts = extractAmounts(text);
  if (amounts.length === 1) {
    req.budget_max = amounts[0];
  } else if (amounts.length > 1) {
    req.budget_min = Math.min(...amounts);
    req.budget_max = Math.max(...amounts);
  }

  const loc = text.match(
    /\b(?:in|at|near|around)\s+((?:[A-Z][\w'-]+)(?:\s+[A-Z][\w'-]+){0,2})/,
  );
  if (loc) req.preferred_location = loc[1];

  const timeline = text.match(
    /\b(today|tomorrow|this (?:week|weekend|month)|next (?:week|month|year)|asap|immediately|in \d+ (?:days|weeks|months)|within \d+ (?:days|weeks|months))\b/i,
  );
  if (timeline) req.timeline = timeline[1].toLowerCase();

  return req;
}

function sentence(parts: string[]): string {
  const uniq = [...new Set(parts)];
  if (uniq.length === 0) return "";
  const first = uniq[0].charAt(0).toUpperCase() + uniq[0].slice(1);
  if (uniq.length === 1) return `${first}.`;
  return `${first}, ${uniq.slice(1, 3).join(", ")}.`;
}

/**
 * Rule-based Hot / Warm / Cold from the customer's own messages
 * (oldest first). The latest messages weigh more: a customer who
 * was keen but just said "not interested anymore" is cold.
 */
export function scoreLeadFromText(customerMessages: string[]): LeadAnalysis {
  const all = customerMessages.join("\n");
  const recent = customerMessages.slice(-3).join("\n");

  const hot = matchSignals(all, HOT_SIGNALS);
  const warm = matchSignals(all, WARM_SIGNALS);
  const coldRecent = matchSignals(recent, COLD_SIGNALS);
  const requirements = extractRequirements(all);

  if (coldRecent.length > 0) {
    return {
      score: "cold",
      reason: sentence(coldRecent),
      requirements,
      source: "rules",
    };
  }

  const reqCount = Object.values(requirements).filter((v) => v !== null).length;

  if (hot.length >= 2 || (hot.length >= 1 && (warm.length >= 1 || reqCount >= 2))) {
    return { score: "hot", reason: sentence([...hot, ...warm]), requirements, source: "rules" };
  }
  if (hot.length === 1 || warm.length >= 1 || reqCount >= 2) {
    return {
      score: "warm",
      reason: sentence([...hot, ...warm]) || "Shared some requirements.",
      requirements,
      source: "rules",
    };
  }

  const words = all.trim().split(/\s+/).filter(Boolean).length;
  return {
    score: "cold",
    reason:
      words <= 3
        ? "Only a greeting so far — no requirements shared."
        : "No buying or renting intent yet.",
    requirements,
    source: "rules",
  };
}

// ------------------------------------------------------------
// AI response parsing
// ------------------------------------------------------------

const PURPOSES: readonly LeadPurpose[] = ["buy", "rent", "invest", "sell", "lease_out"];

function str(v: unknown, max = 120): string | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v).trim();
  if (!s || /^(null|none|n\/a|unknown|-)$/i.test(s)) return null;
  return s.slice(0, max);
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) return Math.round(v);
  if (typeof v === "string") {
    const amounts = extractAmounts(v);
    if (amounts.length > 0) return amounts[0];
    const n = Number(v.replace(/[,\s]/g, ""));
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  return null;
}

/**
 * Parse the model's JSON verdict. Returns null when there's no usable
 * score — the caller then falls back to the rules.
 */
export function parseAiLeadAnalysis(raw: string): LeadAnalysis | null {
  if (!raw) return null;
  const trimmed = raw.trim();

  // Bare one-word answer (older prompt, or a model ignoring the format).
  const bare = trimmed.toLowerCase().replace(/[^a-z]/g, "");
  if (bare === "hot" || bare === "warm" || bare === "cold") {
    return { score: bare, reason: "", requirements: { ...EMPTY_REQUIREMENTS }, source: "ai" };
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end <= start) return null;

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }

  const score = typeof obj.score === "string" ? obj.score.trim().toLowerCase() : "";
  if (score !== "hot" && score !== "warm" && score !== "cold") return null;

  const reqSrc =
    obj.requirements && typeof obj.requirements === "object"
      ? (obj.requirements as Record<string, unknown>)
      : obj;

  const purposeRaw = str(reqSrc.purpose)?.toLowerCase().replace(/\s+/g, "_") ?? null;
  const purpose =
    purposeRaw && (PURPOSES as readonly string[]).includes(purposeRaw)
      ? (purposeRaw as LeadPurpose)
      : null;

  let budgetMin = num(reqSrc.budget_min);
  let budgetMax = num(reqSrc.budget_max);
  if (budgetMin !== null && budgetMax !== null && budgetMin > budgetMax) {
    [budgetMin, budgetMax] = [budgetMax, budgetMin];
  }

  return {
    score,
    reason: str(obj.reason, 280) ?? "",
    requirements: {
      purpose,
      property_type: str(reqSrc.property_type, 60)?.toLowerCase() ?? null,
      preferred_location: str(reqSrc.preferred_location ?? reqSrc.location, 120),
      budget_min: budgetMin,
      budget_max: budgetMax,
      bedrooms: str(reqSrc.bedrooms, 20),
      timeline: str(reqSrc.timeline, 60),
    },
    source: "ai",
  };
}

/**
 * Fill in requirement fields the AI left empty from the rule-based
 * extraction (the model sometimes skips an obvious "3 bhk").
 */
export function mergeRequirements(
  primary: LeadRequirements,
  fallback: LeadRequirements,
): LeadRequirements {
  const out = { ...primary };
  for (const key of Object.keys(out) as (keyof LeadRequirements)[]) {
    if (out[key] === null && fallback[key] !== null) {
      (out as Record<string, unknown>)[key] = fallback[key];
    }
  }
  return out;
}
