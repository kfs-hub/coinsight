<div align="center">

<img src="frontend/assets/brand/coinsight-logo.svg" alt="Coinsight" width="232" />

# Coinsight

**AI-Powered Personal Finance Dashboard, Expense Forecaster & Statement Analyzer**

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3ECF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Gemini API](https://img.shields.io/badge/AI-Google%20Gemini%20SSE-4285F4?logo=google&logoColor=white)](https://ai.google.dev/)
[![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white)](https://vercel.com/)
[![Zero Build](https://img.shields.io/badge/Frontend-Zero--Build%20Vanilla%20JS-6366f1)](#tech-stack)

Record, import, categorize, forecast, and talk to your finances — built with an obsidian-glass UI, strict Row Level Security, zero frontend build step, and an interactive eye-tracking AI assistant.

</div>

---

## Key Features

### Coin AI Financial Assistant & Eye-Tracking `CoinBot`
- **Real-Time SSE Streaming:** Streams responses token-by-token from Google Gemini (`:streamGenerateContent?alt=sse`) with automatic multi-model fallback and live tool-execution status indicators.
- **Deterministic Financial Tools:** The assistant never invents numbers or touches raw SQL — it calls 10 server-side tools (`get_financial_overview`, `get_summary`, `get_category_breakdown`, `search_transactions`, `get_monthly_trend`, `build_budget_plan`, `plan_savings_goal`, `find_savings_opportunities`, `get_subscriptions`, and `draft_transaction`) while the server performs exact arithmetic in INR (`₹`).
- **Interactive Confirm Cards:** Ask Coin to log an expense or income to generate an inline card with **Edit**, **Confirm**, **Cancel**, and post-save **Undo** actions.
- **Expressive `CoinBot` Companion:** Features a procedural 3D eye-tracking SVG bot (adapted from [Bloub](https://github.com/jeremy-prt/bloub)) that follows your cursor, blinks naturally, reacts dynamically to chat states (`thinking`, `orbit`, `wink`, `notify`, `burst`, `alert`), and includes a built-in **Color & Shape Customizer** (`Pearl`, `Indigo`, `Violet`, `Cyan`, `Mint`, `Noir` × `Orb`, `Squircle`, `Pebble`, `Hex`, `Cloud`).
- **Power-User UX:** Mid-stream **Stop**, **Copy**, **Regenerate**, **Try again**, page-aware starter prompts, context-aware follow-up chips, smart auto-scroll with jump pill, `Ctrl`/`⌘` + `/` toggle, and per-user `localStorage` persistence.

### Financial Dashboard & Analytics
- **Obsidian Glass Interface:** High-contrast dark fintech theme (`frontend/css/app-theme.css`) with responsive desktop navigation and mobile floating capsule navigation.
- **Transactions Ledger:** Full CRUD management, multi-criteria filtering (type, category, date range, search), pagination, and CSV export.
- **Automated Smart Insights & MoM Analytics:** Tracks savings rate, month-over-month deltas, top spending drivers, and category trends.

### Bank Statement Parser (Indian Banks)
- Client-side parsing for **CSV**, **Excel (`.xlsx`, `.xls`)**, and **PDF** statements (including password-protected files) via SheetJS and PDF.js.
- Auto-detects 12+ major Indian banks (**HDFC, SBI, ICICI, Axis, Kotak, PNB, Bank of Baroda, Canara, IDFC FIRST, Federal / Scapia, IndusInd, Yes Bank**) plus generic formats.
- Multi-signal debit/credit classification, strict decimal extraction, UPI/NEFT/IMPS narration cleanup, and Indian merchant auto-categorization with a pre-import review step.

### Expense Forecasting Engine
- Pure, dependency-free statistical time-series engine (`frontend/js/forecast-engine.js`) running directly in the browser and Node.
- Evaluates **OLS**, **Theil–Sen** (outlier-robust), and **Holt** exponential smoothing via walk-forward backtesting, automatically selecting the lowest-error model.
- Produces next-month predictions, **95% Student-t prediction intervals**, backtested MAE/MAPE, confidence badges, and per-category forecasts.

### Subscriptions & Recurring Bills
- Dedicated tracker (`frontend/subscriptions.html`) supporting `weekly`, `monthly`, `quarterly`, `yearly`, and `custom` billing cycles with brand icons, upcoming renewal alerts, monthly/yearly burn calculations, and ledger sync.

### Authentication, Security & Safe Demo Mode
- **Supabase Auth:** Email/password registration, password reset flow, and **Google Identity Services** sign-in.
- **Safe Demo Mode & Guided Tour:** Explore the entire app — including analytics, ML forecasts, subscriptions, and the Coin AI assistant — with 6 months of realistic `sessionStorage` sample data that never writes to Supabase.

---

## Architecture

```mermaid
flowchart LR
    UI["Browser UI (Vanilla ES6+ / Obsidian Glass)"]
    Bot["CoinBot SVG Engine & Forecast Engine"]
    API["POST /api/chat (Express / Vercel Node Function)"]
    Gemini["Google Gemini REST API (SSE + Function Calling)"]
    Supa["Supabase (Auth + PostgreSQL + RLS)"]

    UI <--> Bot
    UI <-->|"JWT + RLS queries"| Supa
    UI <-->|"Bearer JWT + SSE stream"| API
    API <-->|"User JWT (RLS-enforced)"| Supa
    API <-->|"Tool loop + streaming"| Gemini
```

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | HTML5, CSS3 (Custom Design System), Vanilla JavaScript (ES6+, zero build step) |
| **Visualizations** | Custom high-DPI SVG visuals + Chart.js |
| **AI Assistant** | Google Gemini REST API (`:streamGenerateContent?alt=sse`, function calling) |
| **Backend / API** | Node.js (Vercel Serverless Functions in `api/` & local Express 4 server in `server.js`) |
| **Database & Auth** | Supabase (PostgreSQL, Row Level Security, Auth, Google Identity Services) |
| **Statement Parsing** | SheetJS (`xlsx`) & PDF.js (loaded via CDN, client-side parsing) |
| **Forecasting** | Custom zero-dependency ES module (`frontend/js/forecast-engine.js`) |
| **Testing** | Node built-in test runner (`node --test`) + forecast test suite |
| **Hosting** | Vercel |

---

## Project Structure

```text
Coinsight/
├── api/                              # Serverless API (source of truth)
│   ├── chat.js                       # POST /api/chat (SSE streaming + JSON fallback + tool loop)
│   └── _lib/
│       ├── data.js                   # Request-scoped data source & demo-data sanitizer
│       ├── prompt.js                 # Dynamic system prompt builder
│       ├── sse.js                    # SSE frame parser & writer
│       ├── suggestions.js            # Page-aware & tool-aware follow-up prompts
│       ├── supabase.js               # RLS-scoped Supabase REST helpers
│       └── tools.js                  # 10 deterministic financial tools
│
├── frontend/                         # Static web application (Vercel outputDirectory)
│   ├── index.html                    # Landing page
│   ├── dashboard.html                # Overview metrics, charts & activity
│   ├── transactions.html             # Transaction ledger, filters & statement import
│   ├── subscriptions.html            # Recurring subscriptions & renewal tracker
│   ├── analytics.html                # MoM analytics, smart insights & ML forecasts
│   ├── profile.html                  # Account settings, CSV export & Demo Mode
│   ├── login.html / register.html    # Auth & Google Sign-In pages
│   ├── forgot-password.html / reset-password.html
│   ├── api/                          # Mirrored copy of /api (for frontend-root deploys)
│   ├── assets/                       # Subscription brand SVGs & sample CSV statement
│   ├── css/                          # Modular theme, chart, onboarding & chatbot styles
│   └── js/
│       ├── coin-bot.js              # Eye-tracking procedural SVG bot engine
│       ├── chatbot.js                # Streaming Coin assistant widget
│       ├── forecast-engine.js        # OLS / Theil–Sen / Holt forecasting engine
│       ├── statement-parser.js       # Multi-bank CSV / Excel / PDF parser
│       ├── onboarding.js             # Safe Demo Mode & guided spotlight tour
│       ├── auth.js / supabase.js     # Auth flows & Supabase client wrapper
│       └── dashboard.js / transactions.js / subscriptions.js / analytics.js / profile.js
│
├── database/
│   ├── schema.sql                    # Profiles, transactions, triggers & RLS policies
│   └── subscriptions_schema.sql      # Subscriptions table, indexes & RLS policies
│
├── ml/
│   ├── forecast.test.mjs             # Forecasting engine unit tests
│   └── generate-sample.mjs           # Sample forecast output generator
│
├── tests/
│   └── assistant.test.cjs            # Assistant tools, SSE, suggestions & CoinBot tests
│
├── server.js                         # Local Express dev server (static + /api/chat)
├── vercel.json                       # Root Vercel config (rewrites, headers, function limits)
├── .env.example                      # Environment variable template
└── package.json
```

---

## Getting Started

### Prerequisites
- **Node.js 18+** (tested on Node 24)
- A **Supabase** project (free tier works)
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/app/apikey) (required for the AI assistant)

### 1. Clone & Install
```bash
git clone https://github.com/your-username/Coinsight.git
cd Coinsight
npm install
```

### 2. Configure Database (Supabase)
Run the SQL scripts in your Supabase SQL Editor in order:
1. [`database/schema.sql`](database/schema.sql) — creates `profiles`, `transactions`, indexes, and RLS policies.
2. [`database/subscriptions_schema.sql`](database/subscriptions_schema.sql) — creates `subscriptions` and RLS policies.

### 3. Configure Environment & Frontend Credentials
1. Copy `.env.example` to `.env` and add your Gemini API key:
   ```bash
   cp .env.example .env
   ```
2. Copy `frontend/js/config.example.js` to `frontend/js/config.js` and add your Supabase project URL and anon/publishable key:
   ```bash
   cp frontend/js/config.example.js frontend/js/config.js
   ```
   > **Note:** Never commit `.env` or `frontend/js/config.js` with private secrets — both are gitignored.

### 4. Run Locally
```bash
npm start
```
Open **`http://localhost:3000`** in your browser. `server.js` serves both the static `frontend/` app (with clean URL rewrites) and the `/api/chat` streaming endpoint.

---

## Environment Variables

| Variable | Required | Description |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | Yes | Google Gemini API key for `POST /api/chat` |
| `GEMINI_MODEL` | No | Optional primary model override (defaults to fallback chain: `gemini-3.5-flash-lite` → `gemini-3.5-flash` → `gemini-flash-lite-latest` → `gemini-flash-latest`) |
| `SUPABASE_URL` | No | Supabase project URL used by `/api/chat` |
| `SUPABASE_ANON_KEY` | No | Supabase anon/publishable key used to verify user JWTs and run RLS queries |
| `PORT` | No | Local server port (defaults to `3000`) |

---

## Scripts & Testing

| Command | Description |
| :--- | :--- |
| `npm start` | Starts the local Express server (`server.js`) at `http://localhost:3000` |
| `npm test` | Runs all forecasting tests (`ml/forecast.test.mjs`) and assistant/`CoinBot` tests (`tests/assistant.test.cjs`) |
| `npm run sync:api` | Mirrors `api/` → `frontend/api/` (keep `api/` as the single source of truth) |
| `npm run generate:sample` | Regenerates `ml/prediction_result.json` from the forecasting engine |

---

## Deploying to Vercel

### Option A — Deploy from Repo Root (Recommended)
1. Push your repository to GitHub and import it on [vercel.com](https://vercel.com).
2. Leave **Root Directory** as `/` and **Build Command** blank — root [`vercel.json`](vercel.json) maps clean URLs to `frontend/`, deploys `/api/chat`, and configures `maxDuration: 60` for streaming responses.
3. Add `GEMINI_API_KEY` (and optionally `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GEMINI_MODEL`) under **Project Settings → Environment Variables**.

### Option B — Deploy with `frontend/` as Root Directory
1. Set **Settings → General → Root Directory** to `frontend`.
2. Ensure `frontend/api/` is up to date by running `npm run sync:api` before pushing.
3. Configure the same environment variables in Vercel.

---

## Security & Privacy Design

- **Row Level Security Everywhere:** Every server-side Supabase query in `/api/chat` forwards the signed-in user's own Bearer JWT — the assistant can only ever read rows permitted by PostgreSQL RLS.
- **No Unconfirmed Writes:** The AI assistant can only *draft* a transaction card; actual database inserts happen client-side under the user's RLS session only after clicking **Confirm**.
- **Demo Mode Isolation:** Demo data lives strictly in `sessionStorage`, uses a separate chat history key, and disables Supabase saves so sample records never pollute real user ledgers.
- **XSS-Safe Rendering & Clean Sign-Out:** Chat Markdown escapes HTML before applying a strict formatting whitelist, and signing out clears cached chat history (`vw_chat_*`) and demo state.

---

## Credits & Context

- **Academic Context:** Originally developed as a B.Tech Computer Science & Engineering mini-project and evolved into a full-featured AI-assisted personal finance platform.
- **Bot Animation Engine:** `frontend/js/coin-bot.js` adapts the procedural SVG geometry, 3D spherical eye projection, and animation state math from [Bloub](https://github.com/jeremy-prt/bloub) by Jérémy Perret (MIT License).
