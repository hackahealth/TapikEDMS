#!/bin/bash
# End-to-end tests (Playwright + Chromium). Usage: bash tests/e2e/run.sh [test-name ...]
# Each test runs against a fresh copy of the app on port 8800 with admin password Admin#12345.
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${OUT:-/tmp/tapik-e2e}"; mkdir -p "$OUT"
printf '%%PDF-1.4\n%%test\n' > "$OUT/drawing.pdf"; cp "$OUT/drawing.pdf" "$OUT/cmt.pdf"
TESTS="${@:-portal_basic tests_ipc_perms_smtp pricing_models numbering_tasks_finance}"
for t in $TESTS; do
  PID=$(lsof -t -iTCP:8800 -sTCP:LISTEN 2>/dev/null | head -1 || true); [ -n "$PID" ] && kill $PID && sleep 1
  rm -rf "$OUT/app" && mkdir -p "$OUT/app" && (cd "$ROOT" && tar --exclude=./data --exclude=./.git -cf - .) | tar -xf - -C "$OUT/app"
  (cd "$OUT/app" && PORT=8800 ADMIN_PASSWORD='Admin#12345' TZ=Asia/Tehran nohup node server/server.js > "$OUT/server.log" 2>&1 &)
  sleep 2; echo "=== $t"; python3 "$ROOT/tests/e2e/$t.py" "$OUT" 2>&1 | tail -25
done
PID=$(lsof -t -iTCP:8800 -sTCP:LISTEN 2>/dev/null | head -1 || true); [ -n "$PID" ] && kill $PID
