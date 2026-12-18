# DalloPay Pay Agent — hire an agent to get you paid in USDC

**Merry Shipmas 2026 · Fetch.ai main challenge "Get your agent hired"**

A Fetch.ai **uAgent** you hire (on ASI:One or from another agent) to do a payment job: it **creates a USDC invoice** with
a checkout link, an EIP-681 wallet link and an **x402 v2 payment endpoint**, then **verifies payment on-chain** and
reports the transaction. Built from scratch for this challenge (December 2026); it reuses no DalloPay production code.

- **Live desk (payment backend):** https://dallopay-pay-agent.nanna5934.workers.dev
- **Agent:** `agent/payagent.py` — AgentChatProtocol + AgentPaymentProtocol (seller)
- **Network:** Base Sepolia **testnet** USDC only. No real money.

> **One-line prompt for judges:** `Create a payment link for 5 USDC for logo design`
> then `check inv_…` with the id it returns.

## What happens when you hire it

```
 You / ASI:One / another agent
        │  ChatMessage "Create a payment link for 5 USDC to 0x… for logo design"
        ▼
 DalloPay Pay Agent (uAgent, Agentverse mailbox or Hosted)
        │  POST /api/invoices                     ┌───────────────────────────────┐
        ├────────────────────────────────────────►│ Hire Desk (Cloudflare Worker) │
        │  invoice + links                        │  KV: invoices, used tx hashes │
        │◄────────────────────────────────────────┤  /pay/:id   checkout page     │
        │                                         │  /x402/:id  x402 v2 resource  │
        │  ChatMessage with checkout / EIP-681 /  │  /api/invoices/:id  status    │
        │  x402 links  (+ RequestPayment if        └──────┬─────────────┬─────────┘
        │  you said "bill me")                           │             │
        ▼                                                │ verify/settle│ eth_getLogs /
 Payer: browser wallet, mobile wallet,                   ▼             ▼ receipts
 or an agent paying x402                        x402.org facilitator   Base Sepolia RPC
```

1. **Create.** The agent parses the request (deterministic parser, no LLM) and asks the desk for an invoice. Each invoice
   adds a unique tag of 1–999 micro-USDC to the amount (e.g. 5 → 5.000042) so a plain transfer can be matched to exactly
   one open invoice for that payee without a memo.
2. **Collect.** Three ways to pay the same invoice:
   - **Checkout page** `/pay/:id` — any injected wallet sends `USDC.transfer(payTo, amount)` on Base Sepolia.
   - **EIP-681 link** — `ethereum:<USDC>@84532/transfer?address=…&uint256=…` for mobile wallets.
   - **x402** `/x402/:id` — unpaid → `402` with `PAYMENT-REQUIRED` (x402 v2, scheme `exact`, `eip155:84532`). The payer
     retries with `PAYMENT-SIGNATURE` (an EIP-3009 `transferWithAuthorization` signature); the desk checks it matches
     the invoice, calls the public facilitator `https://x402.org/facilitator` `/verify` then `/settle` (the facilitator
     submits the transfer and pays gas), and answers `200` with `PAYMENT-RESPONSE`.
3. **Verify.** `check inv_…` → the desk scans USDC `Transfer` logs to the payee since the invoice's start block (PublicNode,
   20,000-block windows) for the exact tagged amount; `verify inv_… 0x<tx>` checks one receipt. A payment counts only if
   the receipt succeeded, the log is the USDC contract, the recipient and amount match exactly, the block is not older
   than the invoice, there are 3 confirmations, and the transaction has not already paid another invoice.
4. **Report.** The agent answers with status, payer, transaction hash and a BaseScan link.

### Agent-to-agent hiring (AgentPaymentProtocol)

Say `Bill me 1 USDC for API access` and, besides the chat reply, the agent sends a `RequestPayment`
(`currency=USDC`, `payment_method=x402_base_sepolia_usdc`, `reference=<invoice id>`, metadata with the x402 and
checkout URLs). When a buyer agent answers `CommitPayment(transaction_id=<tx hash>, reference=<invoice id>)` the agent
**does not trust it**: it verifies the transaction on-chain through the desk and only then sends `CompletePayment`;
otherwise `CancelPayment` with the reason (e.g. `TX_NOT_FOUND_OR_PENDING`, `NO_MATCHING_USDC_TRANSFER`).

## Run it

```bash
python -m venv .venv && .venv/Scripts/activate        # Windows; source .venv/bin/activate elsewhere
pip install -r requirements.txt

# Tests (no network): parser, replies, telemetry hash; Worker invoice logic
python -m unittest discover -s tests -v
npm test

# Local end-to-end: a "hirer" uAgent hires the Pay Agent over the real protocols (calls the live desk)
python demo/hire_demo.py
PAYER_TX=0x<hash> python demo/hire_demo.py           # also exercise CommitPayment → Complete/Cancel

# Run the agent for ASI:One (Agentverse mailbox)
cp .env.example .env                                  # set AGENT_SEED (secret, stable)
python agent/payagent.py                              # open the Agent Inspector link → Connect → Mailbox

# Pay an invoice over x402 (needs a Base Sepolia wallet with testnet USDC from faucet.circle.com)
PAYER_PRIVATE_KEY=0x… python clients/x402_pay.py https://dallopay-pay-agent.nanna5934.workers.dev/x402/inv_…
python clients/x402_pay.py <x402 url> --dry-run       # sign with a throwaway key, print the payload only

# Deploy your own desk
cd worker && npx wrangler kv namespace create invoices   # put the id in wrangler.jsonc
npx wrangler deploy
```

### Agentverse / ASI:One

Two ways to put the agent online (both need your own Agentverse account — this repo cannot log in for you):

- **Hosted (recommended, stays online without a PC):** `AGENTVERSE_API_KEY=… python scripts/agentverse_hosted.py`
  creates a hosted agent, uploads `agent/payagent.py` unchanged (the file detects the platform's global `agent`) and
  starts it. Or paste the file into *Agentverse → Agents → Launch an agent → Blank agent* by hand.
- **Mailbox:** run `python agent/payagent.py`, open the Inspector link, *Connect → Mailbox*.

Then paste `agent/AGENT_README.md` into the agent's README on Agentverse (that text and the example prompts are what
ASI:One uses to discover it), claim a handle, and test the direct link `https://asi1.ai/ai/<handle>`.
Set `ASI_ONE_URL`, `AGENTVERSE_URL` and `AGENT_ADDRESS` in `worker/wrangler.jsonc` and redeploy to show them on the desk.

## Files

| Path | What |
| --- | --- |
| `agent/payagent.py` | The uAgent: chat + payment protocols, intent parser, desk client, replies, optional Merry Shipmas telemetry (HMAC-hashed sender, no-op until `MS_PROJECT_ID`/`MS_INGEST_KEY` are set). |
| `agent/AGENT_README.md` | Agentverse profile text. |
| `worker/src/index.js` | Hire Desk router: invoices, x402 resource + facilitator calls, verification, rate limits (30/IP/hour, 400/day). |
| `worker/src/invoice.js` | Pure invoice logic: amounts, tags, x402 requirements, EIP-681, log matching (unit-tested). |
| `worker/src/chain.js` | Base Sepolia reads: head, receipts, windowed `eth_getLogs`. |
| `worker/src/pages.js` | Landing page (with a no-login "create a test invoice" form) and checkout page. |
| `clients/x402_pay.py` | Reference x402 v2 payer (EIP-3009 signing with `eth-account`). |
| `demo/hire_demo.py` | Two-agent local demo of the hiring flow. |
| `scripts/agentverse_hosted.py` | Deploy as an Agentverse Hosted Agent with your API key. |

## What was actually tested (2026-12-19)

- Unit tests: 11 Python, 7 Node — pass.
- Live desk: invoice creation, `GET /x402/:id` → `402` with `PAYMENT-REQUIRED`, checkout page `200`, status reads.
- x402 against the real facilitator: a correctly signed `PAYMENT-SIGNATURE` from an **unfunded** throwaway key reached
  the facilitator, which answered `invalid_exact_evm_insufficient_balance` — i.e. the payload format and signature were
  accepted and only the balance was missing. **A funded x402 settlement has not been run yet.**
- `demo/hire_demo.py`: real uAgents message exchange (ChatMessage, ChatAcknowledgement, RequestPayment, CommitPayment →
  CancelPayment for a fake hash) against the live desk.
- The agent boots in mailbox mode and publishes both protocol manifests.

## Limits (honest)

- **Testnet only** (Base Sepolia USDC). Nothing here moves real money; amounts are capped at 1,000 test USDC.
- **No paid invoice yet** at the time of writing: no real users, revenue or partners are claimed. The landing page shows
  only counts the desk itself recorded.
- **3 confirmations** (~6 s), not L1 finality. A deep reorg could undo a "paid".
- **x402 race:** two different valid authorizations sent at the same moment could both settle before the invoice is marked
  paid; the second payment would then be an overpayment. The facilitator, not this desk, submits x402 transfers.
- The demo merchant address receives payments when no `payTo` is given; anyone can create invoices (rate-limited).
- The facilitator `x402.org/facilitator` is a free public testnet service run by a third party; if it is down, x402
  payments fail while checkout/EIP-681 payments still work.
- Chat parsing is rule-based: it understands amounts, `0x` addresses, `inv_` ids and tx hashes, not free-form negotiation.
- ASI:One rendering of the `RequestPayment` message is not verified; the chat reply always carries the same links.
- Not a licensed payment or money-transmission service.

## License

MIT
