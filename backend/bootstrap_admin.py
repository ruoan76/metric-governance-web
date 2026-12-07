#!/usr/bin/env python3
"""Create the first local administrator."""

import argparse
from getpass import getpass
import os
from pathlib import Path
import secrets

from psycopg2.errors import UniqueViolation
from psycopg2.extras import Json

from server import account_name, connect, password_hash


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--username", default="admin", help="Login name (default: admin)")
    parser.add_argument("--name", default="超级管理员", help="Display name")
    parser.add_argument("--password-file", type=Path, help="Generate a password and save it to a new private file")
    args = parser.parse_args()

    name = args.name.strip()
    if not 1 <= len(name) <= 120:
        parser.error("显示姓名须为 1–120 个字符")
    try:
        username = account_name(args.username)
        if args.password_file:
            password = secrets.token_urlsafe(24)
        else:
            password = getpass("管理员密码：")
            if password != getpass("确认密码："):
                parser.error("两次输入的密码不一致")
        encoded = password_hash(password)
    except ValueError as exc:
        parser.error(str(exc))

    written = False
    try:
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT record_version FROM public.access_control_state WHERE config_key='default' FOR UPDATE")
            cur.execute("""
                SELECT 1 FROM public.user_role ur JOIN public.app_user u ON u.id=ur.user_id
                WHERE ur.role_code='admin' AND u.active AND u.password_hash IS NOT NULL
                    AND (ur.valid_until IS NULL OR ur.valid_until > now())
            """)
            if cur.fetchone():
                parser.error("已有可登录的超级管理员")
            cur.execute("""
                INSERT INTO public.app_user(login_name,password_hash,display_name,identity_issuer,identity_subject)
                VALUES (%s,%s,%s,'local',%s) RETURNING id::text
            """, (username, encoded, name, username))
            user_id = cur.fetchone()[0]
            cur.execute("INSERT INTO public.user_role(user_id,role_code) VALUES(%s,'admin')", (user_id,))
            cur.execute("""
                INSERT INTO public.access_audit(actor_user_id,actor_label,actor_role_code,action,
                    target_type,target_id,after_json,reason)
                VALUES (%s,%s,'admin','首位管理员初始化','user',%s,%s,'本机初始化')
            """, (user_id, name, user_id,
                  Json([{"target": name, "before": "无账号", "after": f"{username} · 超级管理员"}])))
            cur.execute("UPDATE public.access_control_state SET record_version=record_version+1,updated_at=now() WHERE config_key='default'")
            if args.password_file:
                fd = os.open(args.password_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                written = True
                with os.fdopen(fd, "w", encoding="utf-8") as output:
                    print(password, file=output)
    except UniqueViolation:
        parser.error("该登录账号已存在")
    except Exception:
        if written:
            args.password_file.unlink(missing_ok=True)
        raise

    print(f"已建立管理员账号 {username}")
    if args.password_file:
        print(f"密码文件 {args.password_file}")


if __name__ == "__main__":
    main()
