# Audit Logging Contract

Why the audit log is written explicitly from services instead of a gateway interceptor: [decisions/audit-logging-approach.md](decisions/audit-logging-approach.md).

This document defines the strict contract and standards for writing to the audit log. All state-changing actions and PHI-access events must adhere to these guidelines to ensure the system remains auditable, compliant, and correctly scoped to patients where applicable.

## 1. The Write Contract

The audit log is interacted with via the `audit_service` in `backend/app/services/audit_service.py`.

There are two methods for writing to the audit log:
- **`audit_service.write_entry(...)`**: The synchronous call, used with a regular `Session`. API handlers **and Celery tasks** use this. Each task opens its own `SessionLocal()` session, and workers run tasks on threads.
- **`audit_service.write_entry_async(...)`**: The same contract for code that holds an `AsyncSession`.

Both append a row and commit. No code path updates or deletes audit entries.

### Required Parameters
All write calls **MUST** explicitly define the following parameters:
- `action_type`: A string representing the action (see naming convention below).
- `target_entity`: A string representing the entity being operated on (e.g., `document:<id>`, `pending_review:<id>`, `patient:<id>`).
- `patient_id`: A string representing the ID of the patient affected by the action. This parameter is strictly enforced: you **must pass it explicitly**. If the action is patient-scoped and the ID is known, pass the ID. If the action is aggregate, cross-patient, or the patient is genuinely unknown at that step of the pipeline (e.g., a raw document upload), you must explicitly pass `None`. Do not omit it or guess its value.
- `actor_user_id`: The UUID of the user performing the action.
- `rationale`: A human-readable description of what changed or what was viewed, stripped of actual clinical values or raw PHI.

## 2. Naming Conventions

The `action_type` parameter must strictly adhere to a **snake_case, verb-object-ish** naming convention to maintain a consistent ontology.

Examples of established `action_type` formats:
- `document_uploaded`
- `document_extracted`
- `review_approve`
- `review_reject`
- `patient_dashboard_viewed`
- `department_dashboard_viewed`
- `correction_log_export`
- `rag_query`
- `policy_rag_query`

Do not invent ad-hoc naming patterns (e.g., avoid `UploadedDocument`, `Export_Action`, `viewDashboard`).

## 3. Test Enforcement

To prevent the structural test suite from drifting out of sync with this contract, the test suite actively enforces declarative audit coverage for all state-changing endpoints.
