import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from './admin-client'
import { loadAiConfig } from './config'
import { buildConversationContext } from './context'
import { generateReply } from './generate'
import { logAiUsage } from './usage'
import {
  mergeRequirements,
  parseAiLeadAnalysis,
  scoreLeadFromText,
  type LeadAnalysis,
  type LeadRequirements,
  type LeadScore,
} from './lead-signals'

export type { LeadScore, LeadAnalysis } from './lead-signals'

// ============================================================
// Lead qualification for a property business.
//
// Reads the WhatsApp conversation and tags the lead Hot / Warm / Cold
// with a one-line reason, and pulls out what the buyer or tenant is
// looking for (purpose, type, area, budget, bedrooms, timeline).
//
//   * With an AI key configured, the model makes the call and returns
//     JSON; anything it leaves blank is filled from the rule-based
//     extraction.
//   * Without one (or when the provider fails), a keyword scorer
//     tuned for real-estate chats makes the call instead, so every
//     lead is still tagged.
//
// The score is written to the conversation and mirrored onto the
// contact. Requirement fields on the contact are only filled when
// empty — an agent's edits are never overwritten.
//
// Called from the inbound webhook (throttled by `shouldRequalify`) and
// from POST /api/ai/qualify (the "Re-score" button).
// ============================================================

export const LEAD_QUALIFY_SYSTEM_PROMPT = `You qualify leads for a real-estate agency that talks to buyers, tenants and investors on WhatsApp.

You get the recent conversation. "user" turns are the customer; "assistant" turns are the agency.

Classify the lead:

HOT — clear intent to transact soon. Wants a site visit or viewing, asks to book or reserve, talks about down payment, mortgage or loan, negotiates price, gives an urgent timeline (this week, ASAP), or asks for a call or meeting.
WARM — interested and exploring. Asks about prices, availability, location, size, amenities, floor plans or brochures; shares requirements (e.g. "3 bedroom in Marina under 2M") but hasn't committed to next steps.
COLD — no real intent yet or gone quiet. Only greetings, one-word replies, "just browsing", "maybe later", "not interested", out of budget, wrong number, or asks to stop.

Weigh the latest customer messages most: someone who was keen but now says "not interested" is cold.

Also extract what they are looking for, from the customer's words only. Use null when not mentioned.

Respond with ONLY this JSON, no prose, no code fences:
{"score":"hot|warm|cold","reason":"one short sentence for the agent","purpose":"buy|rent|invest|sell|lease_out|null","property_type":"apartment|villa|townhouse|penthouse|plot|office|retail|warehouse|other|null","preferred_location":"string|null","budget_min":number|null,"budget_max":number|null,"bedrooms":"string|null","timeline":"string|null"}`

/** Minimum number of customer messages before we bother scoring. */
const MIN_CUSTOMER_MESSAGES = 1

/** Customer messages since the last score before we re-score. */
const RESCORE_EVERY = 2

/**
 * Score (or re-score) one conversation's lead. Returns the analysis,
 * or null when there was nothing to score. Never throws — a slow or
 * failing LLM must not break the webhook.
 */
export async function analyzeLead(args: {
  accountId: string
  conversationId: string
}): Promise<LeadAnalysis | null> {
  const { accountId, conversationId } = args

  try {
    const db = supabaseAdmin()
    const messages = await buildConversationContext(db, conversationId)
    const customerTexts = messages
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .filter((t) => typeof t === 'string' && t.trim().length > 0)

    if (customerTexts.length < MIN_CUSTOMER_MESSAGES) return null

    const rules = scoreLeadFromText(customerTexts)
    let analysis: LeadAnalysis = rules

    const config = await loadAiConfig(db, accountId).catch(() => null)
    if (config) {
      try {
        const { text, usage } = await generateReply({
          config,
          systemPrompt: LEAD_QUALIFY_SYSTEM_PROMPT,
          messages,
        })
        void logAiUsage(db, {
          accountId,
          conversationId,
          mode: 'lead_qualify',
          provider: config.provider,
          model: config.model,
          usage,
        })
        const ai = parseAiLeadAnalysis(text)
        if (ai) {
          analysis = {
            ...ai,
            reason: ai.reason || rules.reason,
            requirements: mergeRequirements(ai.requirements, rules.requirements),
          }
        } else {
          console.warn('[lead-qualify] unparseable model output, using rules:', text.slice(0, 200))
        }
      } catch (err) {
        console.warn('[lead-qualify] AI scoring failed, using rules:', err)
      }
    }

    await persistAnalysis(db, conversationId, analysis)
    return analysis
  } catch (err) {
    console.error('[lead-qualify] failed:', err)
    return null
  }
}

/** Back-compat wrapper: returns only the score. */
export async function qualifyLead(args: {
  accountId: string
  conversationId: string
}): Promise<LeadScore | null> {
  const analysis = await analyzeLead(args)
  return analysis?.score ?? null
}

const REQUIREMENT_KEYS: (keyof LeadRequirements)[] = [
  'purpose',
  'property_type',
  'preferred_location',
  'budget_min',
  'budget_max',
  'bedrooms',
  'timeline',
]

async function persistAnalysis(
  db: SupabaseClient,
  conversationId: string,
  analysis: LeadAnalysis,
): Promise<void> {
  const now = new Date().toISOString()
  const { data: conv, error } = await db
    .from('conversations')
    .update({
      lead_score: analysis.score,
      lead_score_reason: analysis.reason || null,
      lead_scored_at: now,
    })
    .eq('id', conversationId)
    .select('contact_id')
    .maybeSingle()

  if (error) {
    console.error('[lead-qualify] persist on conversation failed:', error)
    return
  }
  const contactId = (conv as { contact_id?: string } | null)?.contact_id
  if (!contactId) return

  const { data: contact } = await db
    .from('contacts')
    .select(REQUIREMENT_KEYS.join(', '))
    .eq('id', contactId)
    .maybeSingle()

  const patch: Record<string, unknown> = {
    lead_score: analysis.score,
    lead_score_reason: analysis.reason || null,
    lead_scored_at: now,
  }
  const current = (contact ?? {}) as unknown as Record<string, unknown>
  for (const key of REQUIREMENT_KEYS) {
    const value = analysis.requirements[key]
    if (value !== null && value !== undefined && (current[key] === null || current[key] === undefined)) {
      patch[key] = value
    }
  }

  const { error: contactErr } = await db.from('contacts').update(patch).eq('id', contactId)
  if (contactErr) {
    console.error('[lead-qualify] persist on contact failed:', contactErr)
  }
}

/**
 * Should this conversation be (re-)scored now?
 *   * never scored → yes
 *   * otherwise once RESCORE_EVERY new customer messages have arrived
 *     since the last score, or any new message on a cold lead (a cold
 *     lead writing back is exactly the moment to re-check).
 */
export async function shouldRequalify(conversationId: string): Promise<boolean> {
  try {
    const db = supabaseAdmin()
    const { data: conv } = await db
      .from('conversations')
      .select('lead_score, lead_scored_at')
      .eq('id', conversationId)
      .maybeSingle()

    if (!conv) return false
    if (!conv.lead_score || !conv.lead_scored_at) return true

    const { count } = await db
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', conversationId)
      .eq('sender_type', 'customer')
      .gt('created_at', conv.lead_scored_at)

    const fresh = count ?? 0
    if (fresh >= RESCORE_EVERY) return true
    if (conv.lead_score === 'cold' && fresh >= 1) return true
    return false
  } catch (err) {
    console.warn('[lead-qualify] shouldRequalify failed:', err)
    return false
  }
}
