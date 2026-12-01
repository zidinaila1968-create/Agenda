#!/usr/bin/env bash
# Pure JVM tests. These do not replace an Android device or emulator test.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
javac -encoding UTF-8 -source 8 -target 8 -d "$WORK" \
  "$ROOT/android/app/src/main/java/tn/mesconges/app/PendingExport.java" \
  "$ROOT/android/tests/PendingExportTest.java"
java -cp "$WORK" tn.mesconges.app.PendingExportTest
