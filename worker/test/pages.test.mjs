import test from 'node:test';
import assert from 'node:assert/strict';
import { landingPage, checkoutPage, tagLine, ASI_ONE_URL } from '../src/pages.js';
import { NETWORK, newInvoice, parseAmount, publicView, transferCalldata } from '../src/invoice.js';
import worker from '../src/index.js';
import { frameAncestors, PREVIEW_FRAME_ORIGIN } from '../src/headers.js';
import fs from 'node:fs';

test('the Worker entry exports only handlers (the runtime refuses anything else)', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^export const /m);
});

const payTo = '0x11351ecc4BA00d7CdFa544B80Cce769F32858c74';
const invoice = newInvoice({ id: 'inv_abcdefghijkl', requestedUnits: parseAmount('1.00'), tag: 19, payTo, memo: 'Demo', now: Date.now(), startBlock: 100 });
const view = publicView(invoice, 'https://desk.test', Date.now());
const checkout = checkoutPage({ view, network: NETWORK, calldata: transferCalldata(invoice.payTo, invoice.amountUnits) });
const landing = landingPage({ origin: 'https://desk.test', env: {}, stats: null, network: NETWORK });

const scripts = (page) => [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const after = (page, a, b) => page.indexOf(b) > page.indexOf(a) && page.indexOf(a) >= 0;

test('inline scripts are valid JavaScript', () => {
  for (const source of [...scripts(landing), ...scripts(checkout)]) assert.doesNotThrow(() => new Function(source));
});

test('Pay to has a fixed hint and an error line right under the field', () => {
  assert.match(landing, /Requires a 0x EVM wallet address \(42 chars starting with 0x\)\./);
  assert.match(landing, /Enter a valid 0x EVM address \(for email or @handle payments, use dallopay\.com\)\./);
  const field = landing.indexOf('id="payTo"');
  const hint = landing.indexOf('id="payTo-hint"');
  const error = landing.indexOf('id="payTo-error"');
  const memo = landing.indexOf('id="memo"');
  assert.ok(field < hint && hint < error && error < memo, 'hint and error sit between Pay to and the next field');
});

test('the ASI:One link is the live agent page', () => {
  assert.equal(ASI_ONE_URL, 'https://asi1.ai/ai/agent1qt3h6damnrrrxy7enp80wrhjn039c6kdlxcxs27qd22k754zpu73j0pd3j5');
  assert.ok(landing.includes(`href="${ASI_ONE_URL}"`));
  assert.doesNotMatch(landing, /added after Agentverse registration/);
});

test('the micro-amount is explained under the amount and is not a fee', () => {
  assert.equal(view.amount, '1.000019');
  const line = tagLine(view);
  assert.match(line, /1\.000019 USDC = 1 USDC requested \+ 0\.000019 USDC invoice tag/);
  assert.match(line, /≈ \$0\.000019/);
  assert.match(line, /not a fee/);
  assert.ok(after(checkout, 'class="amount"', 'id="tagline"'));
});

test('checkout: faucet, mobile wallet fallback with copy, inline hash error', () => {
  assert.match(checkout, /Base Sepolia testnet faucet/);
  assert.match(checkout, /Requires a wallet app such as MetaMask or Coinbase Wallet\. If nothing opens on iPhone, copy the link below and open it inside your wallet browser\./);
  assert.ok(after(checkout, 'id="mobile"', 'id="copy-link"'));
  assert.match(checkout, />Copy payment link</);
  const hash = checkout.indexOf('id="hash"');
  const error = checkout.indexOf('id="hash-error"');
  const verify = checkout.indexOf('id="check"');
  assert.ok(hash < error && error < verify, 'the hash error sits right under the field');
  assert.doesNotMatch(checkout, /say\('That is not a transaction hash/);
});

test('the demo is labelled and never invents a transaction', () => {
  assert.match(checkout, /Simulate paid invoice \(Demo\)/);
  assert.match(checkout, /SIMULATED PAID \(Demo only — no on-chain transfer\)/);
  assert.match(checkout, /DEMO SIMULATION — not an on-chain payment/);
  const demo = checkout.slice(checkout.indexOf('id="demo"'), checkout.indexOf('id="status"'));
  assert.doesNotMatch(demo, /0x[0-9a-f]{64}/i, 'no hash-looking value in the demo panel');
  assert.doesNotMatch(demo, /basescan/i);
  const script = scripts(checkout).join('\n');
  const simulate = script.slice(script.indexOf("getElementById('simulate')"), script.indexOf("getElementById('end-demo')"));
  assert.doesNotMatch(simulate, /fetch\(/, 'the demo sends no request');
});

test('frames: only the preview origin, only on the landing page and checkout', async () => {
  assert.equal(frameAncestors(true), `frame-ancestors ${PREVIEW_FRAME_ORIGIN}`);
  assert.equal(frameAncestors(false), "frame-ancestors 'none'");
  const kv = new Map([['inv:inv_abcdefghijkl', JSON.stringify({ ...invoice, status: 'paid', paid: { via: 'transfer', txHash: '0x' + 'a'.repeat(64), from: payTo.toLowerCase() } })]]);
  const env = { INVOICES: { get: async (k, t) => (kv.has(k) ? (t === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null), put: async () => {}, delete: async () => {} } };
  const csp = async (path) => (await worker.fetch(new Request('https://desk.test' + path), env)).headers.get('content-security-policy');
  assert.match(await csp('/'), /frame-ancestors https:\/\/app\.merryshipmas\.com/);
  assert.match(await csp('/pay/inv_abcdefghijkl'), /frame-ancestors https:\/\/app\.merryshipmas\.com/);
  assert.match(await csp('/nope'), /frame-ancestors 'none'/);
  const x402 = await worker.fetch(new Request('https://desk.test/x402/inv_abcdefghijkl'), env);
  assert.equal(x402.status, 200, 'a paid invoice answers the x402 resource with the receipt');
});
