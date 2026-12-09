#!/bin/bash
# Generate the Xcode project from config/dashboard.config.json. Usage: tools/make-ios.sh [buildNumber]
set -euo pipefail
cd "$(dirname "$0")/.."
cfg() { node -e "const c=require('./config/dashboard.config.json');console.log($1)"; }
export DASH_BUNDLE=$(cfg c.bundleId) DASH_TEAM=$(cfg c.appleTeamId) DASH_APP_NAME="$(cfg c.appName)"
export DASH_WORKER_URL=$(cfg c.worker.url) DASH_APP_GROUP=$(cfg c.appGroup)
export DASH_BUNDLE_PREFIX=${DASH_BUNDLE%.*}
BUILD=${1:-$(cat ios/BUILD_NUMBER 2>/dev/null || echo 1)}; echo "$BUILD" > ios/BUILD_NUMBER
export DASH_BUILD=$BUILD
(cd ios && xcodegen generate --quiet)
echo "ios/Dashboard.xcodeproj ready (build $BUILD, $DASH_BUNDLE, worker $DASH_WORKER_URL)"
