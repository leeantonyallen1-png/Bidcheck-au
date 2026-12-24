# BidCheck AU by Anaxa

Go/No-Go analysis for Western Australian and Australian Request for Tender PDFs.

Upload a text-based RFT, or run the sample City of Wattlebank civil/electrical tender. BidCheck extracts page-level text, scores eligibility against a company profile, and returns a compliance matrix, returnable schedules tracker, and commercial red flags.

## Local run

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

Without API keys the app runs in demo mode:

- Analysis uses the deterministic AU/WA procurement parser.
- Uploaded tenders stay unlocked.
- Stripe Checkout shows a demo notice instead of charging.

## Optional live keys

Set these in the host secret store, not in committed files:

- `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` — deeper AI notes on top of the parser
- `STRIPE_SECRET_KEY` — live A$79 single-tender and A$99/month Checkout
- `STRIPE_WEBHOOK_SECRET` — optional Stripe webhook verification

The sample RFT is fictional training material, not a live council tender.
