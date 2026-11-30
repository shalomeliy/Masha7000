import { useAuth } from '../../store/auth'
import { applyNickname, nicknameOf } from '../nickname'
import type { AssistantNickname } from '../../types/models'
import { useDriveList } from './useDriveList'

// The signed-in manager's own name for the assistant (Settings > העוזר הקולי), from the team's Drive.
// Also puts it where plain code reads it (src/lib/nickname.ts), before anything is said or sent.
// Without a known email (the local fake Drive) the entry is kept under ''.
export function useNickname() {
  const email = useAuth((s) => s.who?.email) ?? ''
  const list = useDriveList('assistantNicknames')
  const mine = nicknameOf(list.items, email)
  applyNickname(mine)
  /** Saves this manager's nickname; an empty name removes it (back to Shali). */
  const save = (next: Omit<AssistantNickname, 'id' | 'email'> | null, id: string) => {
    const others = list.items.filter((n) => n.email.trim().toLowerCase() !== email.toLowerCase())
    return list.save(next && next.name.trim() ? [...others, { ...next, id, email }] : others)
  }
  return { mine, save, saving: list.saving, query: list.query }
}
