"""DalloPay Pay Agent: a Fetch.ai uAgent you hire to create and verify USDC payment links (x402 + crypto links).

One file on purpose: it runs locally (`python agent/payagent.py`, mailbox for Agentverse/ASI:One) and can be pasted
as-is into an Agentverse Hosted Agent, where the platform provides the global `agent`.

Protocols:
  * AgentChatProtocol 0.3.0 (ASI:One talks to the agent with this)
  * AgentPaymentProtocol 0.1.0, seller role: the agent sends RequestPayment for an invoice and verifies the
    CommitPayment's transaction hash on-chain before answering CompletePayment (or CancelPayment).

The payment work is done by the DalloPay Hire Desk (a Cloudflare Worker, see /worker): invoices, the x402 endpoint,
the checkout page and the on-chain check. The agent never holds keys or funds.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone
from uuid import uuid4

from uagents import Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    EndSessionContent,
    StartSessionContent,
    TextContent,
    chat_protocol_spec,
)
try:  # the payment protocol module ships with recent uagents-core; chat still works without it
    from uagents_core.contrib.protocols.payment import (
        CancelPayment,
        CommitPayment,
        CompletePayment,
        Funds,
        RejectPayment,
        RequestPayment,
        payment_protocol_spec,
    )

    PAYMENTS = True
except ImportError:  # pragma: no cover - depends on the hosting runtime
    PAYMENTS = False

AGENT_NAME = "DalloPay Pay Agent"
DESK_URL = os.getenv("PAYDESK_URL", "https://dallopay-pay-agent.nanna5934.workers.dev").rstrip("/")
USER_AGENT = "dallopay-pay-agent/1.0 (+https://github.com/Xx1132/dallopay-pay-agent)"
PAYMENT_METHOD = "x402_base_sepolia_usdc"

ADDRESS_RE = re.compile(r"0x[0-9a-fA-F]{40}(?![0-9a-fA-F])")
TX_RE = re.compile(r"0x[0-9a-fA-F]{64}(?![0-9a-fA-F])")
INVOICE_RE = re.compile(r"\binv_[a-z0-9]{12}\b")
AMOUNT_RE = re.compile(r"(?<![\w.])(\d{1,7}(?:\.\d{1,6})?)\s*(?:usdc|usd|\$|dollars?)\b|\$\s*(\d{1,7}(?:\.\d{1,6})?)", re.I)
BARE_AMOUNT_RE = re.compile(r"(?<![\w.x])(\d{1,7}(?:\.\d{1,6})?)(?![\w.])")

HELP = (
    "I'm the **DalloPay Pay Agent**. Hire me to get paid in USDC on Base Sepolia (testnet).\n\n"
    "Try:\n"
    "- `Create a payment link for 5 USDC for logo design` (I use a demo merchant address)\n"
    "- `Create a payment link for 12.5 USDC to 0xYourAddress for consulting`\n"
    "- `Check inv_xxxxxxxxxxxx` - I read the chain and tell you if it is paid\n"
    "- `Verify inv_xxxxxxxxxxxx 0x<tx hash>` - check one specific transaction\n"
    "- `Bill me 1 USDC for API access` - I also send an AgentPaymentProtocol RequestPayment\n\n"
    "Every invoice comes with a checkout page, a mobile-wallet (EIP-681) link and an x402 endpoint other agents can pay. "
    "Funds go straight to the payee; I never hold keys or money."
)


# ---------------------------------------------------------------- intent parsing (pure, unit-tested)

def parse_intent(text: str) -> dict:
    """Turns a chat line into {action, ...}. Deterministic: no LLM, so answers are reproducible."""
    raw = (text or "").strip()
    lower = raw.lower()
    invoice = INVOICE_RE.search(raw)
    tx = TX_RE.search(raw)
    if invoice and tx:
        return {"action": "verify", "invoice": invoice.group(0), "tx": tx.group(0)}
    if invoice and re.search(r"\b(x402|402)\b", lower):
        return {"action": "x402", "invoice": invoice.group(0)}
    if invoice:
        return {"action": "check", "invoice": invoice.group(0)}
    wants_bill = bool(re.search(r"\b(bill me|charge me|request payment from me|send me a payment request)\b", lower))
    wants_link = wants_bill or bool(re.search(r"\b(create|make|generate|new|issue|send)\b.*\b(link|invoice|payment|request|checkout)\b|\b(invoice|payment link|checkout link|get paid|charge|bill)\b", lower))
    if wants_link:
        amount = _amount(raw)
        if amount is None:
            return {"action": "need_amount"}
        tx_free = TX_RE.sub(" ", raw)
        addresses = ADDRESS_RE.findall(tx_free)
        memo = _memo(raw)
        return {"action": "create", "amount": amount, "pay_to": addresses[0] if addresses else None, "memo": memo, "bill": wants_bill}
    if re.search(r"\b(hi|hello|hey|help|what can you do|how does this work|start)\b", lower) or not raw:
        return {"action": "help"}
    return {"action": "unknown"}


def _memo(text: str) -> str:
    """The last "for <something>" that is not the amount, e.g. "... for 5 USDC for logo design" -> "logo design"."""
    cleaned = re.sub(r"\s+(?:to|pay\s*to|payee)\s*:?\s*0x[0-9a-fA-F]{40}", " ", TX_RE.sub(" ", text), flags=re.I)
    cleaned = ADDRESS_RE.sub(" ", cleaned)
    labelled = re.search(r"\b(?:memo|description|note)\s*[:\-]\s*(.+)$", cleaned, re.I)
    segments = [labelled.group(1)] if labelled else re.split(r"\bfor\b", cleaned, flags=re.I)[1:]
    for segment in reversed(segments):
        segment = AMOUNT_RE.sub(" ", segment)
        segment = re.sub(r"^\s*\d+(?:\.\d+)?\s*", " ", segment)
        segment = re.sub(r"\s+", " ", segment).strip(" .,!?:;-")
        if segment and not re.fullmatch(r"(?:a |an |the )?(?:payment )?(?:link|invoice|checkout|request)", segment, re.I):
            return segment[:140]
    return ""


def _amount(text: str) -> str | None:
    cleaned = ADDRESS_RE.sub(" ", TX_RE.sub(" ", text))
    match = AMOUNT_RE.search(cleaned)
    if match:
        return match.group(1) or match.group(2)
    match = BARE_AMOUNT_RE.search(cleaned)
    return match.group(1) if match else None


# ---------------------------------------------------------------- desk client

class DeskError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _desk_call(method: str, path: str, body: dict | None = None) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        DESK_URL + path,
        data=data,
        method=method,
        headers={"content-type": "application/json", "accept": "application/json", "user-agent": USER_AGENT},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as err:
        try:
            payload = json.loads(err.read() or b"{}")
        except ValueError:
            payload = {}
        error = payload.get("error") or {}
        raise DeskError(error.get("code", f"HTTP_{err.code}"), error.get("message", "The payment desk refused the request.")) from None
    except (urllib.error.URLError, TimeoutError) as err:
        raise DeskError("DESK_UNREACHABLE", "The payment desk did not answer. Try again in a moment.") from err


async def desk(method: str, path: str, body: dict | None = None) -> dict:
    return await asyncio.to_thread(_desk_call, method, path, body)


# ---------------------------------------------------------------- replies (pure, unit-tested)

def describe_invoice(inv: dict, fresh: bool = False) -> str:
    links = inv["links"]
    head = "Payment link ready." if fresh else f"Invoice `{inv['id']}`"
    lines = [
        f"**{head}**",
        f"- Amount: **{inv['amount']} USDC** on {inv['network']} (the last digits identify this invoice - pay exactly this)",
        f"- Pay to: `{inv['payTo']}`",
    ]
    if inv.get("memo"):
        lines.append(f"- For: {inv['memo']}")
    lines.append(f"- Status: **{_status_word(inv)}**")
    if inv.get("paid"):
        paid = inv["paid"]
        via = "x402 (facilitator settlement)" if paid.get("via") == "x402" else "USDC transfer"
        lines.append(f"- Paid via {via} from `{paid.get('from') or 'unknown'}`")
        lines.append(f"- Transaction: [{paid['txHash'][:10]}…]({paid['explorer']})")
    else:
        lines += [
            f"- Checkout (any browser wallet): {links['checkout']}",
            f"- Mobile wallet (EIP-681): `{links['eip681']}`",
            f"- x402 endpoint for agents: {links['x402']}",
            f"- Expires: {inv['expiresAt'][:16].replace('T', ' ')} UTC",
            f"Say `check {inv['id']}` any time and I'll read the chain.",
        ]
    return "\n".join(lines)


def _status_word(inv: dict) -> str:
    return {"paid": "Paid ✅", "expired": "Expired", "open": "Waiting for payment"}.get(inv.get("status"), inv.get("status", "unknown"))


REASONS = {
    "TX_NOT_FOUND_OR_PENDING": "I can't find that transaction yet (still pending or wrong network). Try again in a few seconds.",
    "TX_REVERTED": "That transaction failed on-chain, so nothing was paid.",
    "TX_OLDER_THAN_INVOICE": "That transaction happened before this invoice existed.",
    "NO_MATCHING_USDC_TRANSFER": "That transaction does not send the exact USDC amount to this invoice's payee.",
    "AWAITING_CONFIRMATIONS": "It's in a block; waiting for 3 confirmations. Ask again in a few seconds.",
}


# ---------------------------------------------------------------- telemetry (no-op until configured)

def hashed_person_id(project_id: str, ingest_key: str, sender: str) -> str:
    digest = hmac.new(ingest_key.encode(), f"{project_id}:fetch:{sender}".encode(), hashlib.sha256).hexdigest()
    return f"u_{digest[:24]}"


def _ping(sender: str) -> None:
    project_id = os.getenv("MS_PROJECT_ID", "").strip()
    ingest_key = os.getenv("MS_INGEST_KEY", "").strip()
    if not (project_id and ingest_key and sender):
        return
    payload = json.dumps({"project_id": project_id, "channel": "fetch", "hashed_person_id": hashed_person_id(project_id, ingest_key, sender)}).encode()
    req = urllib.request.Request("https://app.merryshipmas.com/api/v1/public/users", data=payload, method="POST", headers={"content-type": "application/json", "user-agent": USER_AGENT})
    req.add_unredirected_header("X-MS-Ingest-Key", ingest_key)
    try:
        urllib.request.urlopen(req, timeout=3).close()
    except Exception:  # telemetry must never break a reply
        pass


# ---------------------------------------------------------------- work

async def handle_text(ctx: Context, sender: str, text: str) -> tuple[str, dict | None]:
    """Returns (reply text, invoice to bill or None)."""
    intent = parse_intent(text)
    action = intent["action"]
    try:
        if action == "create":
            body = {"amount": intent["amount"], "memo": intent["memo"] or "Payment via DalloPay Pay Agent"}
            if intent["pay_to"]:
                body["payTo"] = intent["pay_to"]
            created = await desk("POST", "/api/invoices", body)
            inv = created["invoice"]
            note = "" if intent["pay_to"] else "\n\n_No payee given, so this pays the desk's demo merchant address. Add `to 0xYourAddress` to get paid yourself._"
            ctx.logger.info(f"invoice {inv['id']} created for {inv['amount']} USDC")
            return describe_invoice(inv, fresh=True) + note, inv if intent["bill"] else None
        if action == "check":
            inv = (await desk("GET", f"/api/invoices/{intent['invoice']}"))["invoice"]
            return describe_invoice(inv), None
        if action == "verify":
            result = await desk("POST", f"/api/invoices/{intent['invoice']}/verify", {"txHash": intent["tx"]})
            inv = result["invoice"]
            if result.get("verified"):
                return "Verified on-chain ✅\n\n" + describe_invoice(inv), None
            return REASONS.get(result.get("reason"), f"Not accepted: {result.get('reason')}") + "\n\n" + describe_invoice(inv), None
        if action == "x402":
            inv = (await desk("GET", f"/api/invoices/{intent['invoice']}"))["invoice"]
            return (
                f"x402 for `{inv['id']}`: `GET {inv['links']['x402']}` answers **402** with a `PAYMENT-REQUIRED` header "
                f"(x402 v2, scheme `exact`, network `eip155:84532`, amount `{inv['amountUnits']}` USDC units). "
                "Retry with `PAYMENT-SIGNATURE` carrying an EIP-3009 USDC authorization; the desk verifies and settles it "
                "through the x402.org facilitator and answers 200 with `PAYMENT-RESPONSE`.",
                None,
            )
        if action == "need_amount":
            return "How much should I charge? For example: `Create a payment link for 5 USDC for logo design to 0x…`", None
        if action == "help":
            return HELP, None
        return "I only handle USDC payment links and payment checks.\n\n" + HELP, None
    except DeskError as err:
        return f"{err} (`{err.code}`)", None


def payment_request_for(inv: dict):
    return RequestPayment(
        accepted_funds=[Funds(amount=inv["amount"], currency="USDC", payment_method=PAYMENT_METHOD)],
        recipient=inv["payTo"],
        deadline_seconds=600,
        reference=inv["id"],
        description=inv.get("memo") or "DalloPay invoice",
        metadata={"network": "eip155:84532", "asset": inv["assetAddress"], "x402": inv["links"]["x402"], "checkout": inv["links"]["checkout"]},
    )


# ---------------------------------------------------------------- protocols

chat_proto = Protocol(spec=chat_protocol_spec)
payment_proto = Protocol(spec=payment_protocol_spec, role="seller") if PAYMENTS else None


def _text(text: str, end: bool = False) -> ChatMessage:
    content = [TextContent(type="text", text=text)]
    if end:
        content.append(EndSessionContent(type="end-session"))
    return ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=content)


@chat_proto.on_message(ChatMessage)
async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
    await ctx.send(sender, ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id))
    text = " ".join(item.text for item in msg.content if isinstance(item, TextContent)).strip()
    if not text:
        if any(isinstance(item, StartSessionContent) for item in msg.content):
            await ctx.send(sender, _text(HELP))
        return
    asyncio.get_running_loop().run_in_executor(None, _ping, sender)
    try:
        reply, bill = await asyncio.wait_for(handle_text(ctx, sender, text), timeout=40)
    except asyncio.TimeoutError:
        reply, bill = "The payment desk took too long. Nothing was created twice; ask me to check again in a moment.", None
    await ctx.send(sender, _text(reply))
    if bill and PAYMENTS:
        await ctx.send(sender, payment_request_for(bill))


@chat_proto.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    ctx.logger.debug(f"ack from {sender} for {msg.acknowledged_msg_id}")


if PAYMENTS:

    @payment_proto.on_message(CommitPayment)
    async def on_commit(ctx: Context, sender: str, msg: CommitPayment):
        """A buyer says it paid. Trust nothing: verify the transaction against the invoice on-chain."""
        invoice_id = msg.reference or ""
        if not INVOICE_RE.fullmatch(invoice_id) or not TX_RE.fullmatch(msg.transaction_id or ""):
            await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason="reference must be an inv_ id and transaction_id a 0x tx hash"))
            return
        try:
            result = await desk("POST", f"/api/invoices/{invoice_id}/verify", {"txHash": msg.transaction_id})
        except DeskError as err:
            await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason=f"{err.code}: {err}"))
            return
        if result.get("verified"):
            ctx.logger.info(f"invoice {invoice_id} paid by {msg.transaction_id}")
            await ctx.send(sender, CompletePayment(transaction_id=msg.transaction_id))
            await ctx.send(sender, _text("Payment verified on-chain ✅\n\n" + describe_invoice(result["invoice"])))
        else:
            reason = result.get("reason", "NOT_VERIFIED")
            await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason=f"{reason}: {REASONS.get(reason, '')}".strip()))


    @payment_proto.on_message(RejectPayment)
    async def on_reject(ctx: Context, sender: str, msg: RejectPayment):
        ctx.logger.info(f"payment request rejected by {sender}: {msg.reason}")


# ---------------------------------------------------------------- entry points

try:  # Agentverse Hosted Agents provide a global `agent`
    agent  # type: ignore[name-defined]  # noqa: B018
    _HOSTED = True
except NameError:
    _HOSTED = False

if _HOSTED:
    agent.include(chat_proto, publish_manifest=True)  # type: ignore[name-defined]
    if PAYMENTS:
        agent.include(payment_proto, publish_manifest=True)  # type: ignore[name-defined]


def load_dotenv(path: str) -> None:
    """Minimal KEY=VALUE loader so local runs need no extra package. Existing env vars win."""
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def build_agent():
    from uagents import Agent

    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env"))

    seed = os.getenv("AGENT_SEED", "").strip()
    if not seed:
        raise SystemExit("Set AGENT_SEED (keep it secret and stable; it fixes the agent address). See .env.example.")
    port = int(os.getenv("AGENT_PORT", "8001"))
    local = Agent(
        name="dallopay_pay_agent",
        seed=seed,
        port=port,
        mailbox=os.getenv("AGENT_MAILBOX", "1") == "1",
        endpoint=None if os.getenv("AGENT_MAILBOX", "1") == "1" else [f"http://127.0.0.1:{port}/submit"],
        publish_agent_details=True,
        description="Hire me to create and verify USDC payment links on Base Sepolia: checkout page, EIP-681 wallet link and an x402 endpoint, then on-chain payment checks.",
        readme_path=os.path.join(os.path.dirname(os.path.abspath(__file__)), "AGENT_README.md"),
    )
    local.include(chat_proto, publish_manifest=True)
    if PAYMENTS:
        local.include(payment_proto, publish_manifest=True)
    return local


if __name__ == "__main__" and not _HOSTED:
    built = build_agent()
    print(f"{AGENT_NAME} address: {built.address}")
    built.run()
