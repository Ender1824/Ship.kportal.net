# ship.kportal.net

Scroll-driven 3D explode of the 1:45 USS Constitution RC broadside model, followed by the simulated battle video. It's plain HTML, CSS and JavaScript served by GitHub Pages, with no build step.

| File | Purpose |
|---|---|
| `index.html` | Page: intro, scroll steps, video, stats, renders |
| `app.js` | three.js scene: loads `assets/ship.glb`, moves each `GRP_*` part along its explode path as you scroll, and positions the labels |
| `styles.css` | Styling |
| `assets/ship.glb` | Exported from Blender by `export_web.py` in the model project (one joined mesh per exploding group) |
| `assets/option-*.jpg` | Cutaways and hull fit for the three gun designs in the `#options` section, cropped from `cannon-redesign/` in the model project. The `-phone.jpg` versions, shown up to 1000 px wide, come from `cannon-redesign/web/make_phone_images.py`; their numbers match the `.opt-key` lists in `index.html`. Nothing regenerates them automatically |
| `assets/battle.mp4` | Video rendered from the buoyancy/handling simulation |
| `vendor/three/` | three.js r187 (MIT), loaded locally so the page needs nothing from other sites |
| `CNAME`, `.nojekyll` | GitHub Pages custom domain settings |

The Content-Security-Policy allows the inline import map by its sha256 hash. If you edit the import map, recompute the hash.

Test locally: `python3 -m http.server 8000`, then open http://localhost:8000.

## Optional media

`assets/media.json` lists optional files (battle.mp4, gun-section.jpg, plumbing.jpg, firing-cycle.mp4). Upload the file to `assets/`, then set its entry to `true`. Until then, its slot stays hidden and the page makes no request for it, so there are no 404s.

`assets/data/gun.json` drives the "Inside a shot" charts. A copy is embedded in `index.html` (`#gunFallback`) for when the fetch fails; re-embed it if the data changes.
