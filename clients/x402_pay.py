"""Pay a DalloPay Hire Desk invoice over x402 (version 2, scheme "exact", Base Sepolia USDC).

The payer signs an EIP-3009 `transferWithAuthorization`; the desk forwards it to the public x402.org
facilitator, which submits it on-chain and pays the gas. The payer needs testnet USDC, not ETH.

    PAYER_PRIVATE_KEY=0x... python clients/x402_pay.py https://<desk>/x402/inv_xxxxxxxxxxxx
    python clients/x402_pay.py <url> --dry-run     # sign with a throwaway key and only print the 402 + payload

The key is read from the environment only and never printed.
"""

from __future__ import annotations

import base64
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request

from eth_account import Account

USDC_DOMAIN = {"name": "USDC", "version": "2", "chainId": 84532, "verifyingContract": "0x036CbD53842c5426634e7929541eC2318f3dCF7e"}
TYPES = {
    "TransferWithAuthorization": [
        {"name": "from", "type": "address"},
        {"name": "to", "type": "address"},
        {"name": "value", "type": "uint256"},
        {"name": "validAfter", "type": "uint256"},
        {"name": "validBefore", "type": "uint256"},
        {"name": "nonce", "type": "bytes32"},
    ]
}


def request(url: str, headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], dict]:
    req = urllib.request.Request(url, headers={"accept": "application/json", "user-agent": "dallopay-pay-agent-client/1.0", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, dict(resp.headers), json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, dict(err.headers), json.loads(err.read() or b"{}")


def sign_payment(account, required: dict) -> dict:
    accepted = required["accepts"][0]
    if accepted["network"] != "eip155:84532" or accepted["scheme"] != "exact":
        raise SystemExit(f"Unsupported requirements: {accepted['scheme']} on {accepted['network']}")
    domain = dict(USDC_DOMAIN, name=accepted["extra"]["name"], version=accepted["extra"]["version"], verifyingContract=accepted["asset"])
    now = int(time.time())
    authorization = {
        "from": account.address,
        "to": accepted["payTo"],
        "value": str(accepted["amount"]),
        "validAfter": str(now - 60),
        "validBefore": str(now + int(accepted.get("maxTimeoutSeconds", 600))),
        "nonce": "0x" + secrets.token_hex(32),
    }
    message = dict(authorization, value=int(authorization["value"]), validAfter=int(authorization["validAfter"]), validBefore=int(authorization["validBefore"]))
    signed = Account.sign_typed_data(account.key, domain, TYPES, message)
    return {
        "x402Version": 2,
        "resource": required.get("resource"),
        "accepted": accepted,
        "payload": {"signature": "0x" + signed.signature.hex().removeprefix("0x"), "authorization": authorization},
    }


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    url = sys.argv[1]
    dry = "--dry-run" in sys.argv
    status, headers, body = request(url)
    if status == 200:
        print(json.dumps(body, indent=2))
        return
    if status != 402:
        raise SystemExit(f"Expected 402, got {status}: {body}")
    required = json.loads(base64.b64decode(headers.get("PAYMENT-REQUIRED") or headers.get("payment-required")))
    accepted = required["accepts"][0]
    print(f"402: pay {int(accepted['amount']) / 1_000_000} USDC to {accepted['payTo']} on {accepted['network']}")
    key = os.environ.get("PAYER_PRIVATE_KEY", "").strip()
    account = Account.create() if (dry or not key) else Account.from_key(key)
    if not key and not dry:
        print("PAYER_PRIVATE_KEY is not set: signing with a throwaway key (the facilitator will refuse: no funds).")
    payment = sign_payment(account, required)
    header = base64.b64encode(json.dumps(payment).encode()).decode()
    if dry:
        print(json.dumps({"payer": account.address, "payment": payment}, indent=2))
        return
    status, headers, body = request(url, {"PAYMENT-SIGNATURE": header})
    print(f"HTTP {status}")
    if headers.get("PAYMENT-RESPONSE") or headers.get("payment-response"):
        print("PAYMENT-RESPONSE:", json.loads(base64.b64decode(headers.get("PAYMENT-RESPONSE") or headers.get("payment-response"))))
    print(json.dumps(body, indent=2))


if __name__ == "__main__":
    main()
