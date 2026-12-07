BEGIN;

UPDATE public.app_user
SET display_name = CASE login_name
    WHEN 'ywgl' THEN '业务归口方'
    WHEN 'sjzl' THEN '数据治理实施方'
    WHEN 'admin' THEN '超级管理员'
    ELSE display_name
END,
updated_at = now()
WHERE password_hash IS NOT NULL
  AND login_name IN ('ywgl', 'sjzl', 'admin');

INSERT INTO public.schema_migration (version)
VALUES ('009_role_display_names')
ON CONFLICT (version) DO NOTHING;

COMMIT;
