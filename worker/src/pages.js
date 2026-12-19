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
.btn.small{min-height:40px;padding:0 14px;font-size:14px}.created .note{margin:8px 0 0}.next{margin-top:16px;padding-top:12px;border-top:1px solid var(--line)}.next p{margin:4px 0 0}
`;

const shell = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="Hire the DalloPay Pay Agent on ASI:One to create and verify USDC payment links and x402 invoices on Base Sepolia."><style>${style}</style></head><body><main>${body}</main></body></html>`;

export function landingPage({ origin, env, stats, network }) {
  const asi = env.ASI_ONE_URL || '';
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
  ${asi ? `<a class="btn" href="${esc(asi)}" rel="noopener">Chat with the agent on ASI:One</a>` : '<span class="note">ASI:One link: added after Agentverse registration.</span>'}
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
<form id="try"><label for="amount">Amount (USDC)</label><input id="amount" name="amount" value="1.00" inputmode="decimal" required>
<label for="payTo">Pay to (0x address, optional)</label><input id="payTo" name="payTo" placeholder="0x…" autocomplete="off">
<label for="memo">For</label><input id="memo" name="memo" value="Demo invoice" maxlength="140">
<div class="row" style="margin-top:16px"><button class="btn" type="submit">Create invoice</button></div></form>
<div id="try-out" class="status" role="status" aria-live="polite"></div></section>

<section class="panel"><h2>For agents: x402</h2>
<p class="note">Every invoice is an x402 version 2 resource. An unpaid request answers <code>402</code> with <code>PAYMENT-REQUIRED</code>; send <code>PAYMENT-SIGNATURE</code> (an EIP-3009 USDC authorization) and the desk verifies and settles it through the public facilitator at x402.org, then returns <code>200</code> with <code>PAYMENT-RESPONSE</code>.</p>
<pre>curl -i ${esc(origin)}/x402/&lt;invoice id&gt;</pre>
<p class="note">API: <code>POST /api/invoices</code> · <code>GET /api/invoices/:id</code> · <code>POST /api/invoices/:id/verify</code> · <code>GET|POST /x402/:id</code> · <code>GET /health</code></p></section>

<section class="panel"><h2>Honest limits</h2><p class="note">Base Sepolia testnet USDC only, no real money. 3 confirmations, not L1 finality. Invoices live 7 days. Not a licensed payment service. Source: the public GitHub repository linked from the agent's profile.</p>${counts}</section>
<script>
document.getElementById('try').addEventListener('submit', async (event) => {
  event.preventDefault();
  const out = document.getElementById('try-out');
  const form = new FormData(event.target);
  const body = { amount: form.get('amount'), memo: form.get('memo') };
  if (String(form.get('payTo')).trim()) body.payTo = String(form.get('payTo')).trim();
  out.textContent = 'Creating…';
  try {
    const response = await fetch('/api/invoices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) { out.textContent = data.error?.message || 'Could not create the invoice.'; return; }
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
  box.append(link, row, hint, next);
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
<p class="note">Send exactly this amount. The last digits identify this invoice on-chain.</p>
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
  <div class="row"><button class="btn" id="pay" type="button">Pay with browser wallet</button><a class="btn quiet" href="${esc(view.links.eip681)}">Open in mobile wallet</a></div>
  <p class="note">Needs Base Sepolia ETH for gas and testnet USDC (Circle faucet). Agents can pay the x402 endpoint instead: <code>${esc(view.links.x402)}</code></p>
  <label for="hash">Already paid? Paste the transaction hash</label><input id="hash" class="mono" placeholder="0x…" autocomplete="off">
  <div class="row" style="margin-top:12px"><button class="btn quiet" id="check" type="button">Verify transaction</button></div>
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
document.getElementById('check').addEventListener('click', () => {
  const hash = document.getElementById('hash').value.trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) { say('That is not a transaction hash.'); return; }
  verify(hash);
});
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
