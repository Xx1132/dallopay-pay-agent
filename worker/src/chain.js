// Base Sepolia reads. Logs come from PublicNode (50,000-block windows); receipts and the head from either node.
import { NETWORK, TRANSFER_TOPIC, padTopic, scanWindows, matchTransfer } from './invoice.js';

const LOG_NODES = ['https://base-sepolia-rpc.publicnode.com'];
const READ_NODES = ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com', 'https://base-sepolia.drpc.org'];
export const CONFIRMATIONS = 3; // ~6 s on Base Sepolia; a demo threshold, not L1 finality

async function rpc(nodes, method, params) {
  let lastError;
  for (const url of nodes) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(8000)
      });
      const body = await response.json();
      if (body.error) throw new Error(`${method}: ${body.error.message}`);
      if (!body || !('result' in body)) throw new Error(`${method}: no result from ${new URL(url).host}`);
      return body.result;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error(`${method} failed`);
}

const hex = (n) => '0x' + n.toString(16);

export async function headBlock() {
  return Number(BigInt(await rpc(READ_NODES, 'eth_blockNumber', [])));
}

export async function confirmedHead() {
  return (await headBlock()) - CONFIRMATIONS;
}

// Verifies one transaction hash against an invoice. Returns {ok, reason?, match?, blockNumber?}.
export async function verifyTransaction(invoice, txHash) {
  const receipt = await rpc(READ_NODES, 'eth_getTransactionReceipt', [txHash]);
  if (!receipt) return { ok: false, reason: 'TX_NOT_FOUND_OR_PENDING' };
  if (receipt.status !== '0x1') return { ok: false, reason: 'TX_REVERTED' };
  const blockNumber = Number(BigInt(receipt.blockNumber));
  if (blockNumber < invoice.startBlock) return { ok: false, reason: 'TX_OLDER_THAN_INVOICE' };
  const match = matchTransfer(invoice, receipt.logs);
  if (!match) return { ok: false, reason: 'NO_MATCHING_USDC_TRANSFER' };
  const confirmed = await confirmedHead();
  if (blockNumber > confirmed) return { ok: false, reason: 'AWAITING_CONFIRMATIONS', blockNumber };
  return { ok: true, match, blockNumber };
}

// Scans USDC Transfer logs to payTo since the last scanned block and returns the first exact-amount match.
export async function scanForPayment(invoice, isUsed = async () => false) {
  const confirmed = await confirmedHead();
  const windows = scanWindows(invoice.scannedTo + 1, confirmed);
  for (const [from, to] of windows) {
    const logs = await rpc(LOG_NODES, 'eth_getLogs', [{
      address: NETWORK.usdc.address,
      fromBlock: hex(from),
      toBlock: hex(to),
      topics: [TRANSFER_TOPIC, null, padTopic(invoice.payTo)]
    }]);
    for (const log of logs) {
      const match = matchTransfer(invoice, [log]);
      if (match && !(await isUsed(log.transactionHash))) return { found: true, txHash: log.transactionHash, blockNumber: Number(BigInt(log.blockNumber)), match, scannedTo: to };
    }
    invoice.scannedTo = to;
  }
  return { found: false, scannedTo: invoice.scannedTo };
}
