# Each value is a list of human-readable field labels that should be
# documented for that complaint type. Labels are shown verbatim to clinicians.
# NEVER include diagnostic language — field labels must be documentation slots only.

COMPLAINT_CHECKLISTS: dict[str, list[str]] = {
    "respiratory": [
        "Onset date",
        "Duration",
        "Cough character",
        "Smoking history",
        "Occupational exposure",
        "Travel history (last 30 days)",
        "Known allergies",
        "Current medications",
        "Vaccination history",
    ],
    "gastrointestinal": [
        "Onset date",
        "Duration",
        "Last normal bowel movement",
        "Dietary history (last 48 h)",
        "Travel history (last 30 days)",
        "Known allergies",
        "Current medications",
        "Nausea / vomiting present",
    ],
    "cardiac": [
        "Onset date",
        "Duration",
        "Radiation pattern",
        "Associated symptoms",
        "Family history of cardiac events",
        "Current medications",
        "Known allergies",
        "Smoking history",
        "Exercise tolerance baseline",
    ],
    "neurological": [
        "Onset date",
        "Duration",
        "Laterality",
        "Loss of consciousness (Y/N)",
        "Seizure history",
        "Current medications",
        "Known allergies",
        "Recent head trauma",
        "Travel history (last 30 days)",
    ],
    "general": [
        "Onset date",
        "Duration",
        "Known allergies",
        "Current medications",
        "Travel history (last 30 days)",
    ],
}

# Banned phrases — any generated label or message containing these strings
# must be rejected before it leaves the service layer.
BANNED_PHRASES: list[str] = [
    "diagnosis", "diagnosed", "condition", "cause", "etiology",
    "pathology", "disease", "disorder", "syndrome", "infection",
    "treatment", "therapy", "prescribe", "recommend", "suggest",
    "likely", "probably", "possibly", "may indicate", "consistent with",
    "rule out", "differential", "icd", "snomed",
]


# What shows a checklist item was addressed in a clinician's note: the words a clinician
# writes when they record it, including negatives ("denies smoking", "NKDA", "no recent
# travel"). A match means "documented", never what was found: the completeness check
# reports labels and where they were documented, never the text (AC-3).
# Case-insensitive regular expressions; review them with clinical staff before relying on them.
DOCUMENTATION_EVIDENCE: dict[str, str] = {
    "Onset date": r"\bonset\b|\bstart(ed|ing)\b|\bbegan\b|\bsince\s+(yesterday|today|last|this|\d)",
    "Duration": r"\bduration\b|\bfor\s+(the\s+)?(past\s+|last\s+)?(\d+|a|an|one|two|three|few|several)\s*(minute|hour|day|week|month|year)s?\b|\b\d+\s*(minute|hour|day|week|month|year)s?\s+(ago|history)\b",
    "Known allergies": r"\ballerg|\bNKDA\b|\bNKA\b",
    "Current medications": r"\bmedications?\b|\bmeds\b|\bdrug history\b",
    "Travel history (last 30 days)": r"\btravel",
    "Smoking history": r"\bsmok|\btobacco|\bcigarett|\bpack[- ]?years?\b|\bvap(e|ing)\b",
    "Occupational exposure": r"\boccupation|\bexposure\b|\bworks?\s+(as|in|at|with)\b",
    "Vaccination history": r"\bvaccin|\bimmuni[sz]|\bflu\s+shot|\bbooster\b",
    "Last normal bowel movement": r"\bbowel\s+(movement|motion|opened|habit)|\bLBM\b|\bstools?\b",
    "Dietary history (last 48 h)": r"\bdiet|\bmeals?\b|\bate\b|\b(oral|food|fluid)\s+intake\b",
    "Nausea / vomiting present": r"\bnause|\bvomit|\bemesis\b",
    "Cough character": r"\bcough",
    "Radiation pattern": r"\bradiat",
    "Associated symptoms": r"\bassociated\s+(symptom|with)|\baccompanied\s+by\b",
    "Family history of cardiac events": r"\bfamily\s+(history|hx)\b|\bFHx?\b",
    "Exercise tolerance baseline": r"\bexercise\s+tolerance\b|\bNYHA\b|\bMETs?\b|\b(walks?|climbs?)\b[^.]{0,40}\b(blocks?|met(re|er)s?|km|miles?|stairs|flights?)\b",
    "Laterality": r"\b(left|right|bilateral|unilateral)(-sided)?\b",
    "Loss of consciousness (Y/N)": r"\bloss\s+of\s+consciousness\b|\bLOC\b|\bsyncop|\bpassed\s+out\b|\bblack(ed)?\s+out\b",
    "Seizure history": r"\bseizure|\bepilep|\bconvuls",
    "Recent head trauma": r"\bhead\s+(injury|trauma|strike)\b|\bhit\s+(his|her|their)\s+head\b|\bconcussion\b",
}
