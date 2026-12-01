import { api } from './api.js';
import { CARRIERS, US_STATES, esc, copyVersionContent, activeVersionId, coverageCount, lobsOf } from './product-model.js';

const el = (id) => document.getElementById(id);
const form = el('productForm');
// ?clone=<product id> starts the new product as a copy of an existing one.
const cloneId = new URLSearchParams(location.search).get('clone');
// excluded = states this version is NOT available in; origin and versions are only used when cloning
const state = { products: [], excluded: [], origin: null, versions: [] };
const sourceVersion = () => state.versions.find((v) => v.id === el('source').value);

const showErrors = (messages) => {
  el('errors').hidden = !messages.length;
  el('errors').innerHTML = messages.length
    ? `<strong>Please fix the following:</strong><ul>${messages.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`
    : '';
  if (messages.length) window.scrollTo({ top: 0, behavior: 'smooth' });
};

const renderStates = () => {
  const on = US_STATES.length - state.excluded.length;
  el('jurisSummary').textContent = `${on === US_STATES.length ? `All ${on} states included` : `${on} of ${US_STATES.length} states included`}${on === 0 ? ' · ⚠ at least one state must be included' : ''}`;
  el('jurisStates').innerHTML = US_STATES.map((st) => `<label><input type="checkbox" data-state value="${st}"${state.excluded.includes(st) ? '' : ' checked'}> ${st}</label>`).join('');
};

el('jurisdiction').addEventListener('change', (event) => {
  const t = event.target;
  if (!('state' in t.dataset)) return;
  const excluded = new Set(state.excluded);
  t.checked ? excluded.delete(t.value) : excluded.add(t.value);
  state.excluded = US_STATES.filter((st) => excluded.has(st));
  renderStates();
});

el('jurisdiction').addEventListener('click', (event) => {
  const btn = event.target.closest('[data-juris]');
  if (!btn) return;
  state.excluded = btn.dataset.juris === 'all' ? [] : [...US_STATES];
  renderStates();
});

const nextProductId = () => {
  const max = state.products.reduce((m, p) => Math.max(m, parseInt(String(p.productId).replace(/\D/g, ''), 10) || 0), 0);
  return `PRD-${String(max + 1).padStart(3, '0')}`;
};

const values = () => ({
  carrier: form.elements.carrier.value,
  name: form.elements.name.value.trim(),
  description: form.elements.description.value.trim(),
  arrangement: form.elements.arrangement.value,
});

const validate = (v) => {
  const errors = [];
  if (!v.carrier) errors.push('Carrier is required.');
  if (!v.name) errors.push('Product name is required.');
  else if (state.products.some((p) => p.name.toLowerCase() === v.name.toLowerCase())) errors.push(`A product named “${v.name}” already exists.`);
  if (!v.arrangement) errors.push('Select an arrangement.');
  if (state.excluded.length >= US_STATES.length) errors.push('Select at least one state.');
  showErrors(errors);
  return !errors.length;
};

const paintArrangement = () => form.querySelectorAll('.wiz-option').forEach((opt) => opt.classList.toggle('selected', opt.querySelector('input').checked));

form.addEventListener('change', (event) => {
  if (event.target.name === 'arrangement') paintArrangement();
});

// ---- cloning ----
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The copy starts with the chosen version's states, and says what it will carry over.
const useSource = () => {
  const v = sourceVersion();
  state.excluded = [...(v.jurisdiction?.excludedStates ?? [])];
  el('sourceSummary').textContent = `Copies ${plural(v.components.length, 'component')}, ${plural(coverageCount(v.components), 'coverage')} and their configuration, questions, eligibility rules and rating. The original product is not changed.`;
  renderStates();
};

// "Name (Copy)", then "(Copy 2)" and so on, within the name's length limit.
const copyName = (name) => {
  const taken = new Set(state.products.map((p) => p.name.toLowerCase()));
  for (let n = 1; ; n += 1) {
    const suffix = n === 1 ? ' (Copy)' : ` (Copy ${n})`;
    const next = `${name.slice(0, form.elements.name.maxLength - suffix.length)}${suffix}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
};

const startClone = (versions) => {
  const origin = state.products.find((p) => p.id === cloneId);
  const own = versions.filter((v) => v.productRef === cloneId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!origin || !own.length) throw new Error('The product to clone no longer exists.');
  Object.assign(state, { origin, versions: own });
  // Start from the active version, else the latest published one, else the newest draft.
  const activeId = activeVersionId(origin, own);
  const preferred = own.find((v) => v.id === activeId) ?? own.find((v) => v.status === 'Published') ?? own[0];
  el('source').innerHTML = own.map((v) => `<option value="${esc(v.id)}"${v === preferred ? ' selected' : ''}>${esc(v.label)} · ${esc(v.status)}${v.id === activeId ? ' · Active' : ''}</option>`).join('');
  el('sourceField').hidden = false;
  // A carrier that isn't in the standard list stays selectable.
  if (origin.carrier && !CARRIERS.includes(origin.carrier)) el('carrier').insertAdjacentHTML('beforeend', `<option value="${esc(origin.carrier)}">${esc(origin.carrier)}</option>`);
  form.elements.carrier.value = origin.carrier ?? '';
  form.elements.name.value = copyName(origin.name);
  form.elements.description.value = origin.description ?? '';
  form.elements.arrangement.value = origin.arrangement ?? '';
  paintArrangement();
  useSource();
  el('create').disabled = false;
};

el('source').addEventListener('change', useSource);

if (cloneId) {
  document.title = 'Clone Product · VeriDex Product Studio';
  el('crumb').textContent = 'Clone Product';
  el('pageTitle').textContent = 'Clone insurance product';
  el('pageHint').textContent = 'Create a new product from an existing one. Change the details here, then adjust the copied setup in its first version.';
  el('detailsHint').textContent = 'Identify the new product. It gets its own product ID and starts as a draft.';
  el('create').textContent = 'Create cloned product and open version';
  el('create').disabled = true; // until the product being cloned has loaded
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const v = values();
  if (!validate(v)) return;
  el('create').disabled = true;
  const firstVersion = `${new Date().getFullYear()}.01`; // system-generated
  const now = new Date().toISOString();
  try {
    const source = cloneId ? sourceVersion() : null;
    const content = source ? copyVersionContent(source) : { components: [] };
    const product = await api('products').create({
      productId: nextProductId(),
      name: v.name,
      description: v.description,
      carrier: v.carrier,
      arrangement: v.arrangement,
      lineOfBusiness: lobsOf(content.components).join(', '),
      version: firstVersion,
      status: 'Draft',
      createdOn: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
      effectiveDate: '',
      ...(source ? { clonedFrom: { productRef: state.origin.id, productId: state.origin.productId, versionId: source.id, label: source.label } } : {}),
    });
    const version = await api('product_versions').create({
      productRef: product.id,
      label: firstVersion,
      status: 'Draft',
      ...content,
      jurisdiction: { excludedStates: [...state.excluded] },
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
      releaseId: null,
    });
    window.location.href = `/product-version.html?id=${encodeURIComponent(version.id)}`;
  } catch (err) {
    showErrors([err.message]);
    el('create').disabled = false;
  }
});

renderStates();
el('carrier').innerHTML = ['<option value="">Select carrier</option>', ...CARRIERS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`)].join('');

Promise.all([api('products').list(), cloneId ? api('product_versions').list() : []])
  .then(([products, versions]) => {
    state.products = products;
    try {
      if (cloneId) startClone(versions);
    } catch (err) {
      showErrors([err.message]);
    }
  })
  .catch((err) => showErrors([`Unable to load existing products: ${err.message}`]));
