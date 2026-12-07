CREATE TABLE IF NOT EXISTS public.access_config (
    config_key character varying(80) PRIMARY KEY,
    payload jsonb NOT NULL,
    record_version bigint NOT NULL DEFAULT 1 CHECK (record_version > 0),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

INSERT INTO public.access_config (config_key, payload)
VALUES (
    'default',
    '{
      "permissions": {
        "business": ["requirement.create", "requirement.import", "requirement.accept", "requirement.merge", "business.definition", "business.rule", "business.link", "issue.create", "checklist.edit", "snapshot.export", "audit.view"],
        "implementer": ["requirement.import", "requirement.convert", "indicator.edit", "mapping.edit", "gap.close", "gate.submit", "batch.create", "checklist.edit", "snapshot.export", "audit.view"],
        "admin": ["gate.confirm", "batch.advance", "batch.publish", "batch.archive", "snapshot.import", "ledger.reset", "role.manage", "user.role.assign", "snapshot.export", "audit.view"]
      },
      "assignments": {"business-demo": "business", "implementation-demo": "implementer", "release-demo": "admin"},
      "audit": []
    }'::jsonb
)
ON CONFLICT (config_key) DO NOTHING;

INSERT INTO public.schema_migration (version)
VALUES ('005_access')
ON CONFLICT (version) DO NOTHING;
