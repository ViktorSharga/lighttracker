const test = require('node:test');
const assert = require('node:assert');
const { buildGroupOutages, kyivToDate, toKyivIso } = require('../src/outages');

const day = (groups) => [{ fetchedAt: '2026-11-29T17:44:55.946Z', groups }];
const g = (...pairs) => ({
  intervals: pairs.map(([start, end, durationMinutes]) => ({ start, end, durationMinutes }))
});

test('Kyiv wall time converts with the right offset in winter and summer', () => {
  assert.strictEqual(kyivToDate('2026-11-30', '19:00').toISOString(), '2026-11-30T17:00:00.000Z');
  assert.strictEqual(kyivToDate('2026-07-01', '19:00').toISOString(), '2026-07-01T16:00:00.000Z');
  assert.strictEqual(toKyivIso(new Date('2026-11-30T17:00:00Z')), '2026-11-30T19:00:00+02:00');
});

test('finds the current and next outage for the group', () => {
  const schedules = { '2026-11-30': day({ '4.1': g(['08:00', '10:00', 120], ['19:00', '21:00', 120]) }) };
  const now = new Date('2026-11-30T06:30:00Z'); // 08:30 Kyiv
  const r = buildGroupOutages(schedules, '4.1', now);
  assert.strictEqual(r.outageNow, true);
  assert.strictEqual(r.current.end, '2026-11-30T10:00:00+02:00');
  assert.strictEqual(r.minutesUntilPowerBack, 90);
  assert.strictEqual(r.next.start, '2026-11-30T19:00:00+02:00');
  assert.strictEqual(r.todayKnown, true);
  assert.strictEqual(r.tomorrowKnown, false);
});

test('merges a window that runs past midnight into the next day', () => {
  const schedules = {
    '2026-11-30': day({ '4.1': g(['22:00', '24:00', 120]) }),
    '2026-12-01': day({ '4.1': g(['00:00', '02:00', 120]) })
  };
  const r = buildGroupOutages(schedules, '4.1', new Date('2026-11-30T12:00:00Z'));
  assert.strictEqual(r.outageNow, false);
  assert.deepStrictEqual(r.next, {
    start: '2026-11-30T22:00:00+02:00',
    end: '2026-12-01T02:00:00+02:00',
    durationMinutes: 240
  });
  assert.strictEqual(r.outages.length, 1);
});

test('no schedule means no outages and nothing known', () => {
  const r = buildGroupOutages({}, '4.1', new Date('2026-11-30T12:00:00Z'));
  assert.strictEqual(r.outageNow, false);
  assert.strictEqual(r.next, null);
  assert.strictEqual(r.todayKnown, false);
  assert.deepStrictEqual(r.outages, []);
});
