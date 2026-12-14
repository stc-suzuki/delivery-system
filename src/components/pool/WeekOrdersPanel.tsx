'use client';

// 荷物受付「登録内容の確認・修正」の「週ごとに見る」（2026-12-14導入、ユーザーが3案から案1を選択）。
// 月曜始まりの1週間を、縦に日付・横に時間帯の表にし、枠の中に配送先名を並べる（指定なしの配送先も名前を出す）。
// 確認・修正の入口で、日付を押すとその日の受付の画面を開き、そこで修正・取り消しをする
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { WEEK_BUTTON, dayLabel, hhmm, shortDate, todayKey } from '@/components/pool/NewOrderPanel';
import { TIME_BANDS, arrivalColumnOf } from '@/lib/timeBands';
import { weekDatesOf } from '@/lib/weekday';

type WeekStop = {
  id: string;
  routeId: string | null;
  stopDate: string;
  isTimeFixed: boolean;
  requestedArrivalTime: string | null;
  requestedWindowStart: string | null;
  requestedWindowEnd: string | null;
  location: { name: string };
};

// 1つの枠にこの件数まで出し、残りは「ほか○件」にまとめる（押すと全部出る）
const CELL_LIMIT = 5;
const COLUMNS = [...TIME_BANDS.map(b => ({ key: b.key, label: `${b.label}（目安）` })), { key: 'NONE', label: '指定なし' }];

const fixedTime = (s: WeekStop) => (s.isTimeFixed && s.requestedArrivalTime ? hhmm(s.requestedArrivalTime) : null);

export default function WeekOrdersPanel({
  week,
  maxDate,
  onWeekChange,
  onShowDay,
}: {
  /** 出す週の中の日付（どの曜日でもよい） */
  week: string;
  /** 受付期間の終わり。これより後は、受付がある日だけ開ける */
  maxDate: string;
  onWeekChange: (date: string) => void;
  onShowDay: (date: string) => void;
}) {
  const [loaded, setLoaded] = useState<{ monday: string; stops: WeekStop[] } | null>(null);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const today = todayKey();
  const dates = weekDatesOf(week);
  const monday = dates[0];

  useEffect(() => {
    // 続けて週を切り替えたとき、遅れて届いた前の週の応答は使わない
    let current = true;
    setError('');
    setExpanded(new Set());
    fetch(`/api/pool/week?date=${monday}`)
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        if (current) setLoaded({ monday, stops: data });
      })
      .catch(() => {
        if (current) setError('受付の取得に失敗しました');
      });
    return () => {
      current = false;
    };
  }, [monday]);

  const stops = loaded?.monday === monday ? loaded.stops : null;

  // 日付と列ごとにまとめる。枠の中は時刻指定を先に時刻順、続けて名前順
  const cells = useMemo(() => {
    const map = new Map<string, WeekStop[]>();
    for (const s of stops ?? []) {
      const key = `${s.stopDate} ${arrivalColumnOf(s)}`;
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    map.forEach(list =>
      list.sort(
        (a, b) => (fixedTime(a) ?? '99').localeCompare(fixedTime(b) ?? '99') || a.location.name.localeCompare(b.location.name, 'ja')
      )
    );
    return map;
  }, [stops]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <button type="button" onClick={() => onWeekChange(weekDatesOf(week, -1)[0])} className={WEEK_BUTTON}>
          <ChevronLeft className="h-3.5 w-3.5" />前週
        </button>
        <span className="text-lg font-semibold text-gray-800">
          {shortDate(dates[0])}〜{shortDate(dates[6])}
        </span>
        <button type="button" onClick={() => onWeekChange(weekDatesOf(week, 1)[0])} className={WEEK_BUTTON}>
          次週<ChevronRight className="h-3.5 w-3.5" />
        </button>
        {!dates.includes(today) && (
          <button type="button" onClick={() => onWeekChange(today)} className="text-blue-600 hover:underline">
            今週に戻る
          </button>
        )}
        {stops && <span className="text-sm text-gray-600">受付 {stops.length}件</span>}
        <span className="text-gray-500 sm:ml-auto">
          <span className="font-semibold text-red-600">10:00</span> のような赤字は時刻指定、
          <Lock className="mx-0.5 inline h-3 w-3 align-[-1px] text-gray-400" aria-hidden />
          はトラックに割当済み（修正できません）
        </span>
      </div>

      {error && <p className="rounded bg-red-50 p-2 text-sm text-red-600">{error}</p>}

      <div className="overflow-x-auto rounded-lg border border-panel-line bg-white">
        <table className="w-full min-w-[760px] table-fixed border-collapse text-xs">
          <thead>
            <tr className="bg-gray-50 text-left text-gray-500">
              <th className="w-28 border-b border-gray-200 px-2 py-1.5 font-normal">配送日</th>
              {COLUMNS.map(c => (
                <th key={c.key} className="border-b border-l border-gray-200 px-2 py-1.5 font-normal">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dates.map(date => {
              const dayStops = (stops ?? []).filter(s => s.stopDate === date);
              const unassigned = dayStops.filter(s => !s.routeId).length;
              return (
                <tr key={date} className="border-b border-gray-200 align-top last:border-b-0">
                  <th className="bg-gray-50 px-2 py-1.5 text-left font-normal">
                    {date >= today && (date <= maxDate || dayStops.length > 0) ? (
                      <button
                        type="button"
                        onClick={() => onShowDay(date)}
                        className="whitespace-nowrap font-semibold text-blue-600 hover:underline"
                        title="この日の受付を開く（修正・取り消しもできます）"
                      >
                        {dayLabel(date, today)}
                      </button>
                    ) : (
                      <span className="whitespace-nowrap text-gray-500">{dayLabel(date, today)}</span>
                    )}
                    {stops && (
                      <span className="block text-gray-500">
                        {dayStops.length}件
                        {/* まだトラックに割り当てていない受付が残っている日が分かるように */}
                        {date >= today && unassigned > 0 && <span className="text-amber-700">（未割当{unassigned}）</span>}
                      </span>
                    )}
                  </th>
                  {COLUMNS.map(c => {
                    const key = `${date} ${c.key}`;
                    const list = cells.get(key) ?? [];
                    const shown = expanded.has(key) ? list : list.slice(0, CELL_LIMIT);
                    return (
                      <td key={c.key} className="border-l border-gray-200 px-2 py-1.5 text-gray-800">
                        {stops && list.length === 0 && <span className="text-gray-300">—</span>}
                        {shown.map(s => (
                          <div key={s.id} className="break-words leading-5">
                            {fixedTime(s) && <span className="mr-1 font-semibold text-red-600">{fixedTime(s)}</span>}
                            {s.location.name}
                            {/* その日の受付の画面と同じ鍵の印。過ぎた日はどれも直せないので付けない */}
                            {s.routeId && date >= today && (
                              <span title="トラックに割当済みのため修正できません">
                                <Lock className="ml-1 inline h-3 w-3 align-[-1px] text-gray-400" aria-label="割当済み" />
                              </span>
                            )}
                          </div>
                        ))}
                        {list.length > CELL_LIMIT && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpanded(prev => {
                                const next = new Set(prev);
                                if (!next.delete(key)) next.add(key);
                                return next;
                              })
                            }
                            className="leading-5 text-blue-600 hover:underline"
                          >
                            {expanded.has(key) ? '閉じる' : `ほか${list.length - CELL_LIMIT}件`}
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!stops && !error && <p className="text-sm text-gray-500">読み込み中...</p>}
    </div>
  );
}
