# Trading Desk Application

Eine voll funktionsfähige Trading-/Finance-Applikation als moderne Full-Stack-Basis:

- **Frontend:** Next.js 15, TypeScript, Tailwind CSS
- **Backend:** FastAPI (Python) mit REST API und WebSocket-Streams
- **Charts:** TradingView Lightweight Charts
- **Real-time:** WebSockets für Live-Market-Ticks
- **Daten:** PostgreSQL für Trades, Redis für Realtime-/Cache-Daten
- **Deployment:** Docker Compose

## Projektstruktur

```text
.
├── backend/              # FastAPI App
│   ├── app/              # API, DB, Schemas, Market-Demo-Stream
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/             # Next.js 15 App Router UI
│   ├── app/
│   ├── components/
│   ├── lib/
│   └── Dockerfile
└── docker-compose.yml    # Frontend, Backend, PostgreSQL, Redis
```

## Schnellstart mit Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

Danach sind die Services erreichbar unter:

- Frontend: <http://localhost:3000>
- Backend API: <http://localhost:8000>
- API Healthcheck: <http://localhost:8000/health>
- OpenAPI Docs: <http://localhost:8000/docs>

## Admin- und AI-Konfiguration

Für Admin-Funktionen muss der Header `X-Admin-Token` zum Backend passen. Lokal ist der Default `change-me-admin-token`; für produktivere Setups sollte `ADMIN_TOKEN` gesetzt werden. AI-Provider-Keys werden mit `AI_KEY_ENCRYPTION_SECRET` verschlüsselt gespeichert. Im Frontend wird der Admin Token lokal im Browser gespeichert, damit Statusabfragen, Key-Speichern, Key-Löschen und AI-Analysen über geschützte Endpunkte funktionieren.

## Lokale Entwicklung ohne Docker

### Backend

```bash
cd backend
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

## Enthaltene Funktionen

- Responsive Trading-Dashboard mit Watchlist, Chart, Order-Ticket und Trade-Tape.
- Candlestick-Chart auf Basis von Lightweight Charts.
- Frontend lädt Ticker, Trades und historische Candles aus dem Backend und fällt bei API-Problemen auf Demo-Daten zurück.
- Order-Ticket unterstützt Market- und Limit-Orders, validiert Buying Power sowie Sell-Positionsgröße über das Backend und aktualisiert das Trade-Tape optimistisch.
- Portfolio-Panel zeigt Cash, Equity, Buying Power, offene Positionen und unrealisierte PnL aus `GET /api/portfolio`.
- Order-History zeigt persistente Filled-/Pending-/Rejected-Orders aus `GET /api/orders` inklusive Typ, Status, Menge, Preis und Notional.
- Admin-Bereich für die AI Engine speichert OpenAI-, Anthropic- und DeepSeek-API-Keys serverseitig verschlüsselt, zeigt sie im Frontend nur maskiert an und erlaubt das Entfernen einzelner Provider-Keys.
- AI-Copilot führt Symbol-/Trading-Analysen über den konfigurierten Provider aus (`POST /api/ai/analyze`).
- FastAPI-Endpunkte für Healthcheck, Ticker, Trades und Order-Erstellung.
- WebSocket unter `/ws/market/{symbol}` für simulierte Live-Preise, die den Chart in Echtzeit fortschreiben und pending Limit-Orders automatisch auslösen können.
- PostgreSQL-Persistenz für Orders/Trades.
- Redis-Publish und Last-Tick-Cache für Realtime-Daten mit tolerantem Fallback, falls Redis lokal nicht erreichbar ist.

## Gemeinsamer Aufbauplan

Wir können die App jetzt Schritt für Schritt weiter zum Leben erwecken. Sinnvolle nächste Ausbaustufen sind:

1. Partielle Fills, Stop-Orders und Order-Cancel-Flows ergänzen.
2. Realisierte PnL, Gebühren und präzisere Cost-Basis pro Lot hinzufügen.
3. Nutzerkonten und Watchlists pro Nutzer hinzufügen.
4. Externe Market-Data-Provider, Backtesting, Alerts und Risikomanagement ergänzen.
5. CI-Pipeline, E2E-Tests und produktive Deployment-Profile ergänzen.
