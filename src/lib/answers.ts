export type QuestionType = 'single' | 'multiple'
export type AnswerOptionKey = 'A' | 'B' | 'C' | 'D'

export const OPTION_KEYS: readonly AnswerOptionKey[] = ['A', 'B', 'C', 'D']

/**
 * Parse a stored or imported answer string (e.g. "A", "A,C", "A; C", "AC")
 * into a deduplicated array of valid option keys sorted A–D.
 */
export function parseAnswerKeys(value: string | null | undefined): AnswerOptionKey[] {
  if (!value) return []
  const cleaned = value.toUpperCase().trim()
  if (!cleaned) return []

  const rawTokens = /[,;\s/]+/.test(cleaned)
    ? cleaned.split(/[,;\s/]+/)
    : cleaned.split('')

  const set = new Set<AnswerOptionKey>()
  for (const token of rawTokens) {
    if (token === 'A' || token === 'B' || token === 'C' || token === 'D') {
      set.add(token)
    }
  }
  return OPTION_KEYS.filter((k) => set.has(k))
}

/**
 * Check whether every token in a raw answer string is a valid A–D option key.
 */
export function hasOnlyValidAnswerTokens(value: string): boolean {
  const cleaned = value.toUpperCase().trim()
  if (!cleaned) return false
  const rawTokens = /[,;\s/]+/.test(cleaned)
    ? cleaned.split(/[,;\s/]+/).filter(Boolean)
    : cleaned.split('')
  return (
    rawTokens.length > 0 &&
    rawTokens.every((t) => t === 'A' || t === 'B' || t === 'C' || t === 'D')
  )
}

/**
 * Normalize an answer string or list of keys into canonical sorted comma-separated form (e.g. "A,C").
 * Returns null if empty.
 */
export function normalizeAnswer(
  value: string | AnswerOptionKey[] | null | undefined
): string | null {
  if (!value) return null
  const keys = Array.isArray(value)
    ? OPTION_KEYS.filter((k) => value.includes(k))
    : parseAnswerKeys(value)
  return keys.length > 0 ? keys.join(',') : null
}

/**
 * Toggle an option key in a multi-select answer string and return canonical sorted form or null.
 */
export function toggleAnswerOption(
  current: string | null | undefined,
  key: AnswerOptionKey
): string | null {
  const set = new Set(parseAnswerKeys(current))
  if (set.has(key)) {
    set.delete(key)
  } else {
    set.add(key)
  }
  return normalizeAnswer(Array.from(set))
}

/**
 * Format canonical answer string for display (e.g. "A,C" -> "A, C").
 */
export function formatAnswerLabel(value: string | null | undefined): string {
  const keys = parseAnswerKeys(value)
  return keys.length > 0 ? keys.join(', ') : '-'
}

/**
 * Format a partial score fraction (0..1) as percentage string (e.g. 0.5 -> "50%").
 */
export function formatScorePercent(points: number | null | undefined): string {
  const val = Math.max(0, Math.min(1, Number(points ?? 0)))
  return `${Math.round(val * 100)}%`
}
