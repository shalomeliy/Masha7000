// "השתקת מיקרופון" on the Shali screen (owner, 2026-11-29): among people, their voices were heard as
// the manager's. With the microphone off Shali never opens it (no listening, no barge-in): the manager
// types, and Shali still answers aloud. On an iPhone this also keeps the sound on the loudspeaker, since
// it goes to quiet "call" mode only after the microphone was open (speech.ts audioSession). Per phone.

const KEY = 'assistant.micOff'

export function micOffOn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function setMicOff(off: boolean) {
  try {
    if (off) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    // private mode: the switch just does not stay
  }
}

/** What a tap on Shali's microphone does: listen, or (microphone off, or no listening here) open the typing line. */
export function micTap(micOff: boolean, canListen: boolean): 'listen' | 'type' {
  return micOff || !canListen ? 'type' : 'listen'
}
