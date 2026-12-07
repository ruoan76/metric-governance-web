# 本地账号与角色权限

项目使用 PostgreSQL 存储台账、用户、角色、会话和授权记录。密码以带盐 PBKDF2 哈希存储。正式模式使用账号密码登录，超级管理员可从「系统管理 → 角色与权限 → 用户与角色」创建账号并分配角色。

## 初始化与启动

1. 首次恢复数据库时使用 `.orca/drops/metric-governance-20261205.sql`，然后按顺序应用 `backend/migrations` 中尚未执行的迁移。当前本地登录对应 `007_local_password_auth.sql`，依赖 `006_identity_rbac.sql`。
2. 加载数据库 owner 连接配置，运行 `python3 backend/bootstrap_admin.py`，按提示输入密码。默认账号为 `admin`。也可传入 `--username` 和 `--name`。自动初始化可传入 `--password-file` 和一个新文件路径，命令会写入随机密码并设置文件权限为 `600`。
3. 用应用数据库账号启动 API，设置 `METRIC_GOVERNANCE_DEMO_MODE=0`。本机入口默认是 `http://127.0.0.1:5178`。运行 `npm run build`，再用 `npm run preview -- --host 127.0.0.1 --port 5178 --strictPort` 启动前端和同源 API 代理。

远程使用可通过 SSH 端口转发访问本机入口。团队已有 HTTPS 入口时，可让反向代理托管 `dist/` 并转发同源 `/api/`，然后将 `APP_ORIGIN` 设置为实际 HTTPS 入口。可参考 `backend/nginx.conf.example`。

## 角色与审计

每个可登录账号分配一个角色。调整权限或角色时填写变更原因，系统至少保留一位超级管理员。授权变更可在「角色与权限 → 权限变更记录」查询。

| 角色 | 默认职责 |
|---|---|
| 业务归口方 | 受理需求、确认汇总关联、补录定义、裁定业务口径 |
| 数据治理实施方 | 需求转指标、登记映射、处理缺口与登记门控证据 |
| 超级管理员 | 拥有完整治理权限，确认门控、推进和发布批次、管理台账快照及角色权限 |

后端从 PostgreSQL 读取当前会话与角色权限，验证写请求来源和 CSRF 令牌。退出登录后销毁数据库会话。
