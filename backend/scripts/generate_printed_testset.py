#!/usr/bin/env python3
"""Synthetic PRINTED clinical document test set (complements the handwriting set).

Renders discharge summaries, prescriptions and lab reports in four quality tiers:

  digital  (6) - born-digital PDF with a text layer (PyMuPDF path, no OCR)
  clean    (6) - crisp 200 dpi raster scan
  scanned  (6) - skew, blur and sensor noise
  fax      (6) - low resolution, binarised, speckled

Each sample has a JSON ground truth with the document type and the field values used
to render it. Everything is synthetic; the fixed seed makes the set reproducible.

Usage (from backend/):
    python scripts/generate_printed_testset.py
"""
import json
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from generate_handwriting_testset import (  # reuse the synthetic value pools
    DATES, DOCTOR_NAMES, DOSAGES, DRUG_NAMES, PATIENT_NAMES,
)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUTPUT_DIR = os.path.join(SCRIPT_DIR, "printed_testset")

FREQUENCIES = ["once daily", "twice daily", "BID", "TID", "QID", "at bedtime"]
DIAGNOSES = ["Type 2 diabetes mellitus", "Essential hypertension", "Community acquired pneumonia",
             "Chronic kidney disease stage 3", "Asthma", "Urinary tract infection"]
DOBS = ["1958-04-18", "1965-07-30", "1972-06-09", "1983-12-30", "1990-11-05", "1949-09-02"]
FONT_CANDIDATES = [
    "DejaVuSans.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]


def _font(size: int) -> ImageFont.FreeTypeFont:
    for candidate in FONT_CANDIDATES:
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def sample_values() -> dict:
    return {
        "patient_name": random.choice(PATIENT_NAMES),
        "dob": random.choice(DOBS),
        "document_date": random.choice(DATES),
        "doctor_name": random.choice(DOCTOR_NAMES),
        "drug_name": random.choice(DRUG_NAMES),
        "dosage": random.choice(DOSAGES),
        "frequency": random.choice(FREQUENCIES),
        "diagnosis": random.choice(DIAGNOSES),
        "blood_pressure": f"{random.randint(105, 160)}/{random.randint(65, 100)}",
    }


def document_lines(doc_type: str, v: dict) -> tuple[list[str], dict]:
    """Return the printed lines and the ground-truth fields present on this document."""
    if doc_type == "Discharge Summary":
        lines = ["CITY GENERAL HOSPITAL", "DISCHARGE SUMMARY", "",
                 f"Patient Name: {v['patient_name']}", f"Date of Birth: {v['dob']}",
                 f"Date: {v['document_date']}", "",
                 f"Diagnosis: {v['diagnosis']}", "",
                 f"Blood Pressure: {v['blood_pressure']} mmHg", "",
                 "Medications:", f"{v['drug_name']} {v['dosage']} {v['frequency']}", "",
                 f"Attending Physician: {v['doctor_name']}"]
        keys = ["patient_name", "dob", "document_date", "diagnosis", "blood_pressure",
                "drug_name", "dosage", "frequency", "doctor_name"]
    elif doc_type == "Prescription":
        lines = ["CITY MEDICAL CLINIC", "PRESCRIPTION", "",
                 f"Patient Name: {v['patient_name']}", f"DOB: {v['dob']}",
                 f"Date: {v['document_date']}", "",
                 "Rx:", f"{v['drug_name']} {v['dosage']} {v['frequency']}", "",
                 f"Prescribing Doctor: {v['doctor_name']}"]
        keys = ["patient_name", "dob", "document_date", "drug_name", "dosage", "frequency", "doctor_name"]
    else:  # Lab Report
        lines = ["CITY DIAGNOSTICS LABORATORY", "LABORATORY REPORT", "",
                 f"Patient Name: {v['patient_name']}", f"DOB: {v['dob']}",
                 f"Report Date: {v['document_date']}", f"Referred By: {v['doctor_name']}", "",
                 "Hemoglobin: 13.4 g/dL (13.0-17.0)", "HbA1c: 7.2 % (4.0-5.6) High",
                 "Creatinine: 1.1 mg/dL (0.7-1.3)"]
        keys = ["patient_name", "dob", "document_date", "doctor_name"]
    return lines, {k: v[k] for k in keys}


def render_image(lines: list[str]) -> Image.Image:
    img = Image.new("L", (1700, 2200), 255)  # A4-ish at 200 dpi
    draw = ImageDraw.Draw(img)
    body, title = _font(34), _font(46)
    y = 120
    for i, line in enumerate(lines):
        font = title if i < 2 else body
        draw.text((140, y), line, fill=0, font=font)
        y += 70 if line else 40
    return img


def degrade_scanned(img: Image.Image) -> Image.Image:
    img = img.rotate(random.uniform(-2.5, 2.5), fillcolor=255, resample=Image.BICUBIC)
    img = img.filter(ImageFilter.GaussianBlur(radius=random.uniform(0.6, 1.1)))
    arr = np.asarray(img).astype(np.int16) + np.random.normal(0, 10, img.size[::-1]).astype(np.int16)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def degrade_fax(img: Image.Image) -> Image.Image:
    small = img.resize((img.width // 2, img.height // 2), Image.BILINEAR)  # ~100 dpi
    small = small.rotate(random.uniform(-1.5, 1.5), fillcolor=255)
    bw = small.point(lambda p: 255 if p > 150 else 0)
    arr = np.asarray(bw).copy()
    speckle = np.random.random(arr.shape) < 0.004
    arr[speckle] = 0
    return Image.fromarray(arr).resize(img.size, Image.NEAREST)


def write_pdf(lines: list[str], path: str) -> None:
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path, pagesize=A4)
    y = 780
    for i, line in enumerate(lines):
        c.setFont("Helvetica-Bold" if i < 2 else "Helvetica", 15 if i < 2 else 11)
        c.drawString(60, y, line)
        y -= 22 if line else 12
    c.save()


def main() -> None:
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    tiers = ["digital", "clean", "scanned", "fax"]
    doc_types = ["Discharge Summary", "Prescription", "Lab Report"]
    manifest = []
    sample_id = 0
    for tier in tiers:
        for i in range(6):
            sample_id += 1
            doc_type = doc_types[i % len(doc_types)]
            lines, truth = document_lines(doc_type, sample_values())
            stem = f"printed_{sample_id:03d}_{tier}_{doc_type.lower().replace(' ', '_')}"
            if tier == "digital":
                filename = f"{stem}.pdf"
                write_pdf(lines, os.path.join(OUTPUT_DIR, filename))
            else:
                img = render_image(lines)
                if tier == "scanned":
                    img = degrade_scanned(img)
                elif tier == "fax":
                    img = degrade_fax(img)
                filename = f"{stem}.png"
                img.save(os.path.join(OUTPUT_DIR, filename))
            gt_file = f"{stem}.json"
            with open(os.path.join(OUTPUT_DIR, gt_file), "w") as f:
                json.dump({"sample_id": sample_id, "tier": tier, "document_type": doc_type, "fields": truth}, f, indent=2)
            manifest.append({"sample_id": sample_id, "tier": tier, "document_type": doc_type,
                             "file": filename, "ground_truth_file": gt_file})
            print(f"  [{sample_id:03d}] {tier:8s} {doc_type}")
    with open(os.path.join(OUTPUT_DIR, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    print(f"Generated {sample_id} samples in {OUTPUT_DIR}")


if __name__ == "__main__":
    random.seed(7)
    np.random.seed(7)
    main()
