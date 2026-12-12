#!/usr/bin/env python3
"""Evaluate printed-document extraction through the real pipeline, per AI provider.

    python scripts/generate_printed_testset.py          # once
    python scripts/evaluate_printed_extraction.py --provider rule
    python scripts/evaluate_printed_extraction.py --provider ollama   # needs a running Ollama
    python scripts/evaluate_printed_extraction.py --provider gemini   # needs GEMINI_API_KEY

Reports field accuracy per tier and field, classification accuracy, and a calibration
table: for each confidence threshold, how many fields would bypass review and how many
of those are actually correct. Writes eval_reports/printed_extraction_<provider>_<ts>.json.
"""
import argparse
import json
import os
import time

from eval_common import (
    KPI_TARGET, PARENT_FIELD, accuracy, calibration, configure_provider, field_match_result,
    print_summary, run_pipeline, write_report,
)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TESTSET_DIR = os.path.join(SCRIPT_DIR, "printed_testset")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--provider", choices=["rule", "ollama", "gemini"], default="rule")
    parser.add_argument("--limit", type=int, default=None, help="evaluate only the first N samples")
    args = parser.parse_args()
    configure_provider(args.provider)

    manifest_path = os.path.join(TESTSET_DIR, "manifest.json")
    if not os.path.exists(manifest_path):
        raise SystemExit("Test set missing: run `python scripts/generate_printed_testset.py` first.")
    manifest = json.load(open(manifest_path))[: args.limit]

    field_results, per_sample, class_results = [], [], []
    started = time.time()
    for entry in manifest:
        truth = json.load(open(os.path.join(TESTSET_DIR, entry["ground_truth_file"])))
        try:
            out = run_pipeline(os.path.join(TESTSET_DIR, entry["file"]))
        except Exception as exc:  # keep evaluating; record the failure
            out = {"error": str(exc), "flat": {}, "scores": {}, "document_type": None, "extractor": None}
        results = []
        for name, expected in truth["fields"].items():
            r = field_match_result(name, expected, out["flat"].get(name))
            r["confidence"] = out["scores"].get(PARENT_FIELD[name], 0.0)
            r["tier"] = entry["tier"]
            r["doc_type_known"] = (out.get("document_type") or "Unknown") != "Unknown"
            r["classification_confidence"] = out.get("classification_confidence")
            results.append(r)
        field_results.extend(results)
        class_results.append({"pass": out.get("document_type") == truth["document_type"]})
        passed = sum(r["pass"] for r in results)
        print(f"[{entry['sample_id']:03d}] {entry['tier']:8s} {truth['document_type']:18s} "
              f"{passed}/{len(results)} fields  type={out.get('document_type')}  extractor={out.get('extractor')}")
        per_sample.append({**entry, **{k: v for k, v in out.items() if k != "flat"}, "fields": results})

    tiers = sorted({r["tier"] for r in field_results}, key=["digital", "clean", "scanned", "fax"].index)
    overall = accuracy(field_results)
    report = {
        "provider": args.provider,
        "kpi_target": KPI_TARGET,
        "kpi_met": overall["accuracy"] >= KPI_TARGET,
        "overall": overall,
        "per_tier": {t: accuracy([r for r in field_results if r["tier"] == t]) for t in tiers},
        "per_field": {f: accuracy([r for r in field_results if r["field_name"] == f])
                      for f in sorted({r["field_name"] for r in field_results})},
        "classification": accuracy(class_results),
        "calibration": calibration(field_results),
        "elapsed_seconds": round(time.time() - started, 1),
        "per_sample_results": per_sample,
    }
    path = write_report(f"printed_extraction_{args.provider}", report)
    print_summary(f"PRINTED EXTRACTION — provider={args.provider}, {len(manifest)} samples", report)
    print(f"  Report: {path}")


if __name__ == "__main__":
    main()
