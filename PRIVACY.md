# Privacy

HQ (the app) has no accounts, no ads, and no analytics or tracking of its own.

- The app talks only to the worker you pair it with (your own Cloudflare Worker, or the Mac helper you set up). We (the app's maker) never receive your data.
- Your pairing keys and session are stored in the iPhone Keychain on your device.
- The optional camera permission is used only to scan a pairing QR code. Images are not stored or sent.
- The optional notification permission is used for alerts such as sales or a site going down, sent from your own worker.
- The website tracker (`t.js`) that you can add to your own games stores daily counts and a salted hash of a random device id, plus rounded location (country, city) and source. It stores no IP addresses and sets no cookies.
- Demo mode uses made-up data on the device.

To delete everything, remove the worker from the app (Settings) and delete your Cloudflare Worker.

Questions: open an issue at https://github.com/Landolrian/hq-dashboard/issues
