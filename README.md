# LivePin

**Share your world, privately.**  
A lightweight, privacy-first real-time GPS location sharing web app with auto-expiring links, QR codes, and zero user accounts.

**Live Demo:** [https://livepin.onrender.com](https://livepin.onrender.com)

---

## Features

- **No Accounts Required:** Start sharing in one click with an optional display name and auto-expiring duration (`15 minutes`, `1 hour`, or `8 hours`).
- **Real-Time Live Preview:** Homepage previews your actual browser GPS location before you even create a link.
- **Private Read-Only Share Links + QR Code:** Viewers receive a read-only `/s/<token>` URL and scannable QR code (with one-click SVG download and native Web Share support).
- **WhatsApp-Style Viewer Experience:**
  - Live pulsing emerald beacon with accuracy radius and recent breadcrumb trail (up to 30 points).
  - Viewer's own local GPS pin (blue dot) + live distance readout (`m` / `km away`) and **Fit Both** map control.
  - Real-time telemetry dock (`Current speed`, `GPS accuracy`, `Last update`, `Expires in`) with **Following Pin**, zoom/recenter controls, and a mobile bottom sheet.
- **Sender Map Controls:** Fullscreen **Maximize / Minimize** map toggle (`Esc` to restore), zoom/recenter controls, and Screen Wake Lock support while sharing.
- **Light & Dark Themes:** Warm off-white daylight default and calibrated dark mode with OpenStreetMap tiles (zero map API keys required).
- **Ephemeral by Design:** Sessions live strictly in server memory and are immediately purged when stopped or expired.

---

## Tech Stack

- **Backend:** Node.js, [Express](https://expressjs.com/), [ws](https://github.com/websockets/ws) (WebSockets)
- **Frontend:** Vanilla HTML/CSS/ES Modules, [Leaflet](https://leafletjs.com/) + OpenStreetMap, [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)
- **Tests:** Node built-in test runner (`node --test`)

---

## Local Development

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser. *(Note: browsers require `localhost` or `https://` for GPS access.)*

Run the server tests:

```bash
npm test
```

---

## Project Structure

```text
├── server.js            # Express HTTP server, session lifecycle & WebSocket relay
├── public/
│   ├── index.html       # Sender dashboard & active sharing view
│   ├── viewer.html      # Full-viewport live map viewer
│   ├── sender.js        # Sender geolocation, WebSocket & QR logic
│   ├── viewer.js        # Viewer telemetry, self-location & reconnect logic
│   ├── mapHelper.js     # Shared Leaflet map, beacon, trail & Haversine helpers
│   └── styles.css       # Light/dark tokens & responsive desktop/mobile layouts
└── test/
    └── server.test.js   # Session lifecycle, secret auth & expiry tests
```
