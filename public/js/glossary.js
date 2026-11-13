import { api } from './api.js';
import { esc } from './product-model.js';

const el = (id) => document.getElementById(id);
const state = { terms: [], q: '', cat: '' };

function render() {
  const q = state.q.toLowerCase();
  const shown = state.terms
    .filter((t) => (!state.cat || t.category === state.cat) && (!q || `${t.term} ${t.definition}`.toLowerCase().includes(q)))
    .sort((a, b) => a.term.localeCompare(b.term));
  el('count').textContent = `${shown.length} of ${state.terms.length} terms`;
  el('rows').innerHTML =
    shown
      .map((t) => `<tr><td><strong>${esc(t.term)}</strong></td><td><span class="badge">${esc(t.category)}</span></td><td>${esc(t.definition)}</td></tr>`)
      .join('') || '<tr><td colspan="3">No matching terms</td></tr>';
}

el('q').addEventListener('input', (e) => {
  state.q = e.target.value.trim();
  render();
});
el('fCat').addEventListener('change', (e) => {
  state.cat = e.target.value;
  render();
});

(async () => {
  try {
    state.terms = await api('glossary').list();
    const cats = [...new Set(state.terms.map((t) => t.category))].sort();
    el('fCat').insertAdjacentHTML('beforeend', cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
  } catch (err) {
    el('rows').innerHTML = `<tr><td colspan="3">Unable to load the glossary: ${esc(err.message)}</td></tr>`;
    return;
  }
  render();
})();
