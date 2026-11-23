# Trip Planner — by Alper's Works

[![Live App](https://img.shields.io/badge/Live_App-trip--planner--alpersworks.vercel.app-059669?style=flat&logo=vercel&logoColor=white)](https://trip-planner-alpersworks.vercel.app/)
![License: MIT](https://img.shields.io/badge/License-MIT-0f172a.svg)
![React 19](https://img.shields.io/badge/React-19-149eca.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6.svg)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-38bdf8.svg)
![PWA Ready](https://img.shields.io/badge/PWA-Installable-059669.svg)
![Non-Commercial Open Source](https://img.shields.io/badge/Project-Free_%26_Open_Source-059669.svg)

A modern, mobile-ready **Personal Travel Itinerary & Daily Route Planner** built around your real flight windows, walking pace, late-night hours, accommodation location, and live local events — with interactive street-level maps, offline PWA support, and one-click exports.

**Try it live:** [https://trip-planner-alpersworks.vercel.app/](https://trip-planner-alpersworks.vercel.app/)

> **Alper's Works** is a completely free, non-commercial, personal open-source project shared openly with the community on GitHub.

---

## Highlights & Features

### Precision Day-by-Day Itinerary Planning
- **Flight Window or Custom Day Count:** Automatically calculates net exploration hours from your arrival landing and departure boarding times, or lets you plan 1–14 custom days.
- **4 Realistic Travel Paces:** Choose between **Relaxed**, **Balanced**, **Fast-Paced**, and **Packed** — stop density and visit durations automatically adapt to your energy level.
- **Late-Night Continuation (Up to 05:00):** Full overnight schedule support (`09:00 → 03:00` or `04:00 next night`). Post-midnight stops stay chronologically grouped with the same evening and prioritize venues genuinely open late.
- **Per-Day Custom Schedules:** Set global hours across your trip or fine-tune start and end times individually for each day.
- **Neighborhood & Hotel Anchoring:** Optionally narrow stops to specific districts and anchor every morning near your hotel or stay address.

### Interactive Street-Level Maps (Zero Map API Key Required)
- **Leaflet + CartoDB / OpenStreetMap + Satellite Layers:** Smooth vector-crisp street maps and aerial satellite view with zero proprietary map billing.
- **Real Street-Level Routing (OSRM):** Draws actual walking/driving paths along city streets between numbered stops with distance and duration estimates.
- **Mobile-First Map Tab:** Dedicated `Route / Map / Events / Saved` switcher designed for effortless one-handed use on phones.

### Live Editing & Local Discovery
- **Per-Day Natural-Language Editor:** Customize any single day on the fly (*"Add a sunset viewpoint"*, *"Suggest a quiet café nearby"*, *"Swap the museum for a park"*) with full **Undo** history.
- **Nearby Spots Discovery:** Instantly find cafés, local treats, restaurants, bars, cinemas, or fuel stations around any stop — powered primarily by **Komoot Photon & OpenStreetMap** — and add them to your day with one click.
- **Deep Place Guides:** In-app visitor guides with summaries, opening hours, estimated costs, local tips, and clickable external sources (powered by **English Wikipedia + OpenStreetMap** first, with live web search fallback).
- **City Research & Live Events:** Automatically surfaces concerts, exhibitions, festivals, seasonal weather notes, and public transit tips matching your travel dates, plus an in-app city Q&A panel.

### Offline-Ready PWA & Flexible Exports
- **Installable Progressive Web App (PWA):** Install directly on Android (Samsung Internet / Chrome) or iOS Safari. Active itineraries, saved trips, favorite places, and viewed map tiles stay accessible offline.
- **Export Anywhere:** Download your route as **`.KML`** (Google My Maps / Earth), **`.CSV`**, copy a clean text schedule, or launch external walking directions.

---

## Hybrid Zero-Cost Architecture

Trip Planner is designed so anyone can self-host or deploy publicly on a free tier without racking up map or API bills:

| Capability | Provider / Mechanism | Cost |
| :--- | :--- | :--- |
| Interactive Maps & Tiles | Leaflet + CartoDB Voyager / ESRI Satellite | Free (No API Key) |
| Street-Level Walking Routes | OSRM (`router.project-osrm.org`) + server cache | Free (No API Key) |
| Nearby Spots Discovery | Komoot Photon + OpenStreetMap Overpass (primary) | Free (No API Key) |
| Landmark Visitor Guides | English Wikipedia REST API + OpenStreetMap (primary) | Free (No API Key) |
| Route Generation & Live Events | Server-side Gemini API proxy + TTL Cache + IP Rate Limiter | Free-tier friendly |
| Persistence & Offline Support | Browser `localStorage` + Workbox Service Worker | 100% Client-side |

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Motion, Lucide Icons
- **Typography:** Outfit (Display), DM Sans (Body), JetBrains Mono (Schedules & Metrics) via Google Fonts
- **Maps & Routing:** Leaflet, OpenStreetMap, CartoDB, ESRI World Imagery, OSRM, Komoot Photon
- **Backend / API:** Node.js, Express (runs standalone locally and as a Vercel Serverless Function via `api/index.ts`)
- **PWA:** `vite-plugin-pwa` (Workbox service worker, runtime tile & font caching, web app manifest)

---

## Getting Started (Local Development)

### Prerequisites
- Node.js 20+ (or Bun)
- A free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

### Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/alpersworks/Trip-Planner.git
   cd Trip-Planner
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Open `.env` and set your `GEMINI_API_KEY`:
   ```env
   GEMINI_API_KEY=your_api_key_here
   ```
   > Never commit `.env` or real API keys to GitHub.

4. **Start the development server**
   ```bash
   npm run dev
   ```
   The app will run at `http://localhost:3000`.

5. **Production build & typecheck**
   ```bash
   npm run lint
   npm run build
   ```

---

## Deploying to Vercel

This repository is pre-configured for one-click deployment on **Vercel** (`vercel.json` + `api/index.ts`):

1. Fork or import `alpersworks/Trip-Planner` in [Vercel](https://vercel.com/new).
2. Keep the default Vite / Node settings (`npm run build`, output directory `dist`).
3. Add the environment variable in **Project Settings → Environment Variables**:
   - **Key:** `GEMINI_API_KEY`
   - **Value:** Your Gemini API key (free tier without billing enabled incurs zero charges).
4. Click **Deploy**.

All `/api/*` routes automatically run through the serverless Express handler, while static assets and PWA files are served from Vercel's edge network.

---

## Project Structure

```text
├── api/
│   └── index.ts                # Vercel serverless entry point
├── public/                     # PWA icons & static assets
├── server/
│   ├── cacheAndLimits.ts       # Bounded TTL caches & per-IP sliding-window rate limiters
│   └── freeData.ts             # Zero-key Photon, OpenStreetMap Overpass & Wikipedia providers
├── server.ts                   # Express API server & Vite dev middleware
├── src/
│   ├── components/
│   │   ├── CityResearchPanel.tsx   # Live city Q&A, upcoming events & local tips
│   │   ├── DayPromptBar.tsx        # Per-day natural-language customization & undo
│   │   ├── GitHubStarModal.tsx     # Post-generation GitHub star prompt
│   │   ├── InteractiveMap.tsx      # Leaflet map with numbered pins & street paths
│   │   ├── MapVisualizer.tsx       # Map card, transport stats & export trigger
│   │   ├── NearbySpots.tsx         # Nearby café/dining/bar/cinema discovery modal
│   │   ├── OfflineIndicator.tsx    # Offline connectivity banner
│   │   ├── PlaceGuideModal.tsx     # Deep place guide & verified sources modal
│   │   ├── PlanForm.tsx            # Multi-section itinerary configuration form
│   │   └── PWAInstallButton.tsx    # Mobile/desktop PWA installation helper
│   ├── data/
│   │   └── destinations.ts         # Curated countries, cities & neighborhoods
│   ├── hooks/                      # Online status & PWA install hooks
│   ├── utils/
│   │   ├── googleMapsExport.ts     # KML & external route link builder
│   │   └── timeUtils.ts            # Extended overnight hour & pace calculators
│   ├── App.tsx                     # Main application layout, state & footer
│   └── index.css                   # Tailwind CSS v4 & typography setup
├── vercel.json                     # Vercel routing & serverless config
└── vite.config.ts                  # Vite build, manualChunks & PWA Workbox config
```

---

## Contributing & Support

If **Trip Planner** helped you organize a trip or saved you planning time, please consider giving the repository a **Star** on GitHub — it helps others discover the project!

- Live App: [trip-planner-alpersworks.vercel.app](https://trip-planner-alpersworks.vercel.app/)
- Star the repo: [github.com/alpersworks/Trip-Planner](https://github.com/alpersworks/Trip-Planner)
- Found a bug or have an idea? Open an **Issue** or submit a **Pull Request**.

---

## License & Legal Disclaimer

This project is released under the **MIT License** — see the [LICENSE](./LICENSE) file for full details.

**Non-Commercial Notice & No Warranty:**  
**Alper's Works** is a free, non-commercial, personal open-source project provided strictly for informational and personal use **"AS IS"** and **"AS AVAILABLE"**, without warranty of any kind, express or implied. Route suggestions, opening hours, ticket prices, event schedules, and third-party map/open data (OpenStreetMap, OSRM, Wikipedia, and external web sources) may be incomplete or change without notice. Users should always verify critical travel details independently before traveling. Alper's Works and its contributors assume no legal responsibility or liability for any inaccuracies, missed connections, schedule changes, or travel disruptions arising from the use of this software.
