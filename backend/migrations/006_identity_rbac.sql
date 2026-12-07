BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.app_user (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    identity_issuer text NOT NULL,
    identity_subject text NOT NULL,
    email text NOT NULL,
    display_name text NOT NULL,
    department text,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (identity_issuer, identity_subject),
    UNIQUE (email)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_user_email_lower ON public.app_user (lower(email));

CREATE TABLE IF NOT EXISTS public.app_role (
    code varchar(40) PRIMARY KEY,
    name varchar(120) NOT NULL UNIQUE,
    is_system boolean NOT NULL DEFAULT true,
    active boolean NOT NULL DEFAULT true,
    record_version bigint NOT NULL DEFAULT 1 CHECK (record_version > 0)
);

CREATE TABLE IF NOT EXISTS public.app_permission (
    code varchar(80) PRIMARY KEY,
    name varchar(160) NOT NULL,
    group_name varchar(120) NOT NULL,
    active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.role_permission (
    role_code varchar(40) NOT NULL REFERENCES public.app_role(code) ON DELETE CASCADE,
    permission_code varchar(80) NOT NULL REFERENCES public.app_permission(code),
    granted_by uuid REFERENCES public.app_user(id),
    granted_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (role_code, permission_code)
);

CREATE TABLE IF NOT EXISTS public.user_role (
    user_id uuid NOT NULL REFERENCES public.app_user(id) ON DELETE CASCADE,
    role_code varchar(40) NOT NULL REFERENCES public.app_role(code),
    assigned_by uuid REFERENCES public.app_user(id),
    assigned_at timestamptz NOT NULL DEFAULT now(),
    valid_until timestamptz,
    PRIMARY KEY (user_id, role_code)
);

CREATE TABLE IF NOT EXISTS public.access_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_user_id uuid REFERENCES public.app_user(id),
    actor_label text NOT NULL,
    actor_role_code varchar(40),
    action varchar(40) NOT NULL,
    target_type varchar(40) NOT NULL,
    target_id text NOT NULL,
    before_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    after_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    reason text NOT NULL,
    request_id text,
    legacy boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auth_session (
    session_hash char(64) PRIMARY KEY,
    csrf_hash char(64) NOT NULL,
    user_id uuid NOT NULL REFERENCES public.app_user(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_session_expiry ON public.auth_session(expires_at);

CREATE TABLE IF NOT EXISTS public.access_control_state (
    config_key varchar(80) PRIMARY KEY,
    record_version bigint NOT NULL DEFAULT 1 CHECK (record_version > 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.access_control_state (config_key) VALUES ('default') ON CONFLICT DO NOTHING;

INSERT INTO public.app_role (code, name) VALUES
    ('business', '业务归口方'), ('implementer', '数据治理实施方'), ('admin', '发布管理员')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.app_permission (code, name, group_name) VALUES
    ('requirement.create','新增需求','需求与业务口径'), ('requirement.import','导入需求','需求与业务口径'),
    ('requirement.accept','受理需求','需求与业务口径'), ('requirement.merge','标记同义归并','需求与业务口径'),
    ('requirement.convert','需求转指标','需求与业务口径'), ('business.definition','补录业务定义','需求与业务口径'),
    ('business.rule','裁定业务口径','需求与业务口径'), ('business.link','确认或取消汇总关联','需求与业务口径'),
    ('issue.create','新建问题单','需求与业务口径'), ('indicator.edit','新增指标或修改指标状态','技术登记与核对'),
    ('mapping.edit','登记落表、来源和脚本','技术登记与核对'), ('gap.close','标记缺口闭环','技术登记与核对'),
    ('gate.submit','登记门控证据','技术登记与核对'), ('checklist.edit','填写功能核对结果','技术登记与核对'),
    ('batch.create','新建批次','流程与数据管理'), ('gate.confirm','确认发布门控','流程与数据管理'),
    ('batch.advance','推进批次','流程与数据管理'), ('batch.publish','发布批次','流程与数据管理'),
    ('batch.archive','归档批次','流程与数据管理'), ('snapshot.export','导出快照','流程与数据管理'),
    ('snapshot.import','覆盖导入快照','流程与数据管理'), ('ledger.reset','重置台账','流程与数据管理'),
    ('audit.view','查看业务审计','流程与数据管理'), ('role.manage','维护角色权限','流程与数据管理'),
    ('user.role.assign','分配用户角色','流程与数据管理')
ON CONFLICT (code) DO NOTHING;

-- Preserve the former JSON document for rollback and seed the equivalent normalized grants.
CREATE TABLE IF NOT EXISTS public.access_config_legacy (config_key varchar(80) PRIMARY KEY, payload jsonb NOT NULL, archived_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.access_config_legacy (config_key, payload)
SELECT config_key, payload FROM public.access_config
ON CONFLICT (config_key) DO NOTHING;

INSERT INTO public.role_permission (role_code, permission_code)
SELECT role_entry.key, permission.value
FROM public.access_config c
CROSS JOIN LATERAL jsonb_each(c.payload->'permissions') role_entry
CROSS JOIN LATERAL jsonb_array_elements_text(role_entry.value) permission(value)
ON CONFLICT DO NOTHING;

INSERT INTO public.access_audit (actor_label, actor_role_code, action, target_type, target_id, before_json, after_json, reason, legacy, created_at)
SELECT COALESCE(a.value->>'actor', '历史演示用户'), a.value->>'role', a.value->>'action', 'legacy', c.config_key,
       COALESCE(a.value->'changes', '[]'::jsonb), '{}'::jsonb,
       COALESCE(NULLIF(a.value->>'reason', ''), '从旧版演示权限审计迁移'), true,
       COALESCE((a.value->>'at')::timestamptz, now())
FROM public.access_config c
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.payload->'audit', '[]'::jsonb)) a(value)
WHERE NOT EXISTS (SELECT 1 FROM public.access_audit x WHERE x.legacy AND x.target_id = c.config_key AND x.created_at = COALESCE((a.value->>'at')::timestamptz, now()));

INSERT INTO public.schema_migration (version) VALUES ('006_identity_rbac') ON CONFLICT (version) DO NOTHING;
COMMIT;
