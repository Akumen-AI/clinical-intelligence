#!/usr/bin/env python3
"""Evaluate handwriting extraction on the synthetic handwriting test set.

    python scripts/generate_handwriting_testset.py      # once (needs the bundled fonts)
    python scripts/evaluate_handwriting_extraction.py [--provider rule|ollama|gemini]

Each sample runs through the production decision: PaddleOCR first; if the OCR
confidence profile looks like handwriting AND a GEMINI_API_KEY is configured, the
Gemini multimodal handwriting extractor reads the image. Otherwise the configured text
extractor (rule-based, Ollama or Gemini) runs on the OCR text, exactly as in the worker.

Writes eval_reports/handwriting_extraction_<provider>_<ts>.json. KPI target: 90%.
"""
import argparse
import json
import os
import time

from eval_common import (
    KPI_TARGET, PARENT_FIELD, accuracy, calibration, configure_provider, field_match_result,
    flatten, print_summary, run_pipeline, write_report,
)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TESTSET_DIR = os.path.join(SCRIPT_DIR, "handwriting_testset")


def extract(image_path: str) -> dict:
    """Returns {flat, scores, method}. Mirrors process_document_task's routing."""
    from app.config import settings
    from app.services.handwriting.routing import should_route_to_handwriting
    from app.services.text_extraction_service import extract_text_with_confidence

    _, ocr_scores = extract_text_with_confidence(os.path.abspath(image_path), "png")
    routes_to_handwriting = bool(
        ocr_scores and settings.HANDWRITING_EXTRACTION_ENABLED and settings.GEMINI_API_KEY
        and should_route_to_handwriting(
            ocr_scores,
            confidence_threshold=settings.HANDWRITING_OCR_CONFIDENCE_THRESHOLD,
            proportion_threshold=settings.HANDWRITING_LOW_CONFIDENCE_PROPORTION,
            consecutive_count_threshold=settings.HANDWRITING_CONSECUTIVE_LOW_CONFIDENCE_COUNT,
        )
    )
    if routes_to_handwriting:
        try:
            from app.services.field_extraction_service import score_fields
            from app.services.handwriting.factory import get_handwriting_extractor
            result = get_handwriting_extractor().extract_from_image(os.path.abspath(image_path), document_type=None)
            scored = score_fields(result.fields, result.field_confidences or {})
            return {"flat": flatten(result.fields), "scores": {k: s for k, (_, s) in scored.items()},
                    "method": "gemini_handwriting",
                    "illegible": list(result.illegible_fields or [])}
        except Exception as exc:
            print(f"  [!] handwriting extractor failed, falling back to OCR text: {exc}")
    out = run_pipeline(image_path)
    return {"flat": out["flat"], "scores": out["scores"], "method": f"ocr+{out['extractor']}", "illegible": []}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--provider", choices=["rule", "ollama", "gemini"], default="gemini")
    args = parser.parse_args()
    configure_provider(args.provider)

    manifest_path = os.path.join(TESTSET_DIR, "manifest.json")
    if not os.path.exists(manifest_path):
        raise SystemExit("Test set missing: run `python scripts/generate_handwriting_testset.py` first.")
    manifest = json.load(open(manifest_path))

    field_results, per_sample, methods = [], [], {}
    started = time.time()
    for entry in manifest:
        truth = json.load(open(os.path.join(TESTSET_DIR, entry["ground_truth_file"])))["fields"]
        try:
            out = extract(os.path.join(TESTSET_DIR, entry["image_file"]))
        except Exception as exc:
            out = {"flat": {}, "scores": {}, "method": "error", "illegible": [], "error": str(exc)}
        methods[out["method"]] = methods.get(out["method"], 0) + 1
        results = []
        for name, expected in truth.items():
            r = field_match_result(name, expected, out["flat"].get(name))
            r["confidence"] = out["scores"].get(PARENT_FIELD.get(name, ""), 0.0)
            r["tier"] = entry["tier"]
            results.append(r)
        field_results.extend(results)
        print(f"[{entry['sample_id']:03d}] {entry['tier']:9s} {sum(r['pass'] for r in results)}/{len(results)} "
              f"fields via {out['method']}")
        per_sample.append({**entry, "method": out["method"], "illegible": out["illegible"],
                           "error": out.get("error"), "fields": results})

    tiers = [t for t in ("clean", "moderate", "degraded") if any(r["tier"] == t for r in field_results)]
    overall = accuracy(field_results)
    report = {
        "provider": args.provider,
        "kpi_target": KPI_TARGET,
        "kpi_met": overall["accuracy"] >= KPI_TARGET,
        "overall": overall,
        "per_tier": {t: accuracy([r for r in field_results if r["tier"] == t]) for t in tiers},
        "per_field": {f: accuracy([r for r in field_results if r["field_name"] == f])
                      for f in sorted({r["field_name"] for r in field_results})},
        # Handwriting fields are never auto-accepted in production (see docs/evaluation.md),
        # so calibration here is informational only.
        "calibration": calibration(field_results),
        "extraction_methods": methods,
        "elapsed_seconds": round(time.time() - started, 1),
        "per_sample_results": per_sample,
    }
    path = write_report(f"handwriting_extraction_{args.provider}", report)
    print_summary(f"HANDWRITING EXTRACTION — provider={args.provider}, {len(manifest)} samples", report)
    print(f"  Extraction methods: {methods}")
    print(f"  Report: {path}")


if __name__ == "__main__":
    main()
