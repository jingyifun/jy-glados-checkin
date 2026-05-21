ALTER TABLE users
  ADD COLUMN IF NOT EXISTS display_name text;

COMMENT ON COLUMN users.display_name IS '用户个人资料显示名称。';
