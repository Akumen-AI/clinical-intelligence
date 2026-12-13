import re
from typing import Optional, Dict, Any, List
from app.services.extraction.base import ClinicalFieldExtractor, ExtractionResult
from app.schemas.extracted_field import (
    ClinicalFieldsSchema,
    PatientIdentifierSchema,
    PhysicianSchema,
    VitalsSchema,
    DiagnosisItemSchema,
    MedicationItemSchema,
    LabResultItemSchema,
)


# A new section starts at a "Label:" line (letters only before the colon, so a
# medication line such as "Metformin 500mg: with food" is not mistaken for one).
_LABEL_LINE = re.compile(r"^\s*[A-Za-z][A-Za-z /.()&-]{1,40}:")


def _section_body(text: str, labels: str) -> Optional[str]:
    """Text after the first ``<label>:``, up to a blank line or the next ``Label:`` line.

    Handles both "Diagnosis: Asthma" (same line) and a heading followed by item lines,
    which is how most real documents are laid out (with blank lines between sections).
    """
    match = re.search(rf"(?:{labels})\s*[:\t][ \t]*", text, re.IGNORECASE)
    if not match:
        return None
    rest = text[match.end():]
    lines: List[str] = []
    first = True
    for line in rest.splitlines():
        if not line.strip():
            if lines:
                break           # blank line after content ends the section
            first = False
            continue            # blank right after the heading: keep looking
        if not first and _LABEL_LINE.match(line):
            break               # next labelled section
        lines.append(line.strip())
        first = False
    body = "\n".join(lines).strip()
    return body or None


class RuleBasedFieldExtractor(ClinicalFieldExtractor):
    """
    Deterministic rule and regex-based clinical field extractor.
    Extracts key fields from standard clinical texts, colons, and tab-delimited OCR tables.
    Ensures missing fields are explicitly represented as null.
    """

    def extract(self, text: str, document_type: Optional[str] = None) -> ExtractionResult:
        if not text or not text.strip():
            return ExtractionResult(fields=ClinicalFieldsSchema(), confidence=0.0)

        patient = self._extract_patient(text)
        doc_date = self._extract_date(text)
        physician = self._extract_physician(text)
        vitals = self._extract_vitals(text)
        diagnosis = self._extract_diagnosis(text)
        medications = self._extract_medications(text)
        lab_results = self._extract_lab_results(text)
        symptoms = self._extract_symptoms(text)
        procedures = self._extract_procedures(text)

        fields = ClinicalFieldsSchema(
            patient_identifier=patient,
            document_date=doc_date,
            ordering_physician=physician,
            vitals=vitals,
            diagnosis=diagnosis,
            medications=medications,
            lab_results=lab_results,
            symptoms=symptoms,
            procedures=procedures,
        )

        found_fields = sum([
            patient is not None,
            doc_date is not None,
            physician is not None,
            vitals is not None,
            diagnosis is not None,
            medications is not None,
            lab_results is not None,
            symptoms is not None,
            procedures is not None,
        ])
        confidence = min(1.0, max(0.5, found_fields / 5.0)) if found_fields > 0 else 0.0

        return ExtractionResult(
            fields=fields,
            confidence=round(confidence, 2),
            field_confidences={
                "patient_identifier": 0.90 if patient else 0.0,
                "document_date": 0.95 if doc_date else 0.0,
                "ordering_physician": 0.90 if physician else 0.0,
                "vitals": 0.88 if vitals else 0.0,
                "diagnosis": 0.85 if diagnosis else 0.0,
                "medications": 0.90 if medications else 0.0,
                "lab_results": 0.92 if lab_results else 0.0,
                "symptoms": 0.80 if symptoms else 0.0,
                "procedures": 0.80 if procedures else 0.0,
            },
        )

    def _extract_patient(self, text: str) -> Optional[PatientIdentifierSchema]:
        name = None
        patient_id = None
        dob = None
        gender = None

        # Look for Patient Name with colon or tab separation
        name_match = re.search(
            # Stop-words need word boundaries: without them "David" ends at "Dav" ("id").
            r"(?:Patient(?:\s+Name)?|Pt(?:\s+Name)?|Name)\s*[:\t]\s*([A-Za-z\s,\.\'-]+?)(?:\t|\n|\r|\b(?:DOB|Age|Gender|Sex|MRN|ID|Collection|Date)\b|$)",
            text,
            re.IGNORECASE,
        )
        if name_match:
            candidate = name_match.group(1).strip()
            if candidate and len(candidate) > 2 and candidate.lower() not in {"date", "id", "age", "male", "female"}:
                name = candidate

        # Look for Patient / Sample / MRN / Lab ID
        id_match = re.search(
            r"(?:Patient\s*ID|MRN|Record\s*#|UHID|Reg(?:\s*No)?|Sample\s*ID|Lab\s*No\.?)\s*[:\t]\s*([A-Za-z0-9\-_/]+)",
            text,
            re.IGNORECASE,
        )
        if id_match:
            patient_id = id_match.group(1).strip()

        dob_match = re.search(
            r"(?:DOB|Date\s*of\s*Birth|Birth\s*Date)\s*[:\t]\s*([0-9]{1,4}[/\-\.][0-9]{1,2}[/\-\.][0-9]{1,4})",
            text,
            re.IGNORECASE,
        )
        if dob_match:
            dob = dob_match.group(1).strip()

        gender_match = re.search(
            r"(?:Gender|Sex|\bAge\s*/\s*Gender)\s*[:\t\s]*([0-9]{1,3}\s*(?:Years?|Yrs?|Y)\s*/\s*)?(Male|Female|M|F|Other)",
            text,
            re.IGNORECASE,
        )
        if gender_match:
            val = gender_match.group(2).strip().capitalize()
            if val == "M":
                val = "Male"
            elif val == "F":
                val = "Female"
            gender = val

        if any([name, patient_id, dob, gender]):
            return PatientIdentifierSchema(
                patient_id=patient_id,
                name=name,
                dob=dob,
                gender=gender,
            )
        return None

    def _extract_date(self, text: str) -> Optional[str]:
        date_match = re.search(
            r"(?:Date|Encounter\s*Date|Visit\s*Date|Report\s*Date|Prescription\s*Date|Collection\s*Date|Registered\s*On|Reported\s*On)\s*[:\t]\s*([0-9]{1,4}[/\-\.][0-9]{1,2}[/\-\.][0-9]{1,4}(?:\s+[0-9]{1,2}:[0-9]{2}(?:\s*[AP]M)?)?|\b(?:[0-9]{1,2}[\-\s])?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\-\s,]+[0-9]{1,2},?[\-\s]+[0-9]{4}\b|\b[0-9]{1,2}\-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\-[0-9]{4}\b)",
            text,
            re.IGNORECASE,
        )
        if date_match:
            return date_match.group(1).strip()

        fallback = re.search(
            r"\b(20[2-3][0-9][\-/][0-1][0-9][\-/][0-3][0-9])\b|\b([0-9]{1,2}\-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\-20[2-3][0-9])\b",
            text,
            re.IGNORECASE,
        )
        if fallback:
            return fallback.group(0).strip()
        return None

    def _extract_physician(self, text: str) -> Optional[PhysicianSchema]:
        doc_match = re.search(
            r"(?:Referred\s*By|Doctor|Physician|Ordering\s*(?:Doctor|Physician|Provider)|Prescribing\s*Doctor|Consultant)\s*[:\t]\s*([^\t\n\r]+)",
            text,
            re.IGNORECASE,
        )
        name = None
        if doc_match:
            candidate = doc_match.group(1).strip()
            # Clean candidate by stopping at tabs or unwanted words
            candidate = candidate.split("\t")[0].strip()
            candidate = re.split(r"\b(?:Fasting|Cash|Date|Sample|Barcode)\b", candidate, flags=re.IGNORECASE)[0].strip()
            if candidate and len(candidate) > 2:
                name = candidate

        if not name:
            dr_match = re.search(r"\b(Dr\.\s+[A-Za-z\s\.\'-]+)", text)
            if dr_match:
                candidate = dr_match.group(1).strip()
                candidate = candidate.split("\t")[0].split("\n")[0].strip()
                candidate = re.split(r"\b(?:Fasting|Cash|Date|Sample|Barcode|MD|MBBS)\b", candidate, flags=re.IGNORECASE)[0].strip()
                if candidate:
                    name = candidate

        if name:
            # OCR often reads "Dr." as "Dr:" / "Dr;" / "Dr," on faxes and scans.
            name = re.sub(r"^Dr\s*[:;,]\s*", "Dr. ", name)
            dept_match = re.search(r"Department\s*[:\t]\s*([^\t\n\r]+)", text, re.IGNORECASE)
            dept = dept_match.group(1).strip() if dept_match else None
            return PhysicianSchema(name=name, department=dept)
        return None

    def _extract_vitals(self, text: str) -> Optional[VitalsSchema]:
        bp = None
        hr = None
        rr = None
        temp = None
        spo2 = None
        weight = None
        height = None
        bmi = None

        bp_match = re.search(r"(?:BP|Blood\s*Pressure)\s*[:\t]\s*([0-9]{2,3}/[0-9]{2,3}(?:\s*mmHg)?)", text, re.IGNORECASE)
        if bp_match:
            bp = bp_match.group(1).strip()

        hr_match = re.search(r"(?:HR|Heart\s*Rate|Pulse(?:\s*Rate)?)\s*[:\t]\s*([0-9]{2,3}(?:\s*(?:bpm|/min))?)", text, re.IGNORECASE)
        if hr_match:
            hr = hr_match.group(1).strip()

        temp_match = re.search(r"(?:Temp(?:erature)?)\s*[:\t]\s*([0-9]{2,3}(?:\.[0-9])?\s*(?:°?F|°?C|F|C))", text, re.IGNORECASE)
        if temp_match:
            temp = temp_match.group(1).strip()

        rr_match = re.search(r"(?:RR|Respiratory\s*Rate)\s*[:\t]\s*([0-9]{1,2}(?:\s*(?:/min|bpm))?)", text, re.IGNORECASE)
        if rr_match:
            rr = rr_match.group(1).strip()

        spo2_match = re.search(r"(?:SpO2|Oxygen\s*Saturation|O2\s*Sat)\s*[:\t]\s*([0-9]{2,3}\s*%)", text, re.IGNORECASE)
        if spo2_match:
            spo2 = spo2_match.group(1).strip()

        weight_match = re.search(r"(?:Weight|Wt)\s*[:\t]\s*([0-9]{1,3}(?:\.[0-9])?\s*(?:kg|lbs|pounds)?)", text, re.IGNORECASE)
        if weight_match:
            weight = weight_match.group(1).strip()

        height_match = re.search(r"(?:Height|Ht)\s*[:\t]\s*([0-9]{2,3}(?:\.[0-9])?\s*(?:cm|in|feet)?|[0-9]'[0-9]{1,2}\"?)", text, re.IGNORECASE)
        if height_match:
            height = height_match.group(1).strip()

        bmi_match = re.search(r"(?:BMI)\s*[:\t]\s*([0-9]{1,2}(?:\.[0-9])?)", text, re.IGNORECASE)
        if bmi_match:
            bmi = bmi_match.group(1).strip()

        if any([bp, hr, temp, rr, spo2, weight, height, bmi]):
            return VitalsSchema(
                blood_pressure=bp,
                heart_rate=hr,
                respiratory_rate=rr,
                temperature=temp,
                spo2=spo2,
                weight=weight,
                height=height,
                bmi=bmi,
            )
        return None

    def _extract_diagnosis(self, text: str) -> Optional[List[DiagnosisItemSchema]]:
        raw_text = _section_body(text, r"Primary\s*Diagnosis|Diagnoses|Diagnosis|Assessment|Impression")
        if raw_text:
            items = []
            for line in raw_text.split("\n"):
                line = re.sub(r"^[\-\*\d\.\s]+", "", line).strip()
                if line and len(line) > 2:
                    icd_match = re.search(r"[\(\[]([A-TV-Z][0-9][A-Z0-9](\.[A-Z0-9]{1,4})?)[\)\]]", line)
                    icd_code = icd_match.group(1) if icd_match else None
                    
                    snomed_match = re.search(r"(?i)\b(?:SNOMED(?:\s*CT)?|SCT)\s*[:\-#]?\s*(\d{6,18})\b", line)
                    snomed_code = snomed_match.group(1) if snomed_match else None

                    condition_name = re.sub(r"[\(\[][A-TV-Z][0-9][A-Z0-9](\.[A-Z0-9]{1,4})?[\)\]]", "", line)
                    condition_name = re.sub(r"(?i)[\(\[]?\b(?:SNOMED(?:\s*CT)?|SCT)\s*[:\-#]?\s*\d{6,18}\b[\)\]]?", "", condition_name).strip()

                    items.append(DiagnosisItemSchema(
                        condition_name=condition_name or line,
                        icd10_code=icd_code,
                        snomed_code=snomed_code,
                    ))
            if items:
                return items
        return None

    def _extract_medications(self, text: str) -> Optional[List[MedicationItemSchema]]:
        raw_text = _section_body(
            text, r"Discharge\s*Medications|Current\s*Medications|Medications|Prescription|\bRx\b"
        )
        if raw_text:
            meds = []
            for line in raw_text.split("\n"):
                line = re.sub(r"^[\-\*\d\.\s]+", "", line).strip()
                if line and len(line) > 2:
                    dosage_match = re.search(r"(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|IU|units|tablets?|capsules?))", line, re.IGNORECASE)
                    dosage = dosage_match.group(1) if dosage_match else None

                    freq_match = re.search(r"\b(once\s+daily|twice\s+daily|thrice\s+daily|daily|BID|TID|QID|PRN|Q8H|Q12H|Q4H|at\s+bedtime|stat)\b", line, re.IGNORECASE)
                    frequency = freq_match.group(1) if freq_match else None

                    route_match = re.search(r"\b(oral|PO|IV|topical|subcutaneous|SC|IM|inhalation)\b", line, re.IGNORECASE)
                    route = route_match.group(1) if route_match else None

                    duration_match = re.search(r"(?:for|x)\s*(\d+\s*(?:days?|weeks?|months?))", line, re.IGNORECASE)
                    duration = duration_match.group(1) if duration_match else None

                    rxnorm_match = re.search(r"[\(\[](\d+)[\)\]]", line)
                    rxnorm_code = rxnorm_match.group(1) if rxnorm_match else None
                    
                    line_for_name = re.sub(r"[\(\[]\d+[\)\]]", "", line).strip()

                    med_name = line_for_name
                    if dosage:
                        med_name = med_name.split(dosage)[0].strip()
                    elif freq_match:
                        med_name = med_name.split(freq_match.group(0))[0].strip()

                    meds.append(MedicationItemSchema(
                        medication_name=med_name or line_for_name,
                        rxnorm_code=rxnorm_code,
                        dosage=dosage,
                        frequency=frequency,
                        route=route,
                        duration=duration,
                        instructions=line if not dosage else None,
                    ))
            if meds:
                return meds
        return None

    def _extract_lab_results(self, text: str) -> Optional[List[LabResultItemSchema]]:
        lab_results = []
        colon_pattern = re.compile(
            r"([A-Za-z0-9\s\-_/()\[\]]+)\s*:\s*([0-9,]+(?:\.[0-9]+)?)\s*([a-zA-Z/%^0-9\-_/μL]+)?(?:\s*\(([^)]+)\))?(?:\s*(Normal|High|Low|Abnormal|H|L))?",
            re.IGNORECASE,
        )

        vitals_and_meta = {
            "date", "dob", "bp", "hr", "pulse", "temp", "rr", "spo2", "weight", "height", "bmi",
            "age", "page", "phone", "fax", "patient", "mrn", "id",
            "ph", "lab", "no", "collection", "report", "sample", "location", "barcode",
            "reg", "email", "website", "www", "address", "pin", "zip", "code", "payment",
            "registered", "reported", "referred", "test", "result", "unit", "interval", "biological",
            "hematology", "biochemistry", "notes", "end",
        }

        phone_pattern = re.compile(r"^\d{3,4}$")
        time_unit_pattern = re.compile(r"^(AM|PM|am|pm)$")

        for raw_line in text.split("\n"):
            line = raw_line.strip()
            if not line:
                continue

            # Check for tab-separated row: "Test Name\tValue\tUnit\tReference Range"
            if "\t" in line:
                parts = [p.strip() for p in line.split("\t") if p.strip()]
                if len(parts) >= 2:
                    test_name_cand = parts[0]
                    test_name_lower = test_name_cand.lower().strip()

                    # Skip headers and standalone metadata keywords
                    if test_name_lower in vitals_and_meta or test_name_lower.startswith(("registered", "reported", "collection", "sample type", "payment", "barcode", "lab no")):
                        continue

                    # Check if second part or later part has numeric value
                    val_cand = None
                    unit_cand = None
                    range_cand = None

                    # Check if part[1] is a number (e.g. 14.2, 6,800, 92, 0.7)
                    if re.match(r"^[0-9,]+(?:\.[0-9]+)?$", parts[1]):
                        val_cand = parts[1]
                        if len(parts) >= 3:
                            unit_cand = parts[2]
                        if len(parts) >= 4:
                            range_cand = parts[3]
                    elif len(parts) >= 3 and re.match(r"^[0-9,]+(?:\.[0-9]+)?$", parts[2]):
                        val_cand = parts[2]
                        if len(parts) >= 4:
                            unit_cand = parts[3]
                        if len(parts) >= 5:
                            range_cand = parts[4]

                    if test_name_cand and val_cand:
                        # Skip if unit looks like AM/PM or phone
                        if unit_cand and time_unit_pattern.match(unit_cand):
                            continue
                            
                        loinc_match = re.search(r"[\(\[](\d+-\d)[\)\]]", test_name_cand)
                        loinc_code = loinc_match.group(1) if loinc_match else None
                        clean_test_name = re.sub(r"[\(\[]\d+-\d[\)\]]", "", test_name_cand).strip()
                        
                        lab_results.append(LabResultItemSchema(
                            test_name=clean_test_name,
                            loinc_code=loinc_code,
                            value=val_cand,
                            unit=unit_cand,
                            reference_range=range_cand,
                            flag=None,
                        ))
                        continue

            # Fallback to colon pattern
            match = colon_pattern.match(line)
            if match:
                test_name = match.group(1).strip()
                test_name_lower = test_name.lower().strip()
                if any(v == test_name_lower or v in test_name_lower.split() for v in vitals_and_meta):
                    continue
                val = match.group(2).strip() if match.group(2) else None
                unit = match.group(3).strip() if match.group(3) else None
                ref_range = match.group(4).strip() if match.group(4) else None
                flag = match.group(5).strip() if match.group(5) else None

                if unit and (re.match(r"^-\d{5,}$", unit) or time_unit_pattern.match(unit)):
                    continue
                if val and unit and phone_pattern.match(val) and unit.startswith("-"):
                    continue

                if flag:
                    if flag.upper() == "H":
                        flag = "High"
                    elif flag.upper() == "L":
                        flag = "Low"
                    else:
                        flag = flag.capitalize()

                if test_name and val:
                    loinc_match = re.search(r"[\(\[](\d+-\d)[\)\]]", test_name)
                    loinc_code = loinc_match.group(1) if loinc_match else None
                    clean_test_name = re.sub(r"[\(\[]\d+-\d[\)\]]", "", test_name).strip()

                    lab_results.append(LabResultItemSchema(
                        test_name=clean_test_name,
                        loinc_code=loinc_code,
                        value=val,
                        unit=unit,
                        reference_range=ref_range,
                        flag=flag,
                    ))

        if lab_results:
            return lab_results
        return None

    def _extract_symptoms(self, text: str) -> Optional[List[str]]:
        raw = _section_body(text, r"Chief\s*Complaint|Presenting\s*Complaint|Symptoms")
        if raw:
            items = [re.sub(r"^[\-\*\d\.\s]+", "", line).strip() for line in raw.split("\n") if line.strip()]
            if items:
                return items
        return None

    def _extract_procedures(self, text: str) -> Optional[List[str]]:
        raw = _section_body(text, r"Procedures?|Interventions?|Surgeries")
        if raw:
            items = [re.sub(r"^[\-\*\d\.\s]+", "", line).strip() for line in raw.split("\n") if line.strip()]
            if items:
                return items
        return None
