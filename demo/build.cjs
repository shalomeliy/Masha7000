// Edits the final video: phone walkthrough + Hebrew captions + intro/outro + cross-fades + music -> demo/masha7000-demo.mp4 (1080p)
const { execFileSync } = require('child_process')
const marks = require('./raw/marks.json')
const H = 5.5 // the first (Shali) screen is held this long for the voice-commands narration
const START = marks.begin, D = +(marks.total - START - 0.2 + H).toFixed(2) // footage length
const m = (k) => +(marks[k] - START + (k === 'shali' ? 0 : H)).toFixed(2)
// caption windows (seconds in the walkthrough)
const win = [[0.3, m('calendar') - 0.1], [m('calendar'), m('job')], [m('job'), m('workers')], [m('workers'), m('journal')], [m('journal'), m('settings')], [m('settings'), m('vehicles')], [m('vehicles'), m('end') + 0.6]]
const IN = 4, OUT = 4, X = 0.9
const total = IN + D + OUT - 2 * X
const a = ['-y', '-loglevel', 'error', '-stats']
a.push('-loop', '1', '-framerate', '30', '-t', String(D), '-i', 'cards/bg.png') // 0
a.push('-ss', String(START), '-t', String(D - H), '-i', 'raw/walk.webm') // 1
win.forEach((_, i) => a.push('-loop', '1', '-framerate', '30', '-t', String(D), '-i', `cards/cap${i}.png`)) // 2..8
a.push('-loop', '1', '-framerate', '30', '-t', String(IN), '-i', 'cards/intro.png') // 9
a.push('-loop', '1', '-framerate', '30', '-t', String(OUT), '-i', 'cards/outro.png') // 10
a.push('-i', 'music.wav') // 11
// narration clips (ElevenLabs, Hebrew) and where each starts in the final video, seconds
const VO = [['intro', 0.7], ['shali', 4.7], ['calendar', 10.2 + H], ['job', 22.7 + H], ['workers', 29.8 + H], ['journal', 43.4 + H], ['settings', 51.8 + H], ['vehicles', 60.6 + H]]
VO.forEach(([n]) => a.push('-i', `vo/${n}.mp3`)) // 12..19
const f = []
f.push(`[0:v]format=yuv420p,fps=30[bg]`)
f.push(`[1:v]fps=30,setpts=PTS-STARTPTS,split[s1][s2];[s1]trim=0:${(marks.calendar - START - 1.6).toFixed(2)},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${H}[h1];[s2]trim=${(marks.calendar - START - 1.6).toFixed(2)},setpts=PTS-STARTPTS[h2];[h1][h2]concat=n=2:v=1:a=0,scale=500:1000:flags=lanczos,pad=516:1016:8:8:color=0x334155,format=yuva420p,fade=t=in:st=0:d=0.7:alpha=1,fade=t=out:st=${(D - 0.7).toFixed(2)}:d=0.7:alpha=1[ph]`)
f.push(`[bg][ph]overlay=250:32:format=auto[v0]`)
win.forEach(([s, e], i) => {
  f.push(`[${2 + i}:v]format=rgba,fade=t=in:st=${s.toFixed(2)}:d=0.5:alpha=1,fade=t=out:st=${(e - 0.5).toFixed(2)}:d=0.5:alpha=1[c${i}]`)
  f.push(`[v${i}][c${i}]overlay=0:0:format=auto[v${i + 1}]`)
})
f.push(`[v${win.length}]format=yuv420p[main]`)
for (const [n, k] of [['intro', 9], ['outro', 10]]) {
  const dur = n === 'intro' ? IN : OUT
  f.push(`[${k}:v]zoompan=z='1+0.05*on/${dur * 30}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=${dur * 30}:s=1920x1080:fps=30,format=yuv420p,fade=t=in:st=0:d=${n === 'intro' ? 0.8 : 0.1},fade=t=out:st=${dur - 0.3}:d=0.3[${n}]`)
}
f.push(`[intro][main]xfade=transition=fade:duration=${X}:offset=${(IN - X).toFixed(2)}[x1]`)
f.push(`[x1][outro]xfade=transition=fade:duration=${X}:offset=${(IN + D - 2 * X).toFixed(2)}[vout]`)
f.push(`[11:a]atrim=0:${total.toFixed(2)},volume=0.55,afade=t=in:st=0:d=2,afade=t=out:st=${(total - 3).toFixed(2)}:d=3[mus]`)
VO.forEach(([, t], i) => f.push(`[${12 + i}:a]aresample=44100,aformat=channel_layouts=stereo,volume=1.6,adelay=${Math.round(t * 1000)}|${Math.round(t * 1000)}[v${'o'}${i}]`))
f.push(`[mus]${VO.map((_, i) => `[vo${i}]`).join('')}amix=inputs=${VO.length + 1}:normalize=0:duration=first,alimiter=limit=0.9[aout]`)
a.push('-filter_complex', f.join(';'), '-map', '[vout]', '-map', '[aout]', '-t', total.toFixed(2), '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '160k', 'masha7000-demo-narrated.mp4')
console.log('footage', D, 's, total', total.toFixed(1), 's')
execFileSync('ffmpeg', a, { stdio: 'inherit' })
