// DalloPay Hire Desk: the payment backend the DalloPay Pay Agent (a Fetch.ai uAgent) is hired to operate.
// Creates USDC invoices on Base Sepolia, serves an x402 v2 resource per invoice (settled through the public
// x402.org facilitator), a browser checkout, and on-chain verification of plain USDC transfers.
import {
  NETWORK, InvoiceError, parseAmount, formatUnits, isAddress, isTxHash, isInvoiceId, newInvoice, invoiceState,
  paymentRequired, paymentRequirements, publicView, randomId, transferCalldata
} from './invoice.js';
import { headBlock, verifyTransaction, scanForPayment } from './chain.js';
import { landingPage, checkoutPage, notFoundPage } from './pages.js';
import { frameAncestors } from './headers.js';

const FACILITATOR = 'https://x402.org/facilitator';
const KEEP = 30 * 24 * 3600;
const LIMIT_PER_IP_HOUR = 30;
const LIMIT_PER_DAY = 400;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, PAYMENT-SIGNATURE, X-PAYMENT',
  'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE'
};

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body, null, 2), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors, ...headers }
});
const html = (body, status = 200, { framable = false } = {}) => new Response(body, {
  status,
  headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': `default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; ${frameAncestors(framable)}`,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  }
});
const b64 = (value) => btoa(JSON.stringify(value));
const unb64 = (value) => JSON.parse(atob(value));

async function readInvoice(env, id) {
  if (!isInvoiceId(id)) return null;
  return env.INVOICES.get(`inv:${id}`, 'json');
}
const writeInvoice = (env, invoice) => env.INVOICES.put(`inv:${invoice.id}`, JSON.stringify(invoice), { expirationTtl: KEEP });

async function bumpStat(env, field) {
  const stats = (await env.INVOICES.get('stats', 'json')) ?? { created: 0, paid: 0, paidViaX402: 0, paidViaTransfer: 0, since: new Date().toISOString() };
  stats[field] = (stats[field] ?? 0) + 1;
  await env.INVOICES.put('stats', JSON.stringify(stats));
}

async function rateLimit(env, request) {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const hour = new Date().toISOString().slice(0, 13);
  const day = hour.slice(0, 10);
  const ipKey = `rl:ip:${ip}:${hour}`;
  const dayKey = `rl:day:${day}`;
  const [ipCount, dayCount] = await Promise.all([env.INVOICES.get(ipKey), env.INVOICES.get(dayKey)]);
  if (Number(ipCount ?? 0) >= LIMIT_PER_IP_HOUR || Number(dayCount ?? 0) >= LIMIT_PER_DAY) {
    throw new InvoiceError('RATE_LIMITED', 'Too many invoices right now. Try again later.', 429);
  }
  await Promise.all([
    env.INVOICES.put(ipKey, String(Number(ipCount ?? 0) + 1), { expirationTtl: 3700 }),
    env.INVOICES.put(dayKey, String(Number(dayCount ?? 0) + 1), { expirationTtl: 90000 })
  ]);
}

async function markPaid(env, invoice, paid, field) {
  const claim = await env.INVOICES.get(`tx:${paid.txHash}`);
  if (claim && claim !== invoice.id) throw new InvoiceError('TX_ALREADY_USED', 'That transaction already paid another invoice.', 409);
  invoice.status = 'paid';
  invoice.paid = { ...paid, confirmedAt: new Date().toISOString() };
  await env.INVOICES.put(`tx:${paid.txHash}`, invoice.id, { expirationTtl: KEEP });
  await writeInvoice(env, invoice);
  await env.INVOICES.delete(`tag:${invoice.payTo}:${invoice.amountUnits}`);
  await bumpStat(env, 'paid');
  await bumpStat(env, field);
}

async function createInvoice(env, request, origin) {
  let body;
  try {
    body = await request.json();
  } catch {
    throw new InvoiceError('BODY_INVALID', 'Send a JSON body: {"amount":"5","payTo":"0x...","memo":"..."}');
  }
  const requestedUnits = parseAmount(body.amount);
  const payTo = String(body.payTo ?? env.DEFAULT_PAYEE ?? '').trim();
  if (!isAddress(payTo)) throw new InvoiceError('PAYEE_INVALID', 'payTo must be a 0x EVM address (40 hex characters).');
  await rateLimit(env, request);
  let startBlock;
  try { startBlock = await headBlock(); } catch (error) {
    console.log(JSON.stringify({ event: 'head_failed', message: String(error.message ?? error).slice(0, 200) }));
    throw new InvoiceError('CHAIN_UNAVAILABLE', 'Could not read Base Sepolia right now. Try again in a moment.', 503);
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const bytes = crypto.getRandomValues(new Uint8Array(14));
    const tag = 1 + (((bytes[12] << 8) | bytes[13]) % 999);
    const invoice = newInvoice({ id: randomId(bytes), requestedUnits, tag, payTo, memo: body.memo, now: Date.now(), startBlock });
    const tagKey = `tag:${invoice.payTo}:${invoice.amountUnits}`;
    if (await env.INVOICES.get(tagKey)) continue; // another open invoice uses this exact amount for this payee
    await env.INVOICES.put(tagKey, invoice.id, { expirationTtl: 8 * 24 * 3600 });
    await writeInvoice(env, invoice);
    await bumpStat(env, 'created');
    return json({ invoice: publicView(invoice, origin, Date.now()), x402: paymentRequired(invoice, origin) }, 201);
  }
  throw new InvoiceError('TAG_EXHAUSTED', 'Could not reserve a unique amount, try a different amount.', 503);
}

async function refresh(env, invoice) {
  if (invoiceState(invoice, Date.now()) !== 'open') return invoice;
  const last = invoice.lastScanAt ?? 0;
  if (Date.now() - last < 8000) return invoice;
  invoice.lastScanAt = Date.now();
  const isUsed = async (hash) => {
    const claim = await env.INVOICES.get(`tx:${hash}`);
    return Boolean(claim && claim !== invoice.id);
  };
  try {
    const result = await scanForPayment(invoice, isUsed);
    if (result.found) {
      await markPaid(env, invoice, { via: 'transfer', txHash: result.txHash, from: result.match.from, blockNumber: result.blockNumber }, 'paidViaTransfer');
      return invoice;
    }
    invoice.scannedTo = result.scannedTo;
  } catch (error) {
    invoice.lastScanError = String(error.message ?? error).slice(0, 160);
  }
  await writeInvoice(env, invoice);
  return invoice;
}

async function verifyHash(env, invoice, origin, request) {
  const body = await request.json().catch(() => ({}));
  const txHash = String(body.txHash ?? '').trim();
  if (!isTxHash(txHash)) throw new InvoiceError('TX_INVALID', 'txHash must be a 0x transaction hash (64 hex characters).');
  if (invoice.status === 'paid') return json({ verified: invoice.paid.txHash.toLowerCase() === txHash.toLowerCase(), invoice: publicView(invoice, origin, Date.now()) });
  if (invoiceState(invoice, Date.now()) === 'expired') throw new InvoiceError('INVOICE_EXPIRED', 'This invoice has expired.', 410);
  const result = await verifyTransaction(invoice, txHash);
  if (!result.ok) return json({ verified: false, reason: result.reason, invoice: publicView(invoice, origin, Date.now()) }, 200);
  await markPaid(env, invoice, { via: 'transfer', txHash, from: result.match.from, blockNumber: result.blockNumber }, 'paidViaTransfer');
  return json({ verified: true, invoice: publicView(invoice, origin, Date.now()) });
}

function sameRequirements(accepted, expected) {
  if (!accepted || typeof accepted !== 'object') return false;
  return accepted.scheme === expected.scheme
    && accepted.network === expected.network
    && String(accepted.amount) === expected.amount
    && String(accepted.asset).toLowerCase() === expected.asset.toLowerCase()
    && String(accepted.payTo).toLowerCase() === expected.payTo.toLowerCase();
}

async function facilitator(path, body) {
  const response = await fetch(`${FACILITATOR}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25000)
  });
  const text = await response.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = { raw: text.slice(0, 300) }; }
  return { status: response.status, body: parsed };
}

async function x402(env, invoice, origin, request) {
  const receipt = () => ({ paid: true, invoice: publicView(invoice, origin, Date.now()) });
  if (invoice.status === 'paid') return json(receipt());
  const required = paymentRequired(invoice, origin);
  const challenge = (error, status = 402) => {
    const body = error ? { ...required, error } : required;
    return json(body, status, { 'PAYMENT-REQUIRED': b64(body) });
  };
  if (invoiceState(invoice, Date.now()) === 'expired') return challenge('invoice_expired', 410);
  const header = request.headers.get('PAYMENT-SIGNATURE') ?? request.headers.get('X-PAYMENT');
  if (!header) return challenge();
  let payload;
  try { payload = unb64(header); } catch { return challenge('invalid_payment_signature_encoding'); }
  const expected = paymentRequirements(invoice, origin);
  if (!sameRequirements(payload.accepted, expected)) return challenge('requirements_mismatch');
  const envelope = { x402Version: 2, paymentPayload: payload, paymentRequirements: expected };
  const verified = await facilitator('verify', envelope);
  if (!verified.body?.isValid) return challenge(verified.body?.invalidReason ?? `verify_failed_${verified.status}`);
  const settled = await facilitator('settle', envelope);
  if (!settled.body?.success || !isTxHash(settled.body?.transaction)) return challenge(settled.body?.errorReason ?? `settle_failed_${settled.status}`);
  await markPaid(env, invoice, { via: 'x402', txHash: settled.body.transaction, from: String(settled.body.payer ?? payload.payload?.authorization?.from ?? '').toLowerCase() }, 'paidViaX402');
  return json(receipt(), 200, { 'PAYMENT-RESPONSE': b64({ success: true, transaction: settled.body.transaction, network: NETWORK.caip2, payer: settled.body.payer }) });
}

async function handle(request, env) {
  const url = new URL(request.url);
  const origin = env.PUBLIC_ORIGIN || url.origin;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  if (path === '/' && request.method === 'GET') {
    const stats = (await env.INVOICES.get('stats', 'json')) ?? null;
    return html(landingPage({ origin, env, stats, network: NETWORK }), 200, { framable: true });
  }
  if (path === '/health') {
    let head = null;
    let chainError = null;
    try { head = await headBlock(); } catch (error) { chainError = String(error.message ?? error).slice(0, 160); }
    return json({ ok: head !== null, network: NETWORK.caip2, headBlock: head, chainError, facilitator: FACILITATOR, agent: env.AGENT_ADDRESS || null });
  }
  if (path === '/api/invoices' && request.method === 'POST') return createInvoice(env, request, origin);

  let match = /^\/api\/invoices\/([^/]+)(\/verify)?$/.exec(path);
  if (match) {
    const invoice = await readInvoice(env, match[1]);
    if (!invoice) throw new InvoiceError('NOT_FOUND', 'No such invoice.', 404);
    if (match[2] && request.method === 'POST') return verifyHash(env, invoice, origin, request);
    if (!match[2] && request.method === 'GET') return json({ invoice: publicView(await refresh(env, invoice), origin, Date.now()) });
  }
  match = /^\/x402\/([^/]+)$/.exec(path);
  if (match && (request.method === 'GET' || request.method === 'POST')) {
    const invoice = await readInvoice(env, match[1]);
    if (!invoice) throw new InvoiceError('NOT_FOUND', 'No such invoice.', 404);
    return x402(env, invoice, origin, request);
  }
  match = /^\/pay\/([^/]+)$/.exec(path);
  if (match && request.method === 'GET') {
    const invoice = await readInvoice(env, match[1]);
    if (!invoice) return html(notFoundPage(), 404);
    const view = publicView(await refresh(env, invoice), origin, Date.now());
    return html(checkoutPage({ view, network: NETWORK, calldata: transferCalldata(invoice.payTo, invoice.amountUnits) }), 200, { framable: true });
  }
  if (path.startsWith('/api/') || path.startsWith('/x402')) throw new InvoiceError('NOT_FOUND', 'Unknown endpoint.', 404);
  return html(notFoundPage(), 404);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      if (error instanceof InvoiceError) return json({ error: { code: error.code, message: error.message } }, error.status);
      console.log(JSON.stringify({ event: 'unhandled', message: String(error?.message ?? error).slice(0, 200) }));
      return json({ error: { code: 'INTERNAL', message: 'Something went wrong on the desk. Try again.' } }, 500);
    }
  }
};

export { formatUnits };
