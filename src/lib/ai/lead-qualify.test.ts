import { afterEach, describe, expect, it, vi } from 'vitest'
import { analyzeLead, qualifyLead } from './lead-qualify'
import * as configModule from './config'
import * as contextModule from './context'
import * as generateModule from './generate'
import * as adminClientModule from './admin-client'
import type { AiConfig } from './types'

const CONFIG: AiConfig = {
  provider: 'google',
  model: 'gemini-2.5-flash',
  baseUrl: null,
  apiKey: 'test-key',
  systemPrompt: null,
  isActive: true,
  autoReplyEnabled: false,
  autoReplyMaxPerConversation: 3,
  handoffAgentId: null,
  embeddingsApiKey: null,
} as AiConfig

/** Minimal fake of the bits of the Supabase client persistAnalysis uses. */
function fakeDb(contactRow: Record<string, unknown> = {}) {
  const updates: { table: string; patch: Record<string, unknown> }[] = []
  const db = {
    from: vi.fn((table: string) => ({
      update: (patch: Record<string, unknown>) => {
        updates.push({ table, patch })
        const chain = {
          eq: () => chain,
          select: () => ({
            maybeSingle: async () => ({ data: { contact_id: 'contact-1' }, error: null }),
          }),
          then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
        }
        return chain
      },
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: contactRow, error: null }) }),
      }),
      insert: vi.fn().mockResolvedValue({ error: null }),
    })),
  }
  vi.spyOn(adminClientModule, 'supabaseAdmin').mockReturnValue(
    db as unknown as ReturnType<typeof adminClientModule.supabaseAdmin>,
  )
  return updates
}

afterEach(() => vi.restoreAllMocks())

describe('analyzeLead', () => {
  it('scores with the rules when no AI key is configured', async () => {
    vi.spyOn(configModule, 'loadAiConfig').mockResolvedValue(null)
    vi.spyOn(contextModule, 'buildConversationContext').mockResolvedValue([
      { role: 'user', content: 'Hi, looking for a 3 bhk villa to buy, budget 2 million' },
      { role: 'assistant', content: 'Great, we have options.' },
      { role: 'user', content: 'Can I book a site visit this weekend?' },
    ])
    const updates = fakeDb()
    const generate = vi.spyOn(generateModule, 'generateReply')

    const result = await analyzeLead({ accountId: 'acc-1', conversationId: 'conv-1' })

    expect(generate).not.toHaveBeenCalled()
    expect(result?.score).toBe('hot')
    expect(result?.source).toBe('rules')
    const conv = updates.find((u) => u.table === 'conversations')
    expect(conv?.patch.lead_score).toBe('hot')
    const contact = updates.find((u) => u.table === 'contacts')
    expect(contact?.patch).toMatchObject({
      lead_score: 'hot',
      property_type: 'villa',
      bedrooms: '3',
      budget_max: 2_000_000,
      purpose: 'buy',
    })
  })

  it('uses the AI verdict and fills gaps from the rules', async () => {
    vi.spyOn(configModule, 'loadAiConfig').mockResolvedValue(CONFIG)
    vi.spyOn(contextModule, 'buildConversationContext').mockResolvedValue([
      { role: 'user', content: 'Any 2 bedroom apartments for rent in Marina?' },
    ])
    vi.spyOn(generateModule, 'generateReply').mockResolvedValue({
      text: '```json\n{"score":"warm","reason":"Exploring rentals in Marina.","purpose":"rent","property_type":null,"preferred_location":"Marina","budget_min":null,"budget_max":null,"bedrooms":null,"timeline":null}\n```',
      handoff: false,
      usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70 },
    })
    const updates = fakeDb()

    const result = await analyzeLead({ accountId: 'acc-1', conversationId: 'conv-1' })

    expect(result).toMatchObject({ score: 'warm', reason: 'Exploring rentals in Marina.', source: 'ai' })
    expect(result?.requirements).toMatchObject({
      purpose: 'rent',
      preferred_location: 'Marina',
      property_type: 'apartment',
      bedrooms: '2',
    })
    expect(updates.find((u) => u.table === 'conversations')?.patch).toMatchObject({
      lead_score: 'warm',
      lead_score_reason: 'Exploring rentals in Marina.',
    })
  })

  it('falls back to the rules when the model output is unusable', async () => {
    vi.spyOn(configModule, 'loadAiConfig').mockResolvedValue(CONFIG)
    vi.spyOn(contextModule, 'buildConversationContext').mockResolvedValue([
      { role: 'user', content: 'not interested, thanks' },
    ])
    vi.spyOn(generateModule, 'generateReply').mockResolvedValue({
      text: 'I think this lead is lukewarm',
      handoff: false,
      usage: null,
    })
    fakeDb()
    const result = await analyzeLead({ accountId: 'acc-1', conversationId: 'conv-1' })
    expect(result?.score).toBe('cold')
    expect(result?.source).toBe('rules')
  })

  it('never overwrites requirements an agent already filled in', async () => {
    vi.spyOn(configModule, 'loadAiConfig').mockResolvedValue(null)
    vi.spyOn(contextModule, 'buildConversationContext').mockResolvedValue([
      { role: 'user', content: 'I want to rent a studio' },
    ])
    const updates = fakeDb({ purpose: 'buy', property_type: null, bedrooms: null })
    await analyzeLead({ accountId: 'acc-1', conversationId: 'conv-1' })
    const contact = updates.find((u) => u.table === 'contacts')
    expect(contact?.patch.purpose).toBeUndefined()
    expect(contact?.patch.bedrooms).toBe('studio')
  })

  it('returns null without customer text', async () => {
    vi.spyOn(configModule, 'loadAiConfig').mockResolvedValue(null)
    vi.spyOn(contextModule, 'buildConversationContext').mockResolvedValue([
      { role: 'assistant', content: 'Hello from the agency' },
    ])
    fakeDb()
    expect(await qualifyLead({ accountId: 'acc-1', conversationId: 'conv-1' })).toBeNull()
  })
})
