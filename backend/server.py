#!/usr/bin/env python3
"""Small HTTP API for the metric governance frontend backed by PostgreSQL."""

from __future__ import annotations

import json
import os
import hashlib
import secrets
import base64
import re
from contextlib import contextmanager
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

import psycopg2
from psycopg2.extras import Json


HOST = os.environ.get("METRIC_GOVERNANCE_API_HOST", "127.0.0.1")
PORT = int(os.environ.get("METRIC_GOVERNANCE_API_PORT", "8787"))
DATABASE_URL = os.environ.get("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL must point to the metric_governance PostgreSQL database")
DEMO_MODE = os.environ.get("METRIC_GOVERNANCE_DEMO_MODE", "0") == "1"
SESSION_COOKIE = "metric_governance_session"
SESSION_TTL = int(os.environ.get("METRIC_GOVERNANCE_SESSION_TTL", "28800"))
APP_ORIGIN = os.environ.get("APP_ORIGIN", "http://127.0.0.1:5178").rstrip("/")
COOKIE_SECURE = urlsplit(APP_ORIGIN).scheme == "https"
if HOST != "127.0.0.1":
    raise RuntimeError("API 只监听本机回环地址")
if not DEMO_MODE and not COOKIE_SECURE and urlsplit(APP_ORIGIN).hostname not in {"127.0.0.1", "localhost"}:
    raise RuntimeError("非本机访问请使用 HTTPS 入口")

SINGLETON_ENTITIES = {
    "meta", "reqBatches", "reqModules", "hzBatches", "indSource", "indAgg",
    "indLevel", "indImportance", "mapBatches", "targetTables", "sourceTables",
    "mapTypes", "enums", "stats",
}

DEMO_USERS = {
    "business-demo": ("业务人员（演示）", "business"),
    "implementation-demo": ("实施人员（演示）", "implementer"),
    "release-demo": ("超级管理员（演示）", "admin"),
}
PERMISSION_IDS = [
    "requirement.create", "requirement.edit", "requirement.import", "requirement.accept", "requirement.merge", "summary.edit",
    "requirement.convert", "business.definition", "business.rule", "business.link", "issue.create", "issue.edit",
    "indicator.edit", "mapping.edit", "gap.close", "gate.submit", "checklist.edit",
    "batch.create", "batch.task", "gate.confirm", "batch.advance", "batch.publish", "batch.archive",
    "snapshot.export", "snapshot.import", "ledger.reset", "audit.view", "role.manage", "user.role.assign",
]
DEFAULT_ACCESS = {
    "permissions": {
        "business": ["requirement.create", "requirement.edit", "requirement.import", "requirement.accept", "requirement.merge", "summary.edit", "business.definition", "business.rule", "business.link", "issue.create", "issue.edit", "batch.task", "checklist.edit", "snapshot.export", "audit.view"],
        "implementer": ["requirement.import", "requirement.convert", "indicator.edit", "mapping.edit", "gap.close", "gate.submit", "batch.create", "batch.task", "checklist.edit", "snapshot.export", "audit.view"],
    "admin": PERMISSION_IDS.copy(),
    },
    "assignments": {user_id: role for user_id, (_, role) in DEMO_USERS.items()},
    "audit": [],
}
ADMIN_ONLY = {"gate.confirm", "batch.advance", "batch.publish", "batch.archive", "snapshot.import", "ledger.reset", "role.manage", "user.role.assign"}
COMMON = {"snapshot.export", "audit.view"}


@contextmanager
def connect():
    conn = psycopg2.connect(DATABASE_URL, connect_timeout=5, options="-c statement_timeout=15000 -c lock_timeout=5000")
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def read_baseline(cur):
    cur.execute("SELECT entity_type, payload FROM public.governance_catalog ORDER BY entity_type, record_key")
    baseline = {}
    for entity, payload in cur:
        if entity in SINGLETON_ENTITIES:
            baseline[entity] = payload
        else:
            baseline.setdefault(entity, []).append(payload)
    return baseline


def hydrate(state, baseline):
    if state is None:
        return None
    if not isinstance(state, dict):
        raise ValueError("台账状态格式无效")
    return state


def hash_token(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()

PASSWORD_ROUNDS = 600_000
DUMMY_PASSWORD_HASH = "pbkdf2_sha256$600000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="


def account_name(value):
    name = value.strip().lower() if isinstance(value, str) else ""
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,63}", name):
        raise ValueError("账号须为 3–64 个字母、数字、点、下划线或连字符，以字母或数字开头")
    return name


def password_hash(password):
    if not isinstance(password, str) or not 10 <= len(password) <= 256:
        raise ValueError("密码长度须为 10–256 个字符")
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PASSWORD_ROUNDS)
    salt_text = base64.urlsafe_b64encode(salt).decode()
    digest_text = base64.urlsafe_b64encode(digest).decode()
    return f"pbkdf2_sha256${PASSWORD_ROUNDS}${salt_text}${digest_text}"


def password_verify(password, encoded):
    scheme, rounds, salt_text, digest_text = encoded.split("$")
    if scheme != "pbkdf2_sha256":
        return False
    salt = base64.urlsafe_b64decode(salt_text)
    expected = base64.urlsafe_b64decode(digest_text)
    actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, int(rounds))
    return secrets.compare_digest(actual, expected)


def json_keyed(items, key):
    if not isinstance(items, list):
        raise ValueError("台账实体列表格式无效")
    result = {}
    for item in items:
        if not isinstance(item, dict) or key not in item:
            raise ValueError("台账实体缺少唯一键")
        item_key = str(item[key])
        if item_key in result:
            raise ValueError("台账实体编号重复")
        result[item_key] = item
    return result


def require_action(actor, actions, permission, label):
    if permission not in actor["permissions"]:
        raise ForbiddenError(f"当前用户无权执行{label}")
    actions.add(label)


def changed_fields(before, after):
    return {key for key in set(before) | set(after) if before.get(key) != after.get(key)}


def authorize_state_change(before, after, actor, baseline):
    actions = set()
    immutable_keys = {"assets"}
    for key in immutable_keys:
        if before.get(key) != after.get(key):
            raise ValueError("该台账字段只读")

    old_requirements = json_keyed(before.get("requirements", []), "id")
    new_requirements = json_keyed(after.get("requirements", []), "id")
    for entity_id in set(old_requirements) | set(new_requirements):
        old, new = old_requirements.get(entity_id), new_requirements.get(entity_id)
        if old is None:
            permission = "requirement.import" if new.get("row") == "导入" else "requirement.create"
            require_action(actor, actions, permission, "新增或导入需求")
            if not str(new.get("id", "")).startswith("REQN-"):
                raise ValueError("新增需求必须使用服务编号")
            if new.get("status") != "待受理" or new.get("batch") not in baseline["reqBatches"] or not str(new.get("name", "")).strip() or bool(new.get("indicator")):
                raise ValueError("新需求必须属于真实批次且初始状态为待受理")
            continue
        if new is None:
            raise ValueError("需求记录不能删除")
        fields = changed_fields(old, new)
        if fields <= {"status", "indicator"}:
            if fields == {"status"} and old.get("status") == "待受理" and new["status"] == "已受理":
                require_action(actor, actions, "requirement.accept", "受理需求")
            elif fields == {"status", "indicator"} and old.get("status") == "已受理" and new["status"] == "已转指标":
                require_action(actor, actions, "requirement.convert", "需求转指标")
                if not new.get("indicator") or str(new["indicator"]) not in {str(i.get("id")) for i in after.get("indicators", [])}:
                    raise ValueError("转指标需求必须关联已有指标")
            elif fields:
                raise ValueError("需求状态变化不符合允许的流转")
        elif fields <= {"name", "module", "batch", "unit", "formula", "explain", "cycle", "dims", "tag", "note"}:
            require_action(actor, actions, "requirement.edit", "维护需求字段")
            if not str(new.get("name", "")).strip() or new.get("batch") not in baseline["reqBatches"]:
                raise ValueError("维护后的需求名称不能为空，且必须属于真实批次")
            if new.get("module") and new.get("module") not in baseline.get("reqModules", {}):
                raise ValueError("维护后的模块不在真实模块清单中")
        elif fields == {"syn"}:
            require_action(actor, actions, "requirement.merge", "需求归并")
        elif fields:
            raise ValueError("需求原始字段不可直接修改")

    def indicator_rows(values):
        result = {}
        for item in values:
            key = str(item.get("row"))
            if key == "新增": key = "新增:" + str(item.get("id"))
            if key in result: raise ValueError("指标来源行重复")
            result[key] = item
        return result
    old_indicators = indicator_rows(before.get("indicators", []))
    new_indicators = indicator_rows(after.get("indicators", []))
    governance_defaults = {"responsible": {"business": "", "implementer": "", "technical": "", "quality": ""}, "version": 1, "versionStatus": "当前", "changes": []}
    for item in old_indicators.values():
        for key, value in governance_defaults.items():
            item.setdefault(key, value.copy() if isinstance(value, dict) else value)
    for item in new_indicators.values():
        for key, value in governance_defaults.items():
            item.setdefault(key, value.copy() if isinstance(value, dict) else value)
    definition_fields = {"unit", "formula", "explain", "importance", "responsible", "version", "versionStatus", "changes"}
    mapping_fields = {"target", "table", "field", "num", "den", "from", "script", "batch", "note", "mapCount", "org"}
    for row in set(old_indicators) | set(new_indicators):
        old, new = old_indicators.get(row), new_indicators.get(row)
        if old is None:
            permission = "requirement.convert" if new.get("sourceType") == "由需求转入" or str(new.get("id", "")).startswith("NEW-") else "indicator.edit"
            require_action(actor, actions, permission, "新增指标")
            if permission == "requirement.convert":
                if not str(new.get("id", "")).startswith("NEW-") or not any(r.get("status") == "已转指标" and r.get("indicator") == new.get("id") for r in after.get("requirements", [])):
                    raise ValueError("过程指标编号必须关联已转入需求")
            elif new.get("id") not in {str(item.get("id")) for item in baseline["idList"]}:
                raise ValueError("手工新增指标必须使用真实指标 ID")
            continue
        if new is None:
            raise ValueError("指标记录不能删除")
        fields = changed_fields(old, new)
        groups = []
        if fields & (definition_fields - {"responsible", "version", "versionStatus", "changes"}): groups.append(("business.definition", "补录指标定义"))
        if fields & {"responsible", "version", "versionStatus", "changes"}: groups.append(("indicator.edit", "更新指标治理属性"))
        if fields & mapping_fields: groups.append(("mapping.edit", "登记指标落表"))
        if "status" in fields:
            if new.get("status") not in {"草稿", "待审核", "待补源", "来源待补", "已登记", "变更中", "已停用"}:
                raise ValueError("指标状态无效")
            transitions = {
                "草稿": {"待审核", "变更中", "已停用"}, "待审核": {"草稿", "已登记", "变更中"},
                "待补源": {"待审核", "变更中", "已停用"}, "来源待补": {"待审核", "变更中", "已停用"},
                "已登记": {"变更中", "已停用"}, "变更中": {"待审核", "已登记", "已停用"}, "已停用": set()
            }
            if new.get("status") != old.get("status") and new.get("status") not in transitions.get(old.get("status"), set()):
                raise ValueError("指标状态不允许从「%s」流转到「%s」" % (old.get("status"), new.get("status")))
            groups.append(("indicator.edit", "修改指标状态"))
        if "version" in fields:
            if not isinstance(new.get("version"), int) or new.get("version") < int(old.get("version") or 1):
                raise ValueError("指标版本必须是递增整数")
            if new.get("version") > int(old.get("version") or 1):
                changes = new.get("changes")
                if not isinstance(changes, list) or len(changes) <= len(old.get("changes", [])):
                    raise ValueError("升级指标版本必须追加变更记录")
                latest = changes[0]
                if not isinstance(latest, dict) or not str(latest.get("reason", "")).strip():
                    raise ValueError("指标版本变更原因不能为空")
        if "versionStatus" in fields and new.get("versionStatus") not in {"当前", "历史", "待生效"}:
            raise ValueError("指标版本状态无效")
        if "changes" in fields:
            new_changes = new.get("changes")
            old_changes = old.get("changes", [])
            if not isinstance(new_changes, list) or not isinstance(old_changes, list) or (old_changes and new_changes[-len(old_changes):] != old_changes):
                raise ValueError("指标版本变更记录只能追加")
        if "responsible" in fields:
            responsible = new.get("responsible")
            if not isinstance(responsible, dict) or set(responsible) - {"business", "implementer", "technical", "quality"} or not all(isinstance(value, str) for value in responsible.values()):
                raise ValueError("指标责任人结构无效")
        allowed = definition_fields | mapping_fields | {"status"}
        if fields - allowed:
            raise ValueError("指标基线字段不可直接修改")
        for permission, label in groups: require_action(actor, actions, permission, label)

    old_mappings = json_keyed(before.get("mappings", []), "row")
    new_mappings = json_keyed(after.get("mappings", []), "row")
    if old_mappings != new_mappings:
        require_action(actor, actions, "mapping.edit", "登记落表映射")
        editable = {"name", "type", "orgDims", "targetLevel", "targetTable", "targetField", "numId", "denId", "sourceTable", "sourceField", "note", "batch", "cycle"}
        for row, old in old_mappings.items():
            new = new_mappings.get(row)
            if new is None and not row.startswith("MAPN-"): raise ValueError("基线落表映射不能删除")
            if new is not None and changed_fields(old, new) - editable: raise ValueError("落表映射原始编号和来源定位不可修改")
        for row in set(new_mappings) - set(old_mappings):
            if not row.startswith("MAPN-"): raise ValueError("新增落表映射必须使用 MAPN 过程编号")
        known_ids = {str(item.get("id")) for item in after.get("indicators", [])}
        composite_keys = set()
        for mapping in new_mappings.values():
            if str(mapping.get("id")) not in known_ids:
                raise ValueError("映射关联的指标不存在")
            key = (mapping.get("id"), mapping.get("orgDims"), mapping.get("targetTable"))
            if key in composite_keys: raise ValueError("落表映射复合主键重复")
            composite_keys.add(key)

    old_issues = json_keyed(before.get("issues", []), "id")
    new_issues = json_keyed(after.get("issues", []), "id")
    for issue_id in set(old_issues) | set(new_issues):
        old, new = old_issues.get(issue_id), new_issues.get(issue_id)
        if old is None:
            require_action(actor, actions, "issue.create", "新建口径问题单")
            if not str(new.get("basis", "")).startswith("手工新建") or not str(new.get("id", "")).startswith("ISS-"):
                raise ValueError("新建问题单标识无效")
            if new.get("batch") not in baseline.get("reqBatches", {}) or not str(new.get("desc", "")).strip() or not isinstance(new.get("block"), bool):
                raise ValueError("新问题单描述、批次或阻塞标记无效")
        elif new is None:
            raise ValueError("口径问题单不能删除")
        elif old != new:
            if changed_fields(old, new) - {"status", "ruling", "owner", "priority", "dueAt", "handling"}:
                raise ValueError("已有口径问题单的来源字段不可修改")
            editable_issue = {"owner", "priority", "dueAt", "handling"}
            if changed_fields(old, new) <= editable_issue:
                require_action(actor, actions, "issue.edit", "维护口径问题单")
                if new.get("priority") not in {"低", "普通", "高", "紧急"}:
                    raise ValueError("问题单优先级无效")
                continue
            if old.get("status") != "待裁定" or new.get("status") != "已裁定":
                raise ValueError("问题单只能从待裁定转为已裁定")
            require_action(actor, actions, "business.rule", "裁定业务口径")
            if new.get("status") != "已裁定" or not isinstance(new.get("ruling"), dict) or not str(new["ruling"].get("result", "")).strip() or not str(new["ruling"].get("material", "")).strip():
                raise ValueError("裁定问题单必须提供结论和依据材料")

    old_batches = json_keyed(before.get("batches", []), "no")
    new_batches = json_keyed(after.get("batches", []), "no")
    for batch_no in set(old_batches) | set(new_batches):
        old, new = old_batches.get(batch_no), new_batches.get(batch_no)
        if old is None:
            require_action(actor, actions, "batch.create", "新建批次")
            if new.get("stage") != 0 or new.get("gateApproval") or new.get("evidence") or new.get("signs") or new.get("status") != "计划中" or new.get("type") not in {"PQ", "HZ"} or not re.fullmatch(r"(?:PQ|HZ)-\d{8}-\d{3}", str(new.get("no", ""))): raise ValueError("新批次编号或初始阶段无效")
            continue
        if new is None: raise ValueError("批次不能删除")
        fields = changed_fields(old, new)
        if not fields: continue
        if fields <= {"responsible", "tasks", "handoff"}:
            require_action(actor, actions, "batch.task", "维护阶段任务与负责人")
            if "responsible" in fields and any(str(value).strip() for value in new.get("responsible", {}).values()) and "user.role.assign" not in actor["permissions"]:
                raise ForbiddenError("只有超级管理员可以分配批次负责人")
            if not isinstance(new.get("responsible", {}), dict) or set(new.get("responsible", {})) - {"business", "implementer", "admin"}:
                raise ValueError("批次负责人结构无效")
            if not all(isinstance(value, str) for value in new.get("responsible", {}).values()):
                raise ValueError("批次负责人必须使用用户编号")
            tasks = new.get("tasks", [])
            if not isinstance(tasks, list) or not tasks:
                raise ValueError("批次阶段任务不能为空")
            task_ids = set()
            old_tasks = {str(task.get("id")): task for task in old.get("tasks", []) if isinstance(task, dict)}
            for task in tasks:
                if not isinstance(task, dict) or not str(task.get("id", "")) or task.get("id") in task_ids:
                    raise ValueError("批次任务编号无效或重复")
                task_ids.add(task.get("id"))
                if not isinstance(task.get("stage"), int) or not 0 <= task.get("stage") <= 9:
                    raise ValueError("批次任务阶段无效")
                if task.get("status") not in {"未开始", "进行中", "待确认", "已完成", "阻塞", "已驳回"}:
                    raise ValueError("批次任务状态无效")
                previous_task = old_tasks.get(str(task.get("id")))
                if previous_task and previous_task.get("assigneeId", "") != task.get("assigneeId", "") and "user.role.assign" not in actor["permissions"]:
                    raise ForbiddenError("只有超级管理员可以分配阶段任务负责人")
                if previous_task and previous_task != task and "admin" not in actor["roles"] and task.get("role") not in actor["roles"]:
                    raise ForbiddenError("当前角色不能更新该阶段任务")
                for key in ("title", "role", "assigneeId", "note", "evidence", "completedBy", "completedAt", "confirmedBy", "confirmedAt"):
                    if key in task and not isinstance(task[key], str):
                        raise ValueError("批次任务字段格式无效")
            if not isinstance(new.get("handoff", []), list) or len(new.get("handoff", [])) < len(old.get("handoff", [])):
                raise ValueError("阶段交接记录不能删除")
        elif fields <= {"evidence", "signs", "gateApproval"} and fields & {"evidence", "signs"}:
            require_action(actor, actions, "gate.submit", "登记门控证据")
            if old["stage"] >= 8 or (new.get("gateApproval") and new.get("gateApproval") == old.get("gateApproval")):
                raise ValueError("编辑门控证据时需要清除原签认，发布后不允许修改证据")
            new["gateApproval"] = None
        elif fields == {"gateApproval"}:
            require_action(actor, actions, "gate.confirm", "确认发布门控")
            evidence, signs = new.get("evidence", {}), new.get("signs", {})
            if new.get("stage") != 7 or not all(str(evidence.get(k, "")).strip() for k in ("script", "param", "part", "material", "testBatch", "testAt", "qualityResult", "rollback")) or evidence.get("testResult") != "通过" or not all(str(signs.get(k, "")).strip() for k in ("g3", "business", "technical")) or old.get("gateApproval"):
                raise ValueError("G2/G3 门控条件未满足")
            new["gateApproval"] = {"user": actor["name"], "at": datetime.now(timezone.utc).isoformat()}
        elif fields <= {"stage", "status"} and isinstance(old.get("stage"), int) and new.get("stage") == old["stage"] + 1 and new["stage"] <= 9:
            if new.get("status") != {0:"计划中",1:"计划中",2:"治理中",3:"治理中",4:"治理中",5:"治理中",6:"开发中",7:"校验中",8:"已发布",9:"已归档"}.get(new.get("stage")):
                raise ValueError("批次阶段状态不匹配")
            stage = old.get("stage")
            task_rows = [item for item in after.get("batches", []) if item.get("no") == batch_no]
            current_tasks = (task_rows[0].get("tasks", []) if task_rows else [])
            stage_tasks = [task for task in current_tasks if task.get("stage") == stage]
            if not stage_tasks or any(task.get("status") != "已完成" for task in stage_tasks):
                raise ValueError("当前阶段必需任务尚未全部完成")
            if stage == 7:
                require_action(actor, actions, "batch.publish", "发布批次")
                if not old.get("gateApproval"): raise ValueError("发布门控尚未确认")
            elif stage == 8:
                require_action(actor, actions, "batch.archive", "归档批次")
            else:
                require_action(actor, actions, "batch.advance", "推进批次")
                if stage == 5:
                    mappings = [(m.get("id"), m.get("orgDims"), m.get("targetTable")) for m in after["mappings"]]
                    g1_issue_batches = {i.get("batch") for i in after["issues"] if i.get("status") == "待裁定"}
                    if len(mappings) != len(set(mappings)) or batch_no in g1_issue_batches or any(
                        i.get("batch") == batch_no and i.get("status") == "待裁定" for i in after["issues"]
                    ):
                        raise ValueError("本批次未通过 G1")
        else:
            raise ValueError("批次字段变化不符合允许的状态流转")

    old_gaps = json_keyed(before.get("gaps", []), "text")
    new_gaps = json_keyed(after.get("gaps", []), "text")
    for key in set(old_gaps) | set(new_gaps):
        old, new = old_gaps.get(key), new_gaps.get(key)
        if old != new:
            if old is None or new is None or changed_fields(old, new) - {"closed"}:
                raise ValueError("数据缺口来源字段不可修改")
            require_action(actor, actions, "gap.close", "闭环数据缺口")
    old_checks, new_checks = before.get("checks", {}), after.get("checks", {})
    if not isinstance(new_checks, dict): raise ValueError("功能核对结构无效")
    for key, value in new_checks.items():
        code = key.removesuffix("_note")
        if not (code and code[0].isalpha() and code[1:].replace("_", "").isalnum()): raise ValueError("功能核对字段无效")
        if key.endswith("_note") and not isinstance(value, str): raise ValueError("功能核对备注必须是文本")
        if not key.endswith("_note") and value not in {"确认", "待讨论"}: raise ValueError("功能核对状态无效")
    if old_checks != new_checks: require_action(actor, actions, "checklist.edit", "更新功能核对")
    old_links, new_links = before.get("hzLinks", {}), after.get("hzLinks", {})
    if not isinstance(new_links, dict) or not set(new_links.values()).issubset({str(i.get("id")) for i in after.get("indicators", [])}):
        raise ValueError("汇总需求关联指标无效")
    if old_links != new_links: require_action(actor, actions, "business.link", "确认汇总需求关联")
    old_hz_edits, new_hz_edits = before.get("hzEdits", {}), after.get("hzEdits", {})
    if not isinstance(new_hz_edits, dict): raise ValueError("汇总需求维护结构无效")
    if old_hz_edits != new_hz_edits:
        require_action(actor, actions, "summary.edit", "维护汇总需求")
        summary_rows = {str(item.get("row")): item for item in baseline.get("summaryReqs", [])}
        editable = {"name", "domain", "batch", "note", "id"}
        for row, edit in new_hz_edits.items():
            if row not in summary_rows or not isinstance(edit, dict) or set(edit) - editable:
                raise ValueError("汇总需求维护字段无效")
            if edit.get("batch") and edit.get("batch") not in baseline.get("hzBatches", {}):
                raise ValueError("汇总需求必须属于真实 HZ 批次")
            if "name" in edit and not str(edit.get("name") or "").strip():
                raise ValueError("汇总需求名称不能为空")
    old_kou, new_kou = before.get("koujing", {}), after.get("koujing", {})
    valid_indicator_ids = {str(i.get("id")) for i in after.get("indicators", [])}
    if not isinstance(new_kou, dict) or not set(new_kou).issubset(valid_indicator_ids): raise ValueError("口径要素的指标 ID 无效")
    for detail in new_kou.values():
        if not isinstance(detail, dict) or set(detail) - {"filter", "calc", "time", "exclude"} or any(not isinstance(v, str) for v in detail.values()):
            raise ValueError("口径要素字段无效")
    if old_kou != new_kou: require_action(actor, actions, "business.definition", "补录口径要素")
    old_syn = json_keyed(before.get("synPairs", []), "row")
    new_syn = json_keyed(after.get("synPairs", []), "row")
    if old_syn != new_syn:
        for key in set(old_syn) | set(new_syn):
            old, new = old_syn.get(key), new_syn.get(key)
            if old != new and (old is None or new is None or changed_fields(old, new) - {"status"}):
                raise ValueError("同义词来源字段不可修改")
        require_action(actor, actions, "requirement.merge", "标记同义归并")

    if before.get("events", []) != after.get("events", []):
        old_events, new_events = before.get("events", []), after.get("events", [])
        if new_events[:len(old_events)] != old_events:
            raise ValueError("历史血缘事件不能修改或删除")
        if not actions:
            raise ValueError("不能单独写入血缘事件")
        node_permissions = {1: {"requirement.create", "requirement.import"}, 2: {"business.rule", "business.definition"},
                            3: {"business.definition", "requirement.convert"}, 4: {"mapping.edit"},
                            5: {"mapping.edit", "gate.submit"}, 6: {"batch.publish"}}
        indicator_ids = {str(item.get("id")) for item in after.get("indicators", [])}
        for event in new_events[len(old_events):]:
            if not isinstance(event, dict) or str(event.get("ind")) not in indicator_ids or event.get("node") not in node_permissions:
                raise ValueError("新增血缘事件引用无效")
            if not actor["permissions"].intersection(node_permissions[event["node"]]):
                raise ForbiddenError("当前用户无权写入该血缘节点")
    if not isinstance(after.get("ui"), dict) or set(after.get("ui", {})) - set(before.get("ui", {})):
        raise ValueError("未知界面状态字段")
    allowed_top = {"ui", "requirements", "indicators", "mappings", "issues", "batches", "gaps", "checks", "hzLinks", "hzEdits", "koujing", "synPairs", "events", "audit", "assets", "overrides", "role"}
    if set(after) - allowed_top:
        raise ValueError("台账包含未知字段")
    for legacy_key in ("overrides", "role"):
        if before.get(legacy_key) != after.get(legacy_key):
            raise ValueError("历史兼容字段不可修改")
    return sorted(actions)


class ForbiddenError(Exception):
    pass


class VersionConflict(Exception):
    pass


ROLE_NAMES = {"business": "业务归口方", "implementer": "数据治理实施方", "admin": "超级管理员"}


class ApiHandler(BaseHTTPRequestHandler):
    server_version = "MetricGovernanceAPI/1.0"

    def _send(self, status: int, payload=None):
        body = b"" if status == 204 else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 20 * 1024 * 1024:
                raise ValueError("请求体大小无效")
            value = json.loads(self.rfile.read(length))
        except (ValueError, json.JSONDecodeError) as exc:
            raise ValueError("请求体必须是有效 JSON，且不超过 20 MB") from exc
        if not isinstance(value, dict):
            raise ValueError("台账状态必须是 JSON 对象")
        return value

    def _cookie(self, name):
        raw = self.headers.get("Cookie", "")
        for item in raw.split(";"):
            key, sep, value = item.strip().partition("=")
            if sep and key == name:
                return value
        return ""

    def _actor(self, required=True):
        if DEMO_MODE:
            user_id = self._cookie("mg_demo_user") or "implementation-demo"
            if user_id not in DEMO_USERS:
                if required:
                    raise PermissionError("演示用户无效")
                return None
            name, default_role = DEMO_USERS[user_id]
            with connect() as conn, conn.cursor() as cur:
                cur.execute("SELECT payload FROM public.access_config WHERE config_key='default'")
                row = cur.fetchone()
            access = row[0] if row else DEFAULT_ACCESS
            role = access.get("assignments", {}).get(user_id, default_role)
            return {"id": user_id, "name": name, "roles": [role], "permissions": set(access.get("permissions", {}).get(role, []))}
        token = self._cookie(SESSION_COOKIE)
        if not token:
            if required:
                raise PermissionError("请先登录")
            return None
        with connect() as conn, conn.cursor() as cur:
            cur.execute("""
                SELECT u.id, u.display_name, COALESCE(array_agg(DISTINCT ar.code) FILTER (WHERE ar.code IS NOT NULL), ARRAY[]::varchar[]),
                       COALESCE(array_agg(DISTINCT ap.code) FILTER (WHERE ap.code IS NOT NULL), ARRAY[]::varchar[])
                FROM public.auth_session s
                JOIN public.app_user u ON u.id = s.user_id AND u.active AND u.password_hash IS NOT NULL
                LEFT JOIN public.user_role ur ON ur.user_id = u.id AND (ur.valid_until IS NULL OR ur.valid_until > now())
                LEFT JOIN public.app_role ar ON ar.code = ur.role_code AND ar.active
                LEFT JOIN public.role_permission rp ON rp.role_code = ar.code
                LEFT JOIN public.app_permission ap ON ap.code = rp.permission_code AND ap.active
                WHERE s.session_hash = %s AND s.expires_at > now()
                GROUP BY u.id, u.display_name
            """, (hash_token(token),))
            row = cur.fetchone()
        if not row:
            if required:
                raise PermissionError("登录已过期，请重新登录")
            return None
        return {"id": str(row[0]), "name": row[1], "roles": row[2] or [], "permissions": set(row[3] or [])}

    def _check_mutation(self, actor):
        if DEMO_MODE:
            return
        self._check_origin()
        csrf_cookie = self._cookie("mg_csrf")
        csrf_header = self.headers.get("X-CSRF-Token", "")
        if not csrf_cookie or not secrets.compare_digest(csrf_cookie, csrf_header):
            raise ForbiddenError("CSRF 校验失败")
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT csrf_hash FROM public.auth_session WHERE session_hash=%s AND user_id=%s AND expires_at>now()", (hash_token(self._cookie(SESSION_COOKIE)), actor["id"]))
            row = cur.fetchone()
        if not row or not secrets.compare_digest(row[0].strip(), hash_token(csrf_cookie)):
            raise ForbiddenError("会话校验失败")

    def _check_origin(self):
        if self.headers.get("Origin") != APP_ORIGIN:
            raise ForbiddenError("请求来源校验失败")

    def _set_session_cookie(self, name, value, max_age):
        secure = "; Secure" if COOKIE_SECURE else ""
        self.send_header("Set-Cookie", f"{name}={value}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age}{secure}")

    def _ledger_actor(self):
        actor = self._actor()
        if not actor["roles"]:
            raise ForbiddenError("账号尚未分配台账角色")
        return actor

    def _require_permission(self, permission):
        actor = self._actor()
        if permission not in actor["permissions"]:
            raise ForbiddenError("当前用户无权执行此操作")
        return actor

    def do_GET(self):
        path = urlsplit(self.path).path
        try:
            if path == "/health":
                with connect() as conn, conn.cursor() as cur:
                    cur.execute("SELECT 1")
                self._send(200, {"status": "ok"})
            elif path == "/api/session":
                actor = self._actor(required=False)
                if not actor:
                    self._send(401, {"detail": "请先登录"})
                else:
                    self._send(200, {"user": {"id": actor["id"], "name": actor["name"], "roles": actor["roles"]}, "permissions": sorted(actor["permissions"]), "demo": DEMO_MODE, "csrfToken": self._cookie("mg_csrf")})
            elif path == "/api/admin/access/audit":
                self._get_access_audit()
            elif path == "/api/baseline":
                self._get_baseline()
            elif path == "/api/state":
                self._get_state()
            elif path == "/api/state/snapshot":
                self._require_permission("snapshot.export")
                self._get_state(snapshot=True)
            elif path == "/api/access":
                self._get_access()
            else:
                self._send(404, {"detail": "接口不存在"})
        except ForbiddenError as exc:
            self._send(403, {"detail": str(exc)})
        except PermissionError as exc:
            self._send(401, {"detail": str(exc)})
        except Exception as exc:
            self.log_error("GET %s failed: %s", path, exc)
            self._send(503, {"detail": "PostgreSQL 读取失败，请检查数据库连接和初始化状态"})

    def do_POST(self):
        path = urlsplit(self.path).path
        if path == "/api/admin/users" and not DEMO_MODE:
            self._create_user()
            return
        if path == "/api/dev/session" and DEMO_MODE:
            try:
                user_id = self._read_json().get("userId")
                if user_id not in DEMO_USERS:
                    raise ValueError("演示用户无效")
                self.send_response(204)
                self.send_header("Set-Cookie", f"mg_demo_user={user_id}; SameSite=Lax; Path=/")
                self.end_headers()
            except ValueError as exc:
                self._send(400, {"detail": str(exc)})
            return
        if path == "/api/auth/logout":
            self._logout()
            return
        if path == "/api/auth/login" and not DEMO_MODE:
            self._login()
            return
        self._send(404, {"detail": "接口不存在"})

    def _get_baseline(self):
        self._ledger_actor()
        with connect() as conn, conn.cursor() as cur:
            baseline = read_baseline(cur)
        self._send(200, baseline)

    def _get_state(self, snapshot=False):
        actor = self._ledger_actor()
        if snapshot and "snapshot.export" not in actor["permissions"]:
            raise ForbiddenError("当前用户无权导出台账快照")
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT payload,record_version FROM public.frontend_state WHERE state_key='default'")
            row = cur.fetchone()
            baseline = read_baseline(cur)
        state = hydrate(row[0] if row else None, baseline)
        if "audit.view" not in actor["permissions"]:
            state["audit"] = []
        self._send(200, {"state": state, "recordVersion": row[1] if row else 0})

    def _get_access(self):
        actor = self._actor()
        if DEMO_MODE:
            with connect() as conn, conn.cursor() as cur:
                cur.execute("SELECT payload, record_version FROM public.access_config WHERE config_key = 'default'")
                row = cur.fetchone()
            payload = row[0] if row else DEFAULT_ACCESS
            payload["users"] = [{"id": user_id, "name": name, "email": "", "active": True} for user_id, (name, _) in DEMO_USERS.items()]
            payload["version"] = row[1] if row else 1
            self._send(200, payload)
            return
        if not ("role.manage" in actor["permissions"] or "user.role.assign" in actor["permissions"]):
            raise ForbiddenError("当前用户无权查看权限配置")
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT code,name FROM public.app_role WHERE active ORDER BY code")
            role_rows = cur.fetchall()
            cur.execute("SELECT id::text,display_name,login_name,active FROM public.app_user WHERE password_hash IS NOT NULL ORDER BY display_name,login_name")
            users = cur.fetchall()
            cur.execute("""
                SELECT rp.role_code, rp.permission_code
                FROM public.role_permission rp
                JOIN public.app_role ar ON ar.code = rp.role_code AND ar.active
                JOIN public.app_permission ap ON ap.code = rp.permission_code AND ap.active
            """)
            grants = cur.fetchall()
            cur.execute("SELECT u.id::text,ur.role_code FROM public.user_role ur JOIN public.app_user u ON u.id=ur.user_id WHERE u.active AND u.password_hash IS NOT NULL AND (ur.valid_until IS NULL OR ur.valid_until>now())")
            assignments = cur.fetchall()
            cur.execute("SELECT record_version FROM public.access_control_state WHERE config_key='default'")
            version = cur.fetchone()[0]
            if "audit.view" in actor["permissions"]:
                cur.execute("SELECT actor_label,actor_role_code,action,target_type,target_id,before_json,after_json,reason,legacy,created_at FROM public.access_audit ORDER BY id DESC LIMIT 500")
                audit_rows = cur.fetchall()
            else:
                audit_rows = []
        permissions = {role: [] for role, _ in role_rows}
        for role, permission in grants:
            permissions[role].append(permission)
        assignment_map = {user_id: role for user_id, role in assignments}
        self._send(200, {
            "permissions": permissions,
            "assignments": assignment_map,
            "users": [{"id": uid, "name": name, "username": username if "user.role.assign" in actor["permissions"] else "", "active": active} for uid, name, username, active in users],
            "audit": [{"actor":a,"role":r,"action":action,"target":target,"before":before,"after":after,"reason":reason,"legacy":legacy,"at":at.isoformat(),"changes":after if isinstance(after,list) else []} for a,r,action,kind,target,before,after,reason,legacy,at in audit_rows if actor["permissions"].intersection({"audit.view", "role.manage", "user.role.assign"})], "version": version
        })

    def _create_user(self):
        try:
            actor = self._require_permission("user.role.assign")
            self._check_mutation(actor)
            data = self._read_json()
            username = account_name(data.get("username"))
            name = str(data.get("name") or "").strip()
            role = data.get("role")
            reason = str(data.get("reason") or "").strip()
            if not 1 <= len(name) <= 120 or not 1 <= len(reason) <= 200 or role not in tuple(ROLE_NAMES):
                raise ValueError("请填写姓名、有效角色和授权原因")
            encoded = password_hash(data.get("password"))
            with connect() as conn, conn.cursor() as cur:
                cur.execute("SELECT record_version FROM public.access_control_state WHERE config_key='default' FOR UPDATE")
                cur.execute("""
                    INSERT INTO public.app_user(login_name,password_hash,display_name,identity_issuer,identity_subject)
                    VALUES (%s,%s,%s,'local',%s) RETURNING id::text
                """, (username, encoded, name, username))
                user_id = cur.fetchone()[0]
                cur.execute("INSERT INTO public.user_role(user_id,role_code,assigned_by) VALUES(%s,%s,%s)", (user_id, role, actor["id"]))
                cur.execute("""
                    INSERT INTO public.access_audit(actor_user_id,actor_label,actor_role_code,action,target_type,
                        target_id,after_json,reason,request_id)
                    VALUES (%s,%s,%s,'创建用户','user',%s,%s,%s,%s)
                """, (actor["id"], actor["name"], actor["roles"][0], user_id,
                      Json([{"target": name, "before": "无账号", "after": f"{username} · {ROLE_NAMES[role]}"}]),
                      reason, self.headers.get("X-Request-ID")))
                cur.execute("UPDATE public.access_control_state SET record_version=record_version+1,updated_at=now() WHERE config_key='default'")
            self._send(201, {"id": user_id, "name": name, "username": username, "active": True})
        except ForbiddenError as exc:
            self._send(403, {"detail": str(exc)})
        except PermissionError as exc:
            self._send(401, {"detail": str(exc)})
        except ValueError as exc:
            self._send(400, {"detail": str(exc)})
        except psycopg2.errors.UniqueViolation:
            self._send(409, {"detail": "该账号已存在"})
        except Exception as exc:
            self.log_error("User creation failed: %s", type(exc).__name__)
            self._send(503, {"detail": "用户创建失败"})

    def _get_access_audit(self):
        actor = self._require_permission("audit.view")
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT actor_label,actor_role_code,action,target_type,target_id,before_json,after_json,reason,request_id,legacy,created_at FROM public.access_audit ORDER BY id DESC LIMIT 500")
            rows = cur.fetchall()
        self._send(200, [{"actor": a, "role": r, "action": action, "targetType": kind, "target": target,
                         "before": before, "after": after, "reason": reason, "requestId": request,
                         "legacy": legacy, "at": created.isoformat()} for a,r,action,kind,target,before,after,reason,request,legacy,created in rows])

    @staticmethod
    def _normalize_access(payload):
        permissions = payload.get("permissions")
        assignments = payload.get("assignments")
        if not isinstance(permissions, dict) or not isinstance(assignments, dict):
            raise ValueError("权限配置结构不完整")
        if any(role not in {"business", "implementer", "admin"} for role in assignments.values()):
            raise ValueError("用户角色配置无效")
        if "admin" not in assignments.values():
            raise ValueError("至少保留一位超级管理员")
        normalized = {}
        for role in ("business", "implementer", "admin"):
            grants = permissions.get(role)
            if not isinstance(grants, list) or any(permission not in PERMISSION_IDS for permission in grants):
                raise ValueError("权限配置包含未知权限")
            allowed = {permission for permission in grants if role == "admin" or permission not in ADMIN_ONLY}
            if role == "admin":
                allowed.update(permission for permission in grants if permission in ADMIN_ONLY)
                allowed.update(permission for permission in grants if permission in COMMON)
            if role == "admin":
                allowed.update({"role.manage", "user.role.assign", "snapshot.export", "audit.view"})
            normalized[role] = [permission for permission in PERMISSION_IDS if permission in allowed]
        return {"permissions": normalized, "assignments": assignments}

    def do_PUT_access(self):
        try:
            actor = self._actor()
            self._check_mutation(actor)
            request = self._read_json()
            action = request.get("action")
            reason = str(request.get("reason", "")).strip()
            if action not in {"权限调整", "角色分配", "用户信息"} or not reason:
                raise ValueError("变更类型和原因必填")
            if action == "用户信息":
                users = request.get("users")
                if not isinstance(users, list) or not users:
                    raise ValueError("用户名称列表不能为空")
                if DEMO_MODE:
                    self._save_demo_user_names(actor, request, reason, users)
                else:
                    self._save_user_names(actor, request, reason, users)
                return
            incoming = self._normalize_access({"permissions": request.get("permissions"), "assignments": request.get("assignments")})
            if DEMO_MODE:
                self._save_demo_access(actor, request, action, reason, incoming)
            else:
                self._save_normalized_access(actor, request, action, reason, incoming)
        except ForbiddenError as exc:
            self._send(403, {"detail": str(exc)})
        except PermissionError as exc:
            self._send(401, {"detail": str(exc)})
        except ValueError as exc:
            self._send(400, {"detail": str(exc)})
        except Exception as exc:
            if getattr(exc, "pgcode", None) == "40001":
                self._send(409, {"detail": "角色权限已被其他管理员修改，请刷新后重试"})
                return
            self.log_error("PUT access failed: %s", exc)
            self._send(503, {"detail": "角色权限保存失败，请检查 PostgreSQL"})

    def _save_user_names(self, actor, request, reason, users):
        if "user.role.assign" not in actor["permissions"]:
            raise ForbiddenError("当前用户无权修改用户名称")
        incoming = {str(item.get("id")): str(item.get("name") or "").strip() for item in users if isinstance(item, dict)}
        if len(incoming) != len(users) or any(not name or len(name) > 120 for name in incoming.values()):
            raise ValueError("用户名称不能为空且不能超过 120 个字符")
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT record_version FROM public.access_control_state WHERE config_key='default' FOR UPDATE")
            version = cur.fetchone()[0]
            if request.get("expectedVersion") != version:
                raise ValueError("权限配置版本已变化，请刷新后重试")
            cur.execute("SELECT id::text,display_name FROM public.app_user WHERE password_hash IS NOT NULL AND active ORDER BY id")
            current = dict(cur.fetchall())
            if set(incoming) != set(current):
                raise ValueError("用户清单已变化，请刷新后重试")
            changes = [{"target": current[user_id], "before": current[user_id], "after": name} for user_id, name in incoming.items() if current[user_id] != name]
            if not changes:
                self._send(200, {"saved": True, "version": version})
                return
            for user_id, name in incoming.items():
                if current[user_id] != name:
                    cur.execute("UPDATE public.app_user SET display_name=%s,updated_at=now() WHERE id=%s", (name, user_id))
            cur.execute("INSERT INTO public.access_audit(actor_user_id,actor_label,actor_role_code,action,target_type,target_id,before_json,after_json,reason,request_id) VALUES(%s,%s,%s,'用户信息','user','*',%s,%s,%s,%s)", (actor["id"], actor["name"], actor["roles"][0] if actor["roles"] else None, Json(changes), Json(changes), reason, self.headers.get("X-Request-ID")))
            cur.execute("UPDATE public.access_control_state SET record_version=record_version+1,updated_at=now() WHERE config_key='default' RETURNING record_version")
            next_version = cur.fetchone()[0]
        self._send(200, {"saved": True, "version": next_version})

    def _save_demo_user_names(self, actor, request, reason, users):
        if "user.role.assign" not in actor["permissions"]:
            raise ForbiddenError("当前用户无权修改用户名称")
        incoming = {str(item.get("id")): str(item.get("name") or "").strip() for item in users if isinstance(item, dict)}
        if set(incoming) != set(DEMO_USERS) or any(not name or len(name) > 120 for name in incoming.values()):
            raise ValueError("演示用户清单或名称无效")
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT payload,record_version FROM public.access_config WHERE config_key='default' FOR UPDATE")
            current, version = cur.fetchone()
            if request.get("expectedVersion") != version:
                raise ValueError("权限配置版本已变化，请刷新后重试")
            names = current.get("userNames", {})
            changes = [{"target": user_id, "before": names.get(user_id, DEMO_USERS[user_id][0]), "after": name} for user_id, name in incoming.items() if names.get(user_id, DEMO_USERS[user_id][0]) != name]
            if not changes:
                self._send(200, {**current, "version": version})
                return
            result = {**current, "userNames": incoming, "audit": [{"actor": actor["name"], "role": actor["roles"][0], "at": datetime.now(timezone.utc).isoformat(), "reason": reason, "changes": changes, "action": "用户信息"}, *current.get("audit", [])]}
            cur.execute("UPDATE public.access_config SET payload=%s,record_version=record_version+1,updated_at=now() WHERE config_key='default'", (Json(result),))
            version += 1
        self._send(200, {**result, "version": version})

    def _save_demo_access(self, actor, request, action, reason, incoming):
        actor_role = actor["roles"][0] if actor["roles"] else ""
        needed = "role.manage" if action == "权限调整" else "user.role.assign"
        if needed not in actor["permissions"]:
            raise ForbiddenError("当前用户无权执行此操作")
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT payload,record_version FROM public.access_config WHERE config_key='default' FOR UPDATE")
            current, version = cur.fetchone()
            if request.get("expectedVersion") != version:
                raise ValueError("权限配置版本已变化，请刷新后重试")
            changes = self._access_changes(current, incoming, action, DEMO_USERS)
            if not changes:
                self._send(200, {**current, "users": [{"id": uid, "name": name, "email": "", "active": True} for uid,(name,_) in DEMO_USERS.items()], "version": version})
                return
            result = {**incoming, "audit": [{"actor": actor["name"], "role": actor_role, "at": datetime.now(timezone.utc).isoformat(), "reason": reason, "changes": changes, "action": action}, *current.get("audit", [])]}
            cur.execute("UPDATE public.access_config SET payload=%s,record_version=record_version+1,updated_at=now() WHERE config_key='default'", (Json(result),))
            version += 1
        result["users"] = [{"id": uid, "name": name, "email": "", "active": True} for uid,(name,_) in DEMO_USERS.items()]
        result["version"] = version
        self._send(200, result)

    @staticmethod
    def _access_changes(current, incoming, action, users):
        changes = []
        if action == "权限调整":
            for role in ("business", "implementer", "admin"):
                before = set(current["permissions"].get(role, []))
                after = set(incoming["permissions"][role])
                for permission in sorted(before ^ after):
                    changes.append({"target": f"{role} · {permission}", "before": "已授予" if permission in before else "未授予", "after": "已授予" if permission in after else "未授予"})
        else:
            for user_id, (name, _) in users.items():
                before, after = current["assignments"].get(user_id), incoming["assignments"].get(user_id)
                if before != after:
                    changes.append({"target": name, "before": before, "after": after})
        return changes

    def _save_normalized_access(self, actor, request, action, reason, incoming):
        required = "role.manage" if action == "权限调整" else "user.role.assign"
        if required not in actor["permissions"]:
            raise ForbiddenError("当前用户无权执行此操作")
        with connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT record_version FROM public.access_control_state WHERE config_key='default' FOR UPDATE")
            version = cur.fetchone()[0]
            if request.get("expectedVersion") != version:
                raise ValueError("权限配置版本已变化，请刷新后重试")
            cur.execute("SELECT id::text,display_name,active FROM public.app_user WHERE password_hash IS NOT NULL ORDER BY id")
            users = {uid: {"name": name, "active": active} for uid,name,active in cur.fetchall()}
            incoming_assignments = incoming["assignments"]
            if action == "角色分配" and (set(incoming_assignments) != {uid for uid,u in users.items() if u["active"]} or any(not user["active"] and uid in incoming_assignments for uid,user in users.items())):
                raise ValueError("用户清单已变化，请刷新后重试")
            if action == "角色分配" and "admin" not in incoming_assignments.values():
                raise ValueError("至少保留一位超级管理员")
            cur.execute("SELECT role_code,permission_code FROM public.role_permission")
            old_permissions = {}
            for role,permission in cur.fetchall(): old_permissions.setdefault(role,set()).add(permission)
            cur.execute("SELECT u.id::text,ur.role_code FROM public.user_role ur JOIN public.app_user u ON u.id=ur.user_id WHERE u.active AND u.password_hash IS NOT NULL AND (ur.valid_until IS NULL OR ur.valid_until>now())")
            old_assignments = dict(cur.fetchall())
            changes = []
            if action == "权限调整":
                for role in ("business", "implementer", "admin"):
                    before, after = old_permissions.get(role,set()), set(incoming["permissions"].get(role,[]))
                    for permission in sorted(before ^ after):
                        changes.append({"target": f"{role} · {permission}", "before": "已授予" if permission in before else "未授予", "after": "已授予" if permission in after else "未授予"})
            else:
                for uid, role in incoming_assignments.items():
                    if old_assignments.get(uid) != role:
                        changes.append({"target": users[uid]["name"], "before": old_assignments.get(uid,"无角色"), "after": role})
                if "admin" not in incoming_assignments.values():
                    raise ValueError("至少保留一位超级管理员")
            if not changes:
                self._send(200, {"saved": True, "version": version})
                return
            if action == "权限调整":
                for role in ("business", "implementer", "admin"):
                    cur.execute("DELETE FROM public.role_permission WHERE role_code=%s", (role,))
                    cur.executemany("INSERT INTO public.role_permission(role_code,permission_code,granted_by) VALUES(%s,%s,%s)", [(role,p,actor["id"]) for p in incoming["permissions"].get(role,[])])
            else:
                cur.execute("DELETE FROM public.user_role WHERE user_id = ANY(%s::uuid[])", (list(incoming_assignments),))
                cur.executemany("INSERT INTO public.user_role(user_id,role_code,assigned_by) VALUES(%s,%s,%s)", [(uid,role,actor["id"]) for uid,role in incoming_assignments.items()])
            cur.execute("INSERT INTO public.access_audit(actor_user_id,actor_label,actor_role_code,action,target_type,target_id,before_json,after_json,reason,request_id) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)", (actor["id"],actor["name"],actor["roles"][0] if actor["roles"] else None,action,"role" if action=="权限调整" else "user","*",Json(changes),Json(changes),reason,self.headers.get("X-Request-ID")))
            cur.execute("UPDATE public.access_control_state SET record_version=record_version+1,updated_at=now() WHERE config_key='default' RETURNING record_version")
            next_version=cur.fetchone()[0]
        self._send(200,{"saved":True,"version":next_version})

    def do_PUT(self):
        path = urlsplit(self.path).path
        if path == "/api/access":
            self.do_PUT_access()
        elif path == "/api/state/changes":
            self._change_state("edit")
        elif path == "/api/state/snapshot":
            self._change_state("import")
        else:
            self._send(404, {"detail": "接口不存在"})

    def do_DELETE(self):
        if urlsplit(self.path).path == "/api/state/snapshot":
            self._change_state("reset")
        else:
            self._send(404, {"detail": "接口不存在"})

    def _change_state(self, action):
        try:
            actor = self._ledger_actor()
            self._check_mutation(actor)
            if action != "edit" and {"import":"snapshot.import", "reset":"ledger.reset"}[action] not in actor["permissions"]:
                raise ForbiddenError("当前用户无权执行该台账操作")
            envelope = self._read_json()
            with connect() as conn, conn.cursor() as cur:
                cur.execute("SELECT pg_advisory_xact_lock(621683004)")
                cur.execute("SELECT payload, record_version FROM public.frontend_state WHERE state_key='default' FOR UPDATE")
                row = cur.fetchone()
                previous, version = row if row else (None, 0)
                if type(envelope.get("expectedVersion")) is not int or envelope["expectedVersion"] != version:
                    raise VersionConflict("台账版本已变化，请刷新后重试")
                baseline = read_baseline(cur)
                before = hydrate(previous, baseline)
                if action == "edit":
                    changes = envelope.get("changes")
                    fields = {"requirements", "indicators", "mappings", "issues", "batches", "gaps",
                              "checks", "hzLinks", "hzEdits", "koujing", "synPairs", "events", "ui"}
                    if not isinstance(changes, dict) or set(changes) - fields:
                        raise ValueError("台账变更字段无效")
                    record = {**before, **changes}
                    actions = authorize_state_change(before, record, actor, baseline)
                    if not actions:
                        comparable_before = {k: v for k, v in before.items() if k not in {"ui", "audit"}}
                        comparable_after = {k: v for k, v in record.items() if k not in {"ui", "audit"}}
                        if comparable_before != comparable_after:
                            raise ValueError("台账变更未匹配到允许的业务动作")
                        if record.get("ui") == before.get("ui"):
                            self._send(200, {"recordVersion": version, "auditEntry": None, "audit": before["audit"] if "audit.view" in actor["permissions"] else []})
                            return
                elif action == "import":
                    snapshot = envelope.get("state")
                    if not isinstance(snapshot, dict) or any(
                        not isinstance(snapshot.get(k), type(before[k])) for k in before
                    ):
                        raise ValueError("台账快照结构无效")
                    record = hydrate(snapshot, baseline)
                    actions = ["导入台账快照"]
                else:
                    record = hydrate(None, baseline)
                    actions = ["重置台账"]
                audit_row = {
                    "time": datetime.now(timezone.utc).isoformat(), "user": actor["name"],
                    "role": ROLE_NAMES.get(actor["roles"][0], actor["roles"][0]),
                    "action": "、".join(actions), "detail": "服务端授权",
                }
                record["audit"] = [audit_row, *before["audit"]] if actions else before["audit"]
                cur.execute("""
                    INSERT INTO public.frontend_state(state_key,payload,record_version)
                    VALUES('default',%s,1)
                    ON CONFLICT(state_key) DO UPDATE SET payload=EXCLUDED.payload,
                        record_version=public.frontend_state.record_version+1,updated_at=now()
                    RETURNING record_version
                """, (Json(record),))
                version = cur.fetchone()[0]
            self._send(200, {"recordVersion": version, "auditEntry": audit_row if "audit.view" in actor["permissions"] else None, "audit": record["audit"] if "audit.view" in actor["permissions"] else []})
        except VersionConflict as exc:
            self._send(409, {"detail": str(exc)})
        except (ValueError, TypeError, KeyError) as exc:
            self._send(400, {"detail": str(exc)})
        except ForbiddenError as exc:
            self._send(403, {"detail": str(exc)})
        except PermissionError as exc:
            self._send(401, {"detail": str(exc)})
        except Exception as exc:
            self.log_error("State write failed: %s", type(exc).__name__)
            self._send(503, {"detail": "PostgreSQL 保存失败，请检查数据库连接"})

    def log_request(self, code="-", size="-"):
        print(json.dumps({"method": self.command, "path": urlsplit(self.path).path, "status": code}), flush=True)

    def _login(self):
        try:
            self._check_origin()
            if self.headers.get_content_type() != "application/json":
                raise ValueError("登录请求须使用 JSON")
            data = self._read_json()
            login_name = account_name(data.get("username"))
            password = data.get("password")
            if not isinstance(password, str) or not 1 <= len(password) <= 256:
                raise ValueError("请输入账号和密码")
            with connect() as conn, conn.cursor() as cur:
                cur.execute("""
                    SELECT id, password_hash FROM public.app_user
                    WHERE login_name=%s AND active AND password_hash IS NOT NULL
                """, (login_name,))
                user = cur.fetchone()
                if not password_verify(password, user[1] if user else DUMMY_PASSWORD_HASH) or not user:
                    raise PermissionError("账号或密码错误")
                session = secrets.token_urlsafe(48)
                csrf = secrets.token_urlsafe(32)
                cur.execute("DELETE FROM public.auth_session WHERE expires_at <= now() OR session_hash = %s",
                            (hash_token(self._cookie(SESSION_COOKIE)),))
                cur.execute("""
                    INSERT INTO public.auth_session(session_hash,csrf_hash,user_id,expires_at)
                    VALUES (%s,%s,%s,now() + %s * interval '1 second')
                """, (hash_token(session), hash_token(csrf), user[0], SESSION_TTL))
            self.send_response(204)
            self.send_header("Cache-Control", "no-store")
            self._set_session_cookie(SESSION_COOKIE, session, SESSION_TTL)
            self._set_session_cookie("mg_csrf", csrf, SESSION_TTL)
            self.end_headers()
        except ForbiddenError as exc:
            self._send(403, {"detail": str(exc)})
        except PermissionError as exc:
            self._send(401, {"detail": str(exc)})
        except ValueError as exc:
            self._send(400, {"detail": str(exc)})
        except Exception as exc:
            self.log_error("Login failed: %s", type(exc).__name__)
            self._send(503, {"detail": "登录暂不可用，请重试"})

    def _logout(self):
        try:
            actor = self._actor()
            self._check_mutation(actor)
            token = self._cookie(SESSION_COOKIE)
            if token:
                with connect() as conn, conn.cursor() as cur:
                    cur.execute("DELETE FROM public.auth_session WHERE session_hash = %s", (hash_token(token),))
            self.send_response(204)
            for cookie in (SESSION_COOKIE, "mg_csrf"):
                self._set_session_cookie(cookie, "", 0)
            self.end_headers()
        except PermissionError as exc:
            self._send(401, {"detail": str(exc)})
        except ForbiddenError as exc:
            self._send(403, {"detail": str(exc)})


if __name__ == "__main__":
    with connect() as conn, conn.cursor() as cur:
        cur.execute("SELECT to_regclass('public.governance_catalog'), to_regclass('public.frontend_state')")
        if cur.fetchone() != ("governance_catalog", "frontend_state"):
            raise RuntimeError("Database schema is missing. Restore the supplied PostgreSQL dump first.")
        cur.execute("SELECT to_regclass('public.app_user'),to_regclass('public.access_control_state'),to_regclass('public.role_permission'),to_regclass('public.access_config'),to_regclass('public.auth_session')")
        if cur.fetchone() != ("app_user","access_control_state","role_permission","access_config","auth_session"):
            raise RuntimeError("Apply the PostgreSQL RBAC migration before starting the API.")
        if not DEMO_MODE:
            cur.execute("SELECT 1 FROM public.schema_migration WHERE version='007_local_password_auth'")
            if not cur.fetchone():
                raise RuntimeError("Apply backend/migrations/007_local_password_auth.sql before starting the API.")
    print(f"Metric governance API listening on http://{HOST}:{PORT}", flush=True)
    ThreadingHTTPServer((HOST, PORT), ApiHandler).serve_forever()
