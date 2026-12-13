#!/usr/bin/env bash
# End-to-end smoke test against a running docker compose stack, through nginx.
#
#   docker compose up -d --build
#   scripts/smoke_test.sh                     # uses http://localhost:${HTTP_PORT:-8080}
#
# Environment:
#   COMPOSE_PROJECT   compose project name (default: compose's own default)
#   BASE_URL          UI/API origin (default http://localhost:${HTTP_PORT:-8080})
#   SMOKE_TIMEOUT     seconds to wait for each document to finish (default 600)
#
# Creates throwaway users (smoke-*@example.com), uploads a SCANNED image (no embedded
# text, so PaddleOCR must run) and a digital PDF, waits for the Celery worker to finish
# both, then exercises review claims, soft delete and the audit trail. Exits non-zero
# on the first failed check.
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:${HTTP_PORT:-8080}}"
TIMEOUT="${SMOKE_TIMEOUT:-600}"
COMPOSE=(docker compose)
if [[ -n "${COMPOSE_PROJECT:-}" ]]; then COMPOSE+=(-p "$COMPOSE_PROJECT"); fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PASSWORD="Smoke-$(openssl rand -hex 12)"
RUN_ID="$(date +%s)"

fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok   $*"; }
json() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }

# Every state-changing request sends the CSRF header taken from the session's cookie jar.
csrf_of() { awk '$6=="csrf_token"{print $7}' "$1" 2>/dev/null | tail -1; }
api() {  # api <jar> <curl args...>
  local jar="$1"; shift
  curl -sS -b "$jar" -c "$jar" -H "X-CSRF-Token: $(csrf_of "$jar")" "$@"
}

echo "== Smoke test against $BASE_URL"

# --- 1. Throwaway users ------------------------------------------------------------
"${COMPOSE[@]}" exec -T -e SMOKE_PASSWORD="$PASSWORD" -e RUN_ID="$RUN_ID" api python - <<'EOF'
import os
from app.database import SessionLocal
from app.models.user import User, UserRole
from app.core.security import get_password_hash
db = SessionLocal()
pw = get_password_hash(os.environ["SMOKE_PASSWORD"])
run = os.environ["RUN_ID"]
for name, role in [("nurse", UserRole.NURSE), ("nurse2", UserRole.NURSE), ("compliance", UserRole.COMPLIANCE)]:
    db.add(User(email=f"smoke-{name}-{run}@example.com", role=role, password_hash=pw))
db.commit()
EOF
ok "created smoke users"

login() {  # login <name> <jar>
  local code
  code=$(curl -sS -c "$2" -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
    -d "{\"email\":\"smoke-$1-$RUN_ID@example.com\",\"password\":\"$PASSWORD\"}" "$BASE_URL/api/v1/auth/login")
  [[ "$code" == 200 ]] || fail "login $1 returned $code"
}
login nurse "$WORK/nurse.jar"; login nurse2 "$WORK/nurse2.jar"; login compliance "$WORK/comp.jar"
ok "login through nginx (cookie session)"

# --- 2. Test documents (generated inside the image, which has PIL/reportlab) ----------
"${COMPOSE[@]}" exec -T api python - <<'EOF'
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.pdfgen import canvas
lines = ["DISCHARGE SUMMARY", "Patient Name: Jane Scanned", "Date of Birth: 1980-04-12",
         "Diagnosis: Type 2 diabetes mellitus", "Medication: Metformin 500 mg twice daily",
         "Blood Pressure: 128/82 mmHg", "Attending Physician: Dr. Alan Smoke"]
try:
    font = ImageFont.truetype("DejaVuSans.ttf", 34)
except OSError:
    font = ImageFont.load_default(size=34)
img = Image.new("L", (1700, 1100), 255)
draw = ImageDraw.Draw(img)
for i, line in enumerate(lines):
    draw.text((90, 90 + i * 80), line, fill=0, font=font)
# Make it look scanned: slight rotation and blur. A raster image has no text layer.
img = img.rotate(0.8, expand=False, fillcolor=255).filter(ImageFilter.GaussianBlur(0.6))
img.save("/tmp/smoke_scan.png")
c = canvas.Canvas("/tmp/smoke_digital.pdf")
for i, line in enumerate(lines):
    c.drawString(72, 760 - i * 20, line.replace("Jane Scanned", "Jane Digital"))
c.save()
EOF
"${COMPOSE[@]}" cp api:/tmp/smoke_scan.png "$WORK/smoke_scan.png" >/dev/null
"${COMPOSE[@]}" cp api:/tmp/smoke_digital.pdf "$WORK/smoke_digital.pdf" >/dev/null

upload() {  # upload <file> <mime> → document id
  api "$WORK/nurse.jar" -F "files=@$1;type=$2" "$BASE_URL/api/v1/documents/upload" \
    | json "d['accepted'][0]['document_id']"
}
SCAN_ID=$(upload "$WORK/smoke_scan.png" image/png) || fail "scanned upload rejected"
PDF_ID=$(upload "$WORK/smoke_digital.pdf" application/pdf) || fail "pdf upload rejected"
ok "uploaded scanned PNG ($SCAN_ID) and digital PDF ($PDF_ID)"

# --- 3. Wait for the worker ----------------------------------------------------------
wait_done() {  # wait_done <id> → final status
  local deadline=$(( $(date +%s) + TIMEOUT )) status=""
  while (( $(date +%s) < deadline )); do
    status=$(api "$WORK/nurse.jar" "$BASE_URL/api/v1/documents/$1/job-status" | json "d['status']")
    case "$status" in extracted|unlinked|committed|failed|pending_review) echo "$status"; return;; esac
    sleep 3
  done
  echo "timeout:$status"
}
for id in "$SCAN_ID" "$PDF_ID"; do
  st=$(wait_done "$id")
  [[ "$st" == extracted || "$st" == unlinked ]] || fail "document $id ended in '$st'"
  n=$(api "$WORK/nurse.jar" "$BASE_URL/api/v1/documents/$id/fields" \
      | json "sum(1 for f in d['field_records'] if f.get('raw_value') not in (None, '', {}, []))")
  (( n >= 2 )) || fail "document $id produced only $n non-empty fields (OCR/extraction not working)"
  ok "document $id processed by worker → $st with $n extracted fields"
done

# --- 4. Review claim / conflict / decision -------------------------------------------
ITEMS=$(api "$WORK/nurse.jar" "$BASE_URL/api/v1/review/pending?document_id=$SCAN_ID&page_size=100")
# Confident fields auto-pass into the record; at minimum the unlinked document's
# patient_assignment decision is waiting for a human.
RID=$(echo "$ITEMS" | json "d['items'][0]['id']") || fail "no review items for scanned document"
echo "     review queue for scanned document: $(echo "$ITEMS" | json "', '.join(i['field_name'] for i in d['items'])")"
code() { api "$1" -o /dev/null -w '%{http_code}' "${@:2}"; }
[[ $(code "$WORK/nurse.jar" -X POST "$BASE_URL/api/v1/review/documents/$SCAN_ID/claim") == 200 ]] || fail "claim"
[[ $(code "$WORK/nurse2.jar" -X POST "$BASE_URL/api/v1/review/documents/$SCAN_ID/claim") == 409 ]] || fail "second claim not 409"
[[ $(code "$WORK/nurse2.jar" -X PATCH -H 'Content-Type: application/json' -d '{"action":"reject"}' "$BASE_URL/api/v1/review/pending/$RID") == 409 ]] || fail "foreign decision not 409"
[[ $(code "$WORK/nurse.jar" -X PATCH -H 'Content-Type: application/json' -d '{"action":"reject"}' "$BASE_URL/api/v1/review/pending/$RID") == 200 ]] || fail "owner decision"
ok "review claim, conflict (409) and decision"

# --- 5. Soft delete + audit ----------------------------------------------------------
[[ $(code "$WORK/nurse.jar" -X DELETE "$BASE_URL/api/v1/documents/$PDF_ID") == 200 ]] || fail "delete"
[[ $(code "$WORK/nurse.jar" "$BASE_URL/api/v1/documents/$PDF_ID") == 404 ]] || fail "deleted document still visible"
ACTIONS=$(api "$WORK/comp.jar" "$BASE_URL/api/v1/audit-log?limit=500" | json "' '.join(sorted({e['action_type'] for e in d}))")
for a in document_uploaded document_extracted review_claimed review_reject document_deleted; do
  [[ " $ACTIONS " == *" $a "* ]] || fail "audit log missing $a"
done
ok "soft delete and audit trail"

# --- 6. SPA + health -------------------------------------------------------------------
[[ $(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/patients/x/dashboard") == 200 ]] || fail "SPA deep link"
mode=$(curl -s "$BASE_URL/api/v1/health/queue" | json "d['mode']")
[[ "$mode" == broker ]] || fail "queue mode is '$mode', expected broker"
ok "SPA deep link and broker-mode queue"

echo "== PASS"
