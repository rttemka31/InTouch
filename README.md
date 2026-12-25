<h1><img src="./icons/icon-512.png" width="35" height="35" align="absbottom" alt="InTouch"> InTouch</h1>

A web app for your phone that keeps an eye on your internet connection and your power supply, reminds you about scheduled blackouts, and lets you play a small "Generator" idle game while the lights are out.

> The interface is available in Ukrainian, Russian and English. On first launch the app picks the language from your browser; you can switch it in **Settings → Language**.

## Features

| Section | What it does |
|---|---|
| 📶 **Network** | Online/offline status, ping, jitter and packet loss, "Where is the problem" diagnostics (router / ISP / DNS / individual services), internet quality by hour of day, speed test with optional automatic runs on Wi-Fi, outage log |
| 💡 **Power** | Detects blackouts through the phone's charging state, "how long without power" timer, outage log, 30-day bar chart, "when does the power go out" heatmap, monitor mode |
| ⚡ **Voltage** | Manual readings from a voltage relay or multimeter, chart, warning when the value leaves the normal range |
| 🗓️ **Schedule** | Official blackout schedules for 18 regions of Ukraine (region is detected automatically, you pick your group), your own schedule, today/tomorrow timeline, reminders, an alert when the official schedule changes or tomorrow's schedule is published, preparation checklist |
| 🎮 **Game** | "Generator" idle clicker with one currency, energy. Pump fuel, buy generators and light things up one by one: apartment, building, street, district, city. Auto-light option. Progress is saved, and energy keeps accumulating while the game is closed |
| ⚙️ **Settings** | Language (Ukrainian, Russian or English), dark/light theme, sound, vibration, notifications, data backup, install to home screen |

Swipe left and right to switch sections. The app works offline (except for the connection checks themselves). All data stays on your device.

The app is built to stay light: it only redraws what changed, checks the network less often while it is in the background, and the game animation runs at a low frame rate when nothing is happening.

## 📸 Screenshots

### Desktop

![Home screen on desktop](docs/screenshots/desktop-home.png)

<details>
<summary><b>More desktop screenshots</b></summary>

**Network**: live network load, "Where is the problem", devices on the network
![Network](docs/screenshots/desktop-net.png)

**Power**: blackouts over 30 days and a heatmap
![Power](docs/screenshots/desktop-power.png)

**Schedule**: official blackouts and a checklist
![Schedule](docs/screenshots/desktop-plan.png)

**"Generator" game**
![Game](docs/screenshots/desktop-game.png)

**Light theme**
![Light theme](docs/screenshots/desktop-home-light.png)

</details>

### Phone

| Home | Network | Power | Schedule | Game |
|:---:|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/phone-home.png" width="180" alt="Home"> | <img src="docs/screenshots/phone-net.png" width="180" alt="Network"> | <img src="docs/screenshots/phone-power.png" width="180" alt="Power"> | <img src="docs/screenshots/phone-plan.png" width="180" alt="Schedule"> | <img src="docs/screenshots/phone-game.png" width="180" alt="Game"> |

## Open it on your phone

1. Open **[rttemka31.github.io/InTouch](https://rttemka31.github.io/InTouch/)** in **Google Chrome**.
2. Tap the `⋮` menu → **Install app** (or **Add to Home screen**).

> **Installed the app from the old address `rttemka31.github.io/Test/`?** The repository was renamed to InTouch, and GitHub Pages does not redirect the old address, so that copy no longer gets updates. Open the new link above, install the app again and remove the old icon. Your logs, settings and game progress stay, because both addresses are on the same site.

### Hosting your own copy

The app is a plain static site, so it can be published with GitHub Pages:

1. **Make the repository public** (on the free plan GitHub Pages only works for public repositories).
   `Settings` → `General` → `Danger Zone` at the very bottom → `Change visibility` → `Public`.
2. **Enable Pages.** `Settings` → `Pages` → `Build and deployment` → Source: `Deploy from a branch` → Branch: `ccr-488f9c57-o3ple6`, folder `/ (root)` → `Save`.
3. After 1–2 minutes the site is available at `https://<user>.github.io/<repo>/` (the exact link appears on the same `Settings → Pages` page).

> If `Settings` is not visible in the mobile version of GitHub, turn on "Desktop site" in Chrome.

## 💻 Desktop version (Windows)

On a computer the app can do more than in a phone browser. It shows **live network load** (how many Mbit/s the computer downloads and uploads), how busy the connection is, Wi-Fi signal, accurate ping and packet loss to the router and to the internet, **devices connected to your home network**, **neighbouring Wi-Fi networks** with a hint about the least busy channel, a **UPS** (if connected over USB), and which programs are currently using the network.

**Installation:**

1. Open [rttemka31.github.io/InTouch](https://rttemka31.github.io/InTouch/) on your computer → the **Настройки** (Settings) tab → **Скачать установщик** (Download installer), or download `windows/install.bat` straight from the repository.
2. Run the downloaded file. If Windows shows "Windows protected your PC", click **More info** → **Run anyway**.
3. An **InTouch** icon appears on the desktop and in the Start menu. It starts a small server at `http://localhost:8787` without any console window and opens the app in its own window.

On a large screen the menu moves to the left and cards are laid out in 2–3 columns.

**Updates:** nothing needs to be reinstalled. The server downloads the new version 15 seconds after launch and then once an hour; the app shows an "update available" banner with an **Update** button. If an update changes the server itself, the server restarts on its own and the app window reconnects. On phones the same banner appears after the site is updated. The version is stored in `version.json` and must be bumped together with `VERSION` in `js/app.js`.

**How it works:** the server runs without a console window. Close the app window and the server shuts down a few seconds later. On every launch it also closes leftover copies of itself.

**Memory guard:** the server watches its own committed memory (private bytes, which also counts memory Windows has moved to the page file). Above 300 MB it restarts itself cleanly, and it also restarts once every 12 hours. A separate watchdog thread restarts the process at 600 MB even if the server is stuck. The app shows the server's current memory in the **Network load** card on the Network tab, and every restart is written to `%LOCALAPPDATA%\SvetISet\update.log`.

**Uninstall:** delete the desktop icon and the `%LOCALAPPDATA%\SvetISet` folder.

## Limitations

- A phone cannot measure voltage, so voltage is entered manually.
- Power is detected through charging, so the phone has to be plugged in.
- Android puts background web pages to sleep. For accurate timing keep the app open in monitor mode; otherwise the time of a blackout is recorded approximately.
- Wi-Fi and mobile signal strength are not available to the browser (on Windows the desktop version shows Wi-Fi signal).
- Connection checks contact `gstatic.com` and `cloudflare.com`, the speed test uses `speed.cloudflare.com`, and "Where is the problem" requests the favicons of popular services.
- Official schedules come from open mirrors on GitHub: [chaichuk/UA-power-outages-monitor](https://github.com/chaichuk/UA-power-outages-monitor) and [uapowerguardkit/outage-data-ua](https://github.com/uapowerguardkit/outage-data-ua); the region is detected by IP via `get.geojs.io`.

## Project structure

Plain HTML/CSS/JS with no build step:

- `index.html`, `css/app.css`, modules in `js/`
- `sw.js` — offline mode, `manifest.webmanifest` — installation
- `windows/` — server and installer for the desktop version
- `tools/screenshots.cjs` — screenshots for this README
