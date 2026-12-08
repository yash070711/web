// State tax on the Taxes tab of a coverage. The line of business tax starts at 0 and the admin can change it;
// changes are saved on the component as lobTaxes[lob][state], so its coverages share them. The coverage tax is
// entered by the admin and saved on the coverage as stateTaxes: [{ state, rate }].
// The tax API is not connected yet: when it is, lobTaxFor returns its value instead of the default.
const DEFAULT_LOB_TAX = 0;

export const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
  LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri',
  MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia',
};

// null when there is no line of business or no state is picked yet.
export const lobTaxFor = (lob, state) => (lob && state ? DEFAULT_LOB_TAX : null);

// A typed percentage that can be saved: a number from 0 to 100.
export const isTaxRate = (value) => String(value ?? '').trim() !== '' && Number(value) >= 0 && Number(value) <= 100;

// The LOB tax that applies on a component: the admin's value where there is one, otherwise the default.
export const componentLobTax = (component, state) => {
  const own = component?.lobTaxes?.[component.lob]?.[state];
  return isTaxRate(own) ? Number(own) : lobTaxFor(component?.lob, state);
};

// Saves the admin's value. Blank, invalid or equal to the default means "use the default".
export const setComponentLobTax = (component, state, value) => {
  const map = ((component.lobTaxes ??= {})[component.lob] ??= {});
  if (isTaxRate(value) && Number(value) !== lobTaxFor(component.lob, state)) map[state] = String(value).trim();
  else delete map[state];
};

export const formatTax = (n) => `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}%`;

// LOB tax plus the coverage tax; a coverage tax that is blank or not a number adds nothing.
export const totalTax = (lobTax, rate) => (lobTax === null ? null : Math.round((lobTax + (Number(rate) > 0 ? Number(rate) : 0)) * 10000) / 10000);

// What is wrong with the admin's rows, as sentences. An empty table is fine.
export const stateTaxProblems = (rows = []) => {
  const problems = new Set();
  const seen = new Set();
  rows.forEach(({ state, rate }) => {
    if (!state) problems.add('Choose a state for every row.');
    else if (seen.has(state)) problems.add(`${STATE_NAMES[state] ?? state} is listed more than once.`);
    seen.add(state);
    if (!isTaxRate(rate)) problems.add('Every coverage tax must be a percentage from 0 to 100.');
  });
  return [...problems];
};
