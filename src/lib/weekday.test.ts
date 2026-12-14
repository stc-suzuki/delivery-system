import { describe, it, expect } from 'vitest';
import { weekdayOf, weekdayOfInstant, weekDatesOf } from './weekday';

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

describe('weekDatesOf', () => {
  const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];

  it('月曜始まりの7日分を返す（月曜・週の途中・日曜のどれから求めても同じ週）', () => {
    expect(weekDatesOf('2026-12-14')).toEqual(week);
    expect(weekDatesOf('2026-12-17')).toEqual(week);
    expect(weekDatesOf('2026-12-20')).toEqual(week);
  });

  it('次の週へずらせる（年をまたぐ）', () => {
    const next = weekDatesOf('2026-12-25', 1);
    expect(next[0]).toBe('2026-12-28');
    expect(next[6]).toBe('2027-01-03');
  });
});
