---
name: ga-threejs
description: Build an offline Three.js or WebGL game with playable scale, readable depth, local modules, lighting, procedural scenery and reliable camera movement. 三维场景、3D 网页游戏、离线依赖、空间辨识。 Not for unrelated server development.
---

# Make the next move legible in 3D

Pick one approach where the player must judge distance. Put a familiar object on the ground near the decision point. A shadow or a base ring can reveal which surface a floating object belongs to. Bloom alone rarely will.

**Choose a renderer once.** Keep an existing engine if it works. In a blank project, the local renderer from `use_part` (ID `three` or the helper `scene`) returns ready-to-import GameHub modules alongside its own import. Add the static imports you need in the main HTML module or its sibling entry file. The first host play or scene inspection supplies just those sources, dependencies and notices for offline delivery. A hand-built projection can be cheaper for a constrained view.

**Match the effect to the interaction.** For a moving light, parent the rig to the thing that moves. For planar reflections, update after camera motion and before the main render. On a tight frame budget, a simple ground mark can communicate height more clearly. For custom fog shaders, clone the engine fog uniforms as well as declaring the fog chunks. If distant objects turn white over several frames, compare `scene.fog.color.getHexString()` before and after ten draws. Three writes output colors back to uniforms. Assign `material.uniforms.fogColor = { value: scene.fog.color.clone() }` so conversion cannot change the scene itself. Keep the mirror enabled while checking the fix.

**A state change in the scene.** A flat sign on a closed gate can disappear into a detailed backdrop. A gate lit by a single lamp can show that it just unlocked. Here the player action changes the light and the physical opening together. The example uses the lighting export in the renderer's local import menu.

```js
const entry = createLighting({THREE, positions:[[0,2,0]], ambient:0, sunPower:0});
gateFrame.add(entry.object);
function setOpen(open) {
  entry.lamps[0].visible = open;
  gateLeaf.rotation.y = open ? Math.PI / 2 : 0;
  collider.enabled = !open;
}
```

At distance, emissive panels can work for a fraction of the lighting cost. Check whether turning off the lamp changes the player's next move. If the open gate alone reads well, leave it alone.

**Spend detail where it changes a decision.** Keep navigation landmarks distinct at thumbnail size. Repeated geometry works for the backdrop. Where players need to distinguish paths, vary silhouette and spacing before adding more textures. [Compare local scene parts and their costs](references/scene-choices.md).

**Test motion before decoration.** At full speed, turn late, stop, then approach from the other side. Check whether the camera exposes the safe landing in time. Repeat at phone width. If a turn works only on a fast device, compare elapsed time and simulation steps before changing the route. See [camera feel](../ga-camera-feel/SKILL.md) and [physics tuning](../ga-physics-tuning/SKILL.md).
