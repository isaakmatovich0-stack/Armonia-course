# Transcription Suite content guide

The suite is at `/transcription/`. Use the **Transcription Suite** tab in Armonía Admin to edit images, products, the featured piece, and videos. Save all changes to publish. The authenticated API stores the configuration in the existing `site_content` table, with stale-write protection. `public/transcription/catalog.json` supplies the five coming-soon listings until the first save. If the database is unavailable, the collection shows an error instead of silently reverting to examples.

> Manual digital sales remain disabled until the production checkout prerequisites are complete. See [transcription sales setup](transcription-sales-setup.md) for prerequisites and operational limitations.

## Compositions

Expand a listing in the admin editor to edit it, or add new entries. Give each a unique, stable `id`, `title`, `artist`, `instrument`, `description`, and `cover` URL. Set `sample` to `false` only for real pieces. Under **Transcription products → Hero record: featured arrangement**, choose the arrangement and click **Save all changes**. Under **Suite images & branding → Hero record center image (round crop)** upload or enter an image URL, then save; it fills the circular center of the record. Leave blank to use the suite logo. The record and its featured-arrangement label link to that piece’s product page, not directly to checkout. The first listing is used if none is selected; with no listings, the record links to the collection and the label stays hidden. This does not enable checkout or change availability. Internally, `featuredId` matches the selected piece ID. Visitors can search by title, artist, instrument, or description. Put cover images you have permission to use in `public/transcription/images/` and reference them as `/transcription/images/filename.jpg`, or use an HTTPS URL.

To keep a listing published but mark it as **Coming soon**, expand it and check **Mark as coming soon**, then save. Its card and product page show the status and hide purchase options; new Stripe checkout attempts are blocked on the server too. Uncheck and save when ready; the sales settings and global checkout must also be enabled. Already-created Stripe sessions are not cancelled, and direct external checkout URLs remain accessible outside the site; disable or expire those separately if needed. No listings are marked automatically.

The product page shows the package list and summary. Use **What is included** in the admin editor to enter one item per line; use **Summary** for the bottom paragraph. Popurri Boleros has the provided default list until edited. The other packages remain blank until supplied. These fields do not affect the checkout price, which is managed separately under **Manage sales & orders**. No complete paid score should be placed in public storage.

## Contact and saved pieces

The request form includes complexity, approximate length, and instruments/parts. Prices are individually quoted rather than promised in advance. It opens a pre-addressed email in the visitor's email app; it does not transmit a message itself. Visitors must send it in their email app. A direct email address is shown as a fallback. Saved pieces are stored locally in the visitor's browser and are not an account, shopping cart, or order. The site cannot guarantee email delivery.

The editorial instrument image is AI-generated and is illustrative, not an actual album cover or recording. Replace the sample images and entries with approved real assets before presenting the catalog as real inventory.

## Motion and embedded videos

The site includes an illustrated screening-room placeholder and background imagery. The stage and instrument editorial images are AI-generated illustrations, not actual venues or performances. The motion control pauses decorative animations and background video; the site also respects the device's reduced-motion preference.

In the admin image and video sections (stored in the `media` object):

- `screeningYoutubeUrl` accepts a YouTube HTTPS URL (watch, youtu.be, shorts, live, or embed) or an 11-character YouTube video ID. Add `screeningTitle` and `screeningDescription` for the main screening room. The YouTube player is loaded only after the visitor presses play.
- `heroBackgroundImage` and `screeningBackgroundImage` accept site-relative or HTTPS image URLs to replace the illustrative backgrounds.
- `heroBackgroundVideo` accepts an HTTPS URL or a site-relative URL to a video file (such as an MP4). It is decorative, muted, and looping; autoplay may be blocked by the browser and reduced-motion visitors see the image fallback. Do not put a YouTube page URL here. Keep video sizes reasonable and use media you are authorized to publish.

Each score has a shareable URL `/transcription/?piece=<id>` with related listings. `youtubeUrl` sets its recording in the screening room. Hover or focus a score sleeve to reveal its draggable record; choosing Listen on a card is the keyboard/touch alternative. Choosing a different record stops the previous iframe. Without a valid video, the player displays “Recording coming soon.” YouTube embedding can be disabled by its owner; verify recordings on the deployed site.


Images uploaded through admin use the existing public `site-images` bucket and are limited to 3 MB per image in this editor. Uploading alone does not publish a change: click Save all changes. Uploaded files remain in storage after replacing/removing them. The editor supports URLs for videos and public preview files; it does not upload video files or protect paid downloads. Concurrent admin saves are checked against the last loaded version, so reload if you receive a conflict. The public catalog is only available when the configured database is reachable.

The hero trumpet and vihuela image is AI-generated illustrative artwork, not a claim about any specific instrument or musician. The José Hernández quote is linked to its source. The five existing price labels are display-only until independently enabled through the sales setup; the site does not automatically send a PDF for manual orders.

## Quote-band imagery

The quote band uses cropped panels of the official Mariachi Sol de México de José Hernández EPK photograph, credited with a link to the [press kit](https://www.mariachisoldemexico.com/epk). The site owner confirmed permission to use the press-kit photos on the storefront. The quotation remains separately sourced to ABC7.

In the Transcription Suite admin, open **Suite images & branding → Mariachi Sol de México quote photos** to replace the four panels independently using uploads or HTTPS/image paths. Save all changes to publish; blank fields restore the corresponding original press-kit crop. Replacement images are centered and cropped to fill the panels, and the fourth panel is hidden on smaller screens. The original press-kit credit stays visible while any original panel remains; for replacements, add a credit and HTTPS source link when required. Use only photographs you have permission to publish. The quotation and its separate source are unchanged.
