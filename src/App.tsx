import { tx } from './i18n'
import { NewVersionBar } from './components/NewVersionBar'
import { lazy, startTransition, Suspense, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { BottomNav } from './components/BottomNav'
import type { Tab } from './components/BottomNav'
import { ensureDailyCopy } from './lib/backup'
import { scheduleOf, sendDue } from './lib/dailyReport'
import { askReportOpen, markSent, sentOn } from './lib/dailyReportOpen'
import { todayIso } from './lib/dates'
import { recalledTab, rememberTab } from './lib/lastTab'
import { applyWordSettings } from './lib/constraintWords'
import { assistantName } from './lib/nickname'
import { useNickname } from './lib/data/useNickname'
import { applyPronunciations, BUILT_IN, unknownWords } from './lib/pronounce'
import { onSpoken, unlockSpeech } from './lib/speech'
import { language } from './i18n'
import { newId } from './lib/catalog'
import { useDriveList } from './lib/data/useDriveList'
import { ConstraintAnswersSync } from './pages/workers/ConstraintFormSection'
import { SignIn } from './pages/SignIn'
import { CrashGuard } from './components/CrashGuard'
import { ScreenLoading } from './components/Skeleton'
import type { Screen, SettingScreen } from './lib/assistant'
import { useAuth } from './store/auth'
import { useFeatures } from './lib/data/useFeatures'
import { useOnboarding } from './store/onboarding'
import { applyFeatureRules } from './lib/featureRules'

// Each screen is its own download: the first screen comes down alone, the rest follow once the
// phone is idle, so moving between tabs does not wait.
const screens = {
  calendar: () => import('./pages/Calendar'),
  voice: () => import('./pages/Voice'),
  workers: () => import('./pages/Workers'),
  journal: () => import('./pages/Journal'),
  equipment: () => import('./pages/Equipment'),
  settings: () => import('./pages/Settings'),
}
const Calendar = lazy(() => screens.calendar().then((m) => ({ default: m.Calendar })))
const Voice = lazy(() => screens.voice().then((m) => ({ default: m.Voice })))
const Workers = lazy(() => screens.workers().then((m) => ({ default: m.Workers })))
const Journal = lazy(() => screens.journal().then((m) => ({ default: m.Journal })))
const Equipment = lazy(() => screens.equipment().then((m) => ({ default: m.Equipment })))
const Settings = lazy(() => screens.settings().then((m) => ({ default: m.Settings })))

function prefetchScreens() {
  const all = () => Object.values(screens).forEach((load) => void load().catch(() => {}))
  if ('requestIdleCallback' in window) requestIdleCallback(all, { timeout: 4000 })
  else setTimeout(all, 1500)
}

// Shown once per device, after Google: kept out of the first download.
const TwoStep = lazy(() => import('./pages/TwoStep').then((m) => ({ default: m.TwoStep })))
// Shown once to a new team (smart onboarding); kept out of the first download too.
const Onboarding = lazy(() => import('./pages/Onboarding').then((m) => ({ default: m.Onboarding })))

export default function App() {
  const status = useAuth((s) => s.status)
  const check = useAuth((s) => s.check)
  useEffect(() => {
    void check()
  }, [check])
  if (status === 'signedIn') return <SignedIn />
  if (status === 'checking')
    return (
      <main className="flex min-h-full items-center justify-center gap-2 text-slate-400">
        <Loader2 className="animate-spin" size={20} aria-hidden />
        {tx('מתחבר...')}
      </main>
    )
  if (status === 'needsMfa')
    return (
      <Suspense fallback={null}>
        <TwoStep />
      </Suspense>
    )
  return <SignIn />
}

function SignedIn() {
  const who = useAuth((s) => s.who)
  const { isOn, settings, loaded, flags } = useFeatures()
  const workers = useDriveList('workers')
  // The manager's own name for the assistant, on the yellow button (Settings > העוזר הקולי).
  const nick = useNickname().mine
  const forced = useOnboarding((s) => s.forced)
  // The wizard: a new team (no onboarding record and no workers ever saved), or asked for again from Settings.
  // Teams from before the wizard (the owner's) never see it on their own: no onboarding record = everything on.
  const fresh = loaded && !settings?.onboarding && workers.missing
  applyFeatureRules(flags, settings?.shiftHours)
  // The voice assistant is the main screen of whoever may use it (the owner, and managers the owner
  // opened it to in Settings); locally it is always on. Hidden when the team turned Shali off.
  // In an iPhone home-screen app it listens through the server (src/lib/serverListen.ts, back 2026-11-23).
  const voice = (who?.assistant === true || who?.isOwner === true || import.meta.env.DEV) && isOn('shali')
  // After a refresh the manager returns to the screen he was on (owner, 2026-12-25). A kept
  // screen that is turned off now (or an assistant he may not use) falls back to the first screen.
  const [tab, setTabState] = useState<Tab | null>(null)
  const setTab = (next: Tab | null) => {
    setTabState(next)
    if (next) rememberTab(next)
  }
  const recalled = tab === null ? recalledTab((t) => (t === 'voice' ? voice : t === 'journal' ? isOn('journal') : t === 'equipment' ? isOn('equipment') : t === 'archive' ? isOn('reports') : true)) : null
  const shown: Tab = tab ?? recalled ?? (voice ? 'voice' : 'calendar')
  // "הגדרות" tapped again from inside one of its screens (vehicles, archive...) goes back to its first screen.
  const [settingsRound, setSettingsRound] = useState(0)
  // A screen inside Settings that Shali opened ("תפתח לי את הגיבוי"); a tap on "הגדרות" goes back to the topics.
  const [settingsItem, setSettingsItem] = useState<string | undefined>(undefined)
  const navigate = (s: Screen, setting?: SettingScreen) => {
    const item = s === 'vehicles' ? 'vehicles' : setting
    setSettingsItem(item)
    if (item) setSettingsRound((n) => n + 1)
    setTab(s === 'toSchedule' ? 'calendar' : s === 'vehicles' || item ? 'settings' : s)
  }
  // Once opened, the assistant stays behind the other tabs, so a conversation is not lost on a
  // look at another screen (user, 2026-11-23).
  const [voiceOpened, setVoiceOpened] = useState(false)
  if (shown === 'voice' && !voiceOpened) setVoiceOpened(true)
  // A long press on the Shali button: Shali listens and answers here, on whatever screen is open (owner, 2026-11-26).
  const [quickTalk, setQuickTalk] = useState(0)
  const holdShali = () => {
    setVoiceOpened(true)
    setQuickTalk((n) => n + 1)
  }
  const go = (next: Tab) => {
    // As a transition: React draws the new screen in small pieces, so the phone keeps playing Shali's
    // voice smoothly while the manager moves between screens (owner, 2026-11-28: it stuttered).
    startTransition(() => {
      if (next === 'settings' && (shown === 'settings' || shown === 'archive')) setSettingsRound((n) => n + 1)
      setSettingsItem(undefined)
      setTab(next)
    })
  }

  useEffect(() => {
    prefetchScreens()
  }, [])
  // A tab that was turned off while open falls back to the calendar.
  if (tab === 'journal' && !isOn('journal')) setTab('calendar')
  if (tab === 'equipment' && !isOn('equipment')) setTab('calendar')
  if (tab === 'archive' && !isOn('reports')) setTab('settings')

  if (forced || fresh)
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Onboarding />
      </Suspense>
    )

  return (
    <div className="mx-auto min-h-full max-w-md pb-24">
      <NewVersionBar />
      <ConstraintWords />
      <Pronunciations />
      <NewWords />
      <DailyCopy />
      <ReportSchedule onDue={() => go('calendar')} />
      {/* Workers' answers to the weekly constraints form land in their constraints on any screen. */}
      {isOn('constraintForm') && <ConstraintAnswersSync />}
      {/* "לשיבוץ" is no longer a screen: its waiting jobs are at the top of the calendar. */}
      {/* A screen that crashes shows a message in its place; the tabs below keep working. */}
      {voice && voiceOpened && (
        <div hidden={shown !== 'voice'}>
          <CrashGuard>
            <Suspense fallback={<ScreenLoading />}>
              <Voice active={shown === 'voice'} quickTalk={quickTalk} onOpen={() => setTab('voice')} onNavigate={navigate} />
            </Suspense>
          </CrashGuard>
        </div>
      )}
      <CrashGuard key={shown}>
        <Suspense fallback={shown === 'voice' ? null : <ScreenLoading />}>
          {shown === 'calendar' && <Calendar onOpenJournal={isOn('journal') ? () => go('journal') : undefined} />}
          {shown === 'workers' && <Workers />}
          {shown === 'journal' && isOn('journal') && <Journal onBack={() => go('calendar')} />}
          {shown === 'equipment' && isOn('equipment') && <Equipment />}
          {(shown === 'settings' || shown === 'archive') && <Settings key={`${shown}-${settingsRound}`} openArchive={shown === 'archive'} openItem={shown === 'settings' ? settingsItem : undefined} />}
        </Suspense>
      </CrashGuard>
      <BottomNav active={shown} onChange={go} voice={voice} voiceLabel={assistantName(nick ?? null)} equipment={isOn('equipment')} onHold={holdShali} onHoldEnd={unlockSpeech} />
    </div>
  )
}

// The manager's words for reading constraints (Settings), put into the reader before any screen uses it.
function ConstraintWords() {
  applyWordSettings(useDriveList('constraintWords').items)
  return null
}

// How the assistant says words the phone's voice gets wrong (Settings), put in before it speaks.
function Pronunciations() {
  applyPronunciations(useDriveList('pronunciations').items)
  return null
}

// Words the assistant says that the manager has not listened to yet wait in "אימון הגייה" (Settings).
// The starting list is loaded only once something is said.
function NewWords() {
  const approved = useDriveList('approvedWords')
  const fixed = useDriveList('pronunciations')
  const fresh = useDriveList('newWords')
  const latest = useRef({ approved: approved.items, fixed: fixed.items, fresh: fresh.items, save: fresh.save, loaded: approved.query.isSuccess && fixed.query.isSuccess && fresh.query.isSuccess })
  useEffect(() => {
  latest.current = { approved: approved.items, fixed: fixed.items, fresh: fresh.items, save: fresh.save, loaded: approved.query.isSuccess && fixed.query.isSuccess && fresh.query.isSuccess }
  })
  useEffect(
    () =>
      onSpoken((text) => {
        if (language().code !== 'he' || !latest.current.loaded) return
        void import('./lib/pronunciationSeed').then(({ SEED_WORDS, EASY_WORDS }) => {
          const l = latest.current
          const known = new Set([...SEED_WORDS, ...EASY_WORDS, ...BUILT_IN.map((b) => b.word), ...l.approved.map((a) => a.word), ...l.fixed.map((p) => p.word), ...l.fresh.map((n) => n.word)])
          const add = unknownWords(text, known)
          if (!add.length) return
          const at = new Date().toISOString()
          void l.save([...l.fresh, ...add.map((word) => ({ id: newId(), word, at }))]).catch(() => {
            // not saved: the word comes again the next time it is said
          })
        })
      }),
    [],
  )
  return null
}

// The daily report's schedule (Settings > עבודות ושיבוץ > דוח יומי, off by default): at its hour, on its
// days, the calendar opens with the report, once a day on this device. Checked when the app opens, when
// it comes back to the front, and every minute while it is open.
function ReportSchedule({ onDue }: { onDue: () => void }) {
  const { settings } = useFeatures()
  const latest = useRef(onDue)
  useEffect(() => {
    latest.current = onDue
  })
  const schedule = scheduleOf(settings)
  const key = JSON.stringify(schedule)
  useEffect(() => {
    if (!schedule.on) return
    const check = () => {
      const today = todayIso()
      if (document.visibilityState !== 'visible' || sentOn() === today || !sendDue(schedule, new Date())) return
      markSent(today)
      latest.current()
      askReportOpen()
    }
    check()
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the schedule's values, by `key`
  }, [key])
  return null
}

// The day's automatic backup copy, made quietly on the first open of each day.
function DailyCopy() {
  const qc = useQueryClient()
  useEffect(() => {
    void ensureDailyCopy().then((made) => {
      if (made) void qc.invalidateQueries({ queryKey: ['backupCopies'] })
    })
  }, [qc])
  return null
}
