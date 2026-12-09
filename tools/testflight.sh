#!/bin/bash
# Archive + upload a TestFlight build. Usage: tools/testflight.sh <buildNumber>
# Needs: the App Store Connect app record for the bundle id (made by hand once).
set -euo pipefail
cd "$(dirname "$0")/.."
B=${1:?build number}
if pgrep -fl "rundot|release.sh|exportArchive" >/dev/null; then echo "Another upload is running; try later."; exit 1; fi
cfg() { node -e "const c=require('./config/dashboard.config.json');console.log($1)"; }
KEYID=$(cfg c.appStoreConnect.apiKeyId); ISS=$(cfg c.appStoreConnect.issuerId); KEY=$(cfg "c.appStoreConnect.apiKeyFile.replace('~',require('os').homedir())"); TEAM=$(cfg c.appleTeamId)
tools/make-ios.sh "$B"
mkdir -p tmp
AUTH=(-authenticationKeyPath "$KEY" -authenticationKeyID "$KEYID" -authenticationKeyIssuerID "$ISS")
nice -n 19 xcodebuild -project ios/Dashboard.xcodeproj -scheme Dashboard -configuration Release -destination generic/platform=iOS \
  -archivePath tmp/Dashboard-$B.xcarchive -jobs 2 archive | grep -E "error|ARCHIVE" || true
[ -d tmp/Dashboard-$B.xcarchive ] || { echo "archive failed"; exit 1; }
cat > tmp/upload.plist <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string><key>destination</key><string>upload</string>
<key>teamID</key><string>$TEAM</string><key>signingStyle</key><string>manual</string>
<key>provisioningProfiles</key><dict><key>$(cfg c.bundleId)</key><string>$(cfg c.appName) App Store</string><key>$(cfg c.bundleId).widget</key><string>$(cfg c.appName) Widget App Store</string></dict>
<key>manageAppVersionAndBuildNumber</key><false/><key>uploadSymbols</key><true/>
</dict></plist>
PL
xcodebuild -exportArchive -archivePath tmp/Dashboard-$B.xcarchive -exportOptionsPlist tmp/upload.plist -exportPath tmp/export-$B -allowProvisioningUpdates "${AUTH[@]}" 2>&1 | grep -E "error|EXPORT|Upload" || true
