CREATE INDEX IF NOT EXISTS glados_accounts_user_glados_user_id_idx
  ON glados_accounts (user_id, glados_user_id)
  WHERE deleted_at IS NULL AND glados_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS glados_accounts_user_glados_email_idx
  ON glados_accounts (user_id, lower(glados_email))
  WHERE deleted_at IS NULL AND glados_email IS NOT NULL;
