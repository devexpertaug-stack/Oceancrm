import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Shared service-role client for server-only code paths that must act
// outside the caller's RLS scope (creating team logins, routing leads
// from the inbound webhook). Never import this from a client component:
// SUPABASE_SERVICE_ROLE_KEY is not exposed to the browser and the call
// below would throw on the missing key.
let adminClient: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (!adminClient) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error(
        "SUPABASE_SERVICE_ROLE_KEY is not set — team logins and lead routing need it.",
      );
    }
    adminClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return adminClient;
}
