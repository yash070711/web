import { api } from './api.js';
import { allCoverages, cloneComponents, cloneQuestions, lobsOf, remapQuestionRefs } from './product-model.js';
import { getRole } from './role.js';

const productsApi = api('products');
const orgsApi = api('organisations');
const distApi = api('distributions');
const versionsApi = api('distributed_versions');
const releasesApi = api('product_releases');

const el = (id) => document.getElementById(id);

const ORG_TYPES = ['All', 'MGU', 'MGA', 'Broker', 'Agent'];
// An MGU passes on the versions the carrier distributed to it, to these partner types only.
const MGU_TARGETS = ['MGA', 'Broker', 'Agent'];
const role = getRole();
const isMgu = role.role === 'MGU';
const CURRENCIES = ['USD', 'CAD', 'GBP', 'EUR'];
const AUTHORITIES = [
  ['Binding', 'May bind eligible risks within delegated limits.'],
  ['Brokerage', 'May place or broker business.'],
  ['Bind Rating', 'May apply approved rating factors.'],
];
const PERMISSIONS = [
  ['canQuote', 'Can Quote', 'Generate quotes for eligible risks.'],
  ['canBind', 'Can Bind', 'Bind policies within delegated authority.'],
  ['canEndorse', 'Can Endorse', 'Make permitted policy changes.'],
];
// Any distribution can also give credit: the limit, how often it is billed and the amount reserved.
const BILLING_CYCLES = ['Daily', 'Weekly', 'Fortnightly', 'Monthly', 'Quarterly', 'Yearly'];
const STEPS = [
  ['Select product', 'Product and version'],
  ['Choose partner', 'Organisation type and name'],
  ['Configure terms', 'Authority, coverages and rules'],
];

const baseTerms = () => ({
  from: new Date().toISOString().slice(0, 10),
  to: '',
  policyLimit: '1000000',
  policyCurrency: 'USD',
  authority: ['Binding', 'Brokerage', 'Bind Rating'],
  canQuote: true,
  canBind: true,
  canEndorse: false,
  claimAuth: 'No',
  claimLimit: '',
  claimCurrency: 'USD',
  grossPeriod: 'Year',
  grossLimit: '5000000',
  grossCurrency: 'USD',
  commissionType: 'Percentage',
  basis: 'Written Premium',
  newCommission: '10',
  renewCommission: '5',
  commissionCurrency: 'USD',
  creditOn: 'No',
  creditLimit: '',
  creditCurrency: 'USD',
  billingCycle: 'Monthly',
  reserveAmount: '',
});

// The limits (policy, claim and gross premium) can be one set for every coverage, or one set per coverage.
const LIMIT_KEYS = ['policyLimit', 'policyCurrency', 'claimAuth', 'claimLimit', 'claimCurrency', 'grossPeriod', 'grossLimit', 'grossCurrency'];
const pickLimits = (t) => Object.fromEntries(LIMIT_KEYS.map((k) => [k, t[k]]));
const lower = (value, max) => String(Math.min(+value, +max));

// Hold one set of limits to what the carrier gave the MGU. `lc` has the shape of a distribution's limit fields.
const clampLimits = (v, lc) => {
  if (!lc) return v;
  v.policyLimit = lower(v.policyLimit, lc.policyAuthority.limit);
  if (lc.policyAuthority.currency) v.policyCurrency = lc.policyAuthority.currency;
  if (!lc.claimAuthority?.enabled) v.claimAuth = 'No';
  else if (v.claimAuth === 'Yes' && v.claimLimit !== '') v.claimLimit = lower(v.claimLimit, lc.claimAuthority.limit);
  v.claimCurrency = lc.claimAuthority?.currency ?? v.claimCurrency;
  if (lc.grossPremiumLimit.period) v.grossPeriod = lc.grossPremiumLimit.period;
  v.grossLimit = lower(v.grossLimit, lc.grossPremiumLimit.amount);
  if (lc.grossPremiumLimit.currency) v.grossCurrency = lc.grossPremiumLimit.currency;
  return v;
};

// An MGU can never give a partner more than the carrier gave the MGU: start from the carrier's terms, clamped.
const termsDefaults = () => {
  const t = { ...baseTerms(), limitsMode: 'same', cov: {}, covActive: '' };
  const c = cap();
  if (!c) return t;
  const da = c.delegatedAuthority ?? {};
  if (c.effectiveFrom > t.from) t.from = c.effectiveFrom;
  t.to = c.effectiveTo ?? '';
  t.authority = t.authority.filter((a) => da.authorities?.includes(a));
  PERMISSIONS.forEach(([id]) => {
    t[id] = t[id] && Boolean(da[id]);
  });
  clampLimits(t, sharedCap());
  t.commissionType = c.commission.type;
  t.basis = c.commission.basis;
  t.newCommission = lower(t.newCommission, c.commission.newBusiness);
  t.renewCommission = lower(t.renewCommission, c.commission.renewal);
  t.commissionCurrency = c.commission.currency ?? 'USD';
  return t;
};

const defaults = () => ({
  product: '',
  pSearch: '',
  pLob: '',
  pStatus: '',
  pCarrier: '',
  orgs: [],
  type: 'All',
  search: '',
  status: 'All',
  mode: 'same', // 'same' | 'different'
  active: '', // organisation tab shown in 'different' mode
  terms: {}, // 'shared' and/or organisation id -> termsDefaults()
});

const state = { products: [], orgs: [], saved: [], versions: [], releases: [], page: 1, d: defaults() };
const d = () => state.d;

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );

const product = () => state.products.find((p) => p.id === d().product);
// The terms the carrier gave this MGU for the selected version; they are the ceiling for everything the MGU hands on.
const cap = () => {
  const id = isMgu ? product()?.mguVersion?.id : null;
  return id ? state.saved.find((s) => s.version?.id === id && !s.distributor) : null;
};
// Every place a coverage sits in the selected product (a coverage in two classes counts twice, as it is set up twice).
const placements = () => {
  const p = product();
  const snap = p?.mguVersion ?? p?.release?.snapshot;
  return (snap?.components ?? []).flatMap((c) =>
    (c.classes ?? []).flatMap((k) =>
      (k.coverages ?? []).map((cv) => ({ key: cv.id, coverageId: cv.coverageId, name: cv.name, klass: k.name, component: c.name })),
    ),
  );
};
const placementLabel = (pl) => `${pl.component} › ${pl.klass} › ${pl.name}`;
// The limits the carrier gave the MGU for one coverage: its own entry, or the carrier's defaults when it has none.
const capFor = (key) => {
  const c = cap();
  return c ? c.coverageLimits?.find((x) => x.coverageRef === key) ?? c : null;
};
// One set of limits for every coverage must fit under the tightest of the carrier's limits (and its defaults).
const sharedCap = () => {
  const c = cap();
  if (!c) return null;
  const caps = [c, ...placements().map((pl) => capFor(pl.key))];
  const same = (values) => (new Set(values).size === 1 ? values[0] : undefined);
  const claimOn = caps.every((x) => x.claimAuthority?.enabled);
  return {
    policyAuthority: { limit: Math.min(...caps.map((x) => +x.policyAuthority.limit)), currency: same(caps.map((x) => x.policyAuthority.currency)) },
    claimAuthority: {
      enabled: claimOn,
      limit: claimOn ? Math.min(...caps.map((x) => +x.claimAuthority.limit)) : null,
      currency: same(caps.map((x) => x.claimAuthority?.currency)),
    },
    grossPremiumLimit: {
      period: same(caps.map((x) => x.grossPremiumLimit.period)),
      amount: Math.min(...caps.map((x) => +x.grossPremiumLimit.amount)),
      currency: same(caps.map((x) => x.grossPremiumLimit.currency)),
    },
  };
};
// The limits of one coverage, made from the defaults the first time they are needed.
const covTerms = (t, key) => (t.cov[key] ??= clampLimits(pickLimits(t), capFor(key)));
const refOf = (p) => p.ref ?? p.id;
const sameDistributor = (v) => (v.distributedBy?.orgId ?? null) === (isMgu ? role.orgId : null);
// Only a published release can be distributed; the newest one is used.
const releaseOf = (p) =>
  state.releases.filter((r) => r.productRef === p?.id).sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)))[0];
// A fronting product is set up by the MGU, so the carrier can only distribute it to MGUs. An MGU only hands on to MGAs, brokers and agents.
const orgTypesFor = (p) => (isMgu ? MGU_TARGETS : p?.arrangement === 'Fronting' ? ['MGU'] : null);
const orgAllowed = (o, p = product()) => !orgTypesFor(p) || orgTypesFor(p).includes(o.type);
const selectedOrgs = () => state.orgs.filter((o) => d().orgs.includes(o.id));
const currencyOptions = (current, only) => (only ? [only] : CURRENCIES).map((c) => `<option${c === current ? ' selected' : ''}>${c}</option>`).join('');
const money = (value, currency) => [currency, Number(value).toLocaleString('en-US')].filter(Boolean).join(' ');

let noticeTimer;
const toast = (message, kind = 'ok') => {
  el('noticeText').textContent = message;
  el('notice').hidden = false;
  el('notice').dataset.kind = kind;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    el('notice').hidden = true;
  }, 3500);
};

const showErrors = (messages) => {
  el('errors').hidden = !messages.length;
  el('errors').innerHTML = messages.length
    ? `<strong>Please fix the following:</strong><ul>${messages.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`
    : '';
  if (messages.length) window.scrollTo({ top: 0, behavior: 'smooth' });
};

// ---- Stepper ----
const renderSteps = () => {
  el('steps').innerHTML = STEPS.map(
    ([title, sub], i) =>
      `${i ? '<span class="step-divider">›</span>' : ''}<div class="step${state.page === i + 1 ? ' active' : ''}"><i>${i + 1}</i><span><strong>${title}</strong> · ${sub}</span></div>`,
  ).join('');
};

// ---- Step 1: product ----
const filteredProducts = () => {
  const { pSearch, pLob, pStatus, pCarrier } = d();
  const tokens = pSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return state.products.filter(
    (p) =>
      tokens.every((t) => [p.name, p.productId, p.lineOfBusiness, p.carrier].join(' ').toLowerCase().includes(t)) &&
      (!pLob || p.lineOfBusiness === pLob) &&
      (!pStatus || p.status === pStatus) &&
      (!pCarrier || p.carrier === pCarrier),
  );
};

const productTable = () => {
  const rows = filteredProducts();
  if (!state.products.length) return isMgu ? '<div class="wiz-note">Nothing to distribute yet. A product appears here once the carrier has distributed it to you and, for a Program Business product, you have completed its setup.</div>' : '<div class="wiz-note">No published products yet. Publish a product version in the Product Catalogue first.</div>';
  if (!rows.length) return '<div class="wiz-note">No products match your search and filters.</div>';
  return `<div class="tbl-wrap"><table>
    <thead><tr><th></th><th>Product</th><th>Product ID</th><th>Carrier</th><th>Line of Business</th><th>Version</th><th>Status</th></tr></thead>
    <tbody>${rows
      .map(
        (p) => `<tr class="opt-row${d().product === p.id ? ' selected' : ''}" tabindex="0" data-product="${esc(p.id)}" aria-selected="${d().product === p.id}">
          <td><input type="radio" name="product" tabindex="-1" aria-label="Select ${esc(p.name)}"${d().product === p.id ? ' checked' : ''}></td>
          <td><strong>${esc(p.name)}</strong></td>
          <td>${esc(p.productId)}</td>
          <td>${esc(p.carrier)}</td>
          <td>${esc(p.lineOfBusiness)}</td>
          <td>${esc(p.version)}</td>
          <td><span class="badge">${esc(p.status)}</span></td>
        </tr>`,
      )
      .join('')}</tbody></table></div>`;
};

const refreshProducts = () => {
  if (!el('productTable')) return;
  el('productTable').innerHTML = productTable();
  el('productCount').textContent = `${filteredProducts().length} of ${state.products.length} products`;
  el('toOrgs').disabled = !d().product;
};

const filterSelect = (id, label, key, values) =>
  `<select class="search-box" id="${id}" aria-label="Filter by ${label}">
    <option value="">All ${label}</option>
    ${values.map((v) => `<option value="${esc(v)}"${d()[key] === v ? ' selected' : ''}>${esc(v)}</option>`).join('')}
  </select>`;

const uniq = (key) => [...new Set(state.products.map((p) => p[key]).filter(Boolean))].sort();

const renderProductStep = () => `<div class="section-meta">Step 1 of 3</div>
  <h2>Select a product</h2>
  <p class="muted">Search and filter the product list, then select one product. The product itself is not modified; each organisation receives its own version of it.</p>
  <div class="toolbar field-group">
    <input class="search-box" id="productSearch" type="search" placeholder="Search by name, ID, carrier or line of business…" value="${esc(d().pSearch)}" aria-label="Search products">
    ${filterSelect('pCarrier', 'carriers', 'pCarrier', uniq('carrier'))}
    ${filterSelect('pLob', 'lines of business', 'pLob', uniq('lineOfBusiness'))}
    ${filterSelect('pStatus', 'statuses', 'pStatus', uniq('status'))}
  </div>
  <div id="productTable">${productTable()}</div>
  <div class="step-actions">
    <span class="muted" id="productCount">${filteredProducts().length} of ${state.products.length} products</span>
    <button class="action primary" type="button" id="toOrgs" data-go="2"${d().product ? '' : ' disabled'}>Continue to organisations →</button>
  </div>`;

// ---- Step 2: organisations ----
const filteredOrgs = () => {
  const q = d().search.trim().toLowerCase();
  return state.orgs.filter(
    (o) =>
      orgAllowed(o) &&
      (d().type === 'All' || o.type === d().type) &&
      (d().status === 'All' || o.status === d().status) &&
      [o.name, o.legalName, o.type, o.lineOfBusiness, o.states].join(' ').toLowerCase().includes(q),
  );
};

const orgTable = () => {
  const rows = filteredOrgs();
  if (!rows.length) return '<div class="wiz-note">No organisations match your filters.</div>';
  const allOn = rows.every((o) => d().orgs.includes(o.id));
  return `<div class="tbl-wrap"><table>
    <thead><tr>
      <th><input type="checkbox" data-all aria-label="Select all visible"${allOn ? ' checked' : ''}></th>
      <th>Organisation</th><th>Type</th><th>Class of business</th><th>Licensed states</th><th>Status</th>
    </tr></thead>
    <tbody>${rows
      .map(
        (o) => `<tr>
          <td><input type="checkbox" data-org="${esc(o.id)}" aria-label="Select ${esc(o.name)}"${d().orgs.includes(o.id) ? ' checked' : ''}></td>
          <td><strong>${esc(o.name)}</strong><br><span class="muted">${esc(o.legalName)}</span></td>
          <td><span class="badge">${esc(o.type)}</span></td>
          <td>${esc(o.lineOfBusiness)}</td>
          <td>${esc(o.states)}</td>
          <td><span class="badge">${esc(o.status)}</span></td>
        </tr>`,
      )
      .join('')}</tbody></table></div>`;
};

const refreshOrgs = () => {
  if (!el('orgTable')) return;
  el('orgTable').innerHTML = orgTable();
  el('orgCount').textContent = `${d().orgs.length} selected`;
  el('toConfig').disabled = !d().orgs.length;
  document.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('active', b.dataset.type === d().type));
};

const renderOrgStep = () => `<div class="section-meta">Step 2 of 3</div>
  <h2>Select organisations</h2>
  <p class="muted">${isMgu ? 'Select the MGAs, brokers and agents to pass this product on to. Their terms cannot exceed the terms the carrier gave you.' : orgTypesFor(product()) ? 'This is a Program Business product: the MGU completes its setup, so it can only be distributed to MGUs.' : 'Select one or more MGUs, MGAs, Brokers and Agents to distribute the product to.'}</p>
  <div class="summary-strip">
    <div>Selected product<strong>${esc(product()?.name)}</strong></div>
    <div>Base version<strong>${esc(product()?.version)}</strong></div>
  </div>
  <div class="chips">${ORG_TYPES.filter((t) => t === 'All' || !orgTypesFor(product()) || orgTypesFor(product()).includes(t)).map(
    (t) => `<button type="button" class="chip${d().type === t ? ' active' : ''}" data-type="${t}">${t === 'All' ? 'All organisations' : t}</button>`,
  ).join('')}</div>
  <div class="toolbar field-group">
    <input class="search-box" id="orgSearch" type="search" placeholder="Search organisation, type or state…" value="${esc(d().search)}" aria-label="Search organisations">
    <select class="search-box" id="orgStatus" aria-label="Filter by status">
      ${['All', 'Active', 'Review'].map((s) => `<option value="${s}"${d().status === s ? ' selected' : ''}>${s === 'All' ? 'All statuses' : s}</option>`).join('')}
    </select>
  </div>
  <div id="orgTable">${orgTable()}</div>
  <div class="pagination"><span>Selections remain when you search or filter.</span><span id="orgCount">${d().orgs.length} selected</span></div>
  <div class="step-actions">
    <button class="action" type="button" data-go="1">← Back to product list</button>
    <button class="action primary" type="button" id="toConfig" data-go="3"${d().orgs.length ? '' : ' disabled'}>Continue to configuration →</button>
  </div>`;

// ---- Step 3: configuration ----
const termsKey = () => (d().mode === 'same' || selectedOrgs().length < 2 ? 'shared' : d().active);
const terms = (key) => (d().terms[key] ??= termsDefaults());

// Give every selected organisation its own copy of the shared terms the first time they're needed.
const ensureOrgTerms = () => {
  const orgs = selectedOrgs();
  orgs.forEach((o) => {
    d().terms[o.id] ??= structuredClone(terms('shared'));
  });
  if (!orgs.some((o) => o.id === d().active)) d().active = orgs[0]?.id ?? '';
};

const COV = 'cv_'; // id prefix of the fields for the one coverage being edited

// The three limit boxes. `pre` keeps ids apart between the default boxes and the coverage being edited,
// and `lc` is the ceiling the carrier gave an MGU (null for the carrier).
const limitBoxes = (pre, v, lc) => {
  const claim = v.claimAuth === 'Yes';
  const claimOn = lc?.claimAuthority?.enabled;
  const max = (text) => (lc ? `<span class="hint">Up to ${esc(text)} (your limit from the carrier)</span>` : '');
  return `<div class="cfg-box">
      <h3>Policy authority</h3>
      <p class="muted">Set the per-policy limit independently.</p>
      <div class="fields">
        <div class="field"><label for="${pre}policyLimit">Per-policy limit *</label><input id="${pre}policyLimit" type="text" data-money="${esc(v.policyCurrency)}" min="0"${lc ? ` max="${+lc.policyAuthority.limit}"` : ''} value="${esc(v.policyLimit)}">${lc ? max(money(lc.policyAuthority.limit, lc.policyAuthority.currency)) : ''}</div>
        <div class="field"><label for="${pre}policyCurrency">Currency</label><select id="${pre}policyCurrency">${currencyOptions(v.policyCurrency, lc?.policyAuthority.currency)}</select></div>
      </div>
    </div>

    <div class="cfg-box">
      <h3>Claim authority</h3>
      <p class="muted">Claim authority is separate from policy authority.</p>
      <div class="field"><label>Does this organisation have claim authority?</label>
        <div class="radio-row">
          <label><input type="radio" name="${pre}claimAuth" value="Yes"${claim ? ' checked' : ''}${lc && !claimOn ? ' disabled' : ''}> Yes</label>
          <label><input type="radio" name="${pre}claimAuth" value="No"${claim ? '' : ' checked'}> No</label>
        </div>
      </div>
      <div class="fields${claim ? '' : ' hidden'}" id="${pre}claimFields" style="margin-top:12px">
        <div class="field"><label for="${pre}claimLimit">Claim authority limit *</label><input id="${pre}claimLimit" type="text" data-money="${esc(v.claimCurrency)}" min="0"${claimOn ? ` max="${+lc.claimAuthority.limit}"` : ''} value="${esc(v.claimLimit)}">${claimOn ? max(money(lc.claimAuthority.limit, lc.claimAuthority.currency)) : ''}</div>
        <div class="field"><label for="${pre}claimCurrency">Currency</label><select id="${pre}claimCurrency">${currencyOptions(v.claimCurrency, lc?.claimAuthority?.currency)}</select></div>
      </div>
    </div>

    <div class="cfg-box">
      <h3>Gross premium limit</h3>
      <p class="muted">Maximum gross premium permitted during the selected period.</p>
      <div class="fields">
        <div class="field"><label for="${pre}grossPeriod">Limit period</label><select id="${pre}grossPeriod">${['Month', 'Quarter', 'Year'].filter((p) => !lc?.grossPremiumLimit.period || p === lc.grossPremiumLimit.period).map((p) => `<option${v.grossPeriod === p ? ' selected' : ''}>${p}</option>`).join('')}</select></div>
        <div class="field"><label for="${pre}grossLimit">Gross premium limit *</label><input id="${pre}grossLimit" type="text" data-money="${esc(v.grossCurrency)}" min="0"${lc ? ` max="${+lc.grossPremiumLimit.amount}"` : ''} value="${esc(v.grossLimit)}">${lc ? max(money(lc.grossPremiumLimit.amount, lc.grossPremiumLimit.currency)) : ''}</div>
        <div class="field full"><label for="${pre}grossCurrency">Currency</label><select id="${pre}grossCurrency">${currencyOptions(v.grossCurrency, lc?.grossPremiumLimit.currency)}</select></div>
      </div>
    </div>`;
};

const limitsChoice = (byCoverage, count) => `<h3 style="margin-top:18px">Limits</h3>
  <div class="wiz-options" style="margin-top:8px">
    <label class="wiz-option${byCoverage ? '' : ' selected'}"><input type="radio" name="limitsMode" value="same"${byCoverage ? '' : ' checked'}><span><strong>Same limits for all coverages</strong><br>One policy, claim and gross premium limit for every coverage.</span></label>
    <label class="wiz-option${byCoverage ? ' selected' : ''}"><input type="radio" name="limitsMode" value="perCoverage"${byCoverage ? ' checked' : ''}><span><strong>Different limits per coverage</strong><br>Set the limits of each of the ${count} coverages separately.</span></label>
  </div>
  ${byCoverage ? '<p class="muted">The limit boxes below are the defaults. Each coverage starts from them; give a coverage limits of its own under “Limits by coverage”.</p>' : ''}`;

// The limits of each coverage: pick a coverage, then edit its three limit boxes.
const coverageLimits = (t, pls) => {
  const active = pls.find((pl) => pl.key === t.covActive) ?? pls[0];
  t.covActive = active.key;
  const names = pls.map((pl) => pl.name);
  const chipText = (pl) => (names.filter((n) => n === pl.name).length > 1 ? `${pl.name} · ${pl.klass}` : pl.name);
  return `<div class="field-group" id="covLimits">
    <h3>Limits by coverage</h3>
    <p class="muted">Every coverage starts with the default limits. Change a coverage to give it limits of its own.</p>
    <div class="chips">${pls.map((pl) => `<button type="button" class="chip${pl.key === active.key ? ' active' : ''}" data-cov="${esc(pl.key)}" title="${esc(placementLabel(pl))}">${esc(chipText(pl))}</button>`).join('')}
      <button type="button" class="chip" data-cov-all title="Copy these limits to every other coverage">Copy to all others</button>
      <button type="button" class="chip" data-cov-reset title="Give every coverage the default limits again">Reset all to defaults</button></div>
    <p class="muted">Limits for <strong>${esc(placementLabel(active))}</strong></p>
    <div class="cfg-grid">${limitBoxes(COV, covTerms(t, active.key), capFor(active.key))}</div>
  </div>`;
};

const creditBox = (t) => {
  const on = t.creditOn === 'Yes';
  const money = (id, label, hint = '') => `<div class="field"><label for="${id}">${label} *</label><input id="${id}" type="text" data-money="${esc(t.creditCurrency)}" min="0" value="${esc(t[id])}">${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
  return `<div class="cfg-box">
      <h3>Credit limit</h3>
      <p class="muted">Choose Yes to give this organisation credit.</p>
      <div class="field"><label>Does this organisation have a credit limit?</label>
        <div class="radio-row">
          <label><input type="radio" name="creditOn" value="Yes"${on ? ' checked' : ''}> Yes</label>
          <label><input type="radio" name="creditOn" value="No"${on ? '' : ' checked'}> No</label>
        </div>
      </div>
      <div class="fields${on ? '' : ' hidden'}" id="creditFields" style="margin-top:12px">
        ${money('creditLimit', 'Credit limit')}
        <div class="field"><label for="billingCycle">Billing cycle</label><select id="billingCycle">${BILLING_CYCLES.map((b) => `<option${t.billingCycle === b ? ' selected' : ''}>${b}</option>`).join('')}</select></div>
        ${money('reserveAmount', 'Reserve amount', 'Cannot be more than the credit limit.')}
        <div class="field"><label for="creditCurrency">Currency</label><select id="creditCurrency">${currencyOptions(t.creditCurrency)}</select></div>
      </div>
    </div>`;
};

const termsForm = (t) => {
  const pct = t.commissionType === 'Percentage';
  const c = cap();
  const da = c?.delegatedAuthority ?? {};
  // Under an MGU, anything the carrier did not give the MGU is locked, and numbers show their ceiling.
  const off = (allowed) => (c && !allowed ? ' disabled' : '');
  const max = (text) => (c ? `<span class="hint">Up to ${esc(text)} (your limit from the carrier)</span>` : '');
  const pls = placements();
  const byCoverage = t.limitsMode === 'perCoverage' && pls.length > 0;
  // One set of limits must fit under the MGU's tightest coverage; per coverage, these boxes are only the defaults.
  const lc = byCoverage ? c : sharedCap();
  return `${c ? '<div class="wiz-note">This product was distributed to you by the carrier. Dates, limits and commission below cannot exceed your own terms.</div>' : ''}<div class="fields">
    <div class="field"><label for="from">Effective from *</label><input id="from" type="date" value="${esc(t.from)}"${c ? ` min="${esc(c.effectiveFrom)}"` : ''}></div>
    <div class="field"><label for="to">Effective to${c?.effectiveTo ? ' *' : ''}</label><input id="to" type="date" value="${esc(t.to)}"${c?.effectiveTo ? ` max="${esc(c.effectiveTo)}"` : ''}><span class="hint">${c?.effectiveTo ? `Cannot be after ${esc(c.effectiveTo)}.` : 'Leave blank for an open-ended assignment.'}</span></div>
  </div>
  ${pls.length ? limitsChoice(byCoverage, pls.length) : '<p class="muted" style="margin-top:18px"><strong>Limits:</strong> this product version has no coverages yet, so one set of limits applies to the whole product. Pick a product with coverages to set limits per coverage.</p>'}
  <div class="cfg-grid">
    <div class="cfg-box">
      <h3>Delegated authority</h3>
      <p class="muted">Set the organisation's permitted policy actions.</p>
      ${AUTHORITIES.map(([v, s]) => `<label class="check-row"><input type="checkbox" data-authority value="${v}"${t.authority.includes(v) ? ' checked' : ''}${off(da.authorities?.includes(v))}><span><strong>${v}</strong><small>${s}</small></span></label>`).join('')}
      <div class="field-group"></div>
      ${PERMISSIONS.map(([id, title, s]) => `<label class="check-row"><input type="checkbox" id="${id}"${t[id] ? ' checked' : ''}${off(da[id])}><span><strong>${title}</strong><small>${s}</small></span></label>`).join('')}
    </div>

    ${limitBoxes('', t, lc)}

    <div class="cfg-box">
      <h3>Commission</h3>
      <p class="muted">Configure new business and renewal commissions.</p>
      <div class="field"><label>Commission type</label>
        <div class="radio-row">
          <label><input type="radio" name="commissionType" value="Percentage"${pct ? ' checked' : ''}${off(c?.commission.type === 'Percentage')}> Percentage</label>
          <label><input type="radio" name="commissionType" value="Amount"${pct ? '' : ' checked'}${off(c?.commission.type === 'Amount')}> Fixed amount</label>
        </div>
      </div>
      <div class="fields" style="margin-top:12px">
        <div class="field"><label for="newCommission" data-unit>New business (${pct ? '%' : 'amount'})</label><input id="newCommission" type="text" data-money="${pct ? '' : esc(t.commissionCurrency)}" min="0"${c ? ` max="${+c.commission.newBusiness}"` : ''} step=".01" value="${esc(t.newCommission)}">${c ? max(String(c.commission.newBusiness)) : ''}</div>
        <div class="field"><label for="renewCommission" data-unit>Renewal (${pct ? '%' : 'amount'})</label><input id="renewCommission" type="text" data-money="${pct ? '' : esc(t.commissionCurrency)}" min="0"${c ? ` max="${+c.commission.renewal}"` : ''} step=".01" value="${esc(t.renewCommission)}">${c ? max(String(c.commission.renewal)) : ''}</div>
        <div class="field full${pct ? ' hidden' : ''}" id="commissionCurrencyWrap"><label for="commissionCurrency">Amount currency</label><select id="commissionCurrency">${currencyOptions(t.commissionCurrency, c?.commission.currency)}</select></div>
        <div class="field full"><label>Commission basis</label>
          <div class="radio-row">
            <label><input type="radio" name="basis" value="Written Premium"${t.basis === 'Written Premium' ? ' checked' : ''}${off(c?.commission.basis === 'Written Premium')}> Written premium</label>
            <label><input type="radio" name="basis" value="Earned Premium"${t.basis === 'Earned Premium' ? ' checked' : ''}${off(c?.commission.basis === 'Earned Premium')}> Earned premium</label>
          </div>
        </div>
      </div>
    </div>
    ${creditBox(t)}
  </div>
  ${byCoverage ? coverageLimits(t, pls) : ''}`;
};

const renderConfigStep = () => {
  const orgs = selectedOrgs();
  const multi = orgs.length > 1;
  if (multi && d().mode === 'different') ensureOrgTerms();
  const key = termsKey();
  state.formKey = key;
  const different = multi && d().mode === 'different';
  return `<div class="section-meta">Step 3 of 3</div>
  <h2>Distribution configuration</h2>
  <p class="muted">Configure authority and terms for the selected product. Each selected organisation will receive its own new version of this product.</p>
  <div class="summary-strip">
    <div>Product<strong>${esc(product()?.name)}</strong></div>
    <div>Base version<strong>${esc(product()?.version)}</strong></div>
    <div>Organisations<strong>${orgs.map((o) => `${esc(o.name)} (${esc(o.type)})`).join(', ')}</strong></div>
  </div>
  ${
    multi
      ? `<div class="wiz-options">
          <label class="wiz-option${different ? '' : ' selected'}"><input type="radio" name="termsMode" value="same"${different ? '' : ' checked'}><span><strong>Same terms for all</strong><br>One configuration applied to all ${orgs.length} organisations.</span></label>
          <label class="wiz-option${different ? ' selected' : ''}"><input type="radio" name="termsMode" value="different"${different ? ' checked' : ''}><span><strong>Different terms per organisation</strong><br>Configure each organisation separately.</span></label>
        </div>`
      : ''
  }
  ${
    different
      ? `<div class="chips">${orgs.map((o) => `<button type="button" class="chip${o.id === key ? ' active' : ''}" data-tab="${esc(o.id)}">${esc(o.name)}</button>`).join('')}
          <button type="button" class="chip" data-copy-all title="Copy these terms to every other organisation">Copy to all others</button></div>
         <p class="muted">Configuring <strong>${esc(orgs.find((o) => o.id === key)?.name)}</strong></p>`
      : ''
  }
  <div class="field-group" id="termsForm">${termsForm(terms(key))}</div>
  <div class="step-actions">
    <button class="action" type="button" data-go="2">← Back to organisations</button>
    <button class="action primary" type="button" id="save">Save ${multi ? `${orgs.length} distributions` : 'distribution'}</button>
  </div>`;
};

const LIMIT_IDS = ['policyLimit', 'policyCurrency', 'claimLimit', 'claimCurrency', 'grossPeriod', 'grossLimit', 'grossCurrency'];
// Read one set of limit fields (their ids start with `pre`) into `target`.
const readLimits = (pre, target) => {
  LIMIT_IDS.forEach((id) => {
    target[id] = el(pre + id).value;
  });
  const claim = document.querySelector(`#termsForm [name=${pre}claimAuth]:checked`);
  if (claim) target.claimAuth = claim.value;
};

// Copy the config form's current values into the terms they were rendered for.
const collect = () => {
  if (state.page !== 3 || !el('policyLimit')) return;
  const t = terms(state.formKey);
  ['from', 'to', 'newCommission', 'renewCommission', 'commissionCurrency'].forEach((id) => {
    t[id] = el(id).value;
  });
  readLimits('', t);
  ['creditLimit', 'creditCurrency', 'billingCycle', 'reserveAmount'].forEach((id) => {
    t[id] = el(id).value;
  });
  if (el(`${COV}policyLimit`)) readLimits(COV, covTerms(t, t.covActive));
  t.authority = [...document.querySelectorAll('[data-authority]:checked')].map((x) => x.value);
  PERMISSIONS.forEach(([id]) => {
    t[id] = el(id).checked;
  });
  ['commissionType', 'basis', 'creditOn'].forEach((name) => {
    const checked = document.querySelector(`#termsForm [name=${name}]:checked`);
    if (checked) t[name] = checked.value;
  });
};

const render = () => {
  renderSteps();
  el('stage').innerHTML = [renderProductStep, renderOrgStep, renderConfigStep][state.page - 1]();
};

const goPage = (n) => {
  collect();
  showErrors([]);
  if (n >= 2 && !d().product) return showErrors(['Select a product first.']);
  if (n >= 3 && !d().orgs.length) return showErrors(['Select at least one organisation first.']);
  state.page = n;
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

// ---- Save ----
const bad = (x) => x === '' || Number.isNaN(+x) || +x < 0;

// One set of limits: are the numbers filled in?
const limitProblems = (v, add) => {
  if (bad(v.policyLimit)) add('Enter a valid policy limit.');
  if (v.claimAuth === 'Yes' && bad(v.claimLimit)) add('Enter a valid claim authority limit.');
  if (bad(v.grossLimit)) add('Enter a valid gross premium limit.');
};

// One set of limits against the limits the carrier gave the MGU (`lc`).
const ceilingProblems = (v, lc, add) => {
  const p = lc.policyAuthority;
  const cl = lc.claimAuthority;
  const g = lc.grossPremiumLimit;
  if (+v.policyLimit > +p.limit) add(`Policy limit cannot exceed your own limit of ${money(p.limit, p.currency)}.`);
  if (p.currency && v.policyCurrency !== p.currency) add(`Policy limit currency must be ${p.currency}, like your own.`);
  if (v.claimAuth === 'Yes') {
    if (!cl?.enabled) add('You do not have claim authority to pass on.');
    else {
      if (+v.claimLimit > +cl.limit) add(`Claim authority cannot exceed your own limit of ${money(cl.limit, cl.currency)}.`);
      if (cl.currency && v.claimCurrency !== cl.currency) add(`Claim authority currency must be ${cl.currency}, like your own.`);
    }
  }
  if (+v.grossLimit > +g.amount) add(`Gross premium limit cannot exceed your own limit of ${money(g.amount, g.currency)}.`);
  if (g.currency && v.grossCurrency !== g.currency) add(`Gross premium currency must be ${g.currency}, like your own.`);
  if (g.period && v.grossPeriod !== g.period) add(`Gross premium limit period must be ${g.period}, like your own.`);
};

const validateTerms = (t, prefix = '') => {
  const errors = [];
  const add = (m) => errors.push(prefix + m);
  const pls = placements();
  const byCoverage = t.limitsMode === 'perCoverage' && pls.length > 0;
  const named = (pl) => (m) => add(`${pl.name} · ${pl.klass}: ${m}`);
  if (!t.from) add('Choose an effective-from date.');
  if (t.to && t.to < t.from) add('Effective-to date must be after effective-from date.');
  if (t.canBind && !t.authority.includes('Binding')) add('Can Bind requires Binding authority.');
  if (bad(t.newCommission) || bad(t.renewCommission)) add('Enter valid commission values.');
  else if (t.commissionType === 'Percentage' && (+t.newCommission > 100 || +t.renewCommission > 100)) add('Commission percentages cannot exceed 100.');
  limitProblems(t, add);
  if (t.creditOn === 'Yes') {
    if (bad(t.creditLimit) || +t.creditLimit === 0) add('Enter a credit limit above 0.');
    if (bad(t.reserveAmount)) add('Enter a valid reserve amount.');
    else if (+t.reserveAmount > +t.creditLimit && +t.creditLimit > 0) add('Reserve amount cannot be more than the credit limit.');
  }
  if (byCoverage) {
    pls.forEach((pl) => {
      const v = covTerms(t, pl.key);
      limitProblems(v, named(pl));
      const lc = capFor(pl.key);
      if (lc) ceilingProblems(v, lc, named(pl));
    });
  }
  const c = cap();
  if (c) {
    const da = c.delegatedAuthority ?? {};
    if (t.from < c.effectiveFrom) add(`Effective-from cannot be before ${c.effectiveFrom}, when your own terms start.`);
    if (c.effectiveTo && (!t.to || t.to > c.effectiveTo)) add(`Effective-to is required and cannot be after ${c.effectiveTo}, when your own terms end.`);
    if (t.authority.some((a) => !da.authorities?.includes(a))) add('Authority cannot include anything you were not given.');
    PERMISSIONS.forEach(([id, title]) => t[id] && !da[id] && add(`${title} is not permitted: you do not have it.`));
    if (+t.newCommission > +c.commission.newBusiness || +t.renewCommission > +c.commission.renewal) add(`Commission cannot exceed your own rates (${c.commission.newBusiness} new, ${c.commission.renewal} renewal).`);
    // The one set of limits (or the defaults), and, for one set, every coverage the carrier limited separately.
    ceilingProblems(t, c, add);
    if (!byCoverage) {
      pls.forEach((pl) => {
        const lc = capFor(pl.key);
        if (lc !== c) ceilingProblems(t, lc, named(pl));
      });
    }
  }
  return [...new Set(errors)];
};

const isDifferent = () => selectedOrgs().length > 1 && d().mode === 'different';

// One entry per organisation: its own terms in "different" mode, the shared terms otherwise.
const termsPerOrg = () => selectedOrgs().map((o) => [o, isDifferent() ? terms(o.id) : terms('shared')]);

const validate = () => {
  const errors = [];
  if (!d().product) errors.push('Select a product.');
  if (!d().orgs.length) errors.push('Select at least one organisation.');
  if (selectedOrgs().some((o) => !orgAllowed(o))) errors.push('A Program Business product can only be distributed to MGUs.');
  if (isDifferent()) termsPerOrg().forEach(([o, t]) => errors.push(...validateTerms(t, `${o.name}: `)));
  else errors.push(...validateTerms(terms('shared')));
  showErrors(errors);
  return !errors.length;
};

const limitFields = (v) => ({
  policyAuthority: { limit: +v.policyLimit, currency: v.policyCurrency },
  claimAuthority: {
    enabled: v.claimAuth === 'Yes',
    limit: v.claimAuth === 'Yes' ? +v.claimLimit : null,
    currency: v.claimCurrency,
  },
  grossPremiumLimit: { period: v.grossPeriod, amount: +v.grossLimit, currency: v.grossCurrency },
});

const buildRecord = (p, o, t, batch, mode, version) => {
  const source = placements();
  const byCoverage = t.limitsMode === 'perCoverage' && source.length > 0;
  // The new version has its own coverage ids, in the same order as the ones the limits were set on.
  const copies = allCoverages(version.components);
  if (byCoverage && copies.length !== source.length) throw new Error('The new product version does not match the coverages of the product.');
  return {
    product: { id: refOf(p), productId: p.productId, name: p.name, version: p.version },
    // Set when an MGU passes a product on; the carrier's own distributions have neither.
    distributor: isMgu ? { id: role.orgId, name: role.orgName, type: 'MGU' } : null,
    parentVersionId: p.mguVersion?.id ?? null,
    version: { id: version.id, version: version.version },
    status: 'Active',
    organisation: { id: o.id, name: o.name, type: o.type },
    termsMode: mode,
    batchId: batch,
    effectiveFrom: t.from,
    effectiveTo: t.to || null,
    delegatedAuthority: { authorities: t.authority, canQuote: t.canQuote, canBind: t.canBind, canEndorse: t.canEndorse },
    // The defaults. With 'perCoverage', every coverage of the version also has its own limits below.
    ...limitFields(t),
    limitsMode: byCoverage ? 'perCoverage' : 'same',
    coverageLimits: byCoverage
      ? source.map((pl, i) => ({
          coverageRef: copies[i].id,
          coverageId: pl.coverageId,
          name: pl.name,
          class: pl.klass,
          component: pl.component,
          ...limitFields(covTerms(t, pl.key)),
        }))
      : [],
    creditLimit:
      t.creditOn === 'Yes'
        ? { amount: +t.creditLimit, currency: t.creditCurrency, billingCycle: t.billingCycle, reserveAmount: +t.reserveAmount }
        : null,
    commission: {
      type: t.commissionType,
      basis: t.basis,
      currency: t.commissionType === 'Amount' ? t.commissionCurrency : null,
      newBusiness: +t.newCommission,
      renewal: +t.renewCommission,
    },
    savedAt: new Date().toISOString(),
  };
};

// Each organisation gets its own snapshot of the product. Redistributing supersedes the previous one.
const orgSlug = (o) => o.name.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 10);

const versionLabel = (p, o) => {
  const n = state.versions.filter((v) => v.productRef === refOf(p) && v.organisationId === o.id && sameDistributor(v)).length;
  return `${p.version}-${orgSlug(o)}${n ? `-R${n + 1}` : ''}`;
};

// A distributed version is a deep copy of the product's published release (components, coverages, rating).
const buildVersion = (p, o) => {
  // An MGU passes on its own (already set up) version; the carrier distributes the published release.
  const snap = p.mguVersion ?? p.release.snapshot;
  const components = cloneComponents(snap.components);
  const questions = cloneQuestions(snap.questions);
  const accountFactor = structuredClone(snap.accountFactor ?? null);
  const comboFactors = structuredClone(snap.comboFactors ?? []);
  // The copy's product questions have new ids; ratings and account-level conditions must follow them.
  remapQuestionRefs(components, accountFactor, new Map((snap.questions ?? []).map((q, i) => [q.id, questions[i].id])), comboFactors);
  return {
    productRef: refOf(p),
    productId: p.productId,
    name: p.name,
    carrier: p.carrier,
    lineOfBusiness: p.lineOfBusiness,
    arrangement: p.arrangement,
    components,
    accountFactor,
    comboFactors,
    territories: structuredClone(snap.territories ?? []),
    // A fronting product arrives for the MGU to set up. A copy the MGU passes on is already set up.
    ratingStatus: p.mguVersion ? p.mguVersion.ratingStatus ?? null : p.arrangement === 'Fronting' ? 'Pending' : null,
    questions,
    jurisdiction: structuredClone(snap.jurisdiction ?? { excludedStates: [] }),
    sourceReleaseId: p.mguVersion ? p.mguVersion.sourceReleaseId : p.release.id,
    sourceVersionId: p.mguVersion ? p.mguVersion.sourceVersionId : p.release.versionId,
    baseVersion: p.mguVersion ? p.mguVersion.baseVersion : p.release.label,
    ...(p.mguVersion ? { parentVersionId: p.mguVersion.id, distributedBy: { orgId: role.orgId, name: role.orgName } } : {}),
    version: versionLabel(p, o),
    organisationId: o.id,
    status: 'Active',
    createdAt: new Date().toISOString(),
  };
};

const supersede = async (p, o, newVersion) => {
  const prior = state.versions.find((v) => v.productRef === refOf(p) && v.organisationId === o.id && v.status === 'Active' && v.id !== newVersion.id && sameDistributor(v));
  if (!prior) return;
  Object.assign(prior, await versionsApi.update(prior.id, { status: 'Superseded', supersededBy: newVersion.id }));
  const dist = state.saved.find((s) => s.version?.id === prior.id);
  if (dist) Object.assign(dist, await distApi.update(dist.id, { status: 'Superseded' }));
};

const save = async () => {
  collect();
  if (!validate()) return;
  const p = product();
  const btn = el('save');
  const mode = isDifferent() ? 'different' : 'same';
  const batch = crypto.randomUUID();
  btn.disabled = true;
  let done = 0;
  try {
    // Sequential: the server rewrites the whole JSON file per request, so parallel writes would drop records.
    for (const [o, t] of termsPerOrg()) {
      const version = await versionsApi.create(buildVersion(p, o));
      state.versions.push(version);
      const dist = await distApi.create(buildRecord(p, o, t, batch, mode, version));
      state.saved.push(dist);
      await supersede(p, o, version);
      done += 1;
    }
    state.d = defaults();
    state.page = 1;
    render();
    renderSaved();
    toast(`${done} new product ${done === 1 ? 'version' : 'versions'} created and distributed.`);
  } catch (err) {
    renderSaved();
    showErrors([`${err.message}${done ? ` (${done} saved before the error)` : ''}`]);
    btn.disabled = false;
  }
};

// ---- Saved list ----
// An MGU only sees what it distributed itself; the carrier sees everything.
const visibleSaved = () => (isMgu ? state.saved.filter((s) => s.distributor?.id === role.orgId) : state.saved);

const limitCell = (s) =>
  s.limitsMode === 'perCoverage'
    ? `<strong>By coverage</strong><br><span class="muted">${s.coverageLimits?.length ?? 0} coverages</span>`
    : esc(money(s.policyAuthority?.limit ?? 0, s.policyAuthority?.currency));

const renderSaved = () => {
  el('saved').innerHTML =
    [...visibleSaved()]
      .reverse()
      .map(
        (s) => `<tr>
          <td><strong>${esc(s.product?.name)}</strong><br><span class="muted">Base ${esc(s.product?.version)}</span></td>
          <td><strong>${esc(s.organisation?.name)}</strong> <span class="badge">${esc(s.organisation?.type)}</span>${s.creditLimit ? `<br><span class="muted">Credit ${esc(money(s.creditLimit.amount, s.creditLimit.currency))} · ${esc(s.creditLimit.billingCycle)}${s.creditLimit.reserveAmount == null ? '' : ` · Reserve ${esc(money(s.creditLimit.reserveAmount, s.creditLimit.currency))}`}</span>` : ''}</td>
          <td>${esc(s.distributor?.name ?? 'Carrier')}</td>
          <td>${esc(s.version?.version ?? s.product?.version)}</td>
          <td>${esc(s.effectiveFrom)}</td>
          <td>${esc(s.effectiveTo || 'Open-ended')}</td>
          <td>${limitCell(s)}</td>
          <td><span class="badge">${esc(s.status ?? 'Active')}</span></td>
          <td><button class="mini" type="button" data-delete="${esc(s.id)}" aria-label="Delete distribution">🗑</button></td>
        </tr>`,
      )
      .join('') || '<tr><td colspan="9">No distributions saved yet</td></tr>';
};

// ---- Events ----
el('stage').addEventListener('click', (event) => {
  const row = event.target.closest('[data-product]');
  if (row) {
    if (d().product !== row.dataset.product) d().terms = {};
    d().product = row.dataset.product;
    // Organisations picked for a previous product may not be allowed for this one.
    d().orgs = d().orgs.filter((id) => orgAllowed(state.orgs.find((o) => o.id === id)));
    if (d().type !== 'All' && !orgAllowed({ type: d().type })) d().type = 'All';
    return refreshProducts();
  }
  const tab = event.target.closest('[data-tab]');
  if (tab) {
    collect();
    d().active = tab.dataset.tab;
    return render();
  }
  const cov = event.target.closest('[data-cov]');
  if (cov) {
    collect();
    terms(state.formKey).covActive = cov.dataset.cov;
    return render();
  }
  if (event.target.closest('[data-cov-all]')) {
    collect();
    const t = terms(state.formKey);
    const src = covTerms(t, t.covActive);
    placements().forEach((pl) => {
      if (pl.key !== t.covActive) t.cov[pl.key] = clampLimits({ ...src }, capFor(pl.key));
    });
    toast('Limits copied to all other coverages.');
    return render();
  }
  if (event.target.closest('[data-cov-reset]')) {
    collect();
    terms(state.formKey).cov = {};
    toast('Every coverage now has the default limits.');
    return render();
  }
  if (event.target.closest('[data-copy-all]')) {
    collect();
    const src = terms(d().active);
    selectedOrgs().forEach((o) => {
      if (o.id !== d().active) d().terms[o.id] = structuredClone(src);
    });
    toast('Terms copied to all other organisations.');
    return render();
  }
  const go = event.target.closest('[data-go]');
  if (go && !go.disabled) return goPage(Number(go.dataset.go));
  const type = event.target.closest('[data-type]');
  if (type) {
    d().type = type.dataset.type;
    return refreshOrgs();
  }
  if (event.target.closest('#save')) save();
});

el('stage').addEventListener('keydown', (event) => {
  const row = event.target.closest('[data-product]');
  if (row && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    row.click();
  }
});

el('stage').addEventListener('input', (event) => {
  if (event.target.id === 'productSearch') {
    d().pSearch = event.target.value;
    refreshProducts();
  } else if (event.target.id === 'orgSearch') {
    d().search = event.target.value;
    refreshOrgs();
  }
});

// Show each amount box in the currency chosen for it. A percentage commission has none.
const paintCurrencies = () => {
  const set = (id, code) => el(id) && (el(id).dataset.money = code);
  ['', COV].forEach((pre) => ['policy', 'claim', 'gross'].forEach((k) => set(`${pre}${k}Limit`, el(`${pre}${k}Currency`)?.value)));
  ['creditLimit', 'reserveAmount'].forEach((id) => set(id, el('creditCurrency')?.value));
  const pct = document.querySelector('#termsForm [name=commissionType]:checked')?.value === 'Percentage';
  ['newCommission', 'renewCommission'].forEach((id) => set(id, pct ? '' : el('commissionCurrency')?.value));
};

el('stage').addEventListener('change', (event) => {
  if (/Currency$|^commissionType$/.test(event.target.id || event.target.name)) paintCurrencies();
  const t = event.target;
  if (['pCarrier', 'pLob', 'pStatus'].includes(t.id)) {
    d()[t.id] = t.value;
    refreshProducts();
  } else if (t.id === 'orgStatus') {
    d().status = t.value;
    refreshOrgs();
  } else if (t.dataset.org) {
    d().orgs = t.checked ? [...new Set([...d().orgs, t.dataset.org])] : d().orgs.filter((id) => id !== t.dataset.org);
    refreshOrgs();
  } else if ('all' in t.dataset) {
    const ids = filteredOrgs().map((o) => o.id);
    d().orgs = t.checked ? [...new Set([...d().orgs, ...ids])] : d().orgs.filter((id) => !ids.includes(id));
    refreshOrgs();
  } else if (t.name === 'termsMode') {
    collect();
    d().mode = t.value;
    render();
  } else if (t.name === 'limitsMode') {
    collect();
    const tt = terms(state.formKey);
    tt.limitsMode = t.value;
    if (t.value === 'perCoverage') tt.cov = {}; // every coverage starts again from the defaults as they are now
    render();
  } else if (t.name === 'creditOn') {
    el('creditFields').classList.toggle('hidden', t.value !== 'Yes');
  } else if (t.name?.endsWith('claimAuth')) {
    el(`${t.name.slice(0, -'claimAuth'.length)}claimFields`).classList.toggle('hidden', t.value !== 'Yes');
  } else if (t.name === 'commissionType') {
    const pct = t.value === 'Percentage';
    el('commissionCurrencyWrap').classList.toggle('hidden', pct);
    const [a, b] = document.querySelectorAll('[data-unit]');
    a.textContent = `New business (${pct ? '%' : 'amount'})`;
    b.textContent = `Renewal (${pct ? '%' : 'amount'})`;
  }
});

el('saved').addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-delete]');
  if (!btn || !confirm('Delete this distribution and the product version created for it?')) return;
  try {
    const dist = state.saved.find((s) => s.id === btn.dataset.delete);
    if (isMgu && dist?.distributor?.id !== role.orgId) throw new Error('You can only delete distributions you made.');
    if (state.saved.some((s) => s.parentVersionId && s.parentVersionId === dist?.version?.id)) {
      throw new Error('This version has been passed on by the MGU. Delete those distributions first.');
    }
    await distApi.remove(btn.dataset.delete);
    state.saved = state.saved.filter((s) => s.id !== btn.dataset.delete);
    if (dist?.version?.id) {
      await versionsApi.remove(dist.version.id);
      state.versions = state.versions.filter((v) => v.id !== dist.version.id);
    }
    renderSaved();
    toast('Distribution deleted.');
  } catch (err) {
    toast(err.message, 'err');
  }
});

el('startOver').addEventListener('click', () => {
  state.d = defaults();
  state.page = 1;
  showErrors([]);
  render();
});

// ---- Init ----
// What an MGU can pass on: versions the carrier distributed to it that are active and, for a fronting product, fully set up.
const mguProducts = () =>
  state.versions
    .filter(
      (v) =>
        v.organisationId === role.orgId &&
        !v.distributedBy &&
        v.status === 'Active' &&
        (v.arrangement !== 'Fronting' || v.ratingStatus === 'Complete') &&
        state.saved.some((s) => s.version?.id === v.id && s.status !== 'Superseded' && !s.distributor),
    )
    .map((v) => ({
      id: v.id,
      ref: v.productRef,
      productId: v.productId,
      name: v.name,
      carrier: v.carrier,
      arrangement: v.arrangement,
      lineOfBusiness: v.lineOfBusiness,
      version: v.version,
      status: v.status,
      mguVersion: v,
    }));

if (isMgu) {
  document.querySelector('.page-header .muted').textContent = `Pass the products the carrier distributed to ${role.orgName} on to MGAs, brokers and agents. Program Business products appear once you have completed their setup.`;
}
(async () => {
  try {
    const [products, orgs, saved, versions, releases] = await Promise.all([productsApi.list(), orgsApi.list(), distApi.list(), versionsApi.list(), releasesApi.list()]);
    Object.assign(state, { orgs, saved, versions, releases });
    state.products = isMgu ? mguProducts() : products.flatMap((p) => {
      // Only products with a published release can be distributed.
      const release = releaseOf({ id: p.id });
      return release ? [{ ...p, release, version: release.label, lineOfBusiness: lobsOf(release.snapshot.components).join(', ') }] : [];
    });
  } catch (err) {
    showErrors([`Unable to load data: ${err.message}`]);
  }
  render();
  renderSaved();
})();
