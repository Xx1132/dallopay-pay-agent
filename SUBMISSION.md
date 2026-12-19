# Submission handoff — Merry Shipmas · Fetch.ai "Get your agent hired"

| Item | Value |
| --- | --- |
| Live URL | https://dallopay-pay-agent.nanna5934.workers.dev |
| Public repo | https://github.com/Xx1132/dallopay-pay-agent |
| Agentverse profile | _pending: needs the owner's Agentverse login (see below)_ |
| ASI:One direct link | https://asi1.ai/ai/agent1qt3h6damnrrrxy7enp80wrhjn039c6kdlxcxs27qd22k754zpu73j0pd3j5 |
| Example prompt | `Create a payment link for 5 USDC for logo design` |

## Owner steps left (an account login is required, so these were not done by the coding session)

1. Agentverse → profile → API keys → create a key, then `AGENTVERSE_API_KEY=… python scripts/agentverse_hosted.py`
   (or Agents → Launch an agent → Blank agent, paste `agent/payagent.py`, Start).
2. In the agent's page: paste `agent/AGENT_README.md` as the README, claim a handle, keep it discoverable.
3. Test `https://asi1.ai/ai/<handle>` with the example prompt (indexing can take hours).
4. Optional: app.merryshipmas.com → Connect your app → set `MS_PROJECT_ID` / `MS_INGEST_KEY` as agent secrets.
5. Put the profile URL, ASI:One link and agent address into `worker/wrangler.jsonc` vars and redeploy; fill this table.
6. Optional but strong: fund a Base Sepolia wallet from faucet.circle.com and run one real x402 payment
   (`PAYER_PRIVATE_KEY=… python clients/x402_pay.py <x402 url>`), then `check inv_…` in ASI:One.

## Demo scenario (5 steps)

1. **Hire:** open the ASI:One direct link and send `Create a payment link for 5 USDC for logo design to 0x<your address>`.
   The agent acknowledges and returns an invoice (`inv_…`, e.g. 5.000xyz USDC) with checkout, EIP-681 and x402 links.
2. **Agent-payable:** `curl -i <x402 link>` → `HTTP 402` with a `PAYMENT-REQUIRED` header (x402 v2, exact, eip155:84532).
3. **Pay:** open the checkout link and pay with MetaMask on Base Sepolia (testnet USDC), or pay the x402 link with
   `clients/x402_pay.py` (the x402.org facilitator settles it and pays gas).
4. **Verify:** back in ASI:One, `check inv_…` → the agent reads Base Sepolia and answers **Paid ✅** with payer, tx hash and
   BaseScan link (or `verify inv_… 0x<tx>` for one transaction).
5. **Agent-to-agent:** `python demo/hire_demo.py` — a second uAgent hires the Pay Agent, receives an AgentPaymentProtocol
   `RequestPayment`, sends `CommitPayment`, and gets `CompletePayment` only after on-chain verification
   (a fake hash gets `CancelPayment: TX_NOT_FOUND_OR_PENDING`).
