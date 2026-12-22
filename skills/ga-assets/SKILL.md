---
name: ga-assets
description: Choose and integrate editable GameHub code, models and audio, check ownership, imports, rendering cost and offline portability. 素材选用与源码接入。 Not for publishing or project administration.
---

# Check the part at the point of use

Start with a concrete gap. A camera that drifts through scenery needs collision handling. A beautiful authored flyover may interpolate poses without solving that problem. Compare the API, units, coordinate convention and ownership of the render loop. A small independent behavior often fits an existing scene better than a complete scene with its own camera.

When available, find_parts searches by behavior. Online lookup sends the search terms to the catalog only when requested. Keep private brief details out of the query. use_part provides local imports, dependency information, license and sometimes an example. Try an HTML example as a separate play_game entry when useful. Keep the game's own clock in charge and call the smallest useful function where the player will notice it. Compare with the part disabled at the same input. Record the difference, including any cost or loss of control. A demo run alone says nothing about the delivered game.

For models, check scale against the player's reach, pivot against the contact point, material color space, transparent edges and the cost of repeated instances. Check source permission for changes and redistribution including textures, typefaces and music. Keep notices and dependencies alongside the editable source. Run without the network and verify a missing optional decoration does not remove the only cue.

[Source fit experiments](references/source-fit.md) compare cues, camera movement, limited capacity and spatial effects. The local index includes metadata about downloadable components. An indexed match needs a separate online download.

[Import art and sound](workflow.md)
