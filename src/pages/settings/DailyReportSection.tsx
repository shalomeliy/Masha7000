import { ChoiceList } from '../../components/ChoiceList'
import { useSaveSettings, useSettings } from '../../lib/data/useFeatures'
import { REPORT_FREQUENCIES, REPORT_HOURS, scheduleOf, type ReportFrequency, type ReportSchedule } from '../../lib/dailyReport'
import { dayNames, tx } from '../../i18n'

// Settings > עבודות ושיבוץ > דוח יומי (the owner, 2026-11-30): sending the daily report, off by default,
// at an hour and how often. Sending = the app opens the report by itself at that hour, and (2026-12-22) one
// morning email to the team owner from the server's cron (api/_lib/morningReport.ts).

const FREQUENCY_NAMES: Record<ReportFrequency, () => string> = {
  daily: () => tx('כל יום'),
  workdays: () => tx('ראשון עד חמישי'),
  weekly: () => tx('פעם בשבוע'),
}

export function DailyReportSection() {
  const settings = useSettings()
  const save = useSaveSettings()
  const s = scheduleOf(settings.data)
  const set = (change: Partial<ReportSchedule>) => save.mutate({ dailyReport: { ...s, ...change } })
  const days = dayNames()
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{tx('דוח יומי')}</h1>
      <p className="text-sm text-slate-400">{tx('מה עוד לא מסודר בעבודות של מחר ומחרתיים, ופרטים חסרים של עובדים ועבודות. נבדק בטלפון, בחינם.')}</p>
      <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{tx('שליחת הדוח')}</p>
          <p className="text-sm text-slate-400">{s.on ? tx('הדוח נפתח לבד במסך העובדים בשעה שנבחרה') : tx('כבוי: הדוח נפתח רק בלחיצה על "דוח יומי" במסך העובדים')}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={s.on}
          aria-label={tx('שליחת הדוח')}
          disabled={!settings.isSuccess}
          onClick={() => set({ on: !s.on })}
          className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${s.on ? 'bg-sky-500' : 'bg-slate-700'}`}
        >
          <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${s.on ? 'start-7' : 'start-1'}`} aria-hidden />
        </button>
      </div>
      <div className={`space-y-4 ${s.on ? '' : 'opacity-50'}`}>
        <ChoiceList label={tx('שעת השליחה')} value={s.time} options={REPORT_HOURS.map((h) => ({ value: h, label: h }))} onChange={(time) => set({ time })} />
        <ChoiceList
          label={tx('תדירות')}
          value={s.frequency}
          options={REPORT_FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_NAMES[f]() }))}
          onChange={(v) => set({ frequency: v as ReportFrequency })}
        />
        {s.frequency === 'weekly' && (
          <ChoiceList label={tx('באיזה יום')} value={String(s.weekday)} options={days.map((d, i) => ({ value: String(i), label: d }))} onChange={(v) => set({ weekday: Number(v) })} />
        )}
      </div>
      <p className="text-sm text-slate-400">{tx('הדוח נפתח כשהאפליקציה פתוחה בשעה הזו, או בפעם הראשונה שפותחים אותה אחריה באותו יום. התראה לטלפון כשהאפליקציה סגורה עוד לא קיימת.')}</p>
      <p className="text-sm text-slate-400">{tx('כשהשליחה דלוקה, מגיע גם מייל בוקר אחד ביום, בין שש לשבע בבוקר, אל בעל הצוות: הסמכות שפג תוקפן, עבודות בלי צוות מלא והעבודות של מחר. זה קורה גם כשהאפליקציה סגורה.')}</p>
    </div>
  )
}
