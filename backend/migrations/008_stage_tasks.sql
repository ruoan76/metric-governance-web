BEGIN;

INSERT INTO public.app_permission (code, name, group_name)
VALUES ('batch.task', '维护阶段任务与负责人', '流程与数据管理')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permission (role_code, permission_code)
SELECT code, 'batch.task'
FROM public.app_role
WHERE code IN ('business', 'implementer', 'admin')
ON CONFLICT DO NOTHING;

UPDATE public.access_config
SET payload = jsonb_set(
    payload,
    '{permissions}',
    jsonb_build_object(
        'business', (SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(payload->'permissions'->'business', '[]'::jsonb) || '["batch.task"]'::jsonb)),
        'implementer', (SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(payload->'permissions'->'implementer', '[]'::jsonb) || '["batch.task"]'::jsonb)),
        'admin', (SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(payload->'permissions'->'admin', '[]'::jsonb) || '["batch.task"]'::jsonb))
    ),
    true
), updated_at = now(), record_version = record_version + 1
WHERE config_key = 'default'
  AND (
    NOT COALESCE((payload->'permissions'->'business') ? 'batch.task', false)
    OR NOT COALESCE((payload->'permissions'->'implementer') ? 'batch.task', false)
    OR NOT COALESCE((payload->'permissions'->'admin') ? 'batch.task', false)
  );

INSERT INTO public.schema_migration (version)
VALUES ('008_stage_tasks')
ON CONFLICT (version) DO NOTHING;

COMMIT;
