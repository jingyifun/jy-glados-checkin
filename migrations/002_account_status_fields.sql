ALTER TABLE glados_accounts
  ADD COLUMN IF NOT EXISTS glados_email text,
  ADD COLUMN IF NOT EXISTS glados_user_id text,
  ADD COLUMN IF NOT EXISTS plan_points numeric,
  ADD COLUMN IF NOT EXISTS last_checkin_reward numeric,
  ADD COLUMN IF NOT EXISTS last_status_checked_at timestamptz;
