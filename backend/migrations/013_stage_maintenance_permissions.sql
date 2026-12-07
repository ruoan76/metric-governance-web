BEGIN;

INSERT INTO public.app_permission (code, name, group_name) VALUES
    ('summary.edit', '维护汇总需求', '需求与业务口径'),
    ('issue.edit', '维护问题单', '需求与业务口径')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permission (role_code, permission_code)
SELECT role_code, permission_code
FROM (VALUES ('business','summary.edit'),('business','issue.edit'),('admin','summary.edit'),('admin','issue.edit')) AS grants(role_code,permission_code)
ON CONFLICT DO NOTHING;

UPDATE public.access_config
SET payload = jsonb_set(
  jsonb_set(payload, '{permissions,business}',
    (SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(payload->'permissions'->'business','[]'::jsonb) || '["summary.edit","issue.edit"]'::jsonb)), true),
  '{permissions,admin}',
    (SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(payload->'permissions'->'admin','[]'::jsonb) || '["summary.edit","issue.edit"]'::jsonb)), true),
  updated_at=now(), record_version=record_version+1
WHERE config_key='default';

INSERT INTO public.schema_migration(version) VALUES ('013_stage_maintenance_permissions') ON CONFLICT DO NOTHING;
COMMIT;
