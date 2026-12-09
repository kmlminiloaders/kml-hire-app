# KML artwork and installed app icons

The owner supplied a 2048 × 1365 PNG showing the KML wordmark, mountain, loader and phone number. Its SHA-256 is `3861b5525913b6ccce2467f45d5a7cbd50e8028cf08e51d170a78e6ae1089bc0`. The customer artwork is an optimized copy of that image. The icon files use crops from the same artwork, with the genuine KML letters retained at small sizes. The supplied image has the phone number as its caption. The separate WET OR DRY HIRE wording on invoices and receipts is retained.

Both app versions reference the versioned branding assets in `brand/1e53b837d4c3/`. The Worker serves the same bytes for its private app, public quotes and email image URLs. Printed quotes embed the image directly. Invoices, receipts and inspection reports embed the image in the PDF, so the branding works when the file is opened offline. Customer emails retain their text and link content and use image alt text when remote images are unavailable.

The private app publishes a standalone web manifest. Android and desktop use 192 and 512 px PNG icons, with a separate maskable 512 px icon. Apple home screens use a 180 px touch icon. Browser tabs have a 32 px PNG and a multi-size ICO. The app uses versioned URLs for the images and links the manifest with the same version. Older private favicon and icon URLs redirect without caching. A shortcut with artwork cached by the operating system may need to be removed and added again if it still shows the previous icon after the approved release.

## Refresh an existing Android icon

1. Open KML on the phone, save any open form and wait for its **Saved** or **Cloud synced** status before closing it. Finish any in-progress signature while the form is still open.
2. Connect to Wi‑Fi and power. Open the existing KML app once while online, then close it from Android’s recent apps screen. Chrome checks the installed icon periodically and applies an update after app windows are closed. The new dashboard artwork can appear before the home-screen icon updates. [Chrome manifest updates](https://web.dev/articles/manifest-updates#updates_on_chrome_for_android)
3. For a separate home-screen shortcut, open the same KML address in the same Chrome profile, tap **⋮ → Add to Home screen**, and choose **Create shortcut** if it appears. Open it and confirm your records are visible. Keep the existing installation and Chrome’s site data in place. If Android offers **Remove from Home**, that option only removes the duplicate icon from the launcher. [Open KML Hire Manager](https://app.kmlminiloaders.com.au)

## Visual verification

- Used isolated dummy records to inspect the dashboard on phone and desktop, online wet and dry quotes, quote acceptance, A4 print, invoice and receipt PDFs, every page of the collection and return PDFs, and customer email previews.
- Checked the supplied wordmark in the launcher icon, favicon and Android safe circle. Chromium parsed the private app manifest and loaded the declared Android, desktop and Apple icons at their on-disk dimensions. Physical Android, Apple and desktop installation checks remain for the approved release.
- Worker tests compare versioned static bytes between the Worker and GitHub Pages and confirm that customer PDFs contain the actual artwork bytes. Existing quote, billing, authentication and document regressions run with dummy data.
- The dashboard header candidate enlarges the displayed artwork and makes the private-tool badge more compact in the private app and Pages. Checked both versions in Chromium at 320, 390, 768 and 1280 pixels. The Playwright regression also checks the header with a long customer name at 360 pixels. The installed icons and customer document artwork still use the existing versioned files.
