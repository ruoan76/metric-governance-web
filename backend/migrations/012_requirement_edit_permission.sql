BEGIN;

INSERT INTO public.app_permission (code, name, group_name)
VALUES ('requirement.edit', '维护需求字段', '需求与业务口径')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permission (role_code, permission_code)
SELECT 'business', 'requirement.edit'
WHERE EXISTS (SELECT 1 FROM public.app_role WHERE code = 'business')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permission (role_code, permission_code)
SELECT 'admin', 'requirement.edit'
WHERE EXISTS (SELECT 1 FROM public.app_role WHERE code = 'admin')
ON CONFLICT DO NOTHING;

UPDATE public.access_config
SET payload = jsonb_set(
    jsonb_set(payload, '{permissions,business}',
      (SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(payload->'permissions'->'business', '[]'::jsonb) || '["requirement.edit"]'::jsonb)), true),
    '{permissions,admin}',
      (SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(payload->'permissions'->'admin', '[]'::jsonb) || '["requirement.edit"]'::jsonb)), true)
    , updated_at = now(), record_version = record_version + 1
WHERE config_key = 'default'
  AND (NOT COALESCE((payload->'permissions'->'business') ? 'requirement.edit', false)
       OR NOT COALESCE((payload->'permissions'->'admin') ? 'requirement.edit', false));

INSERT INTO public.schema_migration (version)
VALUES ('012_requirement_edit_permission')
ON CONFLICT (version) DO NOTHING;

COMMIT;
