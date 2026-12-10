import { supabaseAdmin } from "@/lib/ai/admin-client";
import { loadAiConfig } from "@/lib/ai/config";
import { routeConversation } from "./lead-routing";

/**
 * Called by the inbound webhook after every customer message. Routes
 * the conversation to a team member when nobody owns it yet — unless
 * the AI auto-reply bot is still allowed to answer this thread, in
 * which case the bot's handoff does the routing later. Never throws.
 */
export async function routeUnassignedLead(args: {
  accountId: string;
  conversationId: string;
}): Promise<void> {
  const { accountId, conversationId } = args;
  try {
    const db = supabaseAdmin();
    const { data: conv } = await db
      .from("conversations")
      .select("assigned_agent_id, ai_autoreply_disabled, ai_reply_count, status")
      .eq("id", conversationId)
      .maybeSingle();
    if (!conv || conv.assigned_agent_id || conv.status === "closed") return;

    const config = await loadAiConfig(db, accountId).catch(() => null);
    const botStillHandling =
      !!config?.autoReplyEnabled &&
      !conv.ai_autoreply_disabled &&
      (conv.ai_reply_count ?? 0) < config.autoReplyMaxPerConversation;
    if (botStillHandling) return;

    await routeConversation({ accountId, conversationId });
  } catch (err) {
    console.warn("[route-inbound] skipped:", err);
  }
}
