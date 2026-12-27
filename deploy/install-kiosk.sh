#!/bin/bash
# Makes a Raspberry Pi boot straight into the full-screen wall.
#   sudo bash /opt/shoresywatch/deploy/install-kiosk.sh
set -e
if [ "$(id -u)" != 0 ] || [ -z "$SUDO_USER" ] || [ "$SUDO_USER" = root ]; then
  echo "Run this with sudo from your normal account, such as pi." >&2
  exit 1
fi
HOME_DIR=$(getent passwd "$SUDO_USER" | cut -d: -f6)
PROFILE="$HOME_DIR/.bash_profile"

apt-get update
PACKAGES="xserver-xorg xserver-xorg-legacy xinit x11-xserver-utils libgl1-mesa-dri curl"
apt-get install -y --no-install-recommends $PACKAGES
apt-get install -y --no-install-recommends chromium-browser || apt-get install -y --no-install-recommends chromium

# A .bash_profile replaces .profile, so keep .profile being read.
if [ ! -f "$PROFILE" ]; then
  echo '[ -f ~/.profile ] && . ~/.profile' > "$PROFILE"
  chown "$SUDO_USER": "$PROFILE"
fi
# Drop the block earlier versions added under old names, or it would start first.
sed -i -e '/^# ShoresySkyWatch kiosk/,/^fi$/d' -e '/^# Shoresy Watch kiosk/,/^fi$/d' "$PROFILE"
if ! grep -q 'ShoresyWatch kiosk' "$PROFILE"; then
  cat >> "$PROFILE" <<'BLOCK'

# ShoresyWatch kiosk: on the attached screen only, never over SSH.
if [ -z "$DISPLAY" ] && [ "$(tty)" = /dev/tty1 ]; then
  startx /bin/bash /opt/shoresywatch/deploy/kiosk.sh -- -nocursor
fi
BLOCK
fi

# Log that account in on the attached screen at boot.
raspi-config nonint do_boot_behaviour B2

echo "Done. Restart the Pi with: sudo reboot"
