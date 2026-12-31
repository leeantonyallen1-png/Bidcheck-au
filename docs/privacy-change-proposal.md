# Privacy change proposal — Stripe webhook billing metadata

Status: **proposal only. Not applied.**  
`/privacy` has not been changed.  
`STORE_STRIPE_EVENTS` defaults to off. While it is off, BidCheck AU does not store Stripe webhook event rows.

Lee must approve this wording before `STORE_STRIPE_EVENTS` is turned on, and before `/privacy` is updated.

## Why this is a material privacy change

The current privacy page says:

- Stripe processes payments securely.
- BidCheck AU never sees or stores card numbers.
- If a person signs in, BidCheck AU stores their email and Stripe customer reference.

It does **not** say that BidCheck AU stores webhook billing metadata for people who paid and never created an account.

If `STORE_STRIPE_EVENTS` is enabled, the webhook would store, for each verified Stripe event:

- Stripe event id
- event type
- amount in cents
- currency
- Stripe customer id
- subscription status
- received time

That record can relate to a payer who never signed in. It is not a card number, and it is not a tender PDF. It is still billing metadata about a payment, so it needs a privacy-page statement before it is collected.

## What this proposal does not change

- Uploaded RFT PDFs stay in memory and are not stored.
- Card numbers stay with Stripe.
- `analysis_usage` stays on. It stores model name, input tokens, output tokens, and an estimated cost. It does not store personal data or tender text.
- Action owners stay a free-text name or role. Assignee email addresses are not collected.

## Proposed `/privacy` wording

Add this section after **Payments**. Do not publish it until Lee approves.

> **Billing event records**
>
> If billing-event storage is enabled, BidCheck AU stores a short Stripe webhook record for each verified payment or subscription event. The record contains the Stripe event id, event type, amount, currency, Stripe customer id, subscription status, and the time the event was received. It does not contain card numbers, and it does not contain tender documents.
>
> These records are used only to count revenue and cancelled subscriptions on the internal metrics page. They can relate to a payment even if the payer never signed in to BidCheck AU.
>
> Billing event records are kept until they are deleted by an administrator, or until the related account is deleted where an account exists. A person can ask for deletion by emailing support@bidcheck.au.

## Approval checklist for Lee

1. Approve or reject storing Stripe webhook billing metadata for payers who never signed in.
2. If approved, approve the retention and deletion wording above, including deletion on request.
3. Only after that approval, update `/privacy` and set `STORE_STRIPE_EVENTS=true` in Railway.
4. Until then, leave `STORE_STRIPE_EVENTS` unset. Metrics will show revenue and cancelled subscriptions as disabled until approved.
