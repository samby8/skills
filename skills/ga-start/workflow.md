# Start a Game-Anything Game

Run `ga start <dir> "<request>" --mode auto` with the exact active model via --model
when known. For an existing project run `ga next <dir>`. Follow the printed creation
mode. For Native use [Native creation](https://github.com/HKUDS/Game-Anything/blob/9f2d2a162c83790c6dd392ee0f4a627d0344ee91/modes/native/creation.md) and its optional craft guides.
For a new Guided creation (flow version 9), follow [Guided creation](https://github.com/HKUDS/Game-Anything/blob/9f2d2a162c83790c6dd392ee0f4a627d0344ee91/modes/guided/creation.md)
and choose [craft guidance](../ga-game-design/SKILL.md), the [interaction skill](../ga-interactions/workflow.md) or [game tools](../game-tools/cli.md) as needed. Use your own host to search. Start with the playable decision. A UI game
can use the browser play route directly. Use the agent and policy interfaces
when requested or when preserving an existing game contract.
For older staged Guided projects continue with [the Game-Anything workflow](../game-anything/workflow.md#what-i-need-now).

Once the main action works in `game/index.html`, look for `fresh_player` in the host’s MCP tool search. Use the host to call it, never the shell. Keep working, then check `player_report` before finishing and retest edits with `replay_guest`. If unavailable, try a plausible mistake yourself and label it as author play.

For a change after delivery use `ga start <existing-dir> "<change>"`.
See [Guided setup and checkpoints](guided.md) only for Guided projects.
