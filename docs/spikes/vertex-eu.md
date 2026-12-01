# Spike: Shali's AI through Google's EU endpoints (Vertex)

Stage 1 of `docs/specs/israel-hosting-migration-PLAN.md`. Code: `spikes/vertex-eu/run.mjs`, run by the owner in Cloud Shell with his own gcloud login (never the app's Anthropic key).

## Run 2026-12-01 (project masha7000)

| Check | Result |
|---|---|
| Claude Haiku, `eu` multi-region | 429, quota 0 (`eu_multi_region_online_prediction_requests_per_base_model`) |
| Claude Haiku, `europe-west1`, `europe-west4` | 429, quota 0 (`online_prediction_input_tokens_per_minute_per_base_model`) |
| Chirp 3 HD Hebrew, `eu-texttospeech` | works, 1112 ms, `chirp-eu.mp3` |
| Gemini TTS (Shali's live voice), Vertex `eu` | works, 1683 ms, `gemini-eu.wav` |

Gemini TTS on Vertex EU was an open question in the plan (the EU list on Google's page showed only Gemini 2.5 TTS): it answers.

## Claude quota

- 2026-11-28: asked 30/min, EU multi-region, `base_model: anthropic-claude-haiku`. Denied in the same minute.
- 2026-12-01: asked 5/min with a short justification. Denied in the same minute.

Both denials are automatic (no human review). Our reading [inference]: Google does not open Claude on Vertex for a new billing account with no history; a smaller number does not help.

## Verdict: CHANGE

- Voices: GO from the EU endpoints.
- Claude: stays on Anthropic's own API for now. It is the small part (most of Shali's actions are free and never reach Claude; customers' teams have no Claude unless the owner turns it on). Retry the quota later, or through Google support.
- Listening test 2026-12-01: owner heard `gemini-eu.wav` and approved ("sounds excellent"). Stage 1 closed for the voices.
- Still open: first-word time measured inside the app, once the voice is switched (stage 2).
