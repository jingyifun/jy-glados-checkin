CREATE TABLE IF NOT EXISTS registration_email_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  email_lower text NOT NULL,
  code_hash text NOT NULL,
  purpose text NOT NULL DEFAULT 'register' CHECK (purpose IN ('register')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0,
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS registration_email_codes_email_idx
  ON registration_email_codes (email_lower, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS registration_email_codes_expires_idx
  ON registration_email_codes (expires_at)
  WHERE consumed_at IS NULL;

COMMENT ON TABLE users IS '平台用户表，保存登录身份、角色和邮箱验证状态。';
COMMENT ON COLUMN users.id IS '用户主键 UUID。';
COMMENT ON COLUMN users.email IS '用户邮箱原始展示值。';
COMMENT ON COLUMN users.email_lower IS '用户邮箱小写值，用于唯一约束和登录查询。';
COMMENT ON COLUMN users.password_hash IS 'BCrypt 密码哈希。';
COMMENT ON COLUMN users.role IS '用户角色，user 为普通用户，admin 为管理员。';
COMMENT ON COLUMN users.email_verified_at IS '邮箱验证完成时间。';
COMMENT ON COLUMN users.disabled_at IS '用户禁用时间，非空表示不可登录。';
COMMENT ON COLUMN users.created_at IS '用户创建时间。';
COMMENT ON COLUMN users.updated_at IS '用户更新时间。';

COMMENT ON TABLE registration_email_codes IS '注册邮箱验证码表，保存验证码哈希和有效期。';
COMMENT ON COLUMN registration_email_codes.id IS '验证码记录主键 UUID。';
COMMENT ON COLUMN registration_email_codes.email IS '接收验证码的邮箱原始值。';
COMMENT ON COLUMN registration_email_codes.email_lower IS '接收验证码的邮箱小写值，用于查询。';
COMMENT ON COLUMN registration_email_codes.code_hash IS '验证码哈希，不保存明文验证码。';
COMMENT ON COLUMN registration_email_codes.purpose IS '验证码用途，目前为 register。';
COMMENT ON COLUMN registration_email_codes.expires_at IS '验证码过期时间。';
COMMENT ON COLUMN registration_email_codes.consumed_at IS '验证码消费时间，非空表示已失效。';
COMMENT ON COLUMN registration_email_codes.attempt_count IS '验证码错误尝试次数。';
COMMENT ON COLUMN registration_email_codes.sent_at IS '验证码发送时间。';
COMMENT ON COLUMN registration_email_codes.created_at IS '验证码记录创建时间。';

COMMENT ON TABLE email_verification_tokens IS '历史邮箱验证链接令牌表，兼容旧验证流程。';
COMMENT ON COLUMN email_verification_tokens.id IS '验证令牌记录主键 UUID。';
COMMENT ON COLUMN email_verification_tokens.user_id IS '关联用户 ID。';
COMMENT ON COLUMN email_verification_tokens.token_hash IS '验证令牌哈希。';
COMMENT ON COLUMN email_verification_tokens.expires_at IS '验证令牌过期时间。';
COMMENT ON COLUMN email_verification_tokens.consumed_at IS '验证令牌消费时间。';
COMMENT ON COLUMN email_verification_tokens.created_at IS '验证令牌创建时间。';

COMMENT ON TABLE notification_settings IS '用户邮件通知设置表。';
COMMENT ON COLUMN notification_settings.user_id IS '关联用户 ID。';
COMMENT ON COLUMN notification_settings.recipient_email IS '通知接收邮箱。';
COMMENT ON COLUMN notification_settings.email_enabled IS '是否启用邮件通知。';
COMMENT ON COLUMN notification_settings.failure_email_enabled IS '是否启用失败即时提醒。';
COMMENT ON COLUMN notification_settings.daily_summary_enabled IS '是否启用每日摘要。';
COMMENT ON COLUMN notification_settings.created_at IS '通知设置创建时间。';
COMMENT ON COLUMN notification_settings.updated_at IS '通知设置更新时间。';

COMMENT ON TABLE glados_accounts IS 'GLaDOS 账号表，保存加密 Cookie 和官方账号状态缓存。';
COMMENT ON COLUMN glados_accounts.id IS 'GLaDOS 账号记录主键 UUID。';
COMMENT ON COLUMN glados_accounts.user_id IS '所属平台用户 ID。';
COMMENT ON COLUMN glados_accounts.display_name IS '账号显示名称，默认使用官方邮箱。';
COMMENT ON COLUMN glados_accounts.encrypted_cookie IS '加密保存的 GLaDOS Cookie。';
COMMENT ON COLUMN glados_accounts.enabled IS '是否参与自动签到。';
COMMENT ON COLUMN glados_accounts.last_checkin_at IS '最近一次签到完成时间。';
COMMENT ON COLUMN glados_accounts.last_status IS '最近一次签到结果状态。';
COMMENT ON COLUMN glados_accounts.last_message IS '最近一次签到结果消息。';
COMMENT ON COLUMN glados_accounts.left_days IS '官方返回的会员剩余天数。';
COMMENT ON COLUMN glados_accounts.points IS '官方 Points 积分余额。';
COMMENT ON COLUMN glados_accounts.last_checkin_reward IS '最近一次签到获得的 Points。';
COMMENT ON COLUMN glados_accounts.plan IS '根据官方 vip 字段映射出的 Plan 展示值。';
COMMENT ON COLUMN glados_accounts.vip IS '官方返回的 vip 原始数值。';
COMMENT ON COLUMN glados_accounts.glados_email IS '官方 GLaDOS 账号邮箱。';
COMMENT ON COLUMN glados_accounts.glados_user_id IS '官方 GLaDOS 用户 ID。';
COMMENT ON COLUMN glados_accounts.last_status_checked_at IS '最近一次刷新官方状态时间。';
COMMENT ON COLUMN glados_accounts.deleted_at IS '软删除时间，非空表示已删除。';
COMMENT ON COLUMN glados_accounts.created_at IS '账号记录创建时间。';
COMMENT ON COLUMN glados_accounts.updated_at IS '账号记录更新时间。';

COMMENT ON TABLE checkin_results IS '签到结果表，记录每次手动或自动签到。';
COMMENT ON COLUMN checkin_results.id IS '签到结果主键 UUID。';
COMMENT ON COLUMN checkin_results.user_id IS '所属平台用户 ID。';
COMMENT ON COLUMN checkin_results.account_id IS '关联 GLaDOS 账号 ID。';
COMMENT ON COLUMN checkin_results.trigger_type IS '触发类型，scheduled 为自动，manual 为手动。';
COMMENT ON COLUMN checkin_results.status IS '签到结果状态，success 或 failed。';
COMMENT ON COLUMN checkin_results.checkin_day IS '北京时间签到日期。';
COMMENT ON COLUMN checkin_results.message IS '签到接口返回或错误消息。';
COMMENT ON COLUMN checkin_results.left_days IS '签到后会员剩余天数。';
COMMENT ON COLUMN checkin_results.retryable IS '失败是否可重试。';
COMMENT ON COLUMN checkin_results.started_at IS '签到任务开始时间。';
COMMENT ON COLUMN checkin_results.finished_at IS '签到任务完成时间。';
COMMENT ON COLUMN checkin_results.created_at IS '签到结果记录创建时间。';

COMMENT ON TABLE daily_email_summaries IS '每日邮件摘要发送记录表。';
COMMENT ON COLUMN daily_email_summaries.id IS '摘要记录主键 UUID。';
COMMENT ON COLUMN daily_email_summaries.user_id IS '所属平台用户 ID。';
COMMENT ON COLUMN daily_email_summaries.summary_day IS '摘要日期。';
COMMENT ON COLUMN daily_email_summaries.success_count IS '当日成功签到数量。';
COMMENT ON COLUMN daily_email_summaries.failure_count IS '当日失败签到数量。';
COMMENT ON COLUMN daily_email_summaries.sent_at IS '摘要发送时间。';
COMMENT ON COLUMN daily_email_summaries.created_at IS '摘要记录创建时间。';
