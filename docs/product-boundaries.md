# Product Boundaries

## Administrative assistant, not a medical device
The platform organizes clinical documents, extracts operational data, and answers questions from documents and hospital policy. **It is not a medical device.** It does not diagnose or recommend treatment:

* Notes and dashboard labels are checked for diagnostic language (the AC-3 compliance guardrail). Matching notes are rejected.
* Patient Q&A answers only from the patient's own documents, with verified citations. With no supporting evidence it says that no grounded answer was found.
* Do not use it for emergencies or real-time monitoring.

## Human in the loop
* Every extracted field below the confidence threshold (`CONFIDENCE_THRESHOLD`, default 0.80, adjustable by an admin) goes to the review queue. So does any field flagged illegible, and any document without a patient.
* Only a **nurse** can approve or reject review items. Doctors and admins can view the queue.
* Nothing uncertain reaches the canonical patient record without that decision.
* Documents from which no text can be extracted end in `pending_review` for manual handling.

## Synthetic data only
The repository contains no real patient data. `backend/scripts/seed_all_demo_data.py` generates a reproducible synthetic dataset (fixed random seed). Never commit real documents, exports or databases. `uploads/`, vector stores, eval reports and `*.db` files are gitignored for this reason.
