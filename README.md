# HQ — your games and AI agents, on your phone

A glowing green "command center" for indie devs: live players, where they come from (3D globe), sales, site-down alerts, a little AI assistant — and, if you code on a Mac, full control of your Claude Code / Codex terminals from your phone.

> **Early preview.** The public TestFlight app link is coming (waiting on Apple review). Until then, use the web version (add it to your home screen).

Made by **Landon** — I make [Bluebird](https://playbluebird.com) and [ARMORY](https://armorygame.com).

## Quick start: copy this into your AI

Paste the whole block into Claude, ChatGPT, Codex, Claude Code — whatever you use:

```
Set up "HQ" for me from https://github.com/Landolrian/hq-dashboard.
Read README.md and SETUP_FOR_AGENTS.md first.

If you can run commands (Claude Code, Codex, etc.): do the whole setup for me.
Deploy the worker in /worker to MY free Cloudflare account (npx wrangler login,
then npx wrangler deploy; works on Mac, Windows PowerShell or Linux), open its
setup page, and help me add my games. Only stop to ask me for things only I
can do (logins, my game names, my RUN game, my Stripe key if I want sales).

If you can't run commands (a chat app, an iPad): walk me through it ONE step
at a time, wait for me after each step, in plain English, no jargon:
1) make/sign in to a free Cloudflare account, 2) deploy the worker (Cloudflare
dashboard > Workers > Create > import from this GitHub repo, or the Deploy
button in the README), 3) open my worker's link to get the setup page, 4) add
my games and copy the one-line tracker into my game's website, 5) open the
app/web app and type my pairing code.

My setup: [tell it: Mac / Windows / iPad only], my games are on [website / RUN / itch / ...].
```

## What works where

| You have | You get |
|---|---|
| Just a phone/iPad | Stats, visitors + globe, sales, site alerts, assistant (cloud mode) |
| A Mac | Everything above + phone control of your terminals, Claude/Codex usage, open your localhost sites on your phone |
| Windows | Stats now · terminal control: early, untested preview in [win-helper/](win-helper/README.md) |

Tracking is privacy-friendly: no IP addresses stored, approximate city only.

## Heads up
Mac mode lets your phone control your computer. It's locked to your paired phone (signed commands, Face ID, a kill switch), but use it at your own risk.

## Support
If this helps you, tips are hugely appreciated: **[Venmo @LandonHopkins1](https://venmo.com/u/LandonHopkins1)** 💚

MIT licensed.
