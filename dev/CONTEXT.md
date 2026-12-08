# PCBFab2Step: context for a new session

Read this first. It is the handover from the long development session that
built 2.0 to 2.7.0 (Nov to Dec 2026). The README is the user manual; this file
is the developer's view: state, design, conventions, open work.

## 1. State on 2026-12-08

- Version 2.7.0. GitHub `AlbertEE00/PCBFab2Step`, branches `main` and `gui`,
  both at the same files (PR #4 merged 2.6.0 to 2.7.0 into main as 548e03a;
  `gui` is 4f332e0). Nothing is unpushed. `restructure-ipc2581` is deleted.
- Local clone: `C:\Git\AltiumTools\PCBFab2Step`. On 2026-12-08 the local
  `main` was 4 commits behind: run `git pull` (and `git checkout gui; git merge
  --ff-only origin/main` to keep gui level).
- 95 tests pass (`uv run pytest -q`), lint clean
  (`ruff check --isolated --select E4,E7,E9,F src tests`), `node --check` on
  `src/pcbfab2step/web/*.js`.
- Licence: AGPL-3.0-only, with a dual commercial licence planned. Repo is
  public; forking cannot be disabled on a public repo. Suggested settings:
  pull requests "Collaborators only", issues and discussions open.

## 2. What it does

Python CLI and GUI that turn PCB fab data into a coloured STEP model (and
layer exports, mesh files):

| input | role |
|---|---|
| ODB++ (folder, .tgz, .tar, .zip) | the board; next to IPC-2581 the IPC-4761 via types |
| IPC-2581 rev B/C (.cvg, .xml) | the board, or counterhole types and angles |
| NC drill (.DRR report + drill files) | counterhole depths and angles |
| ECAD STEP (Altium board + parts) | the components |
| Gerber | found, not read yet |

Outputs: STEP (AP214, or AP242 when bodies are meshes), layer exports
(DXF, SVG, STEP, mesh), mesh files (glb, gltf, obj+mtl, fbx, stl, ply, 3mf),
an HTML viewer (`--view`) and a GUI (`pcbfab2step gui`).

## 3. Layout (src/pcbfab2step)

| module | lines | job |
|---|---|---|
| cli.py | 500 | argparse, `--set`, subcommands info/init/settings/defaults/gui |
| config.py | 580 | SCHEMA of every setting, `resolve()` precedence, config.toml template |
| defaults.py | 160 | program defaults files (defaults-cli.toml, defaults-gui.toml) |
| pipeline.py | 430 | `Job`: sources, prepare, build, write STEP/mesh/exports; body names for --hide/--mesh |
| sources.py | 310 | finds the fab files in a folder, picks the board |
| odbpp.py / ipc2581.py / ncdrill.py | 1860 / 1070 / 320 | readers into board.py's shared description |
| board.py | 350 | `Board`, `Layer` (image_fn, pads_fn, planes_fn), holes |
| components.py | 190 | ECAD STEP parts |
| builder.py | 1920 | `Stackup` + `Model`: stackup z, copper, dielectrics, coatings, holes, counterholes, cones, slabs |
| geometry.py | 430 | shapely helpers: clean, simplify, circles, unions |
| brep.py | 990 | OpenCascade: prisms with exact arcs, faces, Boolean cuts, STEP writer, mesh faces |
| scene.py | 650 | fast (prism meshes) and exact (BRepMesh) viewer scenes, feature edges |
| meshfile.py | 530 | glb/gltf/obj/fbx/stl/ply/3mf writers |
| exports.py | 370 | single-layer exports |
| options.py / gui.py / view.py | 410 / 550 / 230 | GUI model of settings, argv round trip, WSGI API, pywebview window |
| web/ | | app.js (GUI), viewer.js (three.js viewer, FreeControls), viewer-ui.js, css, vendor/three.bundle.min.js |

Tests in `tests/` use synthetic fixtures only (conftest.py: IPC_XML and an
ODB++ job). `tools/`: verify_step.py, section_plot.py, build_web.md (how to
rebuild the three.js bundle).

## 4. Design decisions worth knowing

- Precedence: command line > config.toml (fab folder) > program defaults
  file > fab data > built-in. Every value records its source in
  `opts.sources` and the report prints it.
- Program defaults (2.7.0): `%LOCALAPPDATA%\PCBFab2Step\defaults-cli.toml` and
  `defaults-gui.toml` (`$PCBFAB2STEP_HOME` overrides), made on first use.
  Seeds: CLI sanitize none, GUI sanitize exposed, both silkscreen surface,
  simplify 0.005. `[defaults] use = "cli"|"gui"` hands over to the other
  file. `--defaults cli|gui|none|FILE`. GUI command lines carry
  `--defaults gui`. Built-ins are the plain model (sanitize none, silk
  solid, 2 um). Tests set `PCBFAB2STEP_DEFAULTS=none` unless marked
  `real_defaults`.
- Sanitize levels: none, outer (inner layers merged into one core, vias
  undrilled), exposed (outer copper = pads + what the mask leaves open),
  pads-planes (pads + pours/regions, no traces), pads.
- Fast vs exact: fast = shapely polygons extruded to prism meshes (viewer,
  mesh export by default); exact = OpenCascade B-rep (STEP, Exact view).
  Both share builder.py through `self.geo` (MeshGeo or Brep), so geometry
  logic is written once.
- Slabs: a cut through a whole layer is a hole in its prism; a cut ending
  inside a layer is a blind hole (Boolean in exact, plugs in fast), never a
  split of the layer (2.5.0).
- Countersinks: exact cone cut from the solids in the STEP; the fast view
  rebuilds the material around the cone as smooth rings (2.4.0).
- Surface finish: Altium leaves it out of ODB++ and IPC-2581. Without one in
  the data each side gets `finish.type` (ENIG) on exposed copper; without a
  thickness it colours the copper (the copper under it becomes its own body,
  answering to copper names too); `finish.body=solid` adds a 4 um body.
- STEP size: silkscreen simplify and surface body, `geometry.simplify`,
  sanitize. Dense 6-layer board: 341 MB originally, 87 MB with the GUI
  defaults. Remaining bulk: solder masks and outer copper. Meshes in STEP
  (AP242 TRIANGULATED_SURFACE_SET via OCC) do not reduce size.
- Body names (`--hide`, `--mesh`, GUI tables): kinds (mask/solder,
  silk/overlay, finish, paste, copper, components, plating, fill, plug, cap,
  dielectric), sides (`-top`, `-bot`), `copper-N`, designators, layer names;
  canonical form lowercase without spaces, `_` and `-`.
- Mask B-rep robustness: rings are cleaned of near-duplicate points and
  spikes before face building; a face that still fails is retried through
  buffer(0) and reported, never silently dropped.

## 5. Conventions (the user's)

- Never use em dashes in any writing (code comments, README, commits).
  Commas, periods or parentheses instead.
- Concise, technically grounded, transparent methodology.
- IP: never commit fab data, STEP outputs or board names/numbers. README
  says "a dense 6-layer board". Real boards are for local testing only.
- Commits: default identity; end with the Co-Authored-By and Claude-Session
  trailers given by the harness. Work on `gui`, PR into `main`.
- Version bump in pyproject.toml, `src/pcbfab2step/__init__.py`, the
  `pcbfab2step` entry in uv.lock, and a README "Version history" line.

## 6. Environment notes (Claude sessions)

- Cowork device shell: can read/write the repo and run git, but GitHub
  pushes are blocked (403). Git there needs delete permission in the repo
  folder (`device_request_delete_permission`), else it leaves `.lock` files.
  Its git has no autocrlf, so Windows CRLF files look modified: compare with
  `git diff --ignore-cr-at-eol`.
- Never run reset/checkout on the user's working tree from the device
  shell; give the user the command instead (a fast-forward once left the
  tree on old files, and GitHub Desktop stashed that state).
- Pushing from the cloud needs the GitHub connector linked to an account
  with write access. The user's PC pushes as AlbertEE00 with
  `git remote set-url origin https://AlbertEE00@github.com/AlbertEE00/PCBFab2Step.git`
  (AlbertEEWork has no write access).
- Validation used: Blender 5 as a Python module (bpy) for glb/gltf/obj/fbx/
  stl/ply, trimesh for 3mf, OCC read-back for STEP, Playwright + headless
  Chromium for GUI screenshots (software rendering).

## 7. Open work (ideas, not started unless noted)

1. Flat solder mask option: the mask's lower part repeats every copper
   outline; a flat sheet would cut the largest remaining STEP bodies.
2. Gerber reader (inputs are found but not read).
3. Finish areas from an explicit area definition (beyond `finish.layers`).
4. Check on Windows hardware: pywebview native dialogs, drag and drop, panel
   widths kept in `%LOCALAPPDATA%\PCBFab2Step\gui.json`, GPU speed.
5. Repo settings on GitHub: pull requests "Collaborators only".
6. `exampls/` (local fab data) is now in .gitignore: commit dev/ and
   .gitignore (see the commands in the handover reply).
