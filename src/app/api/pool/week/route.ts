import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { weekDatesOf } from '@/lib/weekday';

// 荷物受付「登録内容の確認・修正」の「週ごとに見る」（2026-12-14導入）：指定した日を含む週（月曜始まり）の受付を返す。
// 一覧表に出す配送先名と到着の指定だけを返し、どの時間帯の枠に入れるかは画面側で決める
export async function GET(req: NextRequest) {
  try {
    const date = req.nextUrl.searchParams.get('date') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T00:00:00.000Z`).getTime())) {
      return NextResponse.json({ error: '日付は YYYY-MM-DD で指定してください' }, { status: 400 });
    }
    const dates = weekDatesOf(date);
    const stops = await prisma.deliveryStop.findMany({
      where: { stopDate: { gte: new Date(`${dates[0]}T00:00:00.000Z`), lte: new Date(`${dates[6]}T00:00:00.000Z`) } },
      select: {
        id: true,
        routeId: true,
        stopDate: true,
        isTimeFixed: true,
        requestedArrivalTime: true,
        requestedWindowStart: true,
        requestedWindowEnd: true,
        location: { select: { name: true } },
      },
    });
    return NextResponse.json(stops.map(s => ({ ...s, stopDate: s.stopDate.toISOString().slice(0, 10) })));
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: '受付の取得に失敗しました' }, { status: 500 });
  }
}
