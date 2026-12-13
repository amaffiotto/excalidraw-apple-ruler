# Excalidraw Apple Pencil Ruler

Floating Apple Notes-style ruler for Excalidraw canvases with multi-touch rotation and magnetic Apple Pencil edge snapping on iPad.

![Excalidraw Apple Pencil Ruler in action](assets/screenshot.jpg)

## What's New in 2.0.0

- **Two angle display modes**: choose in settings between **Goniometric** (horizontal = `0°`, counter-clockwise positive, clockwise negative) and **Flat 180°** (horizontal = `180°` on a `0°–360°` circle).
- **Automatic modulo-360° angle input**: typing values above `360°` or below `-360°` in the angle selector now wraps automatically (e.g. `400°` → `40°`).
- **Customizable magnetic angle snap**: toggle angle snapping on/off or enter any custom snap increment in degrees (e.g. `5°`, `10°`, `15°`, `22.5°`, `45°`).
- **Streamlined measurement units**: removed `cm` and `in`, keeping only **Obsidian grid (`Unit`)** and **Screen pixels (`px`)** with automatic migration from previous versions.
- **Theme-matched Excalidraw toolbar button**: the active ruler button now matches Excalidraw's native selected-tool styling across light, dark, and custom Obsidian themes.
- **Centered angle dial text**: fixed horizontal and vertical centering of the degree label inside the ruler dial across all themes.
- **Dark-mode live stroke preview color**: the live preview line while drawing now applies Excalidraw's dark-mode color filter so white and colored strokes match the committed line immediately.

## Features

- **Toolbar button right next to the Pen tool** in Excalidraw's floating toolbar (plus ribbon icon and command palette support).
- **Apple Notes-style translucent ruler** floating directly above your Excalidraw canvas.
- **Tap the angle dial to choose any exact angle** (quick presets or custom numeric degrees; values above 360° automatically wrap modulo 360°, e.g. `400°` → `40°`).
- **Two angle display modes** in settings:
  - **Goniometric (default)**: horizontal is `0°`, counter-clockwise rotation increases positively, clockwise rotation goes negative.
  - **Flat 180°**: horizontal is `180°` on a `0°–360°` circle (counter-clockwise increases toward `270°` / `360°`, clockwise decreases toward `90°` / `0°`).
- **Customizable angle snapping**: enable or disable magnetic angle snap in settings, or set any custom snap increment in degrees.
- **Native iPadOS multi-touch & Apple Pencil separation with pinch-zoom lock**:
  - **1 finger** on the ruler drags it smoothly without panning Excalidraw underneath.
  - **2 fingers** on the ruler rotate and translate around the midpoint without triggering accidental canvas or Safari pinch-to-zoom.
  - **Apple Pencil** near the top or bottom edge snaps straight onto the ruler edge, displays live segment length, and commits a true vector Excalidraw line matching your active stroke color, width, style, and opacity.
- **Excalidraw grid-native measurement (`Unit`) by default**: tick marks and live line lengths default to **`Unit`**, where `1 Unit` equals one small square of Obsidian Excalidraw's grid and automatically scales as you zoom in or out. You can also switch to **Screen pixels (`px`)** in settings.
- **Desktop support**: drag to move, scroll wheel over the ruler to rotate.
- **Light & dark themes**: adapts automatically to your Excalidraw and vault theme.

## Measurement Units

By default, the ruler uses **`Unit`** as its measurement scale:

- **`Unit` (default)**: `1 Unit` corresponds to **one small square of Obsidian Excalidraw's grid** (matching your Excalidraw `gridSize`, 20 scene px by default, with major ticks aligned to the larger grid squares). Tick spacing and live length readouts stay consistent with the Excalidraw canvas at any zoom level.
- **Screen pixels (`px`)**: fixed CSS pixels on screen.

You can change the active unit at any time in **Settings → Excalidraw Apple Pencil Ruler → Measurement unit**.

## Requirements

- [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) community plugin installed and enabled.

## Installation

### From Community Plugins (once approved)

1. Open **Settings → Community plugins → Browse**.
2. Search for **Excalidraw Apple Pencil Ruler**.
3. Click **Install**, then **Enable**.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/amaffiotto/excalidraw-apple-ruler/releases/latest).
2. Place them inside `<Vault>/.obsidian/plugins/excalidraw-apple-ruler/`.
3. Reload and enable the plugin in **Settings → Community plugins**.

## Usage on iPad

1. Open any Excalidraw drawing.
2. Tap the **Ruler** icon docked right next to the **Pen** tool in Excalidraw's toolbar (or from the ribbon / command palette).
3. Move with 1 finger, rotate with 2 fingers (zero accidental zoom), or tap the center degree badge to choose an exact angle.
4. Glide your Apple Pencil along the top or bottom edge to draw crisp straight lines.

## License

MIT © Andrea Maffiotto
