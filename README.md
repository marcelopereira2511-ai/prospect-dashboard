# Prospect Dashboard — Call Sheet

Type a business name and a city and, in about a minute, get a call sheet with
the numbers, the opportunities and the questions to ask. Inside a sheet you can
record the call, which is transcribed and saved.

> Portfolio copy of a personal project. Bring your own API keys to run it
> (OpenAI, Supabase, Apify, Firecrawl).

## What it does

- **Discovery** — finds a business and enriches it from public sources (maps,
  reviews, Instagram, website) via Apify and Firecrawl.
- **Diagnosis & call script** — builds a per-prospect briefing and a suggested
  call script.
- **Call sessions** — record a call, transcribe it and keep the history.
- **Export** — export prospect data to CSV.

## Tech stack

- **Backend:** Node.js (Express-style `server.js`), Supabase.
- **Integrations:** OpenAI (transcription/generation), Apify, Firecrawl.
- **Tests:** a unit test suite across the `lib/` modules.

## Getting started

```bash
npm install
cp .env.example .env     # OPENAI_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_KEY, APIFY_TOKEN, FIRECRAWL_API_KEY
npm start                # http://localhost:3100
npm test
```

## Notes

Cleaned, standalone copy for public viewing — no secrets or environment files included.
