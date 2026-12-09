# Import RUN data from an iOS Shortcut

The RUN export request shape and deploy-key analytics access have not been verified against a live service. If automated pulls fail, export the `daily_activity_30d` report as CSV using a RUN client that can access your game, then import the CSV on the dashboard's game edit screen. Do not put a RUN key into a shared Shortcut.

To automate the upload in Shortcuts: use **Get Contents of File** to read your exported CSV as text, **Text** for the game slug, and **Dictionary** with `game` and `csv`. Use **Get Contents of URL** to POST that dictionary as JSON to `https://YOUR-WORKER/api/cloud/run-csv`, with `Authorization: Bearer YOUR-SESSION-TOKEN`. Keep the session token private; it expires for admin sessions. A paired device session can be revoked from the dashboard. Never include the token in a Shortcut you share.
