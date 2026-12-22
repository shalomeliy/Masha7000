const fold = (s: string) => s.toLocaleLowerCase().replace(/[֑-ׇ]/g, '').replace(/[״"'׳]/g, '')

// Hebrew glues one-letter prefixes to a word ("בדוח", "הגיבוי"), so a long word also matches without its first letter.
const PREFIXES = 'הבלמוש'

/** True when every word typed is somewhere in `text` (a settings row: its names and keywords). */
export function matchesSearch(query: string, text: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return false
  const hay = fold(text)
  return words.every((w) => hay.includes(w) || (w.length > 3 && PREFIXES.includes(w[0]) && hay.includes(w.slice(1))))
}
