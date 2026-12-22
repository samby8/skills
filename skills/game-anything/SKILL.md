---
name: game-anything
description: Inspect project milestones, player evidence and the requirements for a formal release. Use for stage-specific review and delivery decisions. Not for starting a new game, which uses ga-start.
---

# Game-Anything

For a project with recorded milestones, inspect its current checkpoint and the last verified build. Compare the promised interaction against the latest play evidence before planning the next change. For a new game, begin with [the player’s action](../ga-start/SKILL.md).

[Recorded stages and acceptance criteria](workflow.md)

## Toolkit

Paths under `harness/`, `modes/`, `games/` and `scripts/`, and the `ga` command, belong to the full [Game-Anything](https://github.com/HKUDS/Game-Anything) toolkit, which is not bundled with these skills. When a step needs them, ask the user before running `npx --yes game-anything@latest init` in the game's folder. Otherwise, build and playtest with the tools already available.
