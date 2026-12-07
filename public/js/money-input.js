// Amount boxes: an <input type="text" data-money="USD"> shows its currency and thousands commas ("$1,000,000")
// while .value still reads and writes the plain number ("1000000"), so the rest of the app is unaffected.
// data-money="" gives commas with no currency. Changing data-money repaints the box.
const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
const shownIn = (input) => native.get.call(input);

const symbol = (code) =>
  code ? new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).formatToParts(0).find((p) => p.type === 'currency').value : '';

// The number inside what is shown: digits, one decimal point and a leading minus (so validation can reject it).
const plain = (text) => {
  const kept = String(text ?? '').replace(/[^\d.-]/g, '');
  const [whole, ...fraction] = kept.replace(/-/g, '').split('.');
  return (kept.startsWith('-') ? '-' : '') + whole + (fraction.length ? `.${fraction.join('')}` : '');
};

const format = (raw, code) => {
  if (raw === '') return '';
  const [whole, fraction] = raw.replace('-', '').split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${raw.startsWith('-') ? '-' : ''}${symbol(code)}${grouped}${fraction === undefined ? '' : `.${fraction}`}`;
};

// A saved value such as 1e6 has to become digits before it is cleaned, or the "e" would be dropped from it.
const clean = (value) => {
  const text = String(value ?? '');
  return /e/i.test(text) && Number.isFinite(+text) ? String(+text) : plain(text);
};

const paint = (input) => {
  const code = input.dataset.money;
  // An empty box still says which currency it takes.
  input.dataset.hint ??= input.placeholder;
  input.placeholder = [symbol(code), input.dataset.hint].filter(Boolean).join(' ');
  input.value = input.value;
};

const enhance = (input) => {
  if (!Object.hasOwn(input, 'value')) {
    const start = clean(shownIn(input));
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => plain(shownIn(input)),
      set: (v) => native.set.call(input, format(clean(v), input.dataset.money)),
    });
    input.inputMode = 'decimal';
    input.value = start;
  }
  paint(input);
};

// Reformat while typing, keeping the caret after the same digit. Capture phase: runs before the page's own handlers.
document.addEventListener(
  'input',
  (event) => {
    const input = event.target;
    if (!input.matches?.('input[data-money]')) return;
    const typed = shownIn(input);
    const before = plain(typed.slice(0, input.selectionStart ?? typed.length)).length;
    const shown = format(plain(typed), input.dataset.money);
    native.set.call(input, shown);
    let caret = 0;
    for (let seen = 0; caret < shown.length && seen < before; caret += 1) if (/[\d.-]/.test(shown[caret])) seen += 1;
    input.setSelectionRange(caret, caret);
  },
  true,
);

const scan = (root) => {
  if (root.matches?.('input[data-money]')) enhance(root);
  root.querySelectorAll?.('input[data-money]').forEach(enhance);
};

new MutationObserver((changes) =>
  changes.forEach((c) => (c.type === 'attributes' ? scan(c.target) : c.addedNodes.forEach(scan))),
).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-money'] });
scan(document);
