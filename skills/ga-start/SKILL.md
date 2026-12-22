---
name: ga-start
description: Create a new playable game from a brief or reshape a prototype. Choose what to make playable first and what to leave open. Not for packaging or publishing.
---

Start from [what the player came to do](../ga-game-design/SKILL.md). Which uncertain moment could make the rest of the design unnecessary? Make it possible to try that moment with real input and readable feedback. A small scene can answer whether aiming feels expressive. A menu describing the aiming system cannot.

For a game about conducting, a missed beat might change the next entrance or simply sound wrong. Try a late cue and listen for a reason to adjust. If the pleasure comes from shaping a phrase, scoring every tap might get in the way. Choose what fits this brief.

Ask which detail could change the cost of a mistake. Braking before a blind corner depends on [sight lines](../ga-camera-feel/SKILL.md) as well as [traction](../ga-physics-tuning/SKILL.md). A promise that matters later depends on [what the character remembers](../ga-npc-behavior/SKILL.md).

[CLI projects and existing checkpoints](workflow.md)

## Toolkit

Paths under `harness/`, `modes/`, `games/` and `scripts/`, and the `ga` command, belong to the full [Game-Anything](https://github.com/HKUDS/Game-Anything) toolkit, which is not bundled with these skills. When a step needs them, ask the user before running `npx --yes game-anything@latest init` in the game's folder. Otherwise, build and playtest with the tools already available.
