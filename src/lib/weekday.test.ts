import { describe, it, expect } from 'vitest';
import { weekdayOf, weekdayOfInstant } from './weekday';

describe('weekdayOf', () => {
  it('YYYY-MM-DDの曜日を返す', () => {
    expect(weekdayOf('2026-12-11')).toBe('金');
    expect(weekdayOf('2026-12-13')).toBe('日');
    expect(weekdayOf('2027-01-02')).toBe('土');
  });

  it('UTC0時で保存した配送日（ISO文字列）でも日付どおりの曜日', () => {
    expect(weekdayOf('2026-12-11T00:00:00.000Z')).toBe('金');
  });
});

describe('weekdayOfInstant', () => {
  it('日本時間の日付で曜日を決める（UTCでは前日の15時以降が日本時間の翌日）', () => {
    expect(weekdayOfInstant('2026-12-10T14:59:00.000Z')).toBe('木');
    expect(weekdayOfInstant('2026-12-10T15:00:00.000Z')).toBe('金');
  });
});
