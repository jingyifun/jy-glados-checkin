ALTER TABLE glados_accounts
  ADD COLUMN IF NOT EXISTS email_type text;

WITH typed AS (
  SELECT
    id,
    CASE
      WHEN email_source IS NULL OR position('@' IN email_source) = 0 THEN 'unknown'
      ELSE CASE split_part(lower(split_part(email_source, '@', 2)), '.', 1)
        WHEN 'googlemail' THEN 'gmail'
        WHEN 'hotmail' THEN 'outlook'
        WHEN 'live' THEN 'outlook'
        WHEN 'msn' THEN 'outlook'
        WHEN 'me' THEN 'icloud'
        WHEN 'mac' THEN 'icloud'
        WHEN 'ymail' THEN 'yahoo'
        WHEN 'rocketmail' THEN 'yahoo'
        ELSE regexp_replace(split_part(lower(split_part(email_source, '@', 2)), '.', 1), '[^a-z0-9-]', '', 'g')
      END
    END AS inferred_email_type
  FROM (
    SELECT
      id,
      coalesce(nullif(glados_email, ''), nullif(display_name, '')) AS email_source
    FROM glados_accounts
  ) source
)
UPDATE glados_accounts a
SET email_type = nullif(typed.inferred_email_type, '')
FROM typed
WHERE a.id = typed.id
  AND (a.email_type IS NULL OR a.email_type = '');

UPDATE glados_accounts
SET email_type = 'unknown'
WHERE email_type IS NULL OR email_type = '';

CREATE INDEX IF NOT EXISTS glados_accounts_user_email_type_idx
  ON glados_accounts (user_id, email_type)
  WHERE deleted_at IS NULL;

COMMENT ON COLUMN glados_accounts.email_type IS 'GLaDOS 官方邮箱类型，如 gmail、163、qq；无法识别时为 unknown。';
