<div align="center">

# WhatsApp Bot REST API

Express + WhatsApp Cloud API webhook server paired with a React + Vite frontend, configured for local development and Vercel serverless deployment.

</div>

## Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/hello` or `/api/hello` | Health check (`Hi there`) |
| `GET` | `/webhook` or `/api/webhook` | Meta WhatsApp webhook verification (`hub.mode`, `hub.verify_token`, `hub.challenge`) |
| `POST` | `/webhook` or `/api/webhook` | Receives incoming WhatsApp webhook events |
| `POST` | `/test` or `/api/test` | JSON test endpoint (`{ ok: true }`) |

## Quick Start

```bash
# Install frontend & backend dependencies
npm install
npm --prefix server install

# Configure environment variables
cp server/.env.example server/.env

# Run frontend (Vite)
npm run dev

# Run backend (Express)
node server/index.js
```

## Lint & Build

```bash
npm run lint
npm run build
```

## Vercel Deployment

- `vercel.json` installs both root and `server/` dependencies and rewrites `/hello`, `/webhook`, `/test`, and `/api/*` to the serverless entry at `api/index.js`.
- Set `VERIFY_TOKEN`, `PHONE_NUMBER_ID`, and `WHATSAPP_TOKEN` in **Vercel Project Settings → Environment Variables**.
