# d3-ts-renderer

A TypeScript/WebGL renderer for [Dofus](https://www.dofus.com) game sprites.

This library is a TypeScript rewrite of the Python renderer that powers
[skin.souff.fr](https://skin.souff.fr), bringing native browser rendering (no
server-side image generation) and a reusable API for embedding Dofus sprites in
web apps. It also runs headless under Node for batch image/animation export.

## Installation

```bash
npm install git+https://github.com/PyDofus/d3-ts-renderer.git#main
```

## Getting started

The renderer needs to know where to fetch sprite assets. Call `configure()` once at startup before
creating any sprite. 

A full working browser setup lives in[`example/index.html`](example/index.html).

### Browser

```ts
import { configure, Look, DofusSprite } from 'd3-ts-renderer';

configure({
    strategy: 'url',
    basePath: 'https://your-cdn.example.com/assets/',
});

const canvas = document.querySelector('canvas')!;
const look = Look.fromString('{1|120,2195,3042,3069,3963|1=16777215,...|56}');
const sprite = await DofusSprite.create(look, canvas);

await sprite.prepareAnimation('AnimStatique', 2, true);
sprite.renderFrame(0);
```

That drives `DofusSprite` directly, which is fine for a one-shot render. For
anything interactive — playing an animation, or changing direction, scale or
look — use [`SpritePlayback`](#animation-playback-browser) rather than calling
`prepareAnimation` / `renderFrame` yourself. It owns the render loop, the canvas
resizing and the ordering rules around look changes. Driving the sprite by hand
while a loop is running is where most of the WebGL glitches come from.

### Node — headless rendering

For headless Node rendering, install [`gl`](https://www.npmjs.com/package/gl) and
[`sharp`](https://www.npmjs.com/package/sharp) alongside this package — they
are declared as optional peer dependencies, so browser consumers won't pull
them in:

```bash
npm install git+https://github.com/PyDofus/d3-ts-renderer.git#main gl sharp
```

The `d3-ts-renderer/node` subpath bundles ready-made helpers for the three
pieces Node needs: a headless WebGL1 context, a canvas shim, and a `sharp`-
based image decoder. It also re-exports everything from the main entry, plus
`saveAnimation` for ffmpeg-driven video/image export.

```ts
import { Look, DofusSprite } from 'd3-ts-renderer';
import { configure, decodeImage, createCanvas, saveToPng, saveAnimation } from 'd3-ts-renderer/node';

configure({
    strategy: 'fs',
    basePath: '/var/dofus-assets/',
    decodeImage,
});

const canvas = createCanvas();
const sprite = await DofusSprite.create(
    Look.fromString('{1|120,2195,3042,3069,3963|1=16777215,2=15335424,3=15335424,4=16777215,5=0,6=15335424|56}'),
    canvas,
    { numberFrame: 1 },
);
await sprite.prepareAnimation('AnimStatiqueExplo0_1', 2, true, false, true); //  flipY to get image in the correct orientation
sprite.renderFrame(0);
await saveToPng(canvas, 'test.png');
```

If you need different encoding or a different GL/decoder stack, skip the
subpath and wire up your own `decodeImage` callback plus a duck-typed canvas —
`RendererContext` only uses `canvas.getContext(...)` and
`gl.canvas.{width,height}`.

## Animation playback (browser)

`SpritePlayback` drives a sprite on a `requestAnimationFrame` loop locked to
the animation's native frame rate, and (optionally) schedules its sound events
through Web Audio. 
It also owns the higher-level controls: direction switching, live look swapping, scale changes, and frame/clip capture.

```ts
import { SpritePlayback, Directions } from 'd3-ts-renderer';

const playback = new SpritePlayback();
await playback.play(sprite, {
    animName: 'AnimMarche',          // base name; the direction is appended for you
    direction: Directions.DOWN_RIGHT,
    scale: 2,
    audio: true,                     // needs `enableAudio: true` in configure()
    startFrame: 0,
    onFrame: i => console.log('rendered frame', i),
});

playback.pause();
playback.resume();
playback.toggle();                   // pause/resume, returns the new paused state
playback.toggleMute();               // mute/unmute, returns the new muted state
playback.stop();
```

`play(sprite, options)` resolves `animName` + `direction`, falling back to a static pose when the requested one is missing.
You can also pass name with no `direction` (AnimMarche_2).

### Changing direction, scale, and look without restarting

`setDirection`, `setScale`, and the look-swapping helpers reuse the active
sprite and resume from where they can:

```ts
await playback.setDirection(Directions.DOWN_LEFT);
// resize + redraw the current frame in place
playback.setScale(3);

// mutate the sprite, re-fetching only the parts of the look that changed and resume from the same frame when the base animation is unchanged
await playback.replaceLook(newLook);

// reuse the active sprite if there is one, otherwise build a fresh one
await playback.renderLook(newLook, () => DofusSprite.create(newLook, canvas));
```

Don't change the sprite's look yourself — use `renderLook`.

Colours are the exception: they go straight to the shader, so nothing has to be
rebuilt or re-fetched. Set them on the look directly.

### Capturing the playing sprite

```ts
await playback.capturePng('frame.png');     // current frame → PNG Blob
await playback.captureWebp('walk.webp');     // whole animation → animated WebP
await playback.captureWebm('walk.webm');     // whole animation → WebM (+ audio)
```

Each capture pauses the loop if it was playing, snapshots, then resumes.

## Exporting frames and animations

### Browser

| function                       | output                   | notes                                                                                                              |
|--------------------------------|--------------------------|--------------------------------------------------------------------------------------------------------------------|
| `saveToPng(canvas, filename?)` | PNG `Blob`               | snapshots the current canvas                                                                                       |
| `saveToWebp(sprite, opts)`     | animated WebP `Blob`     | encodes each frame in parallel via `OffscreenCanvas`, muxes a RIFF/WEBP container                                  |
| `saveToWebm(sprite, opts)`     | WebM `Blob` (with audio) | uses WebCodecs + [`mediabunny`](https://www.npmjs.com/package/mediabunny) when available, falls back to `MediaRecorder` |


### Node — `saveAnimation`

Pipes raw RGBA frames and decoded sound events into `ffmpeg`.
Requires `ffmpeg` on the host PATH.

```ts
import { saveAnimation } from 'd3-ts-renderer/node';

await saveAnimation(sprite, {
    animName: 'AnimMarche_2',
    extension: 'mp4',          // 'webm' | 'mp4' | 'webp' | 'gif' — default 'webp'
    outputFolder: 'out',
    scale: 2,
    audio: true,               // needs `enableAudio: true` in configure()
});
```

| extension | codec        | alpha | audio |
|-----------|--------------|-------|-------|
| `webm`    | libvpx       | yes   | yes   |
| `mp4`     | libx264      | no    | yes   |
| `webp`    | libwebp      | yes   | no    |
| `gif`     | gif          | no    | no    |


## Skin-asset rendering

Render an individual graphic or named symbol from skin assets

```ts
sprite.renderSkinAsset(0);                    // by graphic index
sprite.renderSkinAsset(-1, 'symbol_name');    // by symbol name
```

## Map animations

Pass `isMapAnimation: true` to load animated map props (sourced from
`Content/Animations/Props/` rather than `Content/Characters/Bones/`):

```ts
const sprite = await DofusSprite.create(look, canvas, { isMapAnimation: true });
```

## WebGL1 / WebGL2

`RendererContext` prefers WebGL2 and falls back to WebGL1 + extensions when it
isn't available:

| feature                      | WebGL2      | WebGL1 fallback                        |
|------------------------------|-------------|----------------------------------------|
| VAO                          | core        | `OES_vertex_array_object` (optional)   |
| 32-bit element indices       | core        | `OES_element_index_uint` (optional)    |
| `MIN` / `MAX` blend equation | core        | `EXT_blend_minmax` (falls back to ADD) |

Missing extensions degrade gracefully: without VAOs, attribute pointers are
re-bound every draw; without `OES_element_index_uint`, indices are uploaded as
`Uint16Array`; without `EXT_blend_minmax`, `Lighten`/`Darken` collapse to
`ADD`. Shaders are written in GLSL ES 1.00 so the same source compiles under
both contexts.

## Configuration

`configure(config)` accepts a discriminated union:

| strategy | description                                                                                              | runtime       |
|----------|----------------------------------------------------------------------------------------------------------|---------------|
| `url`    | `fetch()` assets from `basePath`                                                                         | browser, node |
| `fs`     | `node:fs/promises` reads assets from `basePath` — only supported by the `d3-ts-renderer/node` entry      | node          |
| `LE`     | live extract — fetch from the local FastAPI dev server, which extracts bones/skins on demand (dev only)  | browser, node |

Config accepts a `decodeImage: (bytes, path) => TextureSource` hook for Node
runtimes where `createImageBitmap` isn't available.

The browser entry (`d3-ts-renderer`) contains **no Node builtins**, so bundlers
never have to externalize `fs`/`path`. In Node, import `configure` from `d3-ts-renderer/node`, not from
`d3-ts-renderer`.

Custom loaders don't need a strategy at all — build one and install it directly:

```ts
import { setLoader } from 'd3-ts-renderer';
setLoader(new MyLoader(basePath));
```

### Optional features

Three optional data sources are **off by default** — a minimal asset dump
(bones, skins, datacenter data) is enough to render. Turn them on individually:

| option            | default | what it enables                                                                                                                                       |
|-------------------|---------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
| `enableVersion`   | `false` | loads `version.json` at startup and appends a global `?t=<BuildDate>` cache-buster to JSON requests                                                    |
| `enableCharacterTable` | `false` | loads `Content/Characters/table.json` and appends a per-asset `?t=<version>` cache-buster to bone/skin/animation URLs                                  |
| `enableAudio`     | `false` | loads the audio library (`Content/Audio/.../audio_manager.json`, falling back to `AudioManagerLibrary.asset`) so sound events can be resolved          |

```ts
configure({
    strategy: 'url',
    basePath: 'https://your-cdn.example.com/assets/',
    enableVersion: true,
    enableCharacterTable: true,
    enableAudio: true,
});
```

`enableVersion` / `enableCharacterTable` only apply to the `url` (and `LE`) loader,
and let a CDN serve assets with long max-age headers while still invalidating
per asset. When off, no `?t=` query string is appended and neither manifest is
requested.

With `enableAudio` off, `AudioManager` resolves no sound events and fetches
nothing — `audio: true` on `SpritePlayback.play()`, `saveToWebm()` and
`saveAnimation()` simply produces silent output.

The `LE` loader subclasses `url` — it points at the FastAPI server shipped in
`live_extract.py`, which extracts the requested bone/skin from a local Dofus
install on the fly. See [Live extract](#live-extract-on-the-fly-dev-only)
below. Audio is not supported in this mode.

### Render cache

Off by default. When on, reuses the GL context, bones and skins already loaded on the same canvas. 

```ts
configure({ strategy: 'fs', basePath, decodeImage, renderCache: true });                    // 2048 MB maxTexture
configure({ strategy: 'fs', basePath, decodeImage, renderCache: { maxTextureMB: 512 } });
```

With `d3-ts-renderer/node` entry, environment variables give the default when `renderCache` is not set.

| variable                   | default | |
|----------------------------|---------|---|
| `D3_RENDERER_CACHE`        | off     | `1` or `true` enables the cache |
| `D3_RENDERER_CACHE_MAX_MB` | `2048`  | max texture memory kept|
  
## Data extraction

The renderer expects assets laid out the way [`pydofus3`](https://github.com/PyDofus/pydofus3)
writes them. Two helpers are documented below:

- **pydofus3** — extracts everything to disk; pair with the `url` or `fs` loader.
- **Live extract** — a small FastAPI server that extracts on demand from a
  local Dofus install; pair with the `LE` loader. Dev-only.

If you'd rather extract bundles by hand, two gotchas to keep in mind:

- textures: keep them as they are in the bundle (vertically flipped); do not
  flip them on export
- datacenter data: process `objectsById`

Both helpers below need [`uv`](https://docs.astral.sh/uv/) (no other Python
setup required). Install it first if you don't already have it:

```bash
# macOS / Linux
curl -LsSf https://astral.sh/uv/install.sh | sh

# Windows
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

### pydofus3

Install the CLI globally:

```bash
uv tool install git+https://git@github.com/PyDofus/pydofus3.git
```

Or with the optional `fpng` extra to speed up PNG export (see the fpng section
of the pydofus3 README for the C++ toolchain requirements):

```bash
uv tool install "git+https://git@github.com/PyDofus/pydofus3.git[fpng]"
```

Always reuse the same `OUTPUT_PATH` for every command — pydofus3 writes each
catalog into the correct subfolder.

Bones and skins (textures default to PNG; pass `--skin-webp` to emit WebP):

```bash
pydofus3 data --no-big-int catalog Bones [DOFUS_PATH] --output [OUTPUT_PATH]
pydofus3 data --no-big-int catalog Skins [DOFUS_PATH] --output [OUTPUT_PATH]
```

As a rough order of magnitude (machine dependent): PNG export ≈ 25 minutes,
WebP export ≈ 2 hours 10.

Datacenter data (bodies, skin slots, sound bones, …):

```bash
pydofus3 data --no-big-int --process-datacenter catalog Data [DOFUS_PATH] --output [OUTPUT_PATH]
```

Audio (optional — needs both the bank events and the `aa` catalog):

```bash
pydofus3 audio [DOFUS_PATH] [OUTPUT_PATH]
pydofus3 data --no-big-int catalog aa [DOFUS_PATH] --output [OUTPUT_PATH]
```

For incremental extracts (only re-process files that changed) see the
`pydofus3 data json` subcommand in the [pydofus3 README](https://github.com/PyDofus/pydofus3)
or `pydofus3 --help`.

### Live extract (on-the-fly, dev only)

`live_extract.py` is a small FastAPI app that extracts bones, skins, and data on
demand from a local Dofus install. Combined with the `LE` loader strategy it
removes the upfront extract step.

Start the server 

```bash
game_path=/path/to/dofus_unity npm run liveExtract
```

`game_path` point at your Dofus install root. You can pass it with .env file if you prefer:


Any FastAPI flag can be forwarded after `--`:

```bash
npm run liveExtract -- --help
npm run liveExtract -- --port 9000
```

Then point the renderer at it:

```ts
configure({
    strategy: 'LE',
    basePath: 'http://127.0.0.1:8000',
});
```

Extracted files are cached under `tpm/` (override with `tpm_path=...`). Audio
is **not** supported in this mode.

## Projects using the lib

These projects use the lib — contact me to be added to the list.

- [skin.souff.fr](https://skin.souff.fr) - Skin Builder
- [E-bou](https://e-bou.fr/) - Discord Bot
- [Dofus Book](https://www.dofusbook.net/fr/) - stuff Builder

## Usage

Please don’t use this library to create another “skinator” or to power Dofus fan sites that lock features behind a paywall.

Aside from those two restrictions, use it however you want.


## Acknowledgements

This project stands on the shoulders of several open-source projects. See [ACKNOWLEDGEMENTS.md](https://github.com/PyDofus/pydofus3/blob/master/ACKNOWLEDGEMENTS.md) for the full list.

### JetBrains IDE — GLSL syntax highlighting

Shader sources in `src/renderer/shaders.ts` are plain template literals. Install
the [GLSL plugin](https://plugins.jetbrains.com/plugin/18470-glsl) to get syntax
highlighting, completion, and error checking inside them — the `// language=GLSL`
comment above each string tells the IDE which injection to apply.

## Roadmap

Not prioritized:
- **Flash filters** — parsed from data but not applied at render time
- **snap shader**
- **live extract** - add audio support
- *texture** add texture format: Desktop WebGL2 → BC7, Desktop WebGL1 → BC3, Mobile → ASTC, Old/unknown → webp
