# Wraeclast Profit Ledger — PoE 2 Live Filter & PS5 Companion Playbook

A PS5-first **Path of Exile 2 (1.0 Conquerors of Wraeclast)** loot filter generator and mobile companion playbook driven by live market data.

## Features
- **Live Economy Tiering:** Pulls hourly prices from `poe.ninja` (primary) with `poe2scout` fallback across all 15 Exchange categories and 9 Stash categories, normalizing `primaryValue` dynamically into Exalted, Chaos, and Divine Orbs.
- **Anti-Price-Fix Guardrails:** Filters out low-listing Uniques (configurable `minListingCount`) and suspicious low-volume spikes.
- **Smart Stack Math:** Automatically shows cheaper currencies when dropped in `StackSize >= N` stacks that cross your value threshold.
- **Profit & Value-Add Playbooks:**
  - **Orb of Chance Bases:** Normal white bases (`Utility Belt`, `Heavy Belt`, `Stellar Amulet`, `Gold Ring`, `Sapphire Ring`, `Amethyst Ring`, etc.) with live Self-Chance EV vs Raw Resale calculations and toggleable policies (`Balanced`, `Strict EV`, `Jackpot Hunter`).
  - **Crafting & Exceptional Bases:** Universal `Quality >= 21%` / extra-socket rules plus curated PoE 2 1.0 `ilvl 81/82+` meta bases with editable Exalt overrides and Official Trade2 search links.
  - **Shared-Base Unique Jackpots:** Flags multi-unique `BaseType`s (`Verify Multi-Unique`) so you never accidentally vendor a chase unique.
  - **Vaal / Corruption Plays:** Detects live clean-vs-corrupted spreads and highlights `IsVaalUnique` and `TwiceCorrupted` drops with Artificer-socket-first warnings.
- **100% PS5 Console-Safe Output:** Single self-contained `.filter` file validated to block `CustomAlertSound`, `Import`, invalid sounds, and invalid RGBA/font sizes.
- **Two PS5 Sync Workflows:**
  1. **Day-1 Ready:** 1-click Copy `.filter` + open `pathofexile.com` Item Filters + Refresh on PS5.
  2. **Official GGG OAuth 2.1 Auto-Sync (`realm: "poe2"`):** Server-side confidential client integration with PKCE and optional hourly refresh via `.github/workflows/hourly-sync.yml`.

## Local Development
```bash
bun install
bun run dev      # Frontend on http://localhost:5173
node server.js   # API + static server on http://localhost:8080
```

## Testing & Validation
```bash
npx vitest run
npx tsc --noEmit
bun run build
npx eslint firestore.rules
```

## Hourly Background Sync (Optional)
Set GitHub repository variable `APP_URL` and secret `CRON_SECRET` (matching the `CRON_SECRET` env var on the backend service) to enable `.github/workflows/hourly-sync.yml`.
