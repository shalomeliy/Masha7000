# Masha7000 demo video

Output: `masha7000-demo.mp4` (1920x1080, 30 fps, about 72 s). Recorded on the fake Drive (sample data only, no Google, no Anthropic key).

Rebuild (dev server on port 5181 must be running with `VITE_GOOGLE_CLIENT_ID=demo.apps.googleusercontent.com npx vite --port 5181 --strictPort`):

1. `node demo/record.cjs`, then copy the webm and `marks.json` it prints into `demo/raw/` (`walk.webm`, `marks.json`)
2. `node demo/cards.cjs` (captions, intro, outro as images)
3. `node demo/music.cjs` (background pad generated locally with ffmpeg sine waves, no outside audio)
4. `node demo/build.cjs`
