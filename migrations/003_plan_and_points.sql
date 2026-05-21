DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'glados_accounts'
      AND column_name = 'plan_points'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'glados_accounts'
      AND column_name = 'points'
  ) THEN
    ALTER TABLE glados_accounts RENAME COLUMN plan_points TO points;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'glados_accounts'
      AND column_name = 'points'
  ) THEN
    ALTER TABLE glados_accounts ADD COLUMN points numeric;
  END IF;
END $$;

ALTER TABLE glados_accounts
  ADD COLUMN IF NOT EXISTS plan text,
  ADD COLUMN IF NOT EXISTS vip integer;
