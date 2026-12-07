BEGIN;

ALTER TABLE public.app_user
    ADD COLUMN IF NOT EXISTS login_name text,
    ADD COLUMN IF NOT EXISTS password_hash text,
    ALTER COLUMN email DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_app_user_login_name ON public.app_user (login_name);

INSERT INTO public.schema_migration (version) VALUES ('007_local_password_auth')
ON CONFLICT (version) DO NOTHING;

COMMIT;
