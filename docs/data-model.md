# Data Model

The models are in `backend/app/models/`, and the schema is managed by Alembic in `backend/alembic/versions/`. `alembic check` must report no drift; CI runs it on SQLite and PostgreSQL.

Identifiers are UUID strings. Most tables use `String(36)` keys. `users.id` is a native UUID on PostgreSQL, so columns that reference it use the `UserRef` type (`app/db/types.py`).

## Entity overview

```
users ─┬─< refresh_tokens
       └─< notes >── patients ─┬─< documents ─┬─< extraction_runs ─< extracted_fields ─┬─< pending_review
                               │               ├─< layout_regions                     ├─< correction_logs
                               │               ├─< canonical_patient_records          └─< medications / diagnoses /
                               │               ├─< patient_rag_chunks                     allergies / lab_results /
                               │               └─< visits >───────────────────────────    vitals / procedures
                               ├─< patient_duplicate_flags (pairs of patients)
                               └─< rag_conversations ─< rag_messages
departments ─< department_completeness_settings
audit_log_entries, upload_logs, system_config, bed_capacity, report_requests, scheduled_reports, policy_rag_chunks (no patient link)
```

## Identity and access

| Table | Key columns | Notes |
|---|---|---|
| `users` | `id`, `email` (unique), `password_hash`, `role`, `patient_access` (JSON list of patient ids), `department_access` (JSON list of department names), `is_active`, `must_change_password`, `failed_login_count`, `locked_until`, `password_changed_at` | `role` is one of: doctor, nurse, hospital_admin, department_head, it, compliance. Reloaded on every request. Managed through `/api/v1/admin/users`. |
| `refresh_tokens` | `user_id`, `token_jti`, `expires_at`, `revoked` | One row per issued refresh token; supports rotation and reuse detection. |

## Patients and encounters

| Table | Key columns | Notes |
|---|---|---|
| `patients` | `patient_id`, `patient_number`, `mrn` (unique), `name`, `dob`, `sex`, `status`, `duplicate_of` | `status` becomes `merged` when a duplicate is reconciled into another patient. |
| `visits` | `patient_id`, `document_id`, `visit_date`, `admission_date`, `discharge_date`, `visit_type`, `provider_name`, `department` | Created when a document is linked. `department` drives department-head access and department dashboards. |
| `patient_duplicate_flags` | `patient_a_id`, `patient_b_id`, `similarity_score`, `match_reasons`, `status` (pending/merged/ignored), `resolved_by`, `merged_into_id` | Heuristic matching on name, DOB and MRN. Never reads diagnoses. |
| `notes` | `patient_id`, `author_id`, `author_role`, `complaint_type`, `content` | Free-text notes. Rejected if they contain diagnostic language (AC-3 compliance check). |

## Documents and extraction

| Table | Key columns | Notes |
|---|---|---|
| `documents` | `document_id`, `patient_id` (nullable until linked), `filename`, `raw_uri`, `processed_uri`, `filetype`, `status`, `document_type`, `classification_confidence`, `needs_manual_review`, `rejection_reason`, `current_extraction_run_id`, `document_version`, **`deleted_at`, `deleted_by`**, `updated_at` | `raw_uri`/`processed_uri` are `uploads/<file>` and resolve against `UPLOAD_DIR`. Soft-deleted rows are hidden from all ORM queries. |
| `extraction_runs` | `document_id`, `extractor_name`, `extractor_version`, `config_version`, `document_version`, `status`, `supersedes_run_id` | One row per extraction attempt; re-extraction supersedes the previous run. `extractor_name` is the extractor that actually ran: `rule_based`, `ollama`, `gemini` or `handwriting_gemini`. |
| `extracted_fields` | `extraction_run_id`, `document_id`, `field_name`, `raw_value` (JSON), `confidence_score`, `bounding_box`, `verification_status`, `verified_value`, `reviewer_id` | Raw model output. Retained when a document is deleted. |
| `layout_regions` | `document_id`, `region_type`, `bbox`, `confidence` | Layout detection output. |
| `pending_review` | `document_id`, `field_name`, `extracted_value`, `confidence_score`, `status` (PENDING/APPROVED/REJECTED), `reviewer_id`, `reviewed_at`, **`claimed_by`, `claimed_at`, `version`** | The review queue. The claim plus the optimistic `version` prevent concurrent decisions. |
| `canonical_patient_records` | `document_id`, `field_name`, `value`, `source_field_id` | Verified field values (auto-passed or human-approved). |
| `correction_logs` | `extracted_field_id`, `document_id`, `action` (accept/edit/reject), `before_value`, `after_value`, `reviewer_id`, `retraining_exported`, `export_batch_id` | Reviewer corrections; PHI-safe export for model retraining. |
| `upload_logs` | `filename`, `status` (ACCEPTED/REJECTED), `reason`, `client_ip`, `http_status`, `timestamp` | Every upload attempt. |

### Document status values

| Status | Meaning |
|---|---|
| `QUEUED`, `new` | Accepted, waiting for a worker. |
| `PREPROCESSING`, `preprocessed`, `detecting_layout`, `layout_detected` | Image cleanup and layout detection. |
| `classifying`, `classified` | OCR and document classification. |
| `extracting` | Field extraction. |
| `extracted` | Done (end state). |
| `unlinked` | Done, but not yet linked to a patient (end state). |
| `committed` | Written to the canonical record (end state). |
| `pending_review` | No text could be extracted; manual review required (end state). |
| `failed` | Processing failed or the queue was unavailable; see `rejection_reason` (end state). |

## Normalized clinical entities

Every entity row has `patient_id` and `source_field_id`, which is the lineage back to the `extracted_fields` row and therefore the document.

| Table | Specific columns |
|---|---|
| `medications` | `raw_text`, `rxnorm_code`, `status` (active/discontinued), `started_date`, `discontinued_date`, `discontinued_reason` |
| `diagnoses` | `raw_text`, `icd10_code`, `snomed_code` |
| `allergies` | `allergen`, `reaction`, `severity` |
| `lab_results` | `test_name`, `value_text`, `value_numeric`, `unit`, `reference_range`, `flag`, `loinc_code`, `recorded_at` |
| `vitals` | `type`, `value`, `recorded_at` |
| `procedures` | `code`, `description`, `date` |

Coded entities also carry terminology-mapping metadata: `mapping_status`, `mapping_version`, `mapping_confidence` and `mapping_provenance`. Codes are captured only when the source document states them; see [vocabulary-normalization.md](vocabulary-normalization.md).

## Retrieval

| Table / store | Notes |
|---|---|
| `patient_rag_chunks` | Patient-scoped chunk records (`patient_id`, `source_document_id`, `content`, `embedding`). |
| `policy_rag_chunks` | Policy chunks. Deliberately has **no** patient columns or foreign keys. |
| `VECTOR_STORE_DIR/patient_store.pkl`, `policy_store.pkl` | FAISS-backed chunk stores used for search. Chunk metadata carries `patient_id` / `source_document_id` for filtering and deletion. |
| `rag_conversations`, `rag_messages` | Append-only patient Q&A history, per user and patient (30-day expiry). |

## Audit, reporting, configuration

| Table | Notes |
|---|---|
| `audit_log_entries` | Append-only: `actor_user_id`, `action_type`, `target_entity`, `patient_id`, `rationale`, `outcome`, `context` (JSON), `correlation_id`, `timestamp`. See [audit-logging.md](audit-logging.md). |
| `report_requests` | Every natural-language report request, with resolved filters. |
| `scheduled_reports` | Owner (`user_id`), `report_definition` (title + allowlisted filters), cron `schedule` (UTC), `output_format` (csv/xlsx/pdf), `is_active`, `next_run_at`, `last_run_at`, `failure_state`. |
| `report_runs` | One row per execution: `schedule_id`, `status`, `row_count`, `error`, `file_uri` (`uploads/reports/<id>.<ext>`). |
| `departments`, `department_completeness_settings` | Per-department toggle for documentation-completeness flags. |
| `system_config` | Runtime overrides, e.g. the confidence threshold and watched folder. |
| `bed_capacity` | Staffed beds for occupancy: `scope` (a department name, or `*` for the hospital), `beds`, `updated_by`. No row means occupancy is not available. |
