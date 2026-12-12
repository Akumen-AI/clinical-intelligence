# Evaluation

The evaluation scripts are in `backend/scripts/`. They run against the real pipeline code and write timestamped JSON reports to `backend/eval_reports/`. That directory is gitignored: reports are local artifacts, not source.

Run them from `backend/` with the virtualenv active:

| Script | What it measures |
|---|---|
| `PYTHONPATH=. python scripts/generate_handwriting_testset.py` | (Re)generates the synthetic handwriting test set in `scripts/handwriting_testset/`: 20 samples across clean, degraded and messy tiers, with a manifest of expected field values. |
| `PYTHONPATH=. python scripts/evaluate_handwriting_extraction.py` | Field-level accuracy, exact and fuzzy (threshold 0.85), of the OCR → handwriting → extraction path against that test set, per field and per tier. The KPI target is 90%. |
| `PYTHONPATH=. python scripts/evaluate_rag_latency.py` | Retrieval latency (mean and standard deviation) of the vector store. |

Notes:

* The handwriting evaluation only exercises the multimodal (Gemini) handwriting extractor when `GEMINI_API_KEY` is set. Without a key, every sample goes through PaddleOCR plus rule-based extraction.
* Run evaluations with a dedicated `DATABASE_URL`, `UPLOAD_DIR` and `VECTOR_STORE_DIR` (or a throwaway checkout), so they do not mix with development data.

## Current results

| Date | Samples | Path used | Field accuracy | KPI (90%) |
|---|---|---|---|---|
| 2026-09-23 | 20 (120 fields) | PaddleOCR on all 20 (no Gemini key) | **0%** exact and fuzzy | **Not met** |

So the PaddleOCR plus rule-based path does not read the synthetic handwritten forms at all. The Gemini handwriting path has not been measured in an included report. Until it is, treat FR-09 (handwriting extraction) as unproven and rely on the review queue: every extracted field below the confidence threshold needs a human decision.
