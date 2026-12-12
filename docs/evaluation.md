# Evaluation

The evaluation scripts are in `backend/scripts/`. They run the platform's **real** pipeline code (`scripts/eval_common.py`):
* OCR via `extract_text_with_confidence`;
* document classification;
* field extraction;
* the **production confidence scorer** (`field_extraction_service.score_fields`), so calibration numbers are the scores the router actually acts on.

Reports are written to `backend/eval_reports/` (gitignored). Run from `backend/` with the virtualenv active, and preferably with a throwaway `DATABASE_URL`, `UPLOAD_DIR` and `VECTOR_STORE_DIR`.

| Command | What it measures |
|---|---|
| `python scripts/generate_printed_testset.py` | Builds 24 synthetic printed documents: discharge summaries, prescriptions and lab reports, in four tiers (digital PDF, clean scan, noisy skewed scan, fax). Fixed seed; regenerable, not committed. |
| `python scripts/evaluate_printed_extraction.py --provider rule\|ollama\|gemini` | Field accuracy per tier and field, classification accuracy, and a **calibration table**: for each threshold, the share of fields that would bypass review and how many of those were correct. It models the routing trust gate. |
| `python scripts/generate_handwriting_testset.py` | 20 synthetic handwritten prescriptions (clean, moderate and degraded tiers). |
| `python scripts/evaluate_handwriting_extraction.py --provider rule\|ollama\|gemini` | The production handwriting decision: PaddleOCR, then (if the OCR profile looks handwritten and `GEMINI_API_KEY` is set) the Gemini handwriting extractor, else the configured text extractor. |
| `python scripts/evaluate_rag_latency.py` | Vector-store retrieval latency. |

## Results

### Printed documents (24 samples, 160 fields)

| Date | Provider | Field accuracy | Classification | Auto-pass at 0.80 | Precision of auto-passed fields |
|---|---|---|---|---|---|
| 2026-12-12 | rule-based, before fixes | 67.5% | 0% | 70% (blocked by trust gate) | 96.4% |
| 2026-12-12 | rule-based + keyword classifier, after fixes | **100%** (all tiers) | **100%** | 100% | **100%** |
| — | Ollama `qwen3:4b` | see note | | | |

The first run found four real bugs, all fixed and covered by `tests/test_rule_based_extractor_layout.py`:

| Symptom | Cause |
|---|---|
| Medications 0% | A blank line inside a section stopped the parser entirely. |
| Sections swallowed the next field | e.g. "Prescribing Doctor: …" was parsed as a medication. |
| "David Martinez" → "Dav" | Name stop-words without word boundaries. |
| "Dr: R. Patel" left unnormalized | OCR misreads "Dr." on faxes. |

It also found that without an LLM, classification was always `Unknown`, so the trust gate sent every field to review. A deterministic keyword classifier now covers that case.

**Caveat:** this test set is synthetic and uses the `Label: value` layouts the rule-based extractor targets, so real documents will score lower. Use these numbers as a regression gate, not as a claim about real-world accuracy. Evaluate on de-identified real documents before relying on auto-pass.

### Handwriting (20 samples, 120 fields)

| Date | Path | Field accuracy | KPI (90%) |
|---|---|---|---|
| 2026-09-23 | PaddleOCR + a two-field regex in the old evaluator (not the platform extractor) | 0% | Not met |
| — | Gemini handwriting extractor | **not yet measured** (needs `GEMINI_API_KEY`) | — |

The old evaluator did not exercise the platform's extractor at all; it has been rewritten on the shared harness. Because the Gemini path is unmeasured, **handwriting-extracted fields always go to human review** (`HANDWRITING_AUTO_ACCEPT=false`, enforced in `confidence_router.py`). Enable auto-accept only after this evaluation shows acceptable precision.
