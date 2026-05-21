DO $$
DECLARE
  check_constraint record;
BEGIN
  FOR check_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'registration_email_codes'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%purpose%'
  LOOP
    EXECUTE format('ALTER TABLE registration_email_codes DROP CONSTRAINT %I', check_constraint.conname);
  END LOOP;

  ALTER TABLE registration_email_codes
    ADD CONSTRAINT registration_email_codes_purpose_check
    CHECK (purpose IN ('register', 'password_reset'));
END $$;

COMMENT ON TABLE registration_email_codes IS '认证邮箱验证码表，保存注册和找回密码验证码哈希、用途、有效期和消费状态。';
COMMENT ON COLUMN registration_email_codes.purpose IS '验证码用途，register 为注册，password_reset 为找回密码。';
