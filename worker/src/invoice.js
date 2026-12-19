// Pure invoice logic for the DalloPay Hire Desk. No network, no storage: everything here is tested in Node.

export const NETWORK = {
  key: 'base-sepolia',
  name: 'Base Sepolia (testnet)',
  chainId: 84532,
  caip2: 'eip155:84532',
  explorer: 'https://sepolia.basescan.org',
  usdc: {
    address: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    decimals: 6,
    // EIP-712 domain of Circle's USDC on Base Sepolia, needed by x402 "exact" (EIP-3009).
    name: 'USDC',
    version: '2'
  }
};

export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export const INVOICE_TTL_SECONDS = 7 * 24 * 3600;
export const MAX_REQUEST_UNITS = 1_000_000_000n; // 1,000 USDC: this is a testnet demo, keep amounts small
export const MIN_REQUEST_UNITS = 10_000n; // 0.01 USDC

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const TX_HASH = /^0x[0-9a-fA-F]{64}$/;
const ID = /^inv_[a-z0-9]{12}$/;

export const isAddress = (value) => typeof value === 'string' && ADDRESS.test(value);
export const isTxHash = (value) => typeof value === 'string' && TX_HASH.test(value);
export const isInvoiceId = (value) => typeof value === 'string' && ID.test(value);

// "5", "5.5", "0.01" -> base units (6 decimals). Rejects anything else rather than rounding.
export function parseAmount(text) {
  const value = String(text ?? '').trim();
  const match = /^(\d{1,7})(?:\.(\d{1,6}))?$/.exec(value);
  if (!match) throw new InvoiceError('AMOUNT_INVALID', 'Amount must be a number with at most 6 decimals, e.g. 5 or 2.50');
  const units = BigInt(match[1]) * 1_000_000n + BigInt((match[2] ?? '').padEnd(6, '0'));
  if (units < MIN_REQUEST_UNITS) throw new InvoiceError('AMOUNT_TOO_SMALL', 'Minimum is 0.01 USDC');
  if (units > MAX_REQUEST_UNITS) throw new InvoiceError('AMOUNT_TOO_LARGE', 'Maximum is 1,000 USDC on this testnet desk');
  return units;
}

export function formatUnits(units) {
  const value = BigInt(units);
  const whole = value / 1_000_000n;
  const fraction = (value % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

export class InvoiceError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// Every invoice carries a unique "tag" of 1-999 micro-USDC on top of the requested amount, so a plain transfer
// can be matched to exactly one open invoice for the same payee without asking the payer for a memo.
export function taggedAmount(requestedUnits, tag) {
  if (!Number.isInteger(tag) || tag < 1 || tag > 999) throw new InvoiceError('TAG_INVALID', 'tag out of range');
  return BigInt(requestedUnits) + BigInt(tag);
}

export function newInvoice({ id, requestedUnits, tag, payTo, memo, now, startBlock }) {
  if (!isInvoiceId(id)) throw new InvoiceError('ID_INVALID', 'bad id');
  if (!isAddress(payTo)) throw new InvoiceError('PAYEE_INVALID', 'payTo must be a 0x EVM address');
  const createdAt = Math.floor(now / 1000);
  return {
    id,
    network: NETWORK.key,
    chainId: NETWORK.chainId,
    asset: NETWORK.usdc.address,
    requestedUnits: BigInt(requestedUnits).toString(),
    amountUnits: taggedAmount(requestedUnits, tag).toString(),
    payTo: payTo.toLowerCase(),
    memo: String(memo ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 140),
    createdAt,
    expiresAt: createdAt + INVOICE_TTL_SECONDS,
    startBlock,
    scannedTo: startBlock - 1,
    status: 'open',
    paid: null
  };
}

export function invoiceState(invoice, nowMs) {
  if (invoice.status === 'paid') return 'paid';
  return Math.floor(nowMs / 1000) > invoice.expiresAt ? 'expired' : 'open';
}

// x402 version 2 "exact" requirements for this invoice (EIP-3009 transferWithAuthorization of USDC).
export function paymentRequirements(invoice, origin) {
  return {
    scheme: 'exact',
    network: NETWORK.caip2,
    amount: invoice.amountUnits,
    asset: NETWORK.usdc.address,
    payTo: toChecksumless(invoice.payTo),
    maxTimeoutSeconds: 600,
    extra: { name: NETWORK.usdc.name, version: NETWORK.usdc.version }
  };
}

export function paymentRequired(invoice, origin, error) {
  const body = {
    x402Version: 2,
    resource: {
      url: `${origin}/x402/${invoice.id}`,
      description: invoice.memo || `DalloPay Hire Desk invoice ${invoice.id}`,
      mimeType: 'application/json'
    },
    accepts: [paymentRequirements(invoice, origin)]
  };
  if (error) body.error = error;
  return body;
}

const toChecksumless = (address) => address.toLowerCase();

// EIP-681 link a mobile wallet can open: transfer amountUnits of USDC to payTo on chain 84532.
export function eip681(invoice) {
  return `ethereum:${NETWORK.usdc.address}@${NETWORK.chainId}/transfer?address=${invoice.payTo}&uint256=${invoice.amountUnits}`;
}

export function transferCalldata(to, units) {
  return '0xa9059cbb' + to.toLowerCase().replace(/^0x/, '').padStart(64, '0') + BigInt(units).toString(16).padStart(64, '0');
}

export function publicView(invoice, origin, nowMs) {
  const state = invoiceState(invoice, nowMs);
  return {
    id: invoice.id,
    status: state,
    network: NETWORK.name,
    chainId: invoice.chainId,
    asset: 'USDC',
    assetAddress: invoice.asset,
    amount: formatUnits(invoice.amountUnits),
    amountUnits: invoice.amountUnits,
    requestedAmount: formatUnits(invoice.requestedUnits),
    requestedUnits: invoice.requestedUnits,
    payTo: invoice.payTo,
    memo: invoice.memo,
    createdAt: new Date(invoice.createdAt * 1000).toISOString(),
    expiresAt: new Date(invoice.expiresAt * 1000).toISOString(),
    links: {
      checkout: `${origin}/pay/${invoice.id}`,
      x402: `${origin}/x402/${invoice.id}`,
      eip681: eip681(invoice),
      status: `${origin}/api/invoices/${invoice.id}`
    },
    paid: invoice.paid
      ? { ...invoice.paid, explorer: `${NETWORK.explorer}/tx/${invoice.paid.txHash}` }
      : null
  };
}

const topicAddress = (topic) => '0x' + String(topic).slice(-40).toLowerCase();

// Finds the transfer in a receipt's logs that pays this invoice: USDC contract, Transfer event, to payTo, exact
// tagged amount. Returns {from, value} or null. The receipt must already be successful.
export function matchTransfer(invoice, logs) {
  for (const log of logs ?? []) {
    if (String(log.address).toLowerCase() !== NETWORK.usdc.address.toLowerCase()) continue;
    const topics = log.topics ?? [];
    if (topics.length !== 3 || String(topics[0]).toLowerCase() !== TRANSFER_TOPIC) continue;
    if (topicAddress(topics[2]) !== invoice.payTo) continue;
    const value = BigInt(log.data);
    if (value !== BigInt(invoice.amountUnits)) continue;
    return { from: topicAddress(topics[1]), value: value.toString(), logIndex: Number(log.logIndex) };
  }
  return null;
}

export function padTopic(address) {
  return '0x' + address.toLowerCase().replace(/^0x/, '').padStart(64, '0');
}

// Block windows to scan between the last scanned block and the confirmed head, at most `limit` windows of `size`.
export function scanWindows(fromBlock, toBlock, size = 20_000, limit = 4) {
  const windows = [];
  let start = fromBlock;
  while (start <= toBlock && windows.length < limit) {
    const end = Math.min(start + size - 1, toBlock);
    windows.push([start, end]);
    start = end + 1;
  }
  return windows;
}

export function randomId(bytes) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = 'inv_';
  for (let i = 0; i < 12; i += 1) id += alphabet[bytes[i] % alphabet.length];
  return id;
}
