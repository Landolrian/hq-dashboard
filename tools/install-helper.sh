#!/bin/bash
# Install (or restart) the Mac helper as a launchd agent: starts at login, restarts if it stops, runs at nice 19.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"; NODE="$(command -v node)"
LABEL=com.phone-dashboard.helper; PL="$HOME/Library/LaunchAgents/$LABEL.plist"
# If ~/Library/LaunchAgents is not writable (root-owned on some Macs), load from ~/.phone-dashboard instead.
# That runs now but is not reloaded after a restart until: sudo chown $USER ~/Library/LaunchAgents && tools/install-helper.sh
if ! { [ -w "$HOME/Library/LaunchAgents" ] || mkdir -p "$HOME/Library/LaunchAgents" 2>/dev/null && [ -w "$HOME/Library/LaunchAgents" ]; }; then
  PL="$HOME/.phone-dashboard/$LABEL.plist"; echo "NOTE: ~/Library/LaunchAgents is not writable; helper will not restart after a reboot until you run: sudo chown $USER ~/Library/LaunchAgents && $0"
fi
mkdir -p "$HOME/.phone-dashboard"
cat > "$PL" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>--max-old-space-size=192</string><string>$DIR/mac-helper/helper.mjs</string><string>run</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$(dirname "$NODE"):$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>WorkingDirectory</key><string>$HOME</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>Nice</key><integer>19</integer>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>$HOME/.phone-dashboard/helper.log</string>
  <key>StandardErrorPath</key><string>$HOME/.phone-dashboard/helper.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PL"
echo "Helper running (log: ~/.phone-dashboard/helper.log). Stop it: launchctl bootout gui/$(id -u)/$LABEL"
