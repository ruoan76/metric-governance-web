BEGIN;

INSERT INTO public.role_permission (role_code, permission_code)
SELECT 'admin', code
FROM public.app_permission
WHERE active
ON CONFLICT DO NOTHING;

INSERT INTO public.schema_migration (version)
VALUES ('011_super_admin_full_permissions')
ON CONFLICT (version) DO NOTHING;

COMMIT;
