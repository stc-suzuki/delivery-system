import { describe, it, expect } from 'vitest';
import { arrivalColumnOf, bandWindowOnDate, TIME_BANDS } from './timeBands';

const none = { isTimeFixed: false, requestedArrivalTime: null, requestedWindowStart: null, requestedWindowEnd: null };
const at = (time: string) => ({ ...none, isTimeFixed: true, requestedArrivalTime: `2026-12-14T${time}:00+09:00` });

describe('arrivalColumnOf', () => {
  it('指定なしはNONE', () => {
    expect(arrivalColumnOf(none)).toBe('NONE');
  });

  it('時間帯はその時間帯の列', () => {
    for (const band of TIME_BANDS) {
      const w = bandWindowOnDate('2026-12-14', band);
      expect(arrivalColumnOf({ ...none, requestedWindowStart: w.start, requestedWindowEnd: w.end })).toBe(band.key);
    }
  });

  it('時刻指定はその時刻が入る列。区切りちょうどは後の時間帯', () => {
    expect(arrivalColumnOf(at('10:00'))).toBe('AM');
    expect(arrivalColumnOf(at('11:59'))).toBe('AM');
    expect(arrivalColumnOf(at('12:00'))).toBe('MIDDAY');
    expect(arrivalColumnOf(at('15:00'))).toBe('PM');
  });

  it('時間帯の外の時刻指定は近い列に入れる', () => {
    expect(arrivalColumnOf(at('07:30'))).toBe('AM');
    expect(arrivalColumnOf(at('17:00'))).toBe('PM');
    expect(arrivalColumnOf(at('18:30'))).toBe('PM');
  });
});
