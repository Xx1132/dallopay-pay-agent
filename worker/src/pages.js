// Server-rendered pages. Plain HTML + one inline script each, no external hosts.

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const style = `
:root{color-scheme:dark;--bg:#071225;--panel:#0d1c36;--line:rgba(214,228,255,.12);--ink:#eef3ff;--soft:#9fb1d1;--link:#9cc5ff;--ok:#5fd39a;--wait:#f1c66b;--bad:#ff8f8f;--accent:#3b7bff}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(1200px 600px at 70% -10%,#12305a 0,transparent 60%),var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:860px;margin:0 auto;padding:40px 20px 64px}a{color:var(--link)}h1{font-size:clamp(28px,4vw,40px);line-height:1.15;margin:8px 0 12px}h2{font-size:20px;margin:0 0 12px}
.eyebrow{color:var(--soft);font-size:13px;letter-spacing:.04em;text-transform:uppercase}.lead{color:var(--soft);max-width:640px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:20px;margin-top:20px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.card{border:1px solid var(--line);border-radius:14px;padding:14px}
.card b{display:block;margin-bottom:4px}.card span{color:var(--soft);font-size:14px}
code,.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;word-break:break-all;font-variant-ligatures:none}
pre{background:#050d1c;border:1px solid var(--line);border-radius:12px;padding:12px;overflow:auto;font-size:13px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 20px;border-radius:12px;border:0;background:var(--accent);color:#fff;font:600 16px system-ui;cursor:pointer;text-decoration:none}
.btn.quiet{background:transparent;border:1px solid var(--line);color:var(--ink)}.btn:disabled{opacity:.55;cursor:default}
.row{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
dl{display:grid;grid-template-columns:minmax(110px,160px) 1fr;gap:8px 16px;margin:0}dt{color:var(--soft)}dd{margin:0}
.amount{font-size:40px;font-weight:700;letter-spacing:-.02em}.chip{display:inline-flex;gap:6px;align-items:center;border-radius:999px;padding:4px 12px;font-size:14px;border:1px solid currentColor}
.chip.open{color:var(--wait)}.chip.paid{color:var(--ok)}.chip.expired{color:var(--bad)}
label{display:block;color:var(--soft);font-size:14px;margin:12px 0 4px}input{width:100%;min-height:44px;border-radius:10px;border:1px solid var(--line);background:#081530;color:var(--ink);padding:0 12px;font:15px system-ui}
.note{color:var(--soft);font-size:14px}.status{min-height:24px;margin-top:12px}
ol.steps{padding-left:20px}ol.steps li{margin:6px 0}
.hint{color:var(--soft);font-size:13px;margin:6px 0 0}.field-error{color:var(--bad);font-size:14px;margin:6px 0 0}.field-error::before{content:"⚠ "}
input[aria-invalid=true]{border-color:var(--bad)}input:focus-visible{outline:2px solid var(--link);outline-offset:1px}
.fallback{margin-top:12px;padding:12px;border:1px dashed var(--line);border-radius:12px}.fallback.nudge{border-color:var(--wait)}.fallback p{margin:0 0 8px}
.tagline{color:var(--soft);font-size:14px;margin:4px 0 0}
.demo-badge{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:4px 12px;font-size:13px;font-weight:700;letter-spacing:.02em;color:#1b1300;background:var(--wait)}
.chip.simulated{color:var(--wait);border-style:dashed}.demo-panel{border:2px dashed var(--wait)}
.btn.small{min-height:40px;padding:0 14px;font-size:14px}.created .note{margin:8px 0 0}.next{margin-top:16px;padding-top:12px;border-top:1px solid var(--line)}.next p{margin:4px 0 0}
`;

// The agent's live ASI:One page (registered on Agentverse 2026-12-19). A deploy can override it with ASI_ONE_URL.
export const ASI_ONE_URL = 'https://asi1.ai/ai/agent1qt3h6damnrrrxy7enp80wrhjn039c6kdlxcxs27qd22k754zpu73j0pd3j5';
export const FAUCETS = {
  usdc: 'https://faucet.circle.com/',
  eth: 'https://docs.base.org/base-chain/tools/network-faucets'
};

// One line that explains the extra micro-USDC on top of the requested amount (the invoice tag, not a fee).
export function tagLine(view) {
  const extra = BigInt(view.amountUnits) - BigInt(view.requestedUnits ?? Math.round(Number(view.requestedAmount) * 1e6));
  if (extra <= 0n) return '';
  const tag = `0.${extra.toString().padStart(6, '0')}`;
  return `${view.amount} USDC = ${view.requestedAmount} USDC requested + ${tag} USDC invoice tag (≈ $${tag}). The tag is a unique code that matches your transfer to this invoice on-chain. It is not a fee: it goes to the payee with the rest.`;
}

const shell = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="Hire the DalloPay Pay Agent on ASI:One to create and verify USDC payment links and x402 invoices on Base Sepolia."><style>${style}</style></head><body><main>${body}</main></body></html>`;

export function landingPage({ origin, env, stats, network }) {
  const asi = env.ASI_ONE_URL || ASI_ONE_URL;
  const profile = env.AGENTVERSE_URL || '';
  const address = env.AGENT_ADDRESS || '';
  const counts = stats
    ? `<p class="note">Counted by this desk since ${esc(stats.since?.slice(0, 10))}: ${Number(stats.created) || 0} invoices created, ${Number(stats.paid) || 0} paid (${Number(stats.paidViaX402) || 0} via x402, ${Number(stats.paidViaTransfer) || 0} via direct transfer). Testnet only.</p>`
    : '<p class="note">No invoices yet on this desk.</p>';
  return shell('DalloPay Pay Agent · Hire Desk', `
<p class="eyebrow">Fetch.ai uAgent · ASI:One · x402 · ${esc(network.name)}</p>
<h1>Hire an agent to get you paid in USDC.</h1>
<p class="lead">Tell the DalloPay Pay Agent what to charge. It creates a USDC invoice with a checkout link, an EIP-681 wallet link and an x402 payment endpoint, then checks the chain and tells you when it is paid. Non-custodial: funds go straight from the payer to your address. Testnet only (Base Sepolia).</p>
<div class="row">
  <a class="btn" href="${esc(asi)}" target="_blank" rel="noopener">Chat with the agent on ASI:One</a>
  ${profile ? `<a class="btn quiet" href="${esc(profile)}" rel="noopener">Agentverse profile</a>` : ''}
</div>
${address ? `<p class="note">Agent address: <span class="mono">${esc(address)}</span></p>` : ''}

<section class="panel"><h2>What the agent does when hired</h2>
<div class="grid">
  <div class="card"><b>1 · Create</b><span>"Create a payment link for 5 USDC for logo design to 0x…" → invoice, checkout link, EIP-681 link, x402 URL.</span></div>
  <div class="card"><b>2 · Collect</b><span>The payer pays from any wallet, or an agent pays the x402 endpoint with a signed USDC authorization.</span></div>
  <div class="card"><b>3 · Verify</b><span>"Check inv_…" → the desk reads Base Sepolia: exact USDC amount, right payee, successful transaction, 3 confirmations.</span></div>
  <div class="card"><b>4 · Report</b><span>The agent answers with the transaction hash and an explorer link. No balance is held by DalloPay.</span></div>
</div></section>

<section class="panel"><h2>Try the desk without ASI:One</h2>
<p class="note">Creates a real testnet invoice. Leave the address empty to use the demo merchant address.</p>
<form id="try"><label for="amount">Amount (USDC)</label><input id="amount" name="amount" value="1.00" inputmode="decimal" required aria-describedby="amount-error">
<p class="field-error" id="amount-error" role="alert" hidden></p>
<label for="payTo">Pay to (0x address, optional)</label><input id="payTo" name="payTo" placeholder="0x…" autocomplete="off" spellcheck="false" autocapitalize="off" aria-describedby="payTo-hint payTo-error">
<p class="hint" id="payTo-hint">Requires a 0x EVM wallet address (42 chars starting with 0x).</p>
<p class="field-error" id="payTo-error" role="alert" hidden></p>
<label for="memo">For</label><input id="memo" name="memo" value="Demo invoice" maxlength="140">
<div class="row" style="margin-top:16px"><button class="btn" type="submit">Create invoice</button></div></form>
<div id="try-out" class="status" role="status" aria-live="polite"></div></section>

<section class="panel"><h2>For agents: x402</h2>
<p class="note">Every invoice is an x402 version 2 resource. An unpaid request answers <code>402</code> with <code>PAYMENT-REQUIRED</code>; send <code>PAYMENT-SIGNATURE</code> (an EIP-3009 USDC authorization) and the desk verifies and settles it through the public facilitator at x402.org, then returns <code>200</code> with <code>PAYMENT-RESPONSE</code>.</p>
<pre>curl -i ${esc(origin)}/x402/&lt;invoice id&gt;</pre>
<p class="note">API: <code>POST /api/invoices</code> · <code>GET /api/invoices/:id</code> · <code>POST /api/invoices/:id/verify</code> · <code>GET|POST /x402/:id</code> · <code>GET /health</code></p></section>

<section class="panel"><h2>Honest limits</h2><p class="note">Base Sepolia testnet USDC only, no real money. 3 confirmations, not L1 finality. Invoices live 7 days. Not a licensed payment service. Source: the public GitHub repository linked from the agent's profile.</p>${counts}</section>
<script>
const FAUCET_USDC = ${JSON.stringify(FAUCETS.usdc)};
const PAYTO_ERROR ='Enter a valid 0x EVM address (for email or @handle payments, use dallopay.com).';
const AMOUNT_ERROR = 'Enter an amount like 5 or 2.50 (0.01 to 1,000 USDC, up to 6 decimals).';
// Shows or clears the error line that sits directly under a field.
function fieldError(id, message) {
  const input = document.getElementById(id);
  const line = document.getElementById(id + '-error');
  line.textContent = message || '';
  line.hidden = !message;
  if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
}
const payToProblem = (value) => {
  const text = String(value || '').trim();
  if (!text) return '';
  return /^0x[0-9a-fA-F]{40}$/.test(text) ? '' : PAYTO_ERROR;
};
const amountProblem = (value) => {
  const match = /^(\\d{1,7})(?:\\.(\\d{1,6}))?$/.exec(String(value || '').trim());
  if (!match) return AMOUNT_ERROR;
  const units = Number(match[1]) * 1e6 + Number((match[2] || '').padEnd(6, '0'));
  return units < 10000 || units > 1e9 ? AMOUNT_ERROR : '';
};
const payToInput = document.getElementById('payTo');
payToInput.addEventListener('blur', () => fieldError('payTo', payToProblem(payToInput.value)));
payToInput.addEventListener('input', () => { if (!payToProblem(payToInput.value)) fieldError('payTo', ''); });
document.getElementById('amount').addEventListener('input', (event) => { if (!amountProblem(event.target.value)) fieldError('amount', ''); });
document.getElementById('try').addEventListener('submit', async (event) => {
  event.preventDefault();
  const out = document.getElementById('try-out');
  const form = new FormData(event.target);
  const amountBad = amountProblem(form.get('amount'));
  const payToBad = payToProblem(form.get('payTo'));
  fieldError('amount', amountBad);
  fieldError('payTo', payToBad);
  if (amountBad || payToBad) { document.getElementById(amountBad ? 'amount' : 'payTo').focus(); out.textContent = ''; return; }
  const body = { amount: form.get('amount'), memo: form.get('memo') };
  if (String(form.get('payTo')).trim()) body.payTo = String(form.get('payTo')).trim();
  out.textContent = 'Creating…';
  try {
    const response = await fetch('/api/invoices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) {
      const code = data.error?.code || '';
      if (code === 'PAYEE_INVALID') { out.textContent = ''; fieldError('payTo', PAYTO_ERROR); payToInput.focus(); return; }
      if (code.startsWith('AMOUNT_')) { out.textContent = ''; fieldError('amount', data.error.message); document.getElementById('amount').focus(); return; }
      out.textContent = data.error?.message || 'Could not create the invoice.'; return;
    }
    out.textContent = '';
    showCreated(out, data.invoice);
  } catch { out.textContent = 'The desk did not answer. Try again.'; }
});
const LABEL = { open: 'Created', paid: 'Paid', expired: 'Expired' };
const TONE = { open: 'open', paid: 'paid', expired: 'expired' };
const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
function showCreated(out, invoice) {
  const box = el('div', 'created');
  const link = el('a', null, 'Open checkout for ' + invoice.amount + ' USDC (' + invoice.id + ')');
  link.href = invoice.links.checkout;
  const extra = BigInt(invoice.amountUnits) - BigInt(invoice.requestedUnits || invoice.amountUnits);
  const tag = extra > 0n ? '0.' + extra.toString().padStart(6, '0') : '';
  const tagNote = tag ? el('p', 'note', invoice.amount + ' USDC = ' + invoice.requestedAmount + ' USDC requested + ' + tag + ' USDC invoice tag (≈ $' + tag + '): a unique code that matches the payment to this invoice. Not a fee, it goes to the payee.') : null;
  const row = el('div', 'row');
  row.style.marginTop = '12px';
  const chip = el('span', 'chip');
  const refresh = el('button', 'btn quiet small', 'Refresh status');
  refresh.type = 'button';
  const checked = el('span', 'note');
  row.append(chip, refresh, checked);
  const hint = el('p', 'note', 'Waiting for payer settlement. Click Refresh status after payment.');
  const next = el('div', 'next');
  next.append(el('b', null, 'Next step'),
    el('p', 'note', 'Share the payment link with the payer (client or agent). They open it to inspect the x402 terms and settle USDC on Base Sepolia.'),
    el('p', 'note', 'Testnet mode: no real funds are charged.'));
  const faucet = el('p', 'note', 'No testnet funds? ');
  const faucetLink = el('a', null, 'Base Sepolia testnet faucet');
  faucetLink.href = FAUCET_USDC; faucetLink.target = '_blank'; faucetLink.rel = 'noopener';
  faucet.append(faucetLink, document.createTextNode(' (testnet USDC). The checkout page also has a demo that shows the paid state without a transfer.'));
  next.append(faucet);
  box.append(link);
  if (tagNote) box.append(tagNote);
  box.append(row, hint, next);
  out.append(box);
  let at = Date.now();
  const ago = () => {
    const s = Math.round((Date.now() - at) / 1000);
    checked.textContent = s < 10 ? 'Checked just now' : s < 60 ? 'Checked ' + s + 's ago' : 'Checked ' + Math.floor(s / 60) + ' min ago';
  };
  const draw = (view) => {
    chip.textContent = LABEL[view.status] || view.status;
    chip.className = 'chip ' + (TONE[view.status] || '');
    hint.hidden = view.status !== 'open';
  };
  draw(invoice); ago();
  setInterval(ago, 5000);
  refresh.addEventListener('click', async () => {
    refresh.disabled = true;
    checked.textContent = 'Checking…';
    try {
      const response = await fetch('/api/invoices/' + encodeURIComponent(invoice.id), { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.invoice) throw new Error('bad answer');
      draw(data.invoice);
      at = Date.now(); ago();
    } catch { checked.textContent = 'Could not check. Try again.'; }
    finally { refresh.disabled = false; }
  });
}
</script>`);
}

export function checkoutPage({ view, network, calldata }) {
  const paid = view.status === 'paid';
  return shell(`Pay ${view.amount} USDC · DalloPay`, `
<p class="eyebrow">DalloPay Pay Agent · checkout · ${esc(network.name)}</p>
<div class="row"><span class="chip ${esc(view.status)}" id="chip">${paid ? 'Paid' : view.status === 'expired' ? 'Expired' : 'Waiting for payment'}</span></div>
<div class="amount" style="margin-top:12px">${esc(view.amount)} <span style="font-size:20px">USDC</span></div>
<p class="note">Send exactly this amount.</p>
${tagLine(view) ? `<p class="tagline" id="tagline">${esc(tagLine(view))}</p>` : ''}
<section class="panel"><dl>
  <dt>For</dt><dd>${esc(view.memo || '—')}</dd>
  <dt>Pay to</dt><dd class="mono">${esc(view.payTo)}</dd>
  <dt>Network</dt><dd>${esc(network.name)} · chain ${esc(view.chainId)}</dd>
  <dt>Token</dt><dd>USDC <span class="mono">${esc(view.assetAddress)}</span></dd>
  <dt>Invoice</dt><dd class="mono">${esc(view.id)}</dd>
  <dt>Expires</dt><dd>${esc(view.expiresAt.replace('T', ' ').slice(0, 16))} UTC</dd>
</dl></section>
<section class="panel" id="pay-box" ${paid ? 'hidden' : ''}>
  <h2>Pay</h2>
  <div class="row"><button class="btn" id="pay" type="button">Pay with browser wallet</button><a class="btn quiet" id="mobile" href="${esc(view.links.eip681)}">Open in mobile wallet</a></div>
  <div class="fallback" id="fallback">
    <p class="note">Requires a wallet app such as MetaMask or Coinbase Wallet. If nothing opens on iPhone, copy the link below and open it inside your wallet browser.</p>
    <p class="mono" id="checkout-link">${esc(view.links.checkout)}</p>
    <div class="row"><button class="btn quiet small" id="copy-link" type="button">Copy payment link</button><span class="note" id="copy-said" role="status" aria-live="polite"></span></div>
  </div>
  <p class="note">Needs Base Sepolia ETH for gas and testnet USDC. No testnet funds? <a href="${esc(FAUCETS.usdc)}" target="_blank" rel="noopener">Base Sepolia testnet faucet</a> (USDC) · <a href="${esc(FAUCETS.eth)}" target="_blank" rel="noopener">ETH for gas</a>. Agents can pay the x402 endpoint instead: <code>${esc(view.links.x402)}</code></p>
  <label for="hash">Already paid? Paste the transaction hash</label><input id="hash" class="mono" placeholder="0x…" autocomplete="off" spellcheck="false" autocapitalize="off" aria-describedby="hash-error">
  <p class="field-error" id="hash-error" role="alert" hidden></p>
  <div class="row" style="margin-top:12px"><button class="btn quiet" id="check" type="button">Verify transaction</button></div>
  <div class="next"><b>Just looking?</b><p class="note">See what the payer and the agent see once an invoice is paid. Nothing is sent and this invoice stays unpaid.</p>
  <div class="row" style="margin-top:8px"><button class="btn quiet small" id="simulate" type="button">Simulate paid invoice (Demo)</button></div></div>
</section>
<section class="panel demo-panel" id="demo" hidden aria-labelledby="demo-title">
  <div class="row"><span class="demo-badge" id="demo-badge">SIMULATED PAID (Demo only — no on-chain transfer)</span></div>
  <h2 id="demo-title" style="margin-top:12px">DEMO SIMULATION — not an on-chain payment</h2>
  <p class="note">This is how the receipt looks after a real payment is verified on Base Sepolia. No transaction exists, so there is no hash and no explorer link. The invoice above is still waiting for payment.</p>
  <dl>
    <dt>Status</dt><dd>Paid · Verified <span class="chip simulated">Simulated</span></dd>
    <dt>Amount</dt><dd>${esc(view.amount)} USDC</dd>
    <dt>Paid via</dt><dd>— (demo, nothing was sent)</dd>
    <dt>Transaction</dt><dd>— (no on-chain transaction)</dd>
    <dt>Checks a real payment passes</dt><dd>USDC contract · exact amount ${esc(view.amount)} · payee ${esc(view.payTo)} · successful transaction · 3 confirmations</dd>
  </dl>
  <div class="row" style="margin-top:16px"><button class="btn quiet small" id="end-demo" type="button">End demo</button></div>
</section>
<div id="status" class="status" role="status" aria-live="polite"></div>
<section class="panel" id="receipt" ${paid ? '' : 'hidden'}><h2>Receipt</h2><dl id="receipt-list"></dl></section>
<script>
const invoice = ${JSON.stringify(view).replace(/</g, '\\u003c')};
const CHAIN = '0x' + (${Number(view.chainId)}).toString(16);
const DATA = ${JSON.stringify(calldata)};
const status = document.getElementById('status');
const say = (text) => { status.textContent = text; };
function showReceipt(view) {
  document.getElementById('chip').textContent = 'Paid';
  document.getElementById('chip').className = 'chip paid';
  document.getElementById('pay-box').hidden = true;
  document.getElementById('demo').hidden = true;
  const list = document.getElementById('receipt-list');
  list.textContent = '';
  const rows = [['Paid via', view.paid.via === 'x402' ? 'x402 (facilitator settlement)' : 'USDC transfer'], ['From', view.paid.from], ['Transaction', view.paid.txHash]];
  for (const [k, v] of rows) { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.className = 'mono'; dd.textContent = v || '—'; list.append(dt, dd); }
  const dt = document.createElement('dt'); dt.textContent = 'Explorer'; const dd = document.createElement('dd'); const a = document.createElement('a'); a.href = view.paid.explorer; a.textContent = 'View on BaseScan'; a.rel = 'noopener'; dd.append(a); list.append(dt, dd);
  document.getElementById('receipt').hidden = false;
  say('Payment confirmed on-chain.');
}
if (invoice.paid) showReceipt(invoice);
async function poll(times) {
  for (let i = 0; i < times; i += 1) {
    const response = await fetch('/api/invoices/' + invoice.id).then((r) => r.json()).catch(() => null);
    if (response?.invoice?.status === 'paid') { showReceipt(response.invoice); return true; }
    await new Promise((r) => setTimeout(r, 5000));
  }
  return false;
}
async function verify(hash) {
  for (let i = 0; i < 24; i += 1) {
    const response = await fetch('/api/invoices/' + invoice.id + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ txHash: hash }) }).then((r) => r.json()).catch(() => null);
    if (response?.verified) { showReceipt(response.invoice); return; }
    const reason = response?.reason || response?.error?.code || 'NO_ANSWER';
    if (!['TX_NOT_FOUND_OR_PENDING', 'AWAITING_CONFIRMATIONS', 'NO_ANSWER'].includes(reason)) { say('Not accepted: ' + reason); return; }
    say(reason === 'AWAITING_CONFIRMATIONS' ? 'In a block, waiting for confirmations…' : 'Waiting for the transaction…');
    await new Promise((r) => setTimeout(r, 4000));
  }
  say('Still not confirmed. Check again in a minute.');
}
const hashInput = document.getElementById('hash');
const hashError = document.getElementById('hash-error');
function hashProblem(message) {
  hashError.textContent = message || '';
  hashError.hidden = !message;
  if (message) hashInput.setAttribute('aria-invalid', 'true'); else hashInput.removeAttribute('aria-invalid');
}
hashInput.addEventListener('input', () => { if (/^0x[0-9a-fA-F]{64}$/.test(hashInput.value.trim()) || !hashInput.value.trim()) hashProblem(''); });
document.getElementById('check').addEventListener('click', () => {
  const hash = hashInput.value.trim();
  if (!hash) { hashProblem('That is not a transaction hash. Paste the 0x… hash (66 characters) from your wallet.'); hashInput.focus(); return; }
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) { hashProblem('That is not a transaction hash. It starts with 0x and has 64 hex characters after it.'); hashInput.focus(); return; }
  hashProblem('');
  verify(hash);
});
// Mobile wallet link: an ethereum: link only opens if a wallet app is installed. If the page is still in front
// shortly after the tap, nothing opened (Safari shows "address is invalid"), so point at the copy fallback.
const fallback = document.getElementById('fallback');
document.getElementById('mobile').addEventListener('click', () => {
  setTimeout(() => {
    if (document.visibilityState === 'visible') {
      fallback.classList.add('nudge');
      fallback.scrollIntoView({ block: 'nearest' });
    }
  }, 1600);
});
document.getElementById('copy-link').addEventListener('click', async () => {
  const said = document.getElementById('copy-said');
  const link = invoice.links.checkout;
  try { await navigator.clipboard.writeText(link); said.textContent = 'Copied. Paste it in your wallet app’s browser.'; }
  catch {
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('checkout-link'));
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    said.textContent = 'Could not copy automatically. The link is selected: copy it from here.';
  }
});
// Demo only: shows the paid layout without touching the invoice. No request is sent and no hash is invented.
const demo = document.getElementById('demo');
document.getElementById('simulate').addEventListener('click', () => {
  demo.hidden = false;
  demo.scrollIntoView({ block: 'start', behavior: 'smooth' });
  document.getElementById('demo-badge').focus?.();
});
document.getElementById('end-demo').addEventListener('click', () => { demo.hidden = true; document.getElementById('simulate').focus(); });
document.getElementById('pay').addEventListener('click', async () => {
  const eth = window.ethereum;
  if (!eth) { say('No browser wallet found. Use the mobile wallet link or paste a transaction hash.'); return; }
  const button = document.getElementById('pay');
  button.disabled = true;
  try {
    const [from] = await eth.request({ method: 'eth_requestAccounts' });
    try { await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN }] }); }
    catch (error) {
      if (error && error.code === 4902) await eth.request({ method: 'wallet_addEthereumChain', params: [{ chainId: CHAIN, chainName: 'Base Sepolia', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://sepolia.base.org'], blockExplorerUrls: ['https://sepolia.basescan.org'] }] });
      else throw error;
    }
    say('Approve the transfer in your wallet…');
    const hash = await eth.request({ method: 'eth_sendTransaction', params: [{ from, to: invoice.assetAddress, data: DATA, value: '0x0' }] });
    document.getElementById('hash').value = hash;
    say('Sent. Waiting for the network…');
    await verify(hash);
  } catch (error) {
    say(error && error.code === 4001 ? 'You cancelled in the wallet. Nothing was sent.' : 'The wallet did not send: ' + (error && error.message ? error.message : 'unknown error'));
  } finally { button.disabled = false; }
});
if (!invoice.paid && invoice.status === 'open') poll(60);
</script>`);
}

export const notFoundPage = () => shell('Not found · DalloPay Pay Agent', '<h1>Not found</h1><p class="lead">No invoice or page here. <a href="/">Back to the desk</a></p>');
