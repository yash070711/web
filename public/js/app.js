import { api } from './api.js';
import { esc, coverageCount, startNextVersion, activeVersionId, CARRIERS, arrangementLabel } from './product-model.js';
import { getRole } from './role.js';

const $ = (id) => document.getElementById(id);
const state = { products: [], versions: [], distributed: [], orgs: [], dists: [] };
const expanded = new Set();

const versionsOf = (p) =>
  state.versions.filter((v) => v.productRef === p.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
const distributedOf = (p) =>
  state.distributed.filter((v) => v.productRef === p.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
const date = (value) => (value ? new Date(value).toLocaleDateString() : '—');

// A fronting product is set up by the MGU it was distributed to.
const ratingText = (v) => (v.arrangement === 'Fronting' ? (v.ratingStatus === 'Complete' ? 'Setup complete' : v.ratingStatus === 'In progress' ? 'MGU setup in progress' : 'Awaiting MGU setup') : '—');

// The Active / Inactive switch of a version. Only a published version can be switched on.
function activeCell(p, v, activeId) {
  if (v.status !== 'Published') return '<span class="badge" title="Publish this version to make it active">Inactive</span>';
  const on = v.id === activeId;
  return `<label class="switch"><input type="checkbox" data-activate="${esc(v.id)}" aria-label="Version ${esc(v.label)} is active"${on ? ' checked' : ''}><span class="slider"></span><span class="switch-label">${on ? 'Active' : 'Inactive'}</span></label>`;
}

function authoredPanel(p) {
  const activeId = activeVersionId(p, state.versions);
  const rows = versionsOf(p)
    .map(
      (v) => `<tr>
        <td><strong>${esc(v.label)}</strong></td>
        <td><span class="badge">${esc(v.status)}</span></td>
        <td>${activeCell(p, v, activeId)}</td>
        <td>${v.components.length}</td>
        <td>${coverageCount(v.components)}</td>
        <td>${esc(date(v.updatedAt))}</td>
        <td><a class="action" href="/product-version.html?id=${encodeURIComponent(v.id)}">${v.status === 'Draft' ? 'Edit' : 'View'}</a></td>
      </tr>`,
    )
    .join('');
  return `<div class="section-meta">Product versions · ${esc(p.name)}</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>Version</th><th>Status</th><th>Active / Inactive</th><th>Components</th><th>Coverages</th><th>Updated</th><th>Actions</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="actions field-group"><button class="action primary" type="button" data-newver="${esc(p.id)}">+ New version</button></div>`;
}

function distributedPanel(p) {
  const list = distributedOf(p);
  if (!list.length) return '<div class="section-meta">Distributed versions</div><p class="muted">Not distributed to any organisation yet.</p>';
  const rows = list
    .map((v) => {
      const org = state.orgs.find((o) => o.id === v.organisationId);
      const dist = state.dists.find((d) => d.version?.id === v.id);
      return `<tr>
        <td><strong>${esc(v.version)}</strong></td>
        <td>${esc(org?.name ?? v.organisationId)} ${org ? `<span class="badge">${esc(org.type)}</span>` : ''}${v.distributedBy ? `<br><span class="muted">via ${esc(v.distributedBy.name)}</span>` : ''}</td>
        <td><span class="badge">${esc(v.status)}</span></td>
        <td>${esc(dist?.effectiveFrom ?? '—')}</td>
        <td>${esc(dist ? dist.effectiveTo || 'Open-ended' : '—')}</td>
        <td>${esc(date(v.createdAt))}</td>
        <td>${esc(ratingText(v))}</td>
        <td><a class="action" href="${v.arrangement === 'Fronting' ? `/product-version.html?dv=${encodeURIComponent(v.id)}` : `/coverage-config.html?dv=${encodeURIComponent(v.id)}&step=2`}">View</a></td>
      </tr>`;
    })
    .join('');
  return `<div class="section-meta">Distributed versions</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>Version</th><th>Organisation</th><th>Status</th><th>Effective from</th><th>Effective to</th><th>Created</th><th>MGU setup</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

function render() {
  const q = $('search').value.trim().toLowerCase();
  const shown = state.products.filter((p) =>
    [p.name, p.productId, p.lineOfBusiness].some((v) => String(v ?? '').toLowerCase().includes(q)),
  );
  const count = (status) => state.products.filter((p) => p.status === status).length;

  $('m-total').textContent = state.products.length;
  $('m-published').textContent = count('Published');
  $('m-draft').textContent = count('Draft');
  $('m-review').textContent = count('Needs Review');
  $('count').textContent = `${shown.length} of ${state.products.length} products`;

  $('rows').innerHTML =
    shown
      .map((p) => {
        const dist = distributedOf(p).length;
        const open = expanded.has(p.id);
        return `<tr>
          <td><button class="mini" data-toggle="${esc(p.id)}" aria-expanded="${open}" aria-label="${open ? 'Hide' : 'Show'} versions of ${esc(p.name)}">${open ? '▾' : '▸'}</button></td>
          <td><strong>${esc(p.name)}</strong></td>
          <td>${esc(p.productId)}</td>
          <td>${esc(p.lineOfBusiness) || '—'}</td>
          <td>${esc(p.version)}</td>
          <td><span class="badge">${dist} ${dist === 1 ? 'version' : 'versions'}</span></td>
          <td><span class="badge">${esc(p.status)}</span></td>
          <td>${esc(p.effectiveDate) || "—"}</td>
          <td>
            <button class="mini" data-edit="${esc(p.id)}" aria-label="Edit ${esc(p.name)}">Edit</button>
            <button class="mini" data-clone="${esc(p.id)}" aria-label="Clone ${esc(p.name)}" title="Create a new product from a copy of this one">Clone</button>
            <button class="mini" data-delete="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">🗑</button>
          </td>
        </tr>${open ? `<tr class="ver-row"><td colspan="9"><div class="ver-panel">${authoredPanel(p)}<div class="field-group"></div>${distributedPanel(p)}</div></td></tr>` : ''}`;
      })
      .join('') || '<tr><td colspan="9">No products yet</td></tr>';
}

// Open the product's draft version in the editor; if it only has published versions, start a new draft from the latest.
async function openConfig(p, confirmExisting = false) {
  const source = versionsOf(p).find((v) => v.status === 'Published') ?? versionsOf(p)[0];
  try {
    const { version, existing } = await startNextVersion(api, p.id, state.versions, source);
    if (existing && confirmExisting && !confirm(`${p.name} already has an open draft (${version.label}). Open it?`)) return;
    window.location.href = `/product-version.html?id=${encodeURIComponent(version.id)}`;
  } catch (err) {
    alert(err.message);
  }
}

// ---- edit product details ----
let editing = null;
const editForm = $('editForm');
$('eCarrier').innerHTML = CARRIERS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');

function showEditErrors(messages) {
  $('editErrors').hidden = !messages.length;
  $('editErrors').innerHTML = messages.length
    ? `<strong>Please fix the following:</strong><ul>${messages.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`
    : '';
}

function openEdit(p) {
  editing = p;
  showEditErrors([]);
  $('editTitle').textContent = `Edit ${p.name}`;
  editForm.elements.name.value = p.name ?? '';
  editForm.elements.description.value = p.description ?? '';
  // Keep a carrier that isn't in the standard list selectable.
  if (p.carrier && !CARRIERS.includes(p.carrier)) $('eCarrier').insertAdjacentHTML('beforeend', `<option value="${esc(p.carrier)}">${esc(p.carrier)}</option>`);
  editForm.elements.carrier.value = p.carrier ?? CARRIERS[0];
  editForm.elements.arrangement.value = p.arrangement ?? 'Non-fronting';
  $('editModal').showModal();
  editForm.elements.name.focus();
}

editForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = editForm.elements.name.value.trim();
  const errors = [];
  if (!name) errors.push('Product name is required.');
  else if (state.products.some((p) => p.id !== editing.id && p.name.toLowerCase() === name.toLowerCase())) errors.push(`A product named “${name}” already exists.`);
  showEditErrors(errors);
  if (errors.length) return;
  $('editSave').disabled = true;
  try {
    const updated = await api('products').update(editing.id, {
      name,
      description: editForm.elements.description.value.trim(),
      carrier: editForm.elements.carrier.value,
      arrangement: editForm.elements.arrangement.value,
    });
    state.products = state.products.map((p) => (p.id === updated.id ? updated : p));
    $('editModal').close();
    render();
  } catch (err) {
    showEditErrors([err.message]);
  } finally {
    $('editSave').disabled = false;
  }
});
$('editCancel').addEventListener('click', () => $('editModal').close());
$('editConfig').addEventListener('click', () => {
  $('editModal').close();
  openConfig(editing);
});

$('search').addEventListener('input', render);
$('menu-btn').addEventListener('click', () => $('sidebar').classList.toggle('open'));
$('add-btn').addEventListener('click', () => {
  window.location.href = '/create-product.html';
});

$('rows').addEventListener('click', async (e) => {
  const toggle = e.target.closest('[data-toggle]');
  if (toggle) {
    const id = toggle.dataset.toggle;
    expanded.has(id) ? expanded.delete(id) : expanded.add(id);
    return render();
  }

  const newVer = e.target.closest('[data-newver]');
  if (newVer) {
    const p = state.products.find((x) => x.id === newVer.dataset.newver);
    return openConfig(p, true);
  }

  const clone = e.target.closest('[data-clone]');
  if (clone) return (window.location.href = `/create-product.html?clone=${encodeURIComponent(clone.dataset.clone)}`);

  const edit = e.target.closest('[data-edit]');
  if (edit) return openEdit(state.products.find((x) => x.id === edit.dataset.edit));

  const btn = e.target.closest('[data-delete]');
  if (!btn) return;
  const p = state.products.find((x) => x.id === btn.dataset.delete);
  if (distributedOf(p).length) {
    return alert(`${p.name} has been distributed to organisations. Delete its distributions first.`);
  }
  if (!confirm(`Delete ${p.name} and all of its versions and releases?`)) return;
  try {
    // Sequential: the server rewrites the whole JSON file per request, so parallel deletes would drop each other.
    const releases = (await api('product_releases').list()).filter((r) => r.productRef === p.id);
    for (const v of versionsOf(p)) await api('product_versions').remove(v.id);
    for (const r of releases) await api('product_releases').remove(r.id);
    await api('products').remove(p.id);
    state.products = state.products.filter((x) => x.id !== p.id);
    state.versions = state.versions.filter((v) => v.productRef !== p.id);
    render();
  } catch (err) {
    alert(err.message);
  }
});

// Switching a version on switches off the one that was active: the product only holds one id.
$('rows').addEventListener('change', async (e) => {
  const box = e.target.closest('[data-activate]');
  if (!box) return;
  const version = state.versions.find((v) => v.id === box.dataset.activate);
  const p = state.products.find((x) => x.id === version.productRef);
  const current = state.versions.find((v) => v.id === activeVersionId(p, state.versions));
  const message = box.checked
    ? `Make version ${version.label} the active version of ${p.name}?${current ? ` Version ${current.label} will become inactive.` : ''}`
    : `Make version ${version.label} inactive? ${p.name} will have no active version.`;
  if (!confirm(message)) return render();
  box.disabled = true;
  try {
    const updated = await api('products').update(p.id, { activeVersionId: box.checked ? version.id : '' });
    state.products = state.products.map((x) => (x.id === updated.id ? updated : x));
  } catch (err) {
    alert(err.message);
  }
  render();
});

// An MGU sees only what was distributed to its own organisation, and opens it to set up a fronting product.
function renderMguHome(role) {
  document.querySelector('.page-header h1').textContent = 'My products';
  document.querySelector('.page-header .muted').textContent = `Products distributed to ${role.orgName}. For a Program Business product you set up the components, coverages, questions, eligibility rules and rating.`;
  $('add-btn').hidden = true;
  document.querySelector('.metrics').hidden = true;
  const mine = state.distributed
    .filter((v) => v.organisationId === role.orgId && v.status === 'Active')
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const row = (v) => {
    const fronting = v.arrangement === 'Fronting';
    return `<tr>
      <td><strong>${esc(v.name)}</strong></td>
      <td>${esc(v.productId)}</td>
      <td>${esc(v.lineOfBusiness) || '—'}</td>
      <td>${esc(v.version)}</td>
      <td><span class="badge">${esc(arrangementLabel(v.arrangement) ?? '—')}</span></td>
      <td>${fronting ? `<span class="badge">${esc(v.ratingStatus === 'Complete' ? 'Setup complete' : v.ratingStatus === 'In progress' ? 'Setup in progress' : 'Needs setup')}</span>` : 'Set up by the carrier'}</td>
      <td><a class="action${fronting && v.ratingStatus !== 'Complete' ? ' primary' : ''}" href="${fronting ? `/product-version.html?dv=${encodeURIComponent(v.id)}` : `/coverage-config.html?dv=${encodeURIComponent(v.id)}&step=2`}">${fronting ? 'Set up product' : 'View'}</a></td>
    </tr>`;
  };
  document.querySelector('main section.card').innerHTML = `<div class="section-meta">${esc(role.orgName)}</div>
    <h2>Distributed to you</h2>
    <div class="tbl-wrap"><table>
      <thead><tr><th>Product</th><th>Product ID</th><th>Line of Business</th><th>Version</th><th>Arrangement</th><th>Setup</th><th></th></tr></thead>
      <tbody>${mine.map(row).join('') || '<tr><td colspan="7">Nothing has been distributed to your organisation yet.</td></tr>'}</tbody>
    </table></div>`;
}

Promise.all([
  api('products').list(),
  api('product_versions').list(),
  api('distributed_versions').list(),
  api('organisations').list(),
  api('distributions').list(),
])
  .then(([products, versions, distributed, orgs, dists]) => {
    Object.assign(state, { products, versions, distributed, orgs, dists });
    const role = getRole();
    return role.role === 'MGU' ? renderMguHome(role) : render();
  })
  .catch(console.error);
