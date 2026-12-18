import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "agent"))

import payagent as pa  # noqa: E402

ADDR = "0x11351ecc4BA00d7CdFa544B80Cce769F32858c74"
TX = "0x" + "ab" * 32


class ParseIntent(unittest.TestCase):
    def test_create_with_payee_and_memo(self):
        intent = pa.parse_intent(f"Create a payment link for 12.5 USDC to {ADDR} for consulting")
        self.assertEqual(intent, {"action": "create", "amount": "12.5", "pay_to": ADDR, "memo": "consulting", "bill": False})

    def test_create_memo_after_amount(self):
        intent = pa.parse_intent("Create a payment link for 5 USDC for logo design")
        self.assertEqual((intent["amount"], intent["pay_to"], intent["memo"]), ("5", None, "logo design"))

    def test_dollar_sign_and_invoice_word(self):
        self.assertEqual(pa.parse_intent("invoice my client $40 for a website audit")["amount"], "40")

    def test_bill_me_sends_payment_request(self):
        intent = pa.parse_intent("Bill me 1 USDC for API access")
        self.assertTrue(intent["bill"])
        self.assertEqual(intent["memo"], "API access")

    def test_amount_never_taken_from_address(self):
        self.assertEqual(pa.parse_intent(f"make a payment link to {ADDR}")["action"], "need_amount")

    def test_check_verify_x402(self):
        self.assertEqual(pa.parse_intent("is inv_abcdefghijkl paid?"), {"action": "check", "invoice": "inv_abcdefghijkl"})
        self.assertEqual(pa.parse_intent(f"verify inv_abcdefghijkl {TX}"), {"action": "verify", "invoice": "inv_abcdefghijkl", "tx": TX})
        self.assertEqual(pa.parse_intent("x402 details for inv_abcdefghijkl")["action"], "x402")

    def test_help_and_unknown(self):
        self.assertEqual(pa.parse_intent("hello")["action"], "help")
        self.assertEqual(pa.parse_intent("what's the weather in Seoul")["action"], "unknown")


INVOICE = {
    "id": "inv_abcdefghijkl", "status": "open", "network": "Base Sepolia (testnet)", "amount": "5.000042", "amountUnits": "5000042",
    "payTo": ADDR.lower(), "memo": "Logo", "assetAddress": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    "expiresAt": "2026-12-26T00:00:00.000Z", "paid": None,
    "links": {"checkout": "https://desk/pay/inv_abcdefghijkl", "x402": "https://desk/x402/inv_abcdefghijkl", "eip681": "ethereum:0x036...", "status": "https://desk/api/invoices/inv_abcdefghijkl"},
}


class Replies(unittest.TestCase):
    def test_open_invoice_lists_every_way_to_pay(self):
        text = pa.describe_invoice(INVOICE, fresh=True)
        for part in ("5.000042 USDC", "Waiting for payment", "/pay/inv_abcdefghijkl", "/x402/inv_abcdefghijkl", "ethereum:"):
            self.assertIn(part, text)

    def test_paid_invoice_shows_transaction(self):
        paid = dict(INVOICE, status="paid", paid={"via": "x402", "txHash": TX, "from": "0xpayer", "explorer": f"https://sepolia.basescan.org/tx/{TX}"})
        text = pa.describe_invoice(paid)
        self.assertIn("Paid ✅", text)
        self.assertIn("x402", text)
        self.assertNotIn("/pay/", text)

    def test_payment_request_carries_invoice_reference(self):
        req = pa.payment_request_for(INVOICE)
        self.assertEqual(req.reference, "inv_abcdefghijkl")
        self.assertEqual(req.accepted_funds[0].currency, "USDC")
        self.assertEqual(req.accepted_funds[0].amount, "5.000042")

    def test_telemetry_hash_is_stable_and_pseudonymous(self):
        value = pa.hashed_person_id("proj", "key", "agent1qxyz")
        self.assertRegex(value, r"^u_[0-9a-f]{24}$")
        self.assertEqual(value, pa.hashed_person_id("proj", "key", "agent1qxyz"))
        self.assertNotIn("agent1qxyz", value)


if __name__ == "__main__":
    unittest.main()
