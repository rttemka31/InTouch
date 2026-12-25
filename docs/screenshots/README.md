# 📸 How to change the screenshots

All images shown on the repository's front page live in this folder, and the main `README.md` simply displays them by file name. So:

## Replace an image

1. Take your own screenshot (on a phone or a computer).
2. Give it **exactly the same name** as the old one, for example `phone-home.png`.
3. On GitHub open the **docs/screenshots** folder → **Add file** → **Upload files** → pick the file → **Commit changes**.

A file with the same name replaces the old one, and the README shows the new image right away. Nothing else needs to change.

> On a phone: if the mobile site has no **Add file** button, turn on "Desktop site" in Chrome.

## Add a new image

1. Upload the file to this folder (as above), for example `phone-power.png`.
2. Open `README.md` in the repository root → the ✏️ icon → find the "📸 Screenshots" section.
3. Copy a neighbouring line and change the file name and caption. For example, for the phone table add:
   - to the caption row: `| Power |`
   - to the image row: `| <img src="docs/screenshots/phone-power.png" width="200"> |`
4. **Commit changes**.

## Remove an image

Delete its line from `README.md`, then delete the file here: open it → **⋯** → **Delete file**.

## Regenerate all screenshots automatically

The screenshots in the repository are made by `tools/screenshots.cjs` on **demo data**: the address 203.0.113.42 is a reserved documentation example, and no real IP addresses or personal data are used.

- Which screens to capture (section, phone or desktop, theme, language) is set in `tools/screenshots.json`.
- To run it on a computer with Node.js: `npm i playwright && npx playwright install chromium`, then `node tools/screenshots.cjs`. A single screenshot: `node tools/screenshots.cjs phone-home`.
- Or just ask Claude to "update the screenshots".

| File | What it shows |
|---|---|
| `desktop-home.png` | Desktop, Home (dark theme) |
| `desktop-home-light.png` | Desktop, Home (light theme) |
| `desktop-net.png` | Desktop, Network: load, "Where is the problem", devices on the network |
| `desktop-power.png` | Desktop, Power: 30 days and heatmap |
| `desktop-plan.png` | Desktop, Schedule with the official schedule |
| `desktop-game.png` | Desktop, "Generator" game |
| `phone-home.png` | Phone, Home |
| `phone-net.png` | Phone, Network |
| `phone-power.png` | Phone, Power |
| `phone-plan.png` | Phone, Schedule |
| `phone-game.png` | Phone, game |
