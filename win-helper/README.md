# Windows helper: early preview

This helper has **not been tested on a real Windows machine**. Stats and terminal control are an early preview. It connects to your own cloud dashboard over HTTPS; it does not accept inbound connections. It lists listening ports but does not yet provide the Mac local-site browser/proxy. CPU load is the average since boot, not an instantaneous sample. Codex data comes from local session logs and may be incomplete. Claude limits are included only when `~/.phone-dashboard/claude-limits.json` exists.

## Install (PowerShell)

1. Install Node.js 20 or newer and install the Codex and/or Claude command-line tools. Ensure `node`, `codex.cmd` and/or `claude.cmd` are on your user PATH at logon.
2. Open your cloud dashboard, choose **Connect a computer**, then **Create helper credentials**. Keep the worker URL, token and command signing key available for the prompts. Both credentials grant sensitive access; do not share them.
3. In PowerShell, change to this `win-helper` directory and run:

   ```powershell
   npm install
   powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
   ```

   `node-pty` is optional. If its native installation fails, stats should still work and the dashboard reports that terminal is unavailable. Building it may require the Windows C++ build tools. The task runs at your logon and restarts on failure. Keep this directory in place.
4. Return to **Connect a computer** and refresh. For control from another trusted browser, enter the command signing key there. It is retained only for that browser session.

The helper stores its credentials in `%USERPROFILE%\.hq\helper.json`. Protect the Windows account and that file with appropriate Windows file permissions. Creating new credentials invalidates the old helper token and clears its pending commands; update or remove the old local configuration before reinstalling.

To disable all remote commands immediately, create the kill switch on the PC:

```powershell
New-Item -ItemType File -Force "$env:USERPROFILE\.hq\REMOTE_OFF"
```

Delete this file to restore command execution. Stats continue to be sent while it exists. Commands are signed by the browser with the separate key and verified locally, with timestamps and a persistent replay record. The cloud worker can see terminal output and command contents, but it does not receive the signing key. Cloud account access and the helper token remain sensitive; only connect trusted devices.

To uninstall the scheduled task:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1
```

The task removal leaves `%USERPROFILE%\.hq` and its credentials in place; remove that folder manually if no longer needed. To test the portable parsers and protocol from PowerShell, run `npm test`.

The terminal preview owns new sessions only; it cannot attach to existing terminal windows. Its output is a bounded plain-text approximation, not a full terminal emulator. Session state is lost on helper restart. Browser confirmation is required for each terminal command. Real Windows Task Scheduler, CLI launch, native `node-pty`, localized `netstat`, and live phone interaction still need testing.
