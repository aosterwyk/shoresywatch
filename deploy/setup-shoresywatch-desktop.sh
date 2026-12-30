#!/bin/bash
# Adds a "Shoresy Watch" desktop shortcut and opens it full screen at desktop login.
# Run on the machine with the screen, as your normal user (not with sudo):
#   bash setup-shoresywatch-desktop.sh                 set up
#   bash setup-shoresywatch-desktop.sh URL             set up for an app on another machine
#   bash setup-shoresywatch-desktop.sh --remove        undo
set -euo pipefail

if [ "$(id -u)" = 0 ]; then
  echo "Run this as your normal user, without sudo." >&2
  exit 1
fi

LAUNCHER="$HOME/.local/bin/shoresywatch-screen.sh"
DESKTOP_DIR=$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")
SHORTCUT="$DESKTOP_DIR/shoresywatch.desktop"
AUTOSTART="$HOME/.config/autostart/shoresywatch.desktop"

if [ "${1:-}" = "--remove" ]; then
  rm -f "$LAUNCHER" "$SHORTCUT" "$AUTOSTART"
  echo "Removed the shortcut and autostart."
  exit 0
fi

URL=${1:-http://localhost:8787/wall}
if [[ ! $URL =~ ^https?://[A-Za-z0-9._:/?=-]+$ ]]; then
  echo "That does not look like a web address: $URL" >&2
  exit 1
fi

BROWSER=$(command -v chromium || command -v chromium-browser || true)
if [ -z "$BROWSER" ]; then
  echo "Chromium is not installed. Install it with: sudo apt install chromium" >&2
  exit 1
fi

# An earlier kiosk setup left lines in .bash_profile that take over the screen.
if [ -f "$HOME/.bash_profile" ]; then
  sed -i '/^# Shores[A-Za-z ]* kiosk/,/^fi$/d' "$HOME/.bash_profile"
fi

mkdir -p "$(dirname "$LAUNCHER")" "$DESKTOP_DIR" "$(dirname "$AUTOSTART")"

cat > "$LAUNCHER" <<LAUNCH
#!/bin/bash
# Waits for Shoresy Watch to answer (it may still be starting), then opens it full screen.
for _ in \$(seq 60); do
  curl -fs -o /dev/null "$URL" && break
  sleep 2
done
exec "$BROWSER" --start-fullscreen --no-first-run --password-store=basic --hide-crash-restore-bubble \\
  --user-data-dir="\$HOME/.config/shoresywatch-browser" "$URL"
LAUNCH
chmod +x "$LAUNCHER"

cat > "$SHORTCUT" <<ENTRY
[Desktop Entry]
Type=Application
Name=Shoresy Watch
Exec="$LAUNCHER"
Terminal=false
ENTRY
chmod +x "$SHORTCUT"
cp "$SHORTCUT" "$AUTOSTART"

echo "Created $SHORTCUT"
echo "Shoresy Watch will open full screen at desktop login. Ctrl+W closes it, F11 leaves full screen."

case $URL in
  http://localhost:*)
    if ! systemctl is-enabled --quiet shoresywatch 2>/dev/null; then
      echo "Note: the shoresywatch service is not set to start at boot. Run: sudo systemctl enable --now shoresywatch"
    fi
    ;;
esac
