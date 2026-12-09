#!/bin/bash
# One-time setup on the Mac: worker deploy + secret, helper install, phone pairing code.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p ~/.phone-dashboard/keys && chmod 700 ~/.phone-dashboard ~/.phone-dashboard/keys
T=~/.phone-dashboard/keys/mac-token.txt
[ -s "$T" ] || { openssl rand -hex 32 > "$T"; chmod 600 "$T"; }
NAME=$(node -e "console.log(require('./config/dashboard.config.json').worker.name)")
BUNDLE=$(node -e "console.log(require('./config/dashboard.config.json').bundleId)")
TEAM=$(node -e "console.log(require('./config/dashboard.config.json').appleTeamId)")
(cd worker && npx wrangler deploy --name "$NAME" --var BUNDLE_ID:"$BUNDLE" --var APNS_TEAM_ID:"$TEAM" --var OWNER_TZ:"$(readlink /etc/localtime | sed 's|.*zoneinfo/||')" --var DEFAULT_GAME:"$(node -e "console.log(require('./config/dashboard.config.json').stripe.defaultGame)")" --var GAME_WORDS:"$(node -e "console.log(JSON.stringify(require('./config/dashboard.config.json').stripe.gameByDescriptionWord))")" --var GAME_NAMES:"$(node -e "const c=require('./config/dashboard.config.json');console.log(JSON.stringify(Object.fromEntries(c.games.map(g=>[g.id,g.name]))))")" && npx wrangler secret put MAC_TOKEN --name "$NAME" < "$T")
tools/install-helper.sh
node mac-helper/helper.mjs pair
