# Drop-in 3D models (`.glb`) for the 3D Surface Expedition

The expedition builds everything from procedural low-poly meshes by default.
To swap in real models, drop `.glb` files in this folder and list them in
`manifest.json`. **Only listed entries are ever fetched** (no 404 spam); if a
listed file fails to load, the procedural mesh is used instead.

```json
{
  "hero": { "file": "vance.glb", "scale": 1.0, "y": 0 },
  "enemies": { "skitter": "skitter.glb", "stalker": "stalker.glb", "warden": { "file": "warden.glb", "scale": 1.6 } },
  "props": { "regolith": "rock.glb", "helium": "vent.glb", "xeno": "crystal.glb", "crate": "crate.glb", "pod": "pod.glb", "pad": "pad.glb" }
}
```

- Each entry is either a filename string or `{ "file", "scale", "y" }`.
- Models should face +Z, have their origin at their feet, and be roughly 1.8 units tall (hero) — use `scale` to adjust.
- Recommended free CC0 sources: [Kenney Space Kit](https://kenney.nl/assets/space-kit) and
  [KayKit Space Base Bits](https://kaylousberg.itch.io/kaykit-space-base-bits) (export/convert to `.glb`).
- Keep files small (< 500 KB each) so GitHub Pages loads them quickly.
