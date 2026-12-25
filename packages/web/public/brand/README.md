# Brand assets

The logo in `source/aon-role-bot-logo.png` is the **preliminary** AoN Role Bot logo (not a final brand asset).

To change it later, **replace that one file** (square PNG, at least 1024 px) and run, from the repository root:

    python3 scripts/make-brand-assets.py

The script regenerates every variant below. If the new artwork has a different layout, adjust `EMBLEM_BOX`, `RING_*` and `TEXT_RECT`
at the top of the script (they control the text-free emblem used at small sizes).

| File | Used for |
|---|---|
| `logo-full-{1024,512,256}.png/.webp` | landing-page hero, sharing |
| `mark-{256,128,64}.png/.webp` | dashboard / landing header (emblem only, readable at small sizes) |
| `favicon.ico`, `favicon-{32,48}.png`, `apple-touch-icon.png` | browser tab / home-screen icon |
| `bot-avatar-1024.png` | upload manually in the Discord Developer Portal → Bot → Icon (Discord shows it round) |

Pages reference only `/static/brand/*`, so no HTML needs to change when the logo is replaced.

## WarEra logo (25 Dec 2026)

The assets in this folder are now the owner's approved WarEra logo, copied as-is at the sizes he supplied
(64, 128, 256, 512, 1024 plus favicon 16/32 and a 180 px touch icon). The artwork is never redrawn, cropped,
recoloured or background-removed, and `scripts/make-brand-assets.py` must NOT be run on it: that script crops an
emblem box and rebuilds the ring, which is fine for the AoN placeholder and wrong for his logo.
The only derived files are containers of the same pixels: the `.webp` copies and `favicon.ico` / `favicon-48.png`,
produced at the same or a smaller size for the browser.
`source/aon-role-bot-logo.png` is still the old placeholder and is no longer used by any page.
