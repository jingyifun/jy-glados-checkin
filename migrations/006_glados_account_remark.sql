ALTER TABLE glados_accounts
  ADD COLUMN IF NOT EXISTS remark text;

COMMENT ON COLUMN glados_accounts.remark IS '用户为 GLaDOS 账号填写的备注。';
