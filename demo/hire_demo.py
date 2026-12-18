"""Local end-to-end demo: a "hirer" uAgent hires the DalloPay Pay Agent over the real uAgents protocols.

Both agents run in one Bureau (messages are dispatched locally, nothing is registered on Agentverse); the Pay Agent
calls the live Hire Desk, so the invoice is real (Base Sepolia testnet).

    python demo/hire_demo.py

Flow: hirer sends ChatMessage "Bill me 1 USDC ..." -> Pay Agent acks, creates the invoice on the desk, replies with
links and sends an AgentPaymentProtocol RequestPayment -> hirer reads the 402 from the x402 endpoint -> hirer asks
"check <id>" -> Pay Agent reads the chain and reports "Waiting for payment". With PAYER_TX set (a tx hash that paid the
invoice) the hirer also sends CommitPayment and the Pay Agent verifies it on-chain.
"""

from __future__ import annotations

import os
import secrets
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from uuid import uuid4

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "agent"))

from uagents import Agent, Bureau, Context  # noqa: E402
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, TextContent  # noqa: E402
from uagents_core.contrib.protocols.payment import CancelPayment, CommitPayment, CompletePayment, Funds, RequestPayment  # noqa: E402

import payagent  # noqa: E402

sys.stdout.reconfigure(line_buffering=True)

pay = Agent(name="dallopay_pay_agent_demo", seed=secrets.token_hex(16), publish_agent_details=False, enable_agent_inspector=False)
pay.include(payagent.chat_proto)
pay.include(payagent.payment_proto)

hirer = Agent(name="hirer", seed=secrets.token_hex(16), publish_agent_details=False, enable_agent_inspector=False)
state: dict = {"step": 0}


def say(text: str) -> ChatMessage:
    return ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[TextContent(type="text", text=text)])


def probe_402(url: str) -> str:
    req = urllib.request.Request(url, headers={"user-agent": payagent.USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return f"HTTP {resp.status} (already paid)"
    except urllib.error.HTTPError as err:
        return f"HTTP {err.code}, PAYMENT-REQUIRED header present: {bool(err.headers.get('PAYMENT-REQUIRED'))}"


@hirer.on_event("startup")
async def start(ctx: Context):
    print("\n[hirer] -> Pay Agent: Bill me 1 USDC for API access")
    await ctx.send(pay.address, say("Bill me 1 USDC for API access"))


@hirer.on_message(ChatAcknowledgement)
async def acked(ctx: Context, sender: str, msg: ChatAcknowledgement):
    print(f"[hirer] <- ack {str(msg.acknowledged_msg_id)[:8]}")


@hirer.on_message(ChatMessage)
async def reply(ctx: Context, sender: str, msg: ChatMessage):
    text = " ".join(c.text for c in msg.content if isinstance(c, TextContent))
    print(f"\n[hirer] <- Pay Agent:\n{text}\n")
    if state["step"] == 2:
        print("[hirer] demo finished. Pay the checkout link with testnet USDC, then ask the agent to check again.")
        os._exit(0)


@hirer.on_message(RequestPayment)
async def billed(ctx: Context, sender: str, msg: RequestPayment):
    funds = msg.accepted_funds[0]
    print(f"[hirer] <- RequestPayment {funds.amount} {funds.currency} via {funds.payment_method}, reference {msg.reference}")
    print(f"[hirer]    x402 probe of {msg.metadata['x402']}: {probe_402(msg.metadata['x402'])}")
    state["invoice"] = msg.reference
    tx = os.getenv("PAYER_TX", "").strip()
    if tx:
        print(f"[hirer] -> CommitPayment {tx[:12]}…")
        await ctx.send(sender, CommitPayment(funds=Funds(amount=funds.amount, currency="USDC", payment_method=funds.payment_method), recipient=msg.recipient, transaction_id=tx, reference=msg.reference))
    state["step"] = 2
    print(f"[hirer] -> Pay Agent: check {msg.reference}")
    await ctx.send(sender, say(f"check {msg.reference}"))


@hirer.on_message(CompletePayment)
async def completed(ctx: Context, sender: str, msg: CompletePayment):
    print(f"[hirer] <- CompletePayment {msg.transaction_id}")


@hirer.on_message(CancelPayment)
async def cancelled(ctx: Context, sender: str, msg: CancelPayment):
    print(f"[hirer] <- CancelPayment: {msg.reason}")


if __name__ == "__main__":
    bureau = Bureau(port=8110)
    bureau.add(pay)
    bureau.add(hirer)
    bureau.run()
