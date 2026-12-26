import { type AppData, normalizeProposal } from '../assistant'
import { NOT_DESCRIPTION, COMMON, words, isValue, WORKER_VERBS, PHONE } from './words'
import type { Local } from './types'
import { find } from './find'

// ---- A new worker: "תוסיף עובד חדש משה כהן 050-1234567 חשמלאי" (built in, the user's request, 2026-11-07) ----

// Words around the name and phone that say nothing more.
const WORKER_WORDS = /^(?:ו?עובד|ו?עובדת|חדש|חדשה|בשם|שם|שמו|שמה|קוראים|לו|לה|שלו|שלה|טלפון|הטלפון|נייד|הנייד|פלאפון|מספר|המספר|מספרו|עם|תפקיד|בתפקיד|הסמכה|הסמכות|ההסמכה|בהסמכה|והסמכה|והתפקיד|והוא|והיא|הוא|היא|זה|לרשימה|לרשימת|העובדים|לעובדים|לצוות)$/

/** The new worker the sentence asks for, or null when it is anything more than that. */
function newWorkerPlan(text: string, d: AppData, now: Date): { firstName: string; lastName: string; mobilePhone: string; certificationIds: string[] } | null {
  const phones = text.match(PHONE) ?? []
  if (phones.length > 1) return null // two workers, or two numbers: Claude
  const rest = text.replace(PHONE, ' ')
  const ws = words(rest)
  if (!ws.some((w) => WORKER_VERBS.has(w)) || !ws.some((w) => /^ו?עובד(?:ת)?$/.test(w))) return null
  if (ws.some((w) => /^(?:ו?ה?עובדים|ו?ה?עובדות|העובד|העובדת|לעובד|לעובדת)$/.test(w))) return null // several, or one that exists
  // Certifications only: no worker names, places or job types are read here (the name is new).
  const f = find(rest, { ...d, workers: [], places: [], jobTypes: [] }, {}, now)
  if (f.date || f.shiftKindId || f.description || f.vehicle || f.staffing.some((s) => s.count !== 1)) return null
  const at = f.restAt.filter((_, k) => !WORKER_VERBS.has(f.rest[k]) && !WORKER_WORDS.test(f.rest[k]) && !COMMON.has(f.rest[k]))
  // The name: one to three words in a row, nothing else unexplained.
  if (!at.length || at.length > 3 || at.some((x, k) => k > 0 && x !== at[k - 1] + 1)) return null
  const name = at.map((x) => ws[x])
  if (name.some((w) => isValue(w) || NOT_DESCRIPTION.test(w) || w.length < 2)) return null
  return { firstName: name[0], lastName: name.slice(1).join(' '), mobilePhone: (phones[0] ?? '').replace(/[^\d+]/g, ''), certificationIds: [...new Set(f.staffing.flatMap((s) => s.certId ?? []))] }
}

export function newWorker(text: string, d: AppData, now: Date): Local {
  const w = newWorkerPlan(text, d, now)
  if (!w) return null
  const full = `${w.firstName} ${w.lastName}`.trim()
  if (d.workers.some((x) => x.status !== 'inactive' && `${x.firstName} ${x.lastName}`.trim() === full)) return { kind: 'say', text: `כבר יש ברשימה עובד בשם ${full}. אם זה עובד אחר, אפשר לומר שוב עם שם משפחה אחר או להוסיף אותו במסך העובדים.` }
  const phone = w.mobilePhone ? `, טלפון ${w.mobilePhone}` : ', בלי טלפון'
  const certs = w.certificationIds.map((id) => d.certifications.find((c) => c.id === id)?.name).filter(Boolean)
  const cert = certs.length ? `, הסמכה ${certs.join(' ו')}` : ''
  return { kind: 'propose', proposal: { ...normalizeProposal({}), summary: `עובד חדש: ${full}${phone}${cert}. לאשר, או שיש עוד תיקון?`, workers: [{ ...w }] } }
}
