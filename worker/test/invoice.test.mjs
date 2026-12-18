import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NETWORK, TRANSFER_TOPIC, parseAmount, formatUnits, newInvoice, invoiceState, paymentRequired, matchTransfer,
  eip681, transferCalldata, scanWindows, randomId, padTopic, publicView
} from '../src/invoice.js';

const payTo = '0x11351ecc4BA00d7CdFa544B80Cce769F32858c74';
const make = (overrides = {}) => newInvoice({ id: 'inv_abcdefghijkl', requestedUnits: parseAmount('5'), tag: 42, payTo, memo: 'Logo', now: 1_766_000_000_000, startBlock: 100, ...overrides });

test('amounts parse exactly and refuse anything else', () => {
  assert.equal(parseAmount('5'), 5_000_000n);
  assert.equal(parseAmount('2.5'), 2_500_000n);
  assert.equal(parseAmount('0.01'), 10_000n);
  for (const bad of ['', 'abc', '1e3', '-1', '0.0000001', '0.001', '1000.000001', '5,00']) assert.throws(() => parseAmount(bad));
  assert.equal(formatUnits(5_000_042n), '5.000042');
  assert.equal(formatUnits(5_000_000n), '5');
});

test('an invoice carries a unique tag on top of the requested amount', () => {
  const invoice = make();
  assert.equal(invoice.requestedUnits, '5000000');
  assert.equal(invoice.amountUnits, '5000042');
  assert.equal(invoice.payTo, payTo.toLowerCase());
  assert.equal(invoiceState(invoice, 1_766_000_000_000), 'open');
  assert.equal(invoiceState(invoice, 1_766_000_000_000 + 8 * 24 * 3600 * 1000), 'expired');
  assert.throws(() => make({ payTo: '0x123' }));
  assert.throws(() => make({ tag: 0 }));
});

test('x402 v2 requirements match the invoice', () => {
  const body = paymentRequired(make(), 'https://desk.example');
  assert.equal(body.x402Version, 2);
  assert.equal(body.resource.url, 'https://desk.example/x402/inv_abcdefghijkl');
  const [req] = body.accepts;
  assert.deepEqual(req, { scheme: 'exact', network: 'eip155:84532', amount: '5000042', asset: NETWORK.usdc.address, payTo: payTo.toLowerCase(), maxTimeoutSeconds: 600, extra: { name: 'USDC', version: '2' } });
});

test('wallet links encode the exact tagged amount', () => {
  const invoice = make();
  assert.equal(eip681(invoice), `ethereum:${NETWORK.usdc.address}@84532/transfer?address=${payTo.toLowerCase()}&uint256=5000042`);
  const data = transferCalldata(invoice.payTo, invoice.amountUnits);
  assert.equal(data.slice(0, 10), '0xa9059cbb');
  assert.equal(data.length, 10 + 128);
  assert.equal(BigInt('0x' + data.slice(74)), 5_000_042n);
});

test('only the exact USDC transfer to the payee matches', () => {
  const invoice = make();
  const log = (over = {}) => ({ address: NETWORK.usdc.address, topics: [TRANSFER_TOPIC, padTopic('0x' + 'ab'.repeat(20)), padTopic(payTo)], data: '0x' + (5_000_042n).toString(16).padStart(64, '0'), logIndex: '0x3', ...over });
  assert.deepEqual(matchTransfer(invoice, [log()]), { from: '0x' + 'ab'.repeat(20), value: '5000042', logIndex: 3 });
  assert.equal(matchTransfer(invoice, [log({ data: '0x' + (5_000_000n).toString(16).padStart(64, '0') })]), null, 'untagged amount');
  assert.equal(matchTransfer(invoice, [log({ address: '0x' + '11'.repeat(20) })]), null, 'other token');
  assert.equal(matchTransfer(invoice, [log({ topics: [TRANSFER_TOPIC, padTopic(payTo), padTopic('0x' + 'cd'.repeat(20))] })]), null, 'other payee');
  assert.equal(matchTransfer(invoice, []), null);
});

test('scan windows stay inside node limits', () => {
  assert.deepEqual(scanWindows(100, 50_099, 20_000, 4), [[100, 20_099], [20_100, 40_099], [40_100, 50_099]]);
  assert.equal(scanWindows(10, 5).length, 0);
  assert.equal(scanWindows(0, 1_000_000).length, 4);
});

test('ids and public views', () => {
  assert.match(randomId(new Uint8Array(14).fill(7)), /^inv_[a-z0-9]{12}$/);
  const view = publicView(make(), 'https://desk.example', 1_766_000_000_000);
  assert.equal(view.amount, '5.000042');
  assert.equal(view.links.checkout, 'https://desk.example/pay/inv_abcdefghijkl');
  assert.equal(view.paid, null);
});
