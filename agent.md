# Spotlight — Agent Instructions

You are working on **Spotlight**, a Figma plugin that creates masked spotlight overlays to draw attention to specific objects in a design. The user is a designer who is new to coding — be clear, patient, and precise.

## Project Overview

- **What it does**: User selects an object inside a Figma frame → clicks "Create Spotlight" → a dark overlay covers the frame with a cutout in the exact shape of the selected object.
- **How it works**: Clone the selected object → flatten to vector → boolean subtract from an overlay rectangle → style with semi-transparent black fill.
- **Tech stack**: TypeScript, Figma Plugin API, no bundler (single `code.ts` compiled to `code.js`).

## Architecture

```
manifest.json    → Plugin config (points to code.js + ui.html)
code.ts          → Sandbox thread: all Figma API logic
ui.html          → UI thread: panel with button, slider, status
```

The plugin has two threads that communicate via `postMessage`:
- **UI thread** (`ui.html`): Runs in an iframe. Sends user actions to the sandbox.
- **Sandbox thread** (`code.ts`): Has access to the Figma document. Performs all node operations.

## Key Figma API Patterns

- `absoluteBoundingBox` for coordinate math across nested frames
- `node.clone()` + `figma.flatten()` to convert any node type to a subtractable vector
- `figma.subtract([base, ...cutouts], parent)` for boolean operations
- Always clean up created nodes on error (track in an array, remove in catch block)

## Code Standards

- **TypeScript strict mode** — no `any` types, no type assertions unless absolutely necessary
- **No dead code** — delete unused functions, don't comment them out
- **Error handling** — every user-facing operation wrapped in try/catch with cleanup
- **Naming** — functions describe what they do (`findParentFrame`, `handleCreateSpotlight`), not vague names
- **Comments** — only where the "why" isn't obvious from the code itself

## Build & Test Workflow

1. `npm run build` — compile TypeScript
2. Open Figma → Plugins → Development → Import plugin from manifest
3. Point to `manifest.json` in this directory
4. Test with: rectangles, ellipses, text, groups, component instances, deeply nested objects
5. Verify: original object is preserved, overlay is on top, cutout shape is accurate

## When Making Changes

- Read `rules.md` for design principles before touching the UI
- Run `npm run build` after every change to verify no TypeScript errors
- Test in Figma with at least 3 different node types before considering a change complete
- Keep the plugin fast — avoid unnecessary node traversals or clones

## Future Directions

The plugin is designed to eventually support:
- **Annotations**: Text labels or arrows pointing to the spotlighted object
- **Multiple spotlights**: Subtract multiple cutouts from one overlay
- **Remove/update spotlight**: Find existing spotlight layers by name and modify them
- **Custom overlay colors**: Beyond black

When these features are added, extract `code.ts` into modules and introduce a bundler (esbuild).
