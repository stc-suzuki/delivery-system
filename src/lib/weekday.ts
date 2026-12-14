// 日付の横に添える曜日（「12/11（金）」の「金」）

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 'YYYY-MM-DD'（先頭10文字が日付ならISO文字列も可）の曜日。日付として読むので時差の影響を受けない */
export function weekdayOf(date: string): string {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

/** 日時（ISO文字列やDate）の、日本時間での曜日 */
export function weekdayOfInstant(value: string | Date): string {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date(value));
  return weekdayOf(ymd);
}

/** 'YYYY-MM-DD' の日付を含む週（月曜始まり）の7日分。offsetWeeksで前後の週にずらせる */
export function weekDatesOf(date: string, offsetWeeks = 0): string[] {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  const sinceMonday = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(y, m - 1, d - sinceMonday + offsetWeeks * 7 + i);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  });
}
