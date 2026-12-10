import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { analyzeLead } from '@/lib/ai/lead-qualify'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

/**
 * POST /api/ai/qualify — manually trigger lead qualification
 * for a conversation from the UI.
 *
 * Body: { conversation_id: string }
 * Returns: { score, reason, requirements, source } | { error: string }
 *
 * Works without an AI key: the rule-based scorer takes over.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const userLimit = checkRateLimit(`ai-qualify:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-qualify-account:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const conversationId = body?.conversation_id

    if (!conversationId || typeof conversationId !== 'string') {
      return NextResponse.json(
        { error: 'conversation_id is required' },
        { status: 400 },
      )
    }

    // Verify conversation belongs to this account
    const { data: conv, error: convErr } = await supabase
      .from('conversations')
      .select('id, account_id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (convErr || !conv) {
      return NextResponse.json(
        { error: 'Conversation not found' },
        { status: 404 },
      )
    }

    const analysis = await analyzeLead({
      accountId,
      conversationId: conv.id,
    })

    if (!analysis) {
      return NextResponse.json(
        { error: 'Nothing to score yet — the customer has not sent a text message.' },
        { status: 422 },
      )
    }

    return NextResponse.json(analysis)
  } catch (err) {
    return toErrorResponse(err)
  }
}
