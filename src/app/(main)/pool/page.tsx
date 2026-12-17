'use client';

import { useEffect, useRef, useState, useCallback, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { format, addDays } from 'date-fns';
import { ChevronLeft, ChevronRight, Package } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import RelativeDayBadge from '@/components/plans/RelativeDayBadge';
import { isDefaultDayOff } from '@/lib/driverSchedule';
import { checkCapacityOverflow } from '@/lib/loadCapacity';
import { arrivalConflictText } from '@/lib/timeBands';
import NewOrderPanel, { WEEK_BUTTON } from '@/components/pool/NewOrderPanel';
import RegisteredOrdersPanel, { RegisteredStop } from '@/components/pool/RegisteredOrdersPanel';
import LocationOrdersPanel from '@/components/pool/LocationOrdersPanel';
import WeekOrdersPanel from '@/components/pool/WeekOrdersPanel';
import { weekdayOf } from '@/lib/weekday';

// 荷物受付。「新規の受付」（電話で1件ずつ、空き日時を見て受け付ける。2026-11-16導入）と
// 「登録内容の確認・修正」（週の一覧から日を選び、その日の受付を1件1行で見る・直す）のタブ。
// 以前の「日付で見る」（カレンダーで日を選ぶ）は、週の一覧から開くその日の画面に変えた（2026-12-14）。
// 今までの「日付を選んで配送先にチェックを入れ、まとめて保存する」入力は、新規の受付に置き換えた

const DEFAULT_HORIZON_DAYS = 10;

type ApiStop = RegisteredStop & { status: string };
type TruckCapacitySummary = {
  totalM3: number;
  effectiveM3: number;
  loadUtilizationPercent: number;
  assumedTripsPerDay: number;
  truckCount: number;
  uncappedTruckCount: number;
};
type TimeOverflowSummary = {
  overCapacityTime: boolean;
  deliveryEndTime: string;
  latestFinishTime: string | null;
  arrivalConflicts: { stopId: string; locationName: string; requestedArrivalTime: string | null; windowLabel: string | null }[];
};
type Product = { id: string; name: string; width: number; depth: number; height: number };

function sumPackagesVolume(pkgs: { width: number; depth: number; height: number }[]): number {
  return pkgs.reduce((sum, p) => sum + p.width * p.depth * p.height, 0);
}

// 稼働トラックの登録画面（/truck-schedule）は一般ユーザー（STAFF）はアクセスできない
// （middleware.tsのROLE_RANK参照）。この画面から誘導リンクを出しても踏めないため、
// 権限がない場合はリンクを出さず問い合わせ案内のみ表示する
const ROLE_RANK: Record<string, number> = { STAFF: 0, DELIVERY_ADMIN: 1, SYSTEM_ADMIN: 2 };

function PoolPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const initialDate = searchParams.get('date') || format(new Date(), 'yyyy-MM-dd');

  const [tab, setTab] = useState<'new' | 'edit'>(searchParams.get('tab') === 'edit' || searchParams.get('date') ? 'edit' : 'new');
  const [date, setDate] = useState(initialDate);
  const [stops, setStops] = useState<ApiStop[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [truckCapacity, setTruckCapacity] = useState<TruckCapacitySummary | null>(null);
  const [timeOverflow, setTimeOverflow] = useState<TimeOverflowSummary | null>(null);
  const [registeredDates, setRegisteredDates] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [excludeWeekendsAndHolidays, setExcludeWeekendsAndHolidays] = useState(false);
  const [horizonDays, setHorizonDays] = useState(DEFAULT_HORIZON_DAYS);
  // 確認・修正タブの見方：week＝週ごとに見る（1週間の時間帯の表）、day＝その表などから開くその日の受付、
  // location＝配送先で探す（今日以降の受付を配送先から）。日付付きのURLで開いたときはその日の受付を出す
  const [editMode, setEditMode] = useState<'week' | 'day' | 'location'>(searchParams.get('date') ? 'day' : 'week');
  // 「週ごとに見る」で出している週（その週の中の日付）
  const [week, setWeek] = useState(initialDate);

  const switchTab = (next: 'new' | 'edit') => {
    if (next === tab) return;
    setTab(next);
    if (next === 'edit') setEditMode('week');
    router.replace(next === 'edit' ? '/pool?tab=edit' : '/pool');
  };

  const showWeek = (d: string) => {
    setWeek(d);
    setEditMode('week');
    router.replace('/pool?tab=edit');
  };

  const showDay = (d: string) => {
    setTab('edit');
    setEditMode('day');
    setDate(d);
    router.replace(`/pool?tab=edit&date=${d}`);
  };

  useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then((data: { excludeWeekendsAndHolidays?: boolean; truckScheduleHorizonDays?: number }) => {
        setExcludeWeekendsAndHolidays(!!data.excludeWeekendsAndHolidays);
        setHorizonDays(data.truckScheduleHorizonDays ?? DEFAULT_HORIZON_DAYS);
      });
    fetch('/api/products')
      .then(res => res.json())
      .then((data: Product[]) => setProducts(Array.isArray(data) ? data : []));
  }, []);

  // 前日・翌日を続けて押したとき、遅れて届いた前の日の応答を使わないための、最後に読み込んだ日
  const latestDateRef = useRef(date);
  // silent: 修正・取り消しの後の読み直しでは「読み込み中...」に差し替えない（一覧の表示を保つ）
  const fetchPool = useCallback(async (targetDate: string, options: { silent?: boolean } = {}) => {
    latestDateRef.current = targetDate;
    if (!options.silent) setLoading(true);
    setError('');
    try {
      const [poolRes, datesRes] = await Promise.all([fetch(`/api/pool?date=${targetDate}`), fetch('/api/plans/dates')]);
      const poolData: {
        unassignedStops: ApiStop[];
        assignedStops: ApiStop[];
        truckCapacity: TruckCapacitySummary;
        timeOverflow: TimeOverflowSummary;
      } = await poolRes.json();
      if (latestDateRef.current !== targetDate) return;
      if (!poolRes.ok) throw new Error((poolData as unknown as { error?: string }).error ?? '受付の取得に失敗しました');
      setStops([...poolData.unassignedStops, ...poolData.assignedStops]);
      setTruckCapacity(poolData.truckCapacity);
      setTimeOverflow(poolData.timeOverflow);
      const datesData: { dates: string[] } = await datesRes.json();
      setRegisteredDates(new Set(datesData.dates ?? []));
    } catch (err) {
      if (latestDateRef.current === targetDate) setError(err instanceof Error ? err.message : '受付の取得に失敗しました');
    } finally {
      if (latestDateRef.current === targetDate) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'edit' && editMode === 'day') fetchPool(date);
  }, [date, tab, editMode, fetchPool]);

  const today = format(new Date(), 'yyyy-MM-dd');
  const dateHasTrucks = registeredDates.has(date);
  const maxDate = format(addDays(new Date(), horizonDays), 'yyyy-MM-dd');
  const role = (session?.user as { role?: string } | undefined)?.role ?? 'STAFF';
  const canManageTrucks = (ROLE_RANK[role] ?? 0) >= 1;
  // 前日・翌日のボタンで移る日（今日〜受付期間の終わり。土日祝を除く設定なら飛ばす）。無ければnull
  const neighborDay = (step: 1 | -1): string | null => {
    for (let d = addDays(new Date(`${date}T00:00:00`), step); ; d = addDays(d, step)) {
      const key = format(d, 'yyyy-MM-dd');
      if (step === 1 ? key > maxDate : key < today) return null;
      if (key >= today && key <= maxDate && !(excludeWeekendsAndHolidays && isDefaultDayOff(d))) return key;
    }
  };
  const prevDay = neighborDay(-1);
  const nextDay = neighborDay(1);

  // その日の荷物の合計（配達完了分を除く）。判定には積載余裕率を差し引いた実効容量（effectiveM3）を使う
  const volumeM3 = sumPackagesVolume(stops.filter(s => s.status !== 'COMPLETED').flatMap(s => s.packages));
  const capacityBand =
    truckCapacity && truckCapacity.totalM3 > 0
      ? { ...truckCapacity, ...checkCapacityOverflow(truckCapacity.effectiveM3, [volumeM3]) }
      : null;

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Package}
        title="荷物受付"
        description="電話で受けた配送先・荷物を、空いている日時を見ながら1件ずつ受け付けます。※ 配送計画は配送管理者が行います。"
        tint="blue"
      />
      <div className="flex border-b border-gray-200">
        {(
          [
            ['new', '新規の受付'],
            ['edit', '登録内容の確認・修正'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => switchTab(key)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm ${
              tab === key ? 'border-blue-600 font-semibold text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'new' ? (
        <NewOrderPanel onShowDay={showDay} />
      ) : (
        <>
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex overflow-hidden rounded border border-gray-300 text-sm">
            {(
              [
                ['week', '週ごとに見る'],
                ['location', '配送先で探す'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (key === 'week') showWeek(editMode === 'day' ? date : week);
                  else setEditMode('location');
                }}
                className={`border-l border-gray-300 px-3 py-1 first:border-l-0 ${
                  (editMode === 'day' ? 'week' : editMode) === key ? 'bg-blue-100 font-bold text-blue-900' : 'bg-white text-gray-600'
                }`}
              >
                {label}
              </button>
            ))}
          </span>
          {editMode === 'week' && <span className="text-xs text-gray-500">日付を押すとその日の受付を開き、修正・取り消しができます</span>}
          {editMode === 'location' && <span className="text-xs text-gray-500">日付が分からない変更・取り消しの電話のときに使います</span>}
        </div>
        {editMode === 'week' ? (
          <WeekOrdersPanel week={week} maxDate={maxDate} onWeekChange={setWeek} onShowDay={showDay} />
        ) : editMode === 'location' ? (
          <LocationOrdersPanel products={products} canManageTrucks={canManageTrucks} />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <button type="button" onClick={() => showWeek(date)} className="text-sm text-blue-600 hover:underline">
                ← 週の一覧に戻る
              </button>
              <button type="button" onClick={() => prevDay && showDay(prevDay)} disabled={!prevDay} className={WEEK_BUTTON}>
                <ChevronLeft className="h-3.5 w-3.5" />前日
              </button>
              <p className="text-sm text-gray-600">
                対象日:{' '}
                <span className="text-[22px] font-semibold text-gray-800">
                  {date.slice(5, 7)}/{date.slice(8, 10)}
                  <span className="ml-0.5 text-sm font-normal text-gray-600">（{weekdayOf(date)}）</span>
                </span>
              </p>
              <button type="button" onClick={() => nextDay && showDay(nextDay)} disabled={!nextDay} className={WEEK_BUTTON}>
                翌日<ChevronRight className="h-3.5 w-3.5" />
              </button>
              <RelativeDayBadge date={date} />
              <span className="text-sm text-gray-600">受付 {stops.length}件</span>
            </div>

            {error && <p className="rounded bg-red-50 p-2 text-sm text-red-600">{error}</p>}

            {loading ? (
              <p className="text-gray-500">読み込み中...</p>
            ) : (
              <>
                {!dateHasTrucks ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                    {canManageTrucks ? (
                      <>
                        <p>この日（{date}）にはまだトラックが登録されていません。先に稼働トラックの登録画面で登録してください。</p>
                        <a
                          href={`/truck-schedule?date=${date}`}
                          className="mt-2 inline-block rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                        >
                          稼働トラックの登録画面を開く
                        </a>
                      </>
                    ) : (
                      <p>
                        この日（{date}）にはまだトラックが登録されていません。トラックの登録は「配送管理者」または「システム管理者」に問い合わせてください。
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="flex-1">
                      {truckCapacity && truckCapacity.totalM3 === 0 ? (
                        <div className="rounded-lg border border-panel-line bg-panel px-3 py-2 text-xs text-[#4B5563]">
                          容積未設定（登録済み {volumeM3.toFixed(2)}m3）
                        </div>
                      ) : capacityBand ? (
                        (() => {
                          const usageRatio = volumeM3 / capacityBand.effectiveM3;
                          const barTone = capacityBand.overCapacity ? 'bg-red-500' : usageRatio >= 0.8 ? 'bg-amber-500' : 'bg-brand';
                          return (
                            <div
                              className={`rounded-lg border px-3 py-2 text-xs ${
                                capacityBand.overCapacity ? 'border-red-300 bg-red-50 text-red-800' : 'border-panel-line bg-panel text-heading'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span>
                                  <span className="font-semibold">
                                    {capacityBand.overCapacity ? '⚠ 容積超過' : '容積'}：{volumeM3.toFixed(2)} / {capacityBand.effectiveM3.toFixed(2)}m3
                                  </span>
                                  <span className="font-normal text-[#4B5563]">　荷物の体積/トラックの容積×{capacityBand.assumedTripsPerDay}往復</span>
                                </span>
                                <span className="shrink-0 text-[#4B5563]">{Math.round(usageRatio * 100)}%</span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-panel-line">
                                <div
                                  className={`h-full rounded-full transition-all ${barTone}`}
                                  style={{ width: `${Math.min(usageRatio, 1) * 100}%` }}
                                />
                              </div>
                            </div>
                          );
                        })()
                      ) : null}
                    </div>

                    {timeOverflow && (
                      <div
                        className={`flex-1 rounded-lg border px-3 py-2 text-xs ${
                          timeOverflow.overCapacityTime ? 'border-red-300 bg-red-50 text-red-800' : 'border-panel-line bg-panel text-heading'
                        }`}
                      >
                        <span className="font-semibold">
                          {timeOverflow.overCapacityTime
                            ? `⚠ 時間超過（定時${timeOverflow.deliveryEndTime}）`
                            : `時間：定時${timeOverflow.deliveryEndTime}に間に合う見込み`}
                        </span>
                        {timeOverflow.latestFinishTime && (
                          <span className="ml-2 text-[#4B5563]">本社帰着予定 {format(new Date(timeOverflow.latestFinishTime), 'HH:mm')}</span>
                        )}
                        {timeOverflow.arrivalConflicts.length > 0 && (
                          <div className="mt-1 font-semibold text-red-700">
                            ⚠ 時間指定・時間帯に間に合わない見込み：{timeOverflow.arrivalConflicts.map(arrivalConflictText).join('、')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <RegisteredOrdersPanel
                  date={date}
                  stops={stops}
                  products={products}
                  canManageTrucks={canManageTrucks}
                  onChanged={() => fetchPool(date, { silent: true })}
                />
              </>
            )}
          </div>
        )}
        </>
      )}
    </div>
  );
}

// useSearchParams を使う画面は、本番の組み立て（next build）で事前描画できるよう Suspense で囲む必要がある
export default function PoolPage() {
  return (
    <Suspense>
      <PoolPageContent />
    </Suspense>
  );
}
