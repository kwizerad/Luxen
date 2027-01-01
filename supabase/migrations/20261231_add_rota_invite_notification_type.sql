-- Migration: Allow 'rota_invite', 'question_report', 'exam_challenge_cancelled'
-- (and friend request response types) in notifications_type_check without failing
-- on pre-existing legacy rows.

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND contype = 'c'
      AND (conname = 'notifications_type_check' OR conname LIKE '%_type_check')
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'info',
      'success',
      'warning',
      'error',
      'exam',
      'system',
      'user_joined',
      'exam_submitted',
      'admin_update',
      'announcement',
      'admin_message',
      'language_published',
      'module_published',
      'lesson_published',
      'exam_result',
      'exam_available',
      'course_updated',
      'reminder',
      'question_report',
      'exam_challenge_invite',
      'exam_challenge_cancelled',
      'rota_invite',
      'friend_request',
      'friend_request_accepted',
      'friend_request_rejected'
    )
  ) NOT VALID;
