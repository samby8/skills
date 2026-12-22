---
name: ga-audio
description: Design and debug game sound, musical transitions, Web Audio unlock, mixing, spatial cues and mute behavior. 音效、配乐与混音。 Not for release administration.
---

# Listen for the player's next cue

A sound can confirm a press, reveal a hidden change or express a result. Reserve a recognisable attack and frequency region for an urgent cue. A low engine rumble can mask a low warning. Audition them together at maximum activity on small speakers. Short attenuation of the bed around the warning may preserve more character than increasing every peak.

Resume a suspended audio context on a trusted gesture. Schedule envelopes on the audio clock. Ramp gain to avoid clicks, limit repeated voices and disconnect finished nodes. A frame condition that stays true for a second should rarely launch sixty identical sounds. Trigger on the transition.

For adaptive music, follow a perceptible signal with separate enter and leave thresholds so it does not chatter. Align musical changes to the pulse where useful. Keep safety cues immediate. Retry twice, switch tabs, toggle mute and confirm there is one music bed. Preserve a visible equivalent for essential timing.

## Further reading

[Compare discrete cues with continuous sound](../ga-assets/references/source-fit.md#short-cues)

[accessibility](references/accessibility.md) · [adaptive music](references/adaptive-music.md) · [genre sfx](references/genre-sfx.md) · [mix and loudness](references/mix-and-loudness.md) · [recipes](references/recipes.md) · [web audio platform](references/web-audio-platform.md)

[Web Audio envelopes, voice limits, unlock and mixing](workflow.md#source-examples)

[Sound design, event maps and mix checks](workflow.md)
