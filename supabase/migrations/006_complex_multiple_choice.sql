-- ============================================================
-- Migration: Complex Multiple Choice (Pilihan Ganda Kompleks)
-- Adds multi-select support with partial credit grading.
-- ============================================================

-- 1. Add question_type to questions (default 'single' for existing rows)
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS question_type TEXT NOT NULL DEFAULT 'single';

-- Ensure question_type check constraint exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.questions'::regclass
      AND conname = 'questions_question_type_check'
  ) THEN
    ALTER TABLE public.questions
      ADD CONSTRAINT questions_question_type_check
      CHECK (question_type IN ('single', 'multiple'));
  END IF;
END $$;

-- 2. Add points_earned to answers for partial credit tracking (0..1)
ALTER TABLE public.answers
  ADD COLUMN IF NOT EXISTS points_earned NUMERIC(5,4) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.answers'::regclass
      AND conname = 'answers_points_earned_check'
  ) THEN
    ALTER TABLE public.answers
      ADD CONSTRAINT answers_points_earned_check
      CHECK (points_earned >= 0 AND points_earned <= 1);
  END IF;
END $$;

-- 3. Drop old single-letter CHECK constraints on correct_answer & selected_answer
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.questions'::regclass
      AND c.contype = 'c'
      AND a.attname = 'correct_answer'
  LOOP
    EXECUTE format('ALTER TABLE public.questions DROP CONSTRAINT %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.answers'::regclass
      AND c.contype = 'c'
      AND a.attname = 'selected_answer'
  LOOP
    EXECUTE format('ALTER TABLE public.answers DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

-- 4. Allow canonical comma-separated option keys (e.g. 'A' or 'A,C')
ALTER TABLE public.questions
  ADD CONSTRAINT questions_correct_answer_check
  CHECK (correct_answer ~ '^[A-D](,[A-D])*$');

ALTER TABLE public.answers
  ADD CONSTRAINT answers_selected_answer_check
  CHECK (selected_answer IS NULL OR selected_answer ~ '^[A-D](,[A-D])*$');

CREATE INDEX IF NOT EXISTS idx_questions_type ON public.questions(question_type);

-- 5. Update grade_attempt to support partial scoring for multiple-choice complex:
--    single:   1 if exact match, else 0
--    multiple: GREATEST(0, (correct_selected - wrong_selected) / total_correct_keys)
CREATE OR REPLACE FUNCTION grade_attempt(p_attempt_id UUID)
RETURNS JSON AS $$
DECLARE
  v_attempt attempts%ROWTYPE;
  v_exam exams%ROWTYPE;
  v_total INTEGER;
  v_correct INTEGER;
  v_partial INTEGER;
  v_wrong INTEGER;
  v_unanswered INTEGER;
  v_total_points NUMERIC(10,4);
  v_score NUMERIC(5,2);
  v_passed BOOLEAN;
BEGIN
  -- Lock the attempt row to prevent concurrent grading
  SELECT * INTO v_attempt FROM attempts
  WHERE id = p_attempt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found: %', p_attempt_id;
  END IF;

  IF v_attempt.status = 'submitted' THEN
    SELECT COUNT(*) INTO v_partial
    FROM answers
    WHERE attempt_id = p_attempt_id
      AND selected_answer IS NOT NULL
      AND points_earned > 0
      AND points_earned < 1;

    RETURN json_build_object(
      'score', v_attempt.score,
      'correct_count', v_attempt.correct_count,
      'partial_count', v_partial,
      'wrong_count', v_attempt.wrong_count,
      'unanswered_count', v_attempt.unanswered_count,
      'passed', v_attempt.passed
    );
  END IF;

  SELECT * INTO v_exam FROM exams WHERE id = v_attempt.exam_id;

  v_total := v_attempt.total_questions;

  -- Compute and store points_earned & is_correct for each answer
  WITH calc AS (
    SELECT
      a.id AS answer_id,
      a.selected_answer,
      CASE
        WHEN a.selected_answer IS NULL THEN 0::NUMERIC(5,4)
        WHEN q.question_type = 'single' THEN
          CASE WHEN a.selected_answer = q.correct_answer THEN 1::NUMERIC(5,4) ELSE 0::NUMERIC(5,4) END
        ELSE
          (
            SELECT GREATEST(
              0::NUMERIC,
              ROUND(
                (
                  (SELECT COUNT(DISTINCT sel.opt)
                   FROM unnest(string_to_array(a.selected_answer, ',')) AS sel(opt)
                   WHERE sel.opt IN (
                     SELECT k.opt
                     FROM unnest(string_to_array(q.correct_answer, ',')) AS k(opt)
                   ))
                  -
                  (SELECT COUNT(DISTINCT sel.opt)
                   FROM unnest(string_to_array(a.selected_answer, ',')) AS sel(opt)
                   WHERE sel.opt NOT IN (
                     SELECT k.opt
                     FROM unnest(string_to_array(q.correct_answer, ',')) AS k(opt)
                   ))
                )::NUMERIC
                / NULLIF(
                    (SELECT COUNT(DISTINCT k.opt)
                     FROM unnest(string_to_array(q.correct_answer, ',')) AS k(opt)),
                    0
                  ),
                4
              )
            )
          )::NUMERIC(5,4)
      END AS pts
    FROM answers a
    JOIN questions q ON q.id = a.question_id
    WHERE a.attempt_id = p_attempt_id
  )
  UPDATE answers a
  SET
    points_earned = calc.pts,
    is_correct = CASE
      WHEN calc.selected_answer IS NULL THEN NULL
      ELSE calc.pts >= 1
    END
  FROM calc
  WHERE a.id = calc.answer_id;

  SELECT
    COUNT(*) FILTER (WHERE selected_answer IS NOT NULL AND points_earned >= 1),
    COUNT(*) FILTER (WHERE selected_answer IS NOT NULL AND points_earned > 0 AND points_earned < 1),
    COUNT(*) FILTER (WHERE selected_answer IS NULL),
    COALESCE(SUM(points_earned), 0)
  INTO v_correct, v_partial, v_unanswered, v_total_points
  FROM answers
  WHERE attempt_id = p_attempt_id;

  -- Keep invariant: correct + wrong + unanswered = total (partial counted under wrong for legacy fields)
  v_wrong := GREATEST(0, v_total - v_correct - v_unanswered);
  v_score := CASE
    WHEN v_total > 0 THEN ROUND((v_total_points / v_total) * 100, 2)
    ELSE 0
  END;
  v_passed := v_score >= v_exam.passing_score;

  UPDATE attempts SET
    status = 'submitted',
    submitted_at = NOW(),
    score = v_score,
    correct_count = v_correct,
    wrong_count = v_wrong,
    unanswered_count = v_unanswered,
    passed = v_passed
  WHERE id = p_attempt_id;

  RETURN json_build_object(
    'score', v_score,
    'correct_count', v_correct,
    'partial_count', v_partial,
    'wrong_count', v_wrong,
    'unanswered_count', v_unanswered,
    'passed', v_passed
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6. Update get_exam_analytics to reflect partial credit points_earned
CREATE OR REPLACE FUNCTION get_exam_analytics(p_exam_id UUID)
RETURNS JSON AS $$
DECLARE
  v_result JSON;
BEGIN
  SELECT json_build_object(
    'total_attempts', (
      SELECT COUNT(*) FROM attempts
      WHERE exam_id = p_exam_id AND status = 'submitted'
    ),
    'avg_score', (
      SELECT ROUND(AVG(score), 2) FROM attempts
      WHERE exam_id = p_exam_id AND status = 'submitted'
    ),
    'highest_score', (
      SELECT MAX(score) FROM attempts
      WHERE exam_id = p_exam_id AND status = 'submitted'
    ),
    'lowest_score', (
      SELECT MIN(score) FROM attempts
      WHERE exam_id = p_exam_id AND status = 'submitted'
    ),
    'pass_rate', (
      SELECT ROUND(
        (COUNT(*) FILTER (WHERE passed = TRUE))::NUMERIC / NULLIF(COUNT(*), 0) * 100,
        2
      ) FROM attempts
      WHERE exam_id = p_exam_id AND status = 'submitted'
    ),
    'avg_duration_minutes', (
      SELECT ROUND(
        AVG(EXTRACT(EPOCH FROM (submitted_at - started_at)) / 60),
        2
      ) FROM attempts
      WHERE exam_id = p_exam_id
        AND status = 'submitted'
        AND submitted_at IS NOT NULL
    ),
    'question_stats', (
      SELECT json_agg(qs ORDER BY qs.order_index)
      FROM (
        SELECT
          eq.order_index,
          q.id AS question_id,
          q.question_type,
          LEFT(q.question, 80) AS question_preview,
          COUNT(a.id) AS total_answers,
          COUNT(a.id) FILTER (WHERE a.is_correct = TRUE) AS correct_answers,
          ROUND(
            AVG(a.points_earned) FILTER (WHERE a.selected_answer IS NOT NULL) * 100,
            2
          ) AS correct_percentage
        FROM exam_questions eq
        JOIN questions q ON q.id = eq.question_id
        LEFT JOIN answers a ON a.question_id = q.id
          AND a.attempt_id IN (
            SELECT id FROM attempts
            WHERE exam_id = p_exam_id AND status = 'submitted'
          )
        WHERE eq.exam_id = p_exam_id
        GROUP BY eq.order_index, q.id, q.question, q.question_type
      ) qs
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
