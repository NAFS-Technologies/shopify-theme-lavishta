import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignDeadline, remainingUnits } from '../assets/lavishta-refinement-model.js';

test('campaign expiry requires an explicit timezone', () => {
  assert.equal(campaignDeadline('2027-01-31T23:59:00+06:00'), Date.parse('2027-01-31T17:59:00Z'));
  for (const invalid of ['', '2027-01-31', '2027-01-31T23:59:00', 'tomorrow', undefined]) assert.equal(campaignDeadline(invalid), null);
});
test('expired or invalid countdowns never restart', () => {
  assert.equal(remainingUnits(null, 100), null);
  assert.equal(remainingUnits(100, 100), null);
  assert.equal(remainingUnits(100, 101), null);
  assert.equal(remainingUnits(NaN, 0), null);
});
test('countdown displays remaining whole seconds without disappearing early', () => {
  assert.deepEqual(remainingUnits(1, 0), [0,0,0,1]);
  assert.deepEqual(remainingUnits(90061000, 0), [1,1,1,1]);
});

test('calendar overflow and invalid offsets do not schedule campaigns', () => {
  for (const value of ['2027-02-29T12:00:00Z','2026-04-31T12:00:00Z','2026-12-01T24:00:00Z','2026-12-01T12:00:00+24:00']) assert.equal(campaignDeadline(value), null);
  assert.equal(campaignDeadline('2028-02-29T12:00:00Z'), Date.parse('2028-02-29T12:00:00Z'));
});
