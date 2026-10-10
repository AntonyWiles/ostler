#!/bin/sh
# Runs Playwright on a headless Linux machine (CI or a container). Electron needs
# a display, and safeStorage needs an unlocked Secret Service keyring, or Nexus
# rightly refuses to save API keys. This gives the run a private session bus, a
# throwaway keyring in a temporary folder (never the user's own), and a virtual
# display.
#
# Needs: xvfb, dbus, gnome-keyring (apt install xvfb dbus-x11 gnome-keyring).
set -eu
keyring_home=$(mktemp -d)
trap 'rm -rf -- "$keyring_home"' EXIT
XDG_DATA_HOME=$keyring_home dbus-run-session -- sh -c '
  echo nexus-e2e | gnome-keyring-daemon --unlock --components=secrets >/dev/null
  exec xvfb-run -a npx playwright test "$@"
' e2e-linux "$@"
