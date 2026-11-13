import { api } from './api.js';
import { esc } from './product-model.js';

const el = (id) => document.getElementById(id);
const state = { rows: [], q: '', action: '', area: '', page: 1, size: 15 };

const ACTIONS = { create: 'Created', update: 'Updated', delete: 'Deleted' };
// "product_versions" -> "Product versions"
const areaName = (key) => {
  const s = String(key ?? '').replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

const filtered = () => {
  const q = state.q.toLowerCase();
  return state.rows.filter(
    (r) =>
      (!state.action || r.action === state.action) &&
      (!state.area || r.collection === state.area) &&
      (!q || [r.recordLabel, r.actor, r.collection, ...(r.changes ?? [])].some((v) => String(v ?? '').toLowerCase().includes(q))),
  );
};

const pageTokens = (total) => {
  const pages = [...new Set([1, state.page - 1, state.page, state.page + 1, total])].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  return pages.flatMap((p, i) => (i && p - pages[i - 1] > 1 ? ['gap', p] : [p]));
};

function render() {
  const count = (a) => state.rows.filter((r) => r.action === a).length;
  el('mTotal').textContent = state.rows.length;
  el('mCreate').textContent = count('create');
  el('mUpdate').textContent = count('update');
  el('mDelete').textContent = count('delete');

  const all = filtered();
  const totalPages = Math.max(1, Math.ceil(all.length / state.size));
  state.page = Math.min(state.page, totalPages);
  const start = (state.page - 1) * state.size;
  const slice = all.slice(start, start + state.size);

  el('rows').innerHTML =
    slice
      .map(
        (r) => `<tr>
          <td>${esc(when(r.at))}</td>
          <td><span class="badge">${esc(ACTIONS[r.action] ?? r.action)}</span></td>
          <td>${esc(areaName(r.collection))}</td>
          <td><strong>${esc(r.recordLabel) || '—'}</strong></td>
          <td>${r.changes?.length ? esc(r.changes.join(', ')) : '—'}</td>
          <td>${esc(r.actor)} <span class="badge">${esc(r.role)}</span></td>
        </tr>`,
      )
      .join('') || '<tr><td colspan="6">No activity recorded yet</td></tr>';

  el('pagerInfo').textContent = all.length ? `Showing ${start + 1}–${start + slice.length} of ${all.length} events` : 'No events to show';
  const btn = (label, target, disabled, active) =>
    `<button class="mini" type="button" data-page="${target}"${disabled ? ' disabled' : ''}${active ? ' aria-current="page"' : ''}>${active ? `<strong>${label}</strong>` : label}</button>`;
  el('pagerControls').innerHTML =
    all.length && totalPages > 1
      ? btn('‹', state.page - 1, state.page === 1) +
        pageTokens(totalPages).map((t) => (t === 'gap' ? '<span>…</span>' : btn(t, t, false, t === state.page))).join('') +
        btn('›', state.page + 1, state.page === totalPages)
      : '';
}

const onFilter = (id, key) =>
  el(id).addEventListener(key === 'q' ? 'input' : 'change', (e) => {
    state[key] = e.target.value.trim();
    state.page = 1;
    render();
  });
onFilter('q', 'q');
onFilter('fAction', 'action');
onFilter('fArea', 'area');

el('pagerControls').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-page]');
  if (!btn || btn.disabled) return;
  state.page = Number(btn.dataset.page);
  render();
});

(async () => {
  try {
    // Newest first.
    state.rows = (await api('audit_logs').list()).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const areas = [...new Set(state.rows.map((r) => r.collection))].sort();
    el('fArea').insertAdjacentHTML('beforeend', areas.map((a) => `<option value="${esc(a)}">${esc(areaName(a))}</option>`).join(''));
  } catch (err) {
    el('rows').innerHTML = `<tr><td colspan="6">Unable to load the audit log: ${esc(err.message)}</td></tr>`;
    return;
  }
  render();
})();
