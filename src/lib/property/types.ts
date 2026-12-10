// Row shapes for the real-estate tables added in migration 071.

export type ListingType = "sale" | "rent";
export type PropertyType =
  | "apartment"
  | "villa"
  | "townhouse"
  | "penthouse"
  | "plot"
  | "office"
  | "retail"
  | "warehouse"
  | "other";
export type PropertyStatus = "available" | "reserved" | "sold" | "rented" | "off_market";

export const LISTING_TYPES: ListingType[] = ["sale", "rent"];
export const PROPERTY_TYPES: PropertyType[] = [
  "apartment",
  "villa",
  "townhouse",
  "penthouse",
  "plot",
  "office",
  "retail",
  "warehouse",
  "other",
];
export const PROPERTY_STATUSES: PropertyStatus[] = [
  "available",
  "reserved",
  "sold",
  "rented",
  "off_market",
];

export interface Property {
  id: string;
  account_id: string;
  created_by: string | null;
  title: string;
  reference: string | null;
  listing_type: ListingType;
  property_type: PropertyType;
  status: PropertyStatus;
  price: number | null;
  currency: string;
  location: string | null;
  city: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  area_sqft: number | null;
  description: string | null;
  image_url: string | null;
  listing_url: string | null;
  amenities: string[];
  created_at: string;
  updated_at: string;
}

export type TaskType = "follow_up" | "call" | "site_visit" | "meeting" | "documents";
export type TaskStatus = "open" | "done" | "cancelled";
export const TASK_TYPES: TaskType[] = ["follow_up", "call", "site_visit", "meeting", "documents"];

export interface Task {
  id: string;
  account_id: string;
  contact_id: string | null;
  property_id: string | null;
  assigned_to: string | null;
  created_by: string | null;
  type: TaskType;
  title: string;
  notes: string | null;
  due_at: string;
  status: TaskStatus;
  completed_at: string | null;
  outcome: string | null;
  created_at: string;
  updated_at: string;
  contact?: { id: string; name: string | null; phone: string } | null;
  property?: { id: string; title: string } | null;
}

export type CallDirection = "outbound" | "inbound";
export type CallChannel = "phone" | "whatsapp";
export type CallOutcome =
  | "connected"
  | "no_answer"
  | "busy"
  | "voicemail"
  | "wrong_number"
  | "callback_requested";
export const CALL_OUTCOMES: CallOutcome[] = [
  "connected",
  "no_answer",
  "busy",
  "voicemail",
  "callback_requested",
  "wrong_number",
];

export interface Call {
  id: string;
  account_id: string;
  contact_id: string | null;
  conversation_id: string | null;
  assigned_to: string | null;
  created_by: string | null;
  direction: CallDirection;
  channel: CallChannel;
  outcome: CallOutcome;
  duration_seconds: number | null;
  notes: string | null;
  called_at: string;
  created_at: string;
  contact?: { id: string; name: string | null; phone: string } | null;
}

export type LeadScore = "hot" | "warm" | "cold";
