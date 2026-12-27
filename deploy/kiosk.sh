#!/bin/bash
# The whole graphical session: one full-screen browser showing the wall. Started by startx.
URL=${1:-http://localhost:8787/wall}

# Never blank or power down the screen.
xset s off
xset s noblank
xset -dpms

BROWSER=$(command -v chromium-browser || command -v chromium || command -v google-chrome)

# Wait for the app to answer, so the screen does not come up on an error page.
until curl -fs -o /dev/null "$URL"; do sleep 2; done

# There is no window manager, so give the window the size of the screen.
SIZE=$(xrandr | sed -n 's/.*current \([0-9]*\) x \([0-9]*\).*/\1,\2/p')

# If the browser ever exits, start it again.
while true; do
  "$BROWSER" --kiosk --incognito --noerrdialogs --disable-infobars --no-first-run \
    --check-for-update-interval=31536000 --window-position=0,0 --window-size="${SIZE:-1920,1080}" "$URL"
  sleep 5
done
