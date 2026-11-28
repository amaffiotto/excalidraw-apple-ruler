# Excalidraw Apple Pencil Ruler

Floating Apple Notes-style ruler for Excalidraw canvases with multi-touch rotation and magnetic Apple Pencil edge snapping on iPad.

## Features

- **Toolbar button right next to the Pen tool** in Excalidraw's floating toolbar (plus ribbon icon and command palette support).
- **Apple Notes-style translucent ruler** floating directly above your Excalidraw canvas.
- **Tap the angle dial to choose any exact angle** (quick presets 0°, 15°, 30°, 45°, 60°, 75°, 90°, -15°, -30°, -45° or custom numeric degrees).
- **Native iPadOS multi-touch & Apple Pencil separation with pinch-zoom lock**:
  - **1 finger** on the ruler drags it smoothly without panning Excalidraw underneath.
  - **2 fingers** on the ruler rotate and translate around the midpoint without triggering accidental canvas or Safari pinch-to-zoom.
  - **Apple Pencil** near the top or bottom edge snaps straight onto the ruler edge, displays live segment length, and commits a true vector Excalidraw line matching your active stroke color, width, style, and opacity.
- **Desktop support**: drag to move, scroll wheel over the ruler to rotate.
- **Light & dark themes**: adapts automatically to your Excalidraw and vault theme.

## Requirements

- [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) community plugin installed and enabled.

## Installation

### From Community Plugins (once approved)

1. Open **Settings → Community plugins → Browse**.
2. Search for **Excalidraw Apple Pencil Ruler**.
3. Click **Install**, then **Enable**.

### Beta testing on iPad via BRAT

1. Install the **BRAT** community plugin.
2. Open **Settings → BRAT → Add Beta plugin**.
3. Enter `https://github.com/tuo-username/excalidraw-apple-ruler` and click **Add Plugin**.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/tuo-username/excalidraw-apple-ruler/releases/latest).
2. Place them inside `<Vault>/.obsidian/plugins/excalidraw-apple-ruler/`.
3. Reload and enable the plugin in **Settings → Community plugins**.

## Usage on iPad

1. Open any Excalidraw drawing.
2. Tap the **Ruler** icon docked right next to the **Pen** tool in Excalidraw's toolbar (or from the ribbon / command palette).
3. Move with 1 finger, rotate with 2 fingers (zero accidental zoom), or tap the center degree badge to choose an exact angle.
4. Glide your Apple Pencil along the top or bottom edge to draw crisp straight lines.

## Development

```bash
npm install
npm run dev     # watch mode
npm run build   # production build (outputs main.js)
```

## License

MIT © Andrea Maffi
