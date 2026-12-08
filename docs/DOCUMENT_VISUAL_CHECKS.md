# Customer document branding checks

Use the supplied brighter **WET OR DRY HIRE** artwork as the image source when the owner provides it. Keep its proportions and details. Use this visual check before asking for approval to deploy the branding change.

| Surface | Visual checks |
| --- | --- |
| App header, dashboard and browser tab | Open the private app at phone and desktop widths. Check the supplied artwork, title and favicon. Inspect the saved tab at small sizes. Check the legacy Pages entry point for outdated references. |
| Installed app icons | Verify the private app manifest resolves and contains appropriately sized PNG icons for Android and desktop, including a maskable variant. Check the PNG Apple touch icon and the icon at small launcher sizes. Verify the actual install on available devices. |
| Customer quote and acceptance page | Open a dry and wet quote in browser phone and desktop views. Check the artwork, total, applicable terms, action visibility and long job descriptions. Verify that wet-hire hourly calculations stay private. |
| Saved and printed quote | Preview dry and wet quotes on A4. Check image quality, scaling, margins, page breaks, totals and terms. Include one quote with enough content to span pages. |
| Invoice and payment receipt PDFs | Open attachments at normal size and on a narrow device. Check artwork and contrast, document number, prices, payment details, and pickup and return times on a dry-hire invoice. Verify that long names and missing optional values fit. |
| Collection, safety induction and return inspection PDFs | Render all pages from synthetic signed and returned records. Check the artwork, repeated headings, page breaks, dates, hour meters, bond amounts and signature placement. Use only synthetic signatures and records. |
| Customer emails | Render supported quote, acceptance, invoice, receipt, collection and return messages from the test outbox. Check how message headings and visible artwork display, including when remote images are blocked. Open every attached PDF and compare it with the saved version. |

Retain visual evidence with the release review using only dummy information. Record the tested views and any differences in image support between email clients. Verify that historical document numbers, accepted terms and financial values still match the saved records. [Testing runbook](TESTING.md)

Use versioned branding asset paths and update both app entry points to the new paths. Compare a clean install with an existing install after release. An icon cached by the operating system may need to be removed and added again if it does not refresh. The repository currently contains one legacy SVG. The private Worker serves its own older icon, and only the legacy Pages app links a manifest.
