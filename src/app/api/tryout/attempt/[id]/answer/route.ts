import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { hasOnlyValidAnswerTokens, normalizeAnswer, parseAnswerKeys } from '@/lib/answers'

// POST /api/tryout/attempt/[id]/answer
// Autosave a single answer. Server validates attempt is still active.
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const db = createAdminClient()
  const attemptId = params.id

  const body = await req.json()
  const { question_id, selected_answer, is_flagged } = body as {
    question_id: string
    selected_answer?: string | null
    is_flagged?: boolean
  }

  if (!question_id) {
    return NextResponse.json({ error: 'question_id required' }, { status: 400 })
  }

  // Validate attempt is still in progress and not expired
  const { data: attempt } = await db
    .from('attempts')
    .select('status, expires_at')
    .eq('id', attemptId)
    .single()

  if (!attempt) {
    return NextResponse.json({ error: 'Attempt not found' }, { status: 404 })
  }

  if (attempt.status === 'submitted') {
    return NextResponse.json({ error: 'ALREADY_SUBMITTED' }, { status: 409 })
  }

  if (attempt.status === 'expired' || new Date(attempt.expires_at) <= new Date()) {
    // Auto-expire
    await db.from('attempts').update({ status: 'expired' }).eq('id', attemptId)
    return NextResponse.json({ error: 'ATTEMPT_EXPIRED' }, { status: 410 })
  }

  const updatePayload: Record<string, unknown> = {}

  if (selected_answer !== undefined) {
    if (selected_answer === null || selected_answer === '') {
      updatePayload.selected_answer = null
      updatePayload.answered_at = null
    } else {
      if (typeof selected_answer !== 'string' || !hasOnlyValidAnswerTokens(selected_answer)) {
        return NextResponse.json({ error: 'Invalid selected_answer' }, { status: 400 })
      }

      const { data: question } = await db
        .from('questions')
        .select('question_type')
        .eq('id', question_id)
        .single()

      if (!question) {
        return NextResponse.json({ error: 'Question not found' }, { status: 404 })
      }

      const keys = parseAnswerKeys(selected_answer)
      if ((question.question_type ?? 'single') === 'single' && keys.length !== 1) {
        return NextResponse.json(
          { error: 'Single-choice question accepts only one option' },
          { status: 400 }
        )
      }

      const normalized = normalizeAnswer(keys)
      updatePayload.selected_answer = normalized
      updatePayload.answered_at = normalized ? new Date().toISOString() : null
    }
  }

  if (is_flagged !== undefined) updatePayload.is_flagged = is_flagged

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json({ ok: true })
  }

  const { error } = await db
    .from('answers')
    .update(updatePayload)
    .eq('attempt_id', attemptId)
    .eq('question_id', question_id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
