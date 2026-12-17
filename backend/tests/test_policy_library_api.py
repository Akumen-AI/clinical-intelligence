"""Policy library: list policies with their indexed sections, re-index, and who may do what."""
from app.models.user import UserRole
from tests.test_patient_rbac_endpoints import db_session, get_auth_client  # noqa: F401  (fixture)
from tests.test_policy_chatbot_reingestion import policy_runtime  # noqa: F401  (fixture)


def test_library_lists_policies_with_titles_and_indexed_sections(client, policy_runtime):  # noqa: F811
    (policy_runtime / "handoff.md").write_text("# Patient handoff\n\n## Section 1\nUse SBAR.\n\n## Section 2\nSign the log.", encoding="utf-8")
    (policy_runtime / "notes.pdf").write_bytes(b"%PDF-")  # not a policy file
    assert client.post("/api/v1/policy-chat/reindex").status_code == 200

    res = client.get("/api/v1/policy-chat/documents")
    assert res.status_code == 200, res.text
    docs = res.json()
    assert [d["filename"] for d in docs] == ["handoff.md"]
    assert docs[0]["title"] == "Patient handoff"
    assert docs[0]["sections_indexed"] >= 1


def test_who_may_list_and_maintain_the_library(db_session, policy_runtime):  # noqa: F811
    (policy_runtime / "leave.md").write_text("# Leave\n\n## Section 1\nApply early.", encoding="utf-8")
    for role, can_read, can_maintain in [
        (UserRole.NURSE, True, False), (UserRole.DOCTOR, True, False), (UserRole.IT, True, True),
        (UserRole.COMPLIANCE, True, True), (UserRole.DEPARTMENT_HEAD, False, False),
    ]:
        c = get_auth_client(db_session, role)
        assert (c.get("/api/v1/policy-chat/documents").status_code == 200) is can_read, role
        assert (c.post("/api/v1/policy-chat/reindex").status_code == 200) is can_maintain, role


def test_policy_text_stays_with_readers(db_session, policy_runtime):  # noqa: F811
    (policy_runtime / "leave.md").write_text("# Leave", encoding="utf-8")
    assert get_auth_client(db_session, UserRole.NURSE).get("/api/v1/policy-chat/source/leave.md").status_code == 200
    assert get_auth_client(db_session, UserRole.IT).get("/api/v1/policy-chat/source/leave.md").status_code == 403


def test_policy_title_skips_letterheads_contents_and_markdown(tmp_path):
    from app.services.policy_ingestion_service import policy_title as _policy_title

    def title(name, text):
        path = tmp_path / name
        path.write_text(text, encoding="utf-8")
        return _policy_title(path)

    assert title("a.md", "# Infection Control\n\nBody") == "Infection Control"
    assert title("b.md", "# DEMO HOSPITAL\n# Record Governance Policy\n") == "Record Governance Policy"
    assert title("c.md", "**HOSPITAL POLICY & PROCEDURES**\n\n# **Table of Contents**\n") == "Hospital Policy & Procedures"
    assert title("d.md", "# **Table of Contents**\n# **1\\. Purpose and Scope**\n") == "1. Purpose and Scope"
    assert title("Visitor_Rules.txt", "No headings at all.") == "Visitor Rules"
