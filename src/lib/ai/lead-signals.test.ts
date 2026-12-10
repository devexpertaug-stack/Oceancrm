import { describe, expect, it } from 'vitest'
import {
  extractAmounts,
  mergeRequirements,
  parseAiLeadAnalysis,
  scoreLeadFromText,
  EMPTY_REQUIREMENTS,
} from './lead-signals'

describe('scoreLeadFromText', () => {
  it('tags a greeting-only lead cold', () => {
    const r = scoreLeadFromText(['Hi'])
    expect(r.score).toBe('cold')
    expect(r.reason).toMatch(/greeting/i)
  })

  it('tags requirements + price questions warm', () => {
    const r = scoreLeadFromText(['Do you have 2 bhk apartments in Downtown? What is the price?'])
    expect(r.score).toBe('warm')
    expect(r.requirements).toMatchObject({ bedrooms: '2', property_type: 'apartment', preferred_location: 'Downtown' })
  })

  it('tags a site-visit request with requirements hot', () => {
    const r = scoreLeadFromText([
      'Looking to buy a villa around 3.5M AED',
      'Can we do a site visit tomorrow?',
    ])
    expect(r.score).toBe('hot')
    expect(r.requirements.purpose).toBe('buy')
    expect(r.requirements.budget_max).toBe(3_500_000)
    expect(r.requirements.timeline).toBe('tomorrow')
  })

  it('lets a recent "not interested" override earlier interest', () => {
    const r = scoreLeadFromText([
      'What is the price of the penthouse?',
      'ok',
      'Actually not interested anymore',
    ])
    expect(r.score).toBe('cold')
  })

  it('understands lakh / crore budgets', () => {
    expect(extractAmounts('budget 80 lakh to 1.2 crore')).toEqual([8_000_000, 12_000_000])
  })

  it('ignores small numbers and phone numbers', () => {
    expect(extractAmounts('call me on 971501234567, I need 3 rooms')).toEqual([])
  })
})

describe('parseAiLeadAnalysis', () => {
  it('parses fenced JSON', () => {
    const r = parseAiLeadAnalysis('```json\n{"score":"HOT","reason":"Wants to view today","budget_max":"2M"}\n```')
    expect(r).toMatchObject({ score: 'hot', reason: 'Wants to view today' })
    expect(r?.requirements.budget_max).toBe(2_000_000)
  })

  it('accepts a bare word', () => {
    expect(parseAiLeadAnalysis(' warm. ')?.score).toBe('warm')
  })

  it('rejects junk', () => {
    expect(parseAiLeadAnalysis('lukewarm')).toBeNull()
    expect(parseAiLeadAnalysis('{"score":"maybe"}')).toBeNull()
  })

  it('swaps an inverted budget range and drops unknown purposes', () => {
    const r = parseAiLeadAnalysis('{"score":"warm","budget_min":900000,"budget_max":500000,"purpose":"browse"}')
    expect(r?.requirements).toMatchObject({ budget_min: 500000, budget_max: 900000, purpose: null })
  })
})

describe('mergeRequirements', () => {
  it('only fills nulls', () => {
    const merged = mergeRequirements(
      { ...EMPTY_REQUIREMENTS, purpose: 'rent' },
      { ...EMPTY_REQUIREMENTS, purpose: 'buy', bedrooms: '2' },
    )
    expect(merged).toMatchObject({ purpose: 'rent', bedrooms: '2' })
  })
})
