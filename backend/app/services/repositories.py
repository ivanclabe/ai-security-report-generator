from app.services import supabase_rest as db
from app.services.db import new_id, now_iso


class ConversationRepository:
    async def create(self, title: str | None = None, *, created_by: str | None = None) -> dict:
        return await db.insert(
            "in_conversations",
            {"id": new_id("conv"), "title": title, "is_pinned": False, "created_by": created_by, "created_at": now_iso()},
        )

    async def get(self, conversation_id: str) -> dict | None:
        rows = await db.select("in_conversations", filters={"id": conversation_id})
        return rows[0] if rows else None

    async def add_message(self, conversation_id: str, role: str, content: str) -> dict:
        return await db.insert(
            "in_messages",
            {
                "id": new_id("msg"),
                "conversation_id": conversation_id,
                "role": role,
                "content": content,
                "created_at": now_iso(),
            },
        )

    async def list_messages(self, conversation_id: str) -> list[dict]:
        return await db.select(
            "in_messages", filters={"conversation_id": conversation_id}, order="created_at.asc"
        )

    async def last_message(self, conversation_id: str) -> dict | None:
        rows = await db.select(
            "in_messages", filters={"conversation_id": conversation_id}, order="created_at.desc", limit=1
        )
        return rows[0] if rows else None

    async def list_all(self) -> list[dict]:
        return await db.select("in_conversations", order="is_pinned.desc,created_at.desc")

    async def rename(self, conversation_id: str, title: str) -> dict | None:
        return await db.update("in_conversations", {"id": conversation_id}, {"title": title})

    async def set_pinned(self, conversation_id: str, is_pinned: bool) -> dict | None:
        return await db.update("in_conversations", {"id": conversation_id}, {"is_pinned": is_pinned})

    async def delete(self, conversation_id: str) -> None:
        # ON DELETE CASCADE on in_messages/in_reports/in_report_versions handles the rest.
        await db.delete("in_conversations", {"id": conversation_id})


class ReportRepository:
    async def get_or_create_for_conversation(
        self, conversation_id: str, company: str | None, company_id: str | None = None
    ) -> dict:
        rows = await db.select("in_reports", filters={"conversation_id": conversation_id})
        if rows:
            return rows[0]
        return await db.insert(
            "in_reports",
            {
                "id": new_id("report"),
                "conversation_id": conversation_id,
                "company": company,
                "company_id": company_id,
                "created_at": now_iso(),
            },
        )

    async def add_version(
        self,
        report_id: str,
        file_path: str,
        specification: dict,
        change_summary: str | None,
        template_id: str | None = None,
        format: str = "docx",
    ) -> dict:
        existing = await db.select(
            "in_report_versions", filters={"report_id": report_id}, order="version.desc", limit=1
        )
        next_version = (existing[0]["version"] if existing else 0) + 1

        row = await db.insert(
            "in_report_versions",
            {
                "id": new_id("ver"),
                "report_id": report_id,
                "version": next_version,
                "file_path": file_path,
                "specification_json": specification,
                "change_summary": change_summary,
                "template_id": template_id,
                "format": format,
                "created_at": now_iso(),
            },
        )
        row["specification"] = row.pop("specification_json")
        return row

    async def list_recent(self, limit: int = 20) -> list[dict]:
        """The latest version of each report, the most recently generated first: a report made
        months ago and adjusted today goes on top. Two queries, whatever the number of reports."""
        versions, _ = await db.query(
            "in_report_versions",
            [
                ("select", "report_id,version,format,created_at,title:specification_json->document_control->>titulo"),
                ("order", "created_at.desc"),
                # a report can have several versions among the newest ones: ask for some more
                ("limit", str(limit * 5)),
            ],
        )
        latest: dict[str, dict] = {}
        for version in versions:
            latest.setdefault(version["report_id"], version)
        chosen = list(latest.values())[:limit]
        if not chosen:
            return []
        reports, _ = await db.query(
            "in_reports",
            [("select", "id,conversation_id,company"), ("id", f"in.({','.join(v['report_id'] for v in chosen)})")],
        )
        by_id = {r["id"]: r for r in reports}
        return [{**by_id[v["report_id"]], **v, "id": v["report_id"]} for v in chosen if v["report_id"] in by_id]

    async def get_report(self, report_id: str) -> dict | None:
        rows = await db.select("in_reports", filters={"id": report_id})
        return rows[0] if rows else None

    async def get_for_conversation(self, conversation_id: str) -> dict | None:
        """Read-only lookup (unlike get_or_create_for_conversation) -- for
        reconstructing a conversation's report card on history load without
        accidentally creating an empty in_reports row for a conversation that
        never generated one."""
        rows = await db.select("in_reports", filters={"conversation_id": conversation_id})
        return rows[0] if rows else None

    async def get_latest_version(self, report_id: str) -> dict | None:
        rows = await db.select(
            "in_report_versions", filters={"report_id": report_id}, order="version.desc", limit=1
        )
        if not rows:
            return None
        row = rows[0]
        row["specification"] = row.pop("specification_json")
        return row

    async def list_versions(self, report_id: str) -> list[dict]:
        rows = await db.select(
            "in_report_versions", filters={"report_id": report_id}, order="version.asc"
        )
        for row in rows:
            row["specification"] = row.pop("specification_json")
        return rows

    async def list_version_headers(self, report_id: str) -> list[dict]:
        """Every version, newest first, without its (heavy) specification."""
        rows, _ = await db.query(
            "in_report_versions",
            [
                (
                    "select",
                    (
                        "id,version,format,template_id,change_summary,created_at,"
                        "title:specification_json->document_control->>titulo"
                    ),
                ),
                ("report_id", f"eq.{report_id}"),
                ("order", "version.desc"),
            ],
        )
        return rows

    async def delete_for_conversation(self, conversation_id: str) -> None:
        # ON DELETE CASCADE on in_report_versions handles the rest.
        await db.delete("in_reports", {"conversation_id": conversation_id})


class ReportTemplateRepository:
    async def list_active(self) -> list[dict]:
        return await db.select("in_report_templates", filters={"is_active": True}, order="name.asc")

    async def get(self, template_id: str) -> dict | None:
        """Active or not: a deleted template keeps its name in the reports made with it."""
        rows = await db.select("in_report_templates", filters={"id": template_id})
        return rows[0] if rows else None

    async def create(self, *, id: str, key: str, name: str, description: str) -> dict:
        return await db.insert(
            "in_report_templates", {"id": id, "key": key, "name": name, "description": description, "is_active": True}
        )

    async def deactivate(self, key: str) -> dict | None:
        return await db.update("in_report_templates", {"key": key, "is_active": True}, {"is_active": False})
