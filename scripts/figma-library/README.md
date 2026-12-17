# Figma library generator

Builds the Figma component library from the components in `packages/components`, so nobody has to redraw them by hand.
The code is the source: change a component here, regenerate, and the Figma component updates in place.

Figma file: [Audacity Component library (generated from prototype)](https://www.figma.com/design/ijkKS6cXJQMV381fMPo5Xc)

## Refreshing it

Ask Claude to "refresh the Figma library from the repo" with this repo and the Figma connector available. It should:

1. `pnpm install`, then `pip install -r scripts/figma-library/requirements.txt` and `playwright install chromium` if needed
2. `node scripts/figma-library/build.mjs`
3. `python3 scripts/figma-library/extract.py`
4. `python3 scripts/figma-library/app/capture.py`, then `app/convert.py`: the app's own parts and the screens
5. `python3 scripts/figma-library/emit.py`, which writes only what changed since the last sync to `out/figma/`
6. `node scripts/figma-library/check.mjs` with the scripts from `emit.py --all`: a dry run against a stand-in for Figma's API
7. Run each script in `out/figma/` unmodified, in order, one at a time, with the Figma MCP server's `use_figma`
   (icons come first: components need them)
8. Screenshot the changed components and the overviews on the Read me page, and compare them with `out/ref/`
9. `python3 scripts/figma-library/emit.py --synced 1 2` (the numbers of the scripts that ran), and commit `library.lock.json`

`emit.py --all` ignores the lock and sends everything. Use it after changing `builder.js`, which the lock does not track.
Every item carries a checksum, and a script stops before touching the file if one was garbled on the way.

## How it works

| File | What it does |
|---|---|
| `specs.js` | The list of components: variant axes, the props for each variant, and what is editable on an instance |
| `harness.jsx` | Renders one variant from source, and reads back what was painted |
| `extract.py` | Drives the harness in Chromium with a real pointer and keyboard, so Hover, Pressed and Focus are what the CSS does |
| `emit.py` | Compresses the result and writes the scripts for Figma |
| `builder.js` | The part that runs inside Figma |
| `app/capture.py` | Runs the sandbox from source and reads its toolbars, clips, track headers, rulers, menus and whole screens |
| `app/capture.js` | Turns a piece of the page into a tree; canvas drawing is recorded and becomes vectors |
| `app/rules.js` | Which elements of a screen become linked instances of library components |
| `app/stage.jsx` | Variants that need setting up: clip colours, track header types, menu items |
| `app/convert.py` | Matches the colours of those trees to theme tokens |
| `check.mjs` | Dry run of the generated scripts |
| `library.lock.json` | What Figma currently holds |

Colours are matched to theme tokens by rendering once with a marker colour for every token, so each painted colour names
the token it came from. `extract.py` lists any colour that bypasses the theme; it goes to Figma as a plain colour.
In the app capture, a colour without a token that differs between the themes becomes a `derived/…` variable, and a
see-through token a `tint/…` one.

## What a refresh does and does not touch

- Components, variants, variables and icons are found **by name** and patched in place. Their ids survive, so instances in
  other files keep their links and their own text.
- Renaming a component, an axis or a value makes a new one. Rename it in Figma first to keep the link.
- Nothing is deleted. Variants that are no longer in the code are returned as `stale`, for a person to remove.
- Hand edits to a generated component can be overwritten.
- An existing property keeps its default value, such as a label's default text.

## Adding a component

Add an entry to `specs.js`, and its import to `harness.jsx`. An entry can also have:

- `nest`: which elements become linked instances of components already in the library, and of which variant
- `slot`: the element that becomes an open content area, such as a dialog's body
- `page`: `Composites` for components built from others; list them after the ones they use
- `axes: {}` for a component with no variants. Giving it axes later keeps its id, as the first variant

The builder expects flex layouts; `extract.py` lists any component that is not one. Anything drawn on a canvas, or made of
many parts, goes through `app/` instead.

## Adding a part of the app or a screen

Screens are captured as the macOS desktop build shows them: the custom title bar with the window's buttons, and no in-app menu
bar. The Windows title bar and the menu bar are captured from the browser build, as parts only.

Add a selector to `PARTS` in `app/capture.py`, or a screen to the end of it, and a line to `app/rules.js` so that screens
use the part as a linked instance. Parts go to the Application page, screens to the Screens page.
