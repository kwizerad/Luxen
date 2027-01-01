-- Performance indexes for Navo's highest-traffic queries + lightweight admin overview RPC.
-- Safe to run multiple times (idempotent and guards missing tables/columns).

DO $$
BEGIN
  IF to_regclass('public.exam_attempts') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_exam_attempts_user_created
      ON public.exam_attempts (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_exam_attempts_status_started
      ON public.exam_attempts (status, started_at DESC);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipped exam_attempts indexes: %', SQLERRM;
END $$;

DO $$
BEGIN
  IF to_regclass('public.module_exam_attempts') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_module_exam_attempts_user_created
      ON public.module_exam_attempts (user_id, created_at DESC);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipped module_exam_attempts indexes: %', SQLERRM;
END $$;

DO $$
BEGIN
  IF to_regclass('public.chat_messages') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_created
      ON public.chat_messages (conversation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_unread
      ON public.chat_messages (conversation_id, is_read)
      WHERE is_read = false;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipped chat_messages indexes: %', SQLERRM;
END $$;

DO $$
BEGIN
  IF to_regclass('public.chat_conversations') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_chat_conversations_driver_last
      ON public.chat_conversations (driver_id, last_message_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_conversations_student_last
      ON public.chat_conversations (student_id, last_message_at DESC);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipped chat_conversations indexes: %', SQLERRM;
END $$;

DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_notifications_user_created
      ON public.notifications (user_id, created_at DESC);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipped notifications indexes: %', SQLERRM;
END $$;

DO $$
BEGIN
  IF to_regclass('public.exam_challenge_participants') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_exam_challenge_participants_user_status
      ON public.exam_challenge_participants (user_id, status);
    CREATE INDEX IF NOT EXISTS idx_exam_challenge_participants_challenge_status
      ON public.exam_challenge_participants (challenge_id, status);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipped exam_challenge_participants indexes: %', SQLERRM;
END $$;

DO $$
BEGIN
  IF to_regclass('public.user_profiles') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_user_profiles_role_created
      ON public.user_profiles (role, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_user_profiles_last_seen
      ON public.user_profiles (last_seen DESC);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipped user_profiles indexes: %', SQLERRM;
END $$;

-- Read-only aggregate RPC so admin dashboards can read platform totals in a single tiny payload
CREATE OR REPLACE FUNCTION public.get_navo_admin_overview_counts()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'total_users', (SELECT count(*) FROM public.user_profiles),
    'total_students', (SELECT count(*) FROM public.user_profiles WHERE role = 'Student'),
    'total_admins', (SELECT count(*) FROM public.user_profiles WHERE role = 'Admin'),
    'online_users', (SELECT count(*) FROM public.user_profiles WHERE last_seen > now() - interval '5 minutes'),
    'total_attempts', (SELECT count(*) FROM public.exam_attempts),
    'completed_attempts', (SELECT count(*) FROM public.exam_attempts WHERE status = 'completed'),
    'in_progress_attempts', (SELECT count(*) FROM public.exam_attempts WHERE status = 'in_progress'),
    'total_questions', (SELECT count(*) FROM public.exam_questions),
    'avg_score', (SELECT COALESCE(round(avg(score_percentage)::numeric, 1), 0) FROM public.exam_attempts WHERE status = 'completed' AND score_percentage IS NOT NULL)
  );
$$;

REVOKE ALL ON FUNCTION public.get_navo_admin_overview_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_navo_admin_overview_counts() TO service_role;
