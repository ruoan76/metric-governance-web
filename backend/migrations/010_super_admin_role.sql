BEGIN;

UPDATE public.app_role
SET name = '超级管理员'
WHERE code = 'admin';

UPDATE public.app_user
SET display_name = '超级管理员', updated_at = now()
WHERE login_name = 'admin' AND password_hash IS NOT NULL;

INSERT INTO public.schema_migration (version)
VALUES ('010_super_admin_role')
ON CONFLICT (version) DO NOTHING;

COMMIT;
