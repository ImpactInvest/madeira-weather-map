#!/usr/bin/env bash
# Run the UI checks in WebKit, the engine inside Safari, on a phone- and a laptop-sized window.
#   npm run test:safari                 both devices
#   npm run test:safari -- --only phone one device
#   npm run test:safari -- --shots /tmp/safari   also save a screenshot of every state
#   bash scripts/safari_test.sh --gestures       the gesture checks (test/ui/webkit/gestures.py)
#   bash scripts/safari_test.sh --setup          only install what is needed
# Installs what it needs the first time (Ubuntu or Debian: WebKitGTK's WebDriver, a virtual screen, Selenium).
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v WebKitWebDriver >/dev/null || ! command -v xvfb-run >/dev/null; then
  echo "Installing WebKitGTK WebDriver and Xvfb (once)..."
  SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
  $SUDO apt-get update -q && DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y -q webkit2gtk-driver xvfb libgl1-mesa-dri
fi
python3 -c "import selenium" 2>/dev/null || pip install -q selenium
case "${1:-}" in
  --setup) exit 0 ;;
  --gestures) shift; exec xvfb-run -a -s "-screen 0 1600x1000x24" python3 test/ui/webkit/gestures.py "$@" ;;
esac
exec xvfb-run -a -s "-screen 0 1600x1000x24" python3 test/ui/webkit/run.py "$@"
