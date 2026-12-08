import test from 'node:test';
import assert from 'node:assert/strict';
import { lobTaxFor, componentLobTax, setComponentLobTax, totalTax, stateTaxProblems, STATE_NAMES } from '../public/js/state-tax.js';
import { US_STATES, LOBS, coverageIssues, emptyCoverage, hydrateCoverage } from '../public/js/product-model.js';

test('the line of business tax starts at 0 in every state', () => {
  LOBS.forEach((lob) => US_STATES.forEach((st) => assert.equal(lobTaxFor(lob, st), 0)));
  assert.ok(US_STATES.every((st) => STATE_NAMES[st]));
  assert.equal(lobTaxFor(undefined, 'FL'), null);
});

test('the coverage tax is added to the line of business tax', () => {
  assert.equal(totalTax(1.75, '1'), 2.75);
  assert.equal(totalTax(1.75, ''), 1.75);
  assert.equal(totalTax(null, '1'), null);
});

test('rows need a state used once and a percentage', () => {
  assert.deepEqual(stateTaxProblems([]), []);
  assert.deepEqual(stateTaxProblems([{ state: 'FL', rate: '0' }, { state: 'TX', rate: '1.5' }]), []);
  assert.equal(stateTaxProblems([{ state: '', rate: '1' }]).length, 1);
  assert.equal(stateTaxProblems([{ state: 'FL', rate: '1' }, { state: 'FL', rate: '2' }]).length, 1);
  ['', '-1', '101', 'x'].forEach((rate) => assert.equal(stateTaxProblems([{ state: 'FL', rate }]).length, 1, rate));
});

test('bad rows hold the coverage back only while it is taxable', () => {
  const cov = { party: 'First party', configOptions: [{ key: 'taxable', required: true }], stateTaxes: [{ state: '', rate: '' }] };
  assert.deepEqual(coverageIssues({ ...cov, taxable: 'Yes' }), ['taxes']);
  assert.deepEqual(coverageIssues({ ...cov, taxable: 'No' }), []);
});

test('a coverage is taxable by default, and No or a read-only value is kept', () => {
  assert.equal(emptyCoverage({ id: 'c1', name: 'Fire' }).taxable, 'Yes');
  const hydrate = (taxable, editable) => {
    const cov = { ...emptyCoverage({ id: 'c1', name: 'Fire' }), taxable };
    hydrateCoverage(cov, undefined, editable);
    return cov.taxable;
  };
  assert.equal(hydrate('', true), 'Yes');
  assert.equal(hydrate('No', true), 'No');
  assert.equal(hydrate('', false), '');
});

test('the admin can change the LOB tax and go back to 0', () => {
  const comp = { lob: 'Commercial Auto' };
  assert.equal(componentLobTax(comp, 'FL'), 0);
  setComponentLobTax(comp, 'FL', '1.9');
  assert.equal(componentLobTax(comp, 'FL'), 1.9);
  assert.equal(componentLobTax({ ...comp, lob: 'Cyber' }, 'FL'), 0);
  ['', '150', '-1', '0'].forEach((value) => {
    setComponentLobTax(comp, 'FL', value);
    assert.deepEqual(comp.lobTaxes['Commercial Auto'], {}, value);
  });
});
