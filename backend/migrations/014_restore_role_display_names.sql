BEGIN;

UPDATE public.app_user
SET display_name = CASE login_name
    WHEN 'ywgl' THEN '业务归口方'
    WHEN 'sjzl' THEN '数据治理实施方'
    WHEN 'admin' THEN '超级管理员'
    ELSE display_name
END,
updated_at = now()
WHERE login_name IN ('ywgl', 'sjzl', 'admin') AND password_hash IS NOT NULL;

INSERT INTO public.schema_migration(version)
VALUES ('014_restore_role_display_names')
ON CONFLICT DO NOTHING;

COMMIT;
