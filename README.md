# 🪐 AstroWorld — Core Vedic Astrology Calculation Engine

High-precision sidereal ephemeris computation, Brihat Parashara Hora Shastra (BPHS) mathematical models, Shodashavarga divisional harmonics, Vimshottari Dasha timelines, Shadbala, Ashtakavarga, Jaimini Karakas, and Gochara transits.

---

## 🏛️ Core Architecture

AstroWorld is built around a deterministic Vedic calculation kernel (`shared/engine/`):

- **Sidereal Ephemeris & Ayanamsha**: Supports `astronomy-engine` (browser & server default) and optional `swiss-ephemeris` runtime using Lahiri (Chitrapaksha) Ayanamsha.
- **D1 Rashi & Sripathi Bhava Chalit**: Whole-sign houses, Bhava Madhyas/Sandhis, planetary shift analysis, and Upgrahas (Sun-derived and time-derived Gulika/Mandi).
- **16 Shodashavarga Charts**: Complete harmonic divisional charts (`D1` through `D60`) with independent divisional dignities.
- **Vimshottari Dasha**: 120-year Mahadasha, Antardasha, and Pratyantardasha progression from Moon's exact sidereal longitude.
- **6-Fold Shadbala & Bhava Bala**: Sthana, Dig, Kala, Chesta, Naisargika, Drik Bala, and Ishta/Kashta Phala.
- **Ashtakavarga**: 337-bindu Sarvashtakavarga (SAV) and Bhinnashtakavarga (BAV) matrices.
- **Jaimini & Yogas**: Chara Karakas, Karakamsa, Arudha Lagna, classical Yogas & Doshas, Panchanga, Gochara transits, and print-ready PDF Dossiers.

*(Note: AI Astrologer and 3D Vedic Sage are currently in Developer Mode / Coming Soon in the frontend.)*

---

## 📁 Project Structure

```
astroworld/
├── shared/
│   └── engine/           # Deterministic Vedic astrology calculation kernel
├── backend/
│   ├── src/
│   │   ├── middleware/   # Cookie/CSRF + Supabase auth boundary
│   │   ├── routes/       # Auth, Charts, Geo, Astrology compute routes
│   │   ├── services/     # Supabase client & ephemeris provider runtime
│   │   └── server.ts     # Express API + Vite dev middleware
│   ├── scripts/          # Precision & contract verification scripts
│   └── tests/            # Vitest suites for core astro engine & APIs
├── frontend/
│   └── src/
│       ├── components/   # ChartRenderer, PanchangaStrip, Pickers, Modals
│       ├── engine/       # Bridge to @astroworld/shared
│       ├── report/       # Vector PDF & Dossier compilation engine
│       ├── services/     # chartService, geoService
│       └── views/        # Kundli, Vargas, Planets, Dasha, Shadbala, Yogas, etc.
└── supabase/
    └── schema.sql        # Core profiles, kundli_charts, bookmarks, audit_logs
```

---

## 🚀 Development & Verification

```bash
# Start full-stack dev server
npm run dev

# Typecheck backend & frontend
npm --workspace=@astroworld/backend run build
npm --workspace=@astroworld/frontend run lint
npm --workspace=@astroworld/frontend run build

# Run core astrology engine unit tests & precision contracts
npm --workspace=@astroworld/backend run test
npm --workspace=@astroworld/backend run test:phase9:all
```
