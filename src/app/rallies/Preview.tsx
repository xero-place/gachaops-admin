'use client';

// S461: 作っている途中で見せる、お客さんのスマホの画面。色はスマホの画面と同じで、暗い表示でも変えない
import { api } from '@/lib/api';
import { jpDate, num, type Dict } from './shared';

const line = '1px solid #e5e7eb';

export function PhonePreview({ t, en, name, ends, prize, need, labels, mission }: {
  t: Dict; en: boolean; name: string; ends: string; prize: string; need: number; labels: string[];
  mission: { label: string; title: string; note: string; button: string; stamp: string } | null;
}) {
  const step = (n: number, body: React.ReactNode) => (
    <div className="flex gap-3" style={n > 1 ? { borderTop: '1px solid #eef0f3', marginTop: 14, paddingTop: 14 } : { marginTop: 16 }}>
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: '#111827' }}>{n}</div>
      <div className="min-w-0 flex-1 break-words pt-0.5">{body}</div>
    </div>
  );
  return (
    <div className="mx-auto w-full max-w-[340px]">
      <div className="mb-2 text-center text-sm font-medium text-muted-foreground">{t.demoGuest}</div>
      <div className="h-[540px] overflow-y-auto rounded-[34px] px-4 py-4 text-[15px]"
        style={{ background: '#f5f6f8', color: '#111827', border: '8px solid #1f2430' }}>
        <div className="mb-3 text-center text-base font-bold tracking-wide">GTCHA X</div>
        <div className="rounded-2xl bg-white p-4" style={{ border: line }}>
          {mission ? (
            <>
              <div className="break-words text-[13px]" style={{ color: '#6b7280' }}>{mission.label}</div>
              <div className="text-lg font-bold leading-snug">{t.pvMission}</div>
              {step(1, (
                <>
                  <div className="font-bold">{mission.title || t.mTitle}</div>
                  {mission.note && <div className="text-[13px]" style={{ color: '#6b7280' }}>{mission.note}</div>}
                  {mission.button && (
                    <div className="mt-2.5 flex min-h-11 items-center justify-center rounded-xl px-2 text-center font-bold" style={{ border: '1.5px solid #d1d5db' }}>{mission.button}</div>
                  )}
                </>
              ))}
              {step(2, <div className="font-bold">{t.pvStaff}</div>)}
              {step(3, (
                <div className="flex items-center justify-between gap-2">
                  <div><div className="font-bold">{t.stepTurn}</div><div className="text-[13px]" style={{ color: '#6b7280' }}>{t.pvStamp}</div></div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mission.stamp || `${api.baseUrl}/rally/stamp/zeromaru.png`} alt="" className="h-11 w-11 shrink-0 object-contain" />
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="break-words text-[17px] font-bold">{name.trim() || t.name}</div>
              <div className="text-[13px]" style={{ color: '#6b7280' }}>{ends ? t.until(jpDate(ends, en)) : ' '}</div>
              <div className="mt-3 rounded-[14px] p-3.5 text-center" style={{ background: '#fff5f3' }}>
                <div className="text-[17px] font-bold leading-snug">{t.pvGoalA}<b className="px-0.5 text-[26px]" style={{ color: '#d92d20' }}>{num(need)}</b>{t.pvGoalB(need)}</div>
                {prize.trim() && <div className="break-words text-[13.5px]" style={{ color: '#4b5563' }}>{prize.trim()}</div>}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-x-2 gap-y-3.5">
                {(labels.length ? labels : ['', '', '']).map((x, i) => (
                  <div key={i} className="min-w-0 break-words text-center text-xs leading-snug" style={{ color: '#6b7280' }}>
                    <div className="mx-auto mb-1.5 flex h-[62px] w-[62px] items-center justify-center rounded-full text-lg font-bold" style={{ border: '2px dashed #cbd0d8', color: '#9ca3af' }}>{i + 1}</div>
                    {x}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
