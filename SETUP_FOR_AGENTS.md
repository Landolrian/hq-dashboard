# Setup for a new owner and their AI agent

Start with the README. The browser-only cloud mode needs the owner's own Cloudflare account and deployed Worker, not a Mac or Apple developer account. Run the first-visit wizard immediately; the first person to set the admin passcode owns that Worker. Never use credentials, bundle IDs, endpoints, game data, or signing assets from another owner. Never ask for secrets in chat. Review the repository for owner-specific values before making a public copy or installing the Mac helper; existing historical configuration and examples are not a safe template.

## Cloud and Windows

Use the root `wrangler.toml`, which binds the SQLite Durable Object and schedules the five-minute cron without required deploy-time secrets. On Windows use PowerShell-native commands if commands are necessary; the Cloudflare Deploy button and wizard require no local shell. Add the tracker only to a site the owner controls. Store Stripe and RUN secrets in the wizard, not source control. Cloud dashboard settings and data live in the owner's Durable Object. Local PIN is browser-specific and is not server authentication. For notifications on iOS, add the page to the Home Screen and enable them there. Test with `?demo`, which uses fake data.

Cloud stats work on Windows now. A Windows helper and terminal control are a future phase and are not implemented. RUN request formats and connector interoperability need live validation; see README and `docs/RUN_SHORTCUT.md`.

## Full Mac mode

This is an advanced, separate path. The owner needs their own Mac, own Cloudflare Worker and private credentials. Inspect `mac-helper`, `tools/setup.sh`, and all configuration before running anything; scripts and legacy defaults may still contain values specific to the original installation. Replace those values and review project-specific assistant intents and alert rules. Create a private `config/dashboard.config.json` based on the fields the helper actually needs, using the owner's own projects and private key file paths; `config.example.json` is a starting illustration, not a complete Mac configuration. Do not commit credentials. Configure the helper's MAC_TOKEN and pairing according to the scripts after reviewing them. The local-site relay is a separate Worker and must also belong to the owner. Remote Mac commands can execute code; use at your own risk.

For a native app, either use a public TestFlight invitation once one exists, or create and sign a build with the owner's own Apple developer account, unique bundle and app-group identifiers, and App Store Connect setup. Do not reuse anyone else's Apple team, app record, or signing key. The current native app has not been adapted to the cloud pairing code; the cloud web app is the supported preview path. Full Mac pairing is separate.

## Verification

Run `node worker/test/cloud-unit.cjs` for isolated in-process checks. Where loopback is permitted, the coordinator can run `node worker/test/cloud.cjs` for local Wrangler integration. A dry run from the root with the installed Wrangler validates bundling without deployment. Do not deploy into an existing account without the owner's authorization. Validate on real devices before claiming Home Screen push or native behavior works.
