import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2 } from 'lucide-react'
import { tx } from '../../i18n'
import { DriveError } from '../../components/DriveError'
import { inputClass } from '../../components/Sheet'
import { newId } from '../../lib/catalog'
import { useDriveList } from '../../lib/data/useDriveList'
import { useNickname } from '../../lib/data/useNickname'
import { NICKNAME_MAX, nicknameError, sharesWorkerName } from '../../lib/nickname'
import { canListen, canSpeak, listen, speak, type Listening } from '../../lib/speech'

// "כינוי לעוזר" (owner, 2026-11-29): each manager may call the assistant by his own name. He says it into
// the mic (what the phone heard is kept, so a request that starts with it is recognized), writes how
// the voice should say it and hears it until it sounds right. Empty = Shali.
const ERRORS = {
  short: tx('הכינוי צריך לפחות 2 אותיות.'),
  long: tx('הכינוי ארוך מדי (עד {max} אותיות).', { max: NICKNAME_MAX }),
  letters: tx('רק אותיות, בעברית או באנגלית, ורווח.'),
}
const MAX_HEARD = 5
const clean = (s: string) => s.trim().replace(/[.,!?،]+$/g, '').trim()

export function NicknameSection() {
  const { mine, save, saving, query } = useNickname()
  const workers = useDriveList('workers')
  const [name, setName] = useState('')
  const [say, setSay] = useState('')
  const [heard, setHeard] = useState<string[]>([])
  const [listening, setListening] = useState(false)
  const [micError, setMicError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [saved, setSaved] = useState(false)
  const rec = useRef<Listening | null>(null)
  const loadedFor = useRef<string | null>(null)

  // The saved entry fills the fields once it is read.
  useEffect(() => {
    if (!query.isSuccess || loadedFor.current === (mine?.id ?? '')) return
    loadedFor.current = mine?.id ?? ''
    setName(mine?.name ?? '')
    setSay(mine?.say ?? '')
    setHeard(mine?.heard ?? [])
  }, [query.isSuccess, mine])
  useEffect(() => () => rec.current?.stop(), [])

  const error = nicknameError(name)
  const firstNames = workers.items.map((w) => w.firstName)
  const voiceText = say.trim() || name.trim()

  const record = () => {
    if (rec.current) {
      rec.current.stop()
      return
    }
    setMicError(null)
    setSaved(false)
    const r = listen(
      () => {},
      (text, err) => {
        rec.current = null
        setListening(false)
        if (err) setMicError(err)
        const got = clean(text)
        if (!got) {
          if (!err) setMicError(tx('לא נשמע דיבור. נסה שוב.'))
          return
        }
        if (!name.trim()) setName(got.split(/\s+/)[0].slice(0, NICKNAME_MAX))
        setHeard((h) => (h.includes(got) ? h : [...h, got].slice(-MAX_HEARD)))
      },
    )
    if (r) {
      rec.current = r
      setListening(true)
    }
  }

  const store = async (clear: boolean) => {
    setSaveError(null)
    setSaved(false)
    try {
      await save(clear ? null : { name: name.trim(), say: say.trim() || name.trim(), heard }, mine?.id ?? newId())
      if (clear) {
        setName('')
        setSay('')
        setHeard([])
      }
      setSaved(true)
    } catch (e) {
      setSaveError(e)
    }
  }

  return (
    <section className="space-y-3">
      <p className="text-sm text-slate-400">
        {tx('אפשר לקרוא לעוזר בשם משלך. השם יופיע על הכפתור הצהוב, העוזר יציג את עצמו בו, ואפשר לפתוח בו בקשה ("משה, מי פנוי מחר?"). רק אצלך: אצל שאר המנהלים הוא נשאר Shali.')}
      </p>
      {saveError != null && <DriveError error={saveError} action="save" />}
      <label className="block space-y-1">
        <span className="flex justify-between text-sm text-slate-300">
          <span>{tx('הכינוי')}</span>
          <span className={name.trim().length > NICKNAME_MAX ? 'text-red-300' : 'text-slate-500'}>{tx('{n} מתוך {max} אותיות', { n: name.trim().length, max: NICKNAME_MAX })}</span>
        </span>
        <input
          className={inputClass}
          value={name}
          maxLength={Math.max(NICKNAME_MAX, mine?.name.length ?? 0)}
          onChange={(e) => {
            setName(e.target.value)
            setSaved(false)
          }}
          placeholder="Shali"
          dir="auto"
        />
      </label>
      {mine && nicknameError(mine.name) === 'long' && <p className="text-sm text-amber-300">{tx('הכינוי השמור ארוך מ-{max} אותיות ולא נכנס בכפתור, אז בינתיים מופיע Shali. בחר כינוי קצר יותר.', { max: NICKNAME_MAX })}</p>}
      {name.trim() && error && <p className="text-sm text-red-300">{ERRORS[error]}</p>}
      {canListen && (
        <div className="space-y-1">
          <button
            type="button"
            onClick={record}
            className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${listening ? 'border-red-500 bg-red-500/20 text-red-200' : 'border-sky-600 text-sky-200'}`}
          >
            {listening ? <Square size={16} aria-hidden /> : <Mic size={16} aria-hidden />}
            {listening ? tx('מקשיב... אמור את הכינוי') : tx('הקלט את הכינוי בקול שלך')}
          </button>
          <p className="text-xs text-slate-500">{tx('אומרים את הכינוי כמו שתפנה אליו. אפשר להקליט כמה פעמים: כל דרך שהטלפון שומע אותו נשמרת, כדי שיזהה אותך.')}</p>
          {micError && <p className="text-sm text-red-300">{micError}</p>}
          {heard.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label={tx('כך הטלפון שמע את הכינוי')}>
              {heard.map((h) => (
                <li key={h} className="flex items-center gap-1 rounded-full border border-slate-700 px-3 py-1 text-sm text-slate-200">
                  <span dir="auto">{h}</span>
                  <button type="button" onClick={() => setHeard(heard.filter((x) => x !== h))} aria-label={tx('מחיקת {v}', { v: h })} className="px-1 text-slate-400">
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <label className="block space-y-1">
        <span className="text-sm text-slate-300">{tx('איך העוזר אומר אותו')}</span>
        <div className="flex gap-2">
          <input
            className={inputClass}
            value={say}
            onChange={(e) => {
              setSay(e.target.value)
              setSaved(false)
            }}
            placeholder={name.trim() || 'Moshe'}
            dir="auto"
          />
          {canSpeak && (
            <button type="button" onClick={() => voiceText && speak(voiceText)} disabled={!voiceText} aria-label={tx('שמע')} className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-slate-700 text-slate-300 disabled:opacity-40">
              <Volume2 size={18} aria-hidden />
            </button>
          )}
        </div>
      </label>
      <p className="text-xs text-slate-500">{tx('שומעים, ואם זה לא נשמע נכון כותבים אחרת ושומעים שוב. אותיות באנגלית עובדות לרוב טוב יותר מניקוד (למשל Moshe).')}</p>
      {sharesWorkerName(name, firstNames) && (
        <p className="text-sm text-amber-300">{tx('יש עובד בשם הזה, אז בקשה שמתחילה בשם הזה תובן כבקשה על העובד. כשמקלידים, שים פסיק אחרי הכינוי ("{name}, מי פנוי מחר?"). עדיף לבחור כינוי אחר.', { name: name.trim() })}</p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void store(false)}
          disabled={saving || !name.trim() || !!error}
          className="min-h-11 flex-1 rounded-xl bg-sky-500 px-3 font-semibold text-slate-950 disabled:opacity-40"
        >
          {tx('שמור כינוי')}
        </button>
        {mine && (
          <button type="button" onClick={() => void store(true)} disabled={saving} className="min-h-11 rounded-xl border border-slate-700 px-3 text-sm text-slate-300 disabled:opacity-40">
            {tx('חזרה ל-Shali')}
          </button>
        )}
      </div>
      {saved && <p className="text-sm text-emerald-300">{tx('נשמר.')}</p>}
    </section>
  )
}
