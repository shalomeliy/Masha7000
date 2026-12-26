# Smart Shift demo video

Output: `smart-shift-demo.mp4` (1920x1080, 30 fps, about 2:40). Hebrew narration (ElevenLabs, voice "Itamar", model eleven_v3), captions, music generated locally. Recorded on the fake Drive (sample data only, no Google, no Anthropic key).

Story order: build the team (workers, stars, personal month calendar, vehicles and equipment), constraints form and join form, new job, automatic weekly plan, send by WhatsApp, daily report and archive, settings, then the voice assistant with five example commands. Script and screens: `docs/specs/demo-video.md`.

Rebuild (dev server on port 5181: `VITE_GOOGLE_CLIENT_ID=demo.apps.googleusercontent.com npx vite --port 5181 --strictPort`):

1. Narration clips go in `demo/vo/<scene>.mp3`, their lengths in `demo/vo/dur.json`.
2. `node demo/record.cjs`, then copy the webm and `marks.json` from `%TEMP%/masha-demo-raw` into `demo/raw/` (`walk.webm`, `marks.json`). Each scene lasts as long as its narration.
3. `node demo/cards.cjs`, `node demo/music.cjs`, `node demo/build.cjs` (about 10 minutes to render).
