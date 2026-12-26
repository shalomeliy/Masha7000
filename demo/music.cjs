// Generates a quiet ambient pad locally with ffmpeg (sine waves only, no outside audio, no copyright).
const { execFileSync } = require('child_process')
const chords = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 261.63, 329.63], [196, 246.94, 293.66]]
const SEG = 9.5, N = 21, TOTAL = SEG * N
const args = ['-y', '-loglevel', 'error']
const parts = []
let idx = 0
for (let s = 0; s < N; s++) {
  const ch = chords[s % 4]
  const labels = []
  for (const f of [...ch, ch[0] / 2]) {
    for (const det of [0, 0.6]) { // two slightly detuned sines per note = soft chorus
      args.push('-f', 'lavfi', '-t', String(SEG + 1.5), '-i', `sine=frequency=${(f + det).toFixed(2)}:sample_rate=44100`)
      labels.push(`[${idx++}:a]`)
    }
  }
  // each chord overlaps the next by 1.5 s through fade in / out
  parts.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0,volume=0.09,afade=t=in:st=0:d=1.5,afade=t=out:st=${SEG}:d=1.5,adelay=${Math.round(s * SEG * 1000)}|${Math.round(s * SEG * 1000)}[c${s}]`)
}
const mix = Array.from({ length: N }, (_, i) => `[c${i}]`).join('')
const fg = `${parts.join(';')};${mix}amix=inputs=${N}:normalize=0,lowpass=f=1400,aecho=0.8:0.6:700|1100:0.35|0.25,afade=t=in:st=0:d=3,afade=t=out:st=${TOTAL - 5}:d=5,volume=2.2,alimiter=limit=0.5`
args.push('-filter_complex', fg, '-t', String(TOTAL), 'music.wav')
execFileSync('ffmpeg', args, { stdio: 'inherit' })
