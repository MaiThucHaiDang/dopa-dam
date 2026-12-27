#!/usr/bin/env bash
# Quick checks on Linux, where Apple's frameworks do not exist: the core's tests, the Settings name collision and a
# syntax check of every Swift file of the app and the widget extension. Type-checking the app itself against stub
# frameworks was dropped with the dam screens (Canvas, TimelineView, ActivityKit, WidgetKit): the macOS workflow
# is the real compiler. Needs a Swift toolchain on PATH.
set -euo pipefail

NATIVE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="$(cd "$NATIVE/../.." && pwd)"

echo "== DopaDamCore: build and test"
DOPADAM_VECTORS="$ROOT/shared/test-vectors" swift test --package-path "$NATIVE/DopaDamCore"

echo "== name collisions: DopaDamCore.Settings vs SwiftUI.Settings"
# On iOS, SwiftUI declares a Settings scene type too; the core's type must always be written DopaDamCore.Settings.
if grep -rnE '(^|[^A-Za-z0-9_.])Settings\b' "$NATIVE/DopaDam" --include='*.swift' | grep -v '^[^:]*:[0-9]*: *//'; then
  echo "error: bare 'Settings' in the app; write DopaDamCore.Settings"; exit 1
fi

echo "== syntax check"
find "$NATIVE/DopaDam" "$NATIVE/DopaDamWidgets" "$NATIVE/Shared" -name '*.swift' -print0 | xargs -0 swiftc -frontend -parse
echo "OK"
