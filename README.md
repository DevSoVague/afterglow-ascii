# Afterglow

**Living 3D pictures made of text characters, drawn live in your browser.**

![Forest: the cherry at sunset, then the banyan in the morning](media/forest.gif)

| | |
| :---: | :---: |
| ![Silver Lake](media/silver-lake.gif)<br>Silver Lake | ![Cherry tree](media/cherry-tree.gif)<br>Cherry tree |
| ![Aurora](media/aurora.gif)<br>Aurora | ![Bouquet](media/bouquet.gif)<br>Bouquet |
| ![Classic watch](media/classic-watch.gif)<br>Classic watch | ![Soft watch](media/soft-watch.gif)<br>Soft watch |

<p align="center"><img src="media/peonies.gif" alt="Peonies"><br>Peonies</p>

## What it is

Afterglow is a set of living pictures made of text characters. Look closely at a tree and its blossoms are letters. The watches are engraved with text, and the soft watch has the words *escapement*, *balance* and *spring* running across its gears.

Nothing here is a video. The browser builds each picture in 3D and draws it again many times a second, so you can turn it, zoom in, change the wind or move the sun. There is nothing to install and it works offline.

| Picture | What happens |
| --- | --- |
| **Forest** | A cherry or banyan on an island in a Himalayan lake, through a full day and night |
| **Silver Lake** | A broad silver tree by a lake at night. Its leaves fall, pile up and float away |
| **Cherry tree** | Gusts cross the crown and shake petals loose |
| **Classic watch**, **Soft watch** | Loose letters gather into gears, then into a running watch |
| **Peonies**, **Bouquet** | Curved petals covered in type. The bouquet opens and ties its own ribbon |
| **Aurora** | Two folding curtains of light over a lake |
| **Your photo** | Any picture you drop in, rebuilt from moving points |

## Start

Double-click **Start.command** or open **index.html** in Chrome. The live artwork runs locally with WebGL 2. The scenes advance automatically.

Press **2** or open **index.html#tree** to stay with the cherry tree. Press **5** to stay with the aurora, or open **index.html#aurora**. Its sky shader in aurora.js combines two shifting curtains, a star field, ridges and lake reflections over a 16-second cycle. Press **A** to return to the tour.

## How it works

The simplest way to make ASCII art is to take a picture, divide it into a grid and swap each square for a character of similar brightness. That looks flat, because the letters belong to the screen. When the object turns, they flicker in place.

Afterglow does it the other way round for its objects: **the letters belong to the object.** A letter on a watch gear is part of the gear. It turns, tilts, catches the light and passes behind other parts.

```mermaid
flowchart LR
  A[Shape<br>petals, branches, gears] --> B[Motion<br>wind, springs, gears]
  B --> C[Letters<br>fixed to the surface]
  C --> D[Light<br>sun, sky, shadow]
  D --> E[Reflections<br>and fog]
  E --> F[Glow, color<br>and pointer]
  F --> G[Screen]
```

1. **Shape.** Code generates every petal, branch and gear. There are no 3D model files.
2. **Motion.** Wind bends the branches, gears drive each other, and leaves fall and settle.
3. **Letters.** Text is laid along each surface at an even size, measured on the surface itself.
4. **Light.** Each point is lit according to its angle, its shadow and the sky around it.
5. **Reflections and fog.** Used in Silver Lake and Forest.
6. **Finish.** Bloom, light streaks, color settings and the ripple from your click.

Water, mountains, the aurora and photographs have no fixed surface to write on. They use the screen grid instead.

| File | Job |
| --- | --- |
| scenes.js | Shapes and timing of the flowers, cherry tree and watches |
| lettering.js | The texts and how they are laid on a surface |
| space.js | Camera, light and depth for those scenes |
| aurora.js, photos.js | The aurora, and photographs turned into points |
| lake-tree.js, lake-tree-render.js | Tree growth, wind, falling leaves and the lake |
| forest.js, forest-render.js | Island, mountains and forest, and the light of a full day |
| glyphs.js | Screen-grid characters, bloom, streaks and color |
| controls.js, live.js | Control panel, presets, mouse, keyboard and the main loop |

## Controls

The panel on the right has every setting. Press **H** or **Hide** to put it away.

- **Image** picks one picture and stays there. **Next image** moves on by one. **Auto-play images** runs the tour.
- Sliders run from −400% to +400%. 0% is the original look. You can also type a number. The ↺ button resets one slider and **Reset look** resets every slider except time per image and render resolution.
- For strengths such as bloom, −100% is off and lower values invert the effect. For animation speed, lower values play backward.
- For sizes and ASCII density, −400% is one fifth of the original and +400% is five times.
- For amounts such as stars and falling leaves, −400% is none.
- Time of day moves in minutes, up to 12 hours either way.
- Hue and spin use degrees up to ±180. Streak angle goes up to ±90.
- **Own settings for each image** is on by default. Every image then keeps its own look automatically. Turn it off to use one look for all of them. Turning it back on brings the separate looks back.
- **Presets** store a look under a name. **Save as new** adds another one, and an image can have as many as you like. The name is optional. **Update** saves your changes into the chosen preset and **Delete** removes it. Choose a preset from the list to use it on any image. In Forest a preset also keeps the hour.
- Frame rate, render resolution and time per image are shared and never change with an image or preset.
- **Frame rate** caps the drawing speed. The line under it shows the measured rate and size. Render resolution stops at 16 million pixels.
- A dimmed slider has no effect on the current image, or its switch is off.

The page remembers settings and presets in this browser. Clearing Chrome's site data removes them. The sliders and their multipliers are defined in controls.js.

## Silver Lake

Press **0** or open **index.html#silver-lake**. A broad tree stands on a bank beside a lake.

- Leaves fall in gusts and slowly cover the ground. The wind rolls them along and off into the lake, where they float away.
- **Let leaves pile into mounds** raises the ground wherever more leaves land than the wind removes. Raise **Falling leaves** or lower **Wind on the ground** to grow them faster. The line under the sliders counts leaves on the ground, falling and blown away.
- **Restart** clears the ground. Switching images keeps it.
- **Tree shape** grows a different tree for each number.

lake-tree.js holds the wind, tree growth and leaf simulation. lake-tree-render.js draws them. Every branch is a damped spring carried by its parent. The lake is a JONSWAP wave spectrum turned into a surface by a 256 × 256 FFT on the graphics card. Reflections are traced through the finished picture, so parts of the tree outside the view or hidden behind something leave gaps.

## Forest

Press **W** or open **index.html#forest**. The tree stands on a small island at one focus of an elliptical lake. Deodar, blue pine, larch, oak, rhododendron, birch, maple and wild cherry cover the shore. Mountains close three sides and the fourth is open.

- **Himalayan colors** switches between the full palette and the usual lavender and white.
- **Banyan tree** replaces the cherry with a banyan and its aerial roots.
- **Let time pass** runs the day. A full day takes about 22 minutes, slower around sunrise and sunset and faster at night. **Time of day** jumps to any hour. The clock and wind are shown at the top of the section.
- **Wind direction** turns the wind. **Changes in the wind** sets how much it wanders and rests on its own. Waves follow after a few seconds. In calm air only small ripples remain.
- Displacement, shadow softness, light through leaves, mirror reflection, moving ripples, fog, sun rays, golden hour, Rayleigh scattering and light from the sky each have a slider.

forest.js builds the island, lake, mountains and trees. forest-render.js draws them. The sky is computed from Rayleigh and Mie scattering and also lights the scene. Fog is marched through the tree and mountain shadows, which produces the sun rays. The lake reflects a second, mirrored drawing of the world. Puddles on the island use traced reflections like Silver Lake.

## Build a photograph

Drop a JPEG, PNG or WebP onto the artwork, paste an image, or press **O**. The photo assembles from moving points over about nine seconds. Press **R** to replay. Press **P** to see the individual points. Drag gently to inspect the depth, then double-click to reset.

Press **C** to preview the camera. Press **C** again or click to capture. Escape cancels the preview. Capture and cancellation both release the camera. Chrome may ask for camera access.

For stronger depth, load the photo, press **D** and select a matching grayscale depth PNG. You can also drop both files together using names such as `garden.jpg` and `garden.depth.png`. White is near and black is far. Use **I** to reverse the map. The photo stays in memory until you replace it or close the page.

| Input | Effect |
| --- | --- |
| Move | Bend and illuminate nearby letters |
| Click or tap | Release a wave and sparks |
| Drag horizontally or vertically | Orbit the subject or look around under the aurora |
| Scroll | Zoom toward the pointer |
| Double-click | Reset the view |
| 1, 2, 4, 5 | Stay on peonies, cherry tree, bouquet or aurora |
| 7 | Return to the loaded photo |
| 8 | Classic watch with eight gears and the original assembly (index.html#classic-watch) |
| 9 | Soft watch with the six-gear movement (index.html#soft-watch) |
| 0 | Silver Lake |
| W | Forest |
| [ and ] | Decrease or increase photo depth |
| H | Show or hide the control panel |
| P | Switch between ASCII and the underlying render |
| B and S | Toggle bloom and light streaks independently |
| R | Restart the current assembly or animation |
| Left and right arrows | Move between scenes and stay there |
| A | Toggle automatic scene changes |
| Space | Pause or resume scene motion |
| F | Toggle full screen |
| + and − | Enlarge or shrink the characters |

## Local depth model and agent integration

By default photos.js estimates relief from blurred brightness, central position and height in the frame. This can place bright distant objects in front. A supplied map controls depth directly. Both paths reconstruct the visible side of the photograph. Large rotations reveal gaps where the camera could not see behind a foreground subject.

An agent can add a local adapter script after photos.js in index.html. Register an async function with `window.Afterglow.setDepthProvider(provider)`. The function receives the original image File or Blob and returns a Blob containing a grayscale PNG aligned with the upright photo. The browser samples the red channel as an 8-bit depth value. A manually selected map takes precedence. Pass null to clear the provider. The default player makes no network requests.

An agent that already has both images can call `await window.Afterglow.loadPhoto(photoBlob, depthBlob)` and `window.Afterglow.replay()`. The latest import wins if multiple jobs finish out of order. A provider failure falls back to the built-in estimate. No model is bundled.

The point cloud uses up to 780 samples along its longest axis. Each point carries image coordinates, depth, contour strength, color, timing and motion seeds. The vertex shader adjusts the lateral position for perspective so the front view preserves the source proportions. Edge strands and point movement continue after assembly.

## The math

These are the formulas the code uses. You don't need them to enjoy or change the art.

### Choosing a character

For screen-grid characters, 21 symbols are sorted from empty to dense. The brightness $v$, from 0 to 1, picks one:

```math
i = \left\lfloor 20\,v^{0.69} + \varepsilon + \tfrac12 \right\rfloor
```

The power lifts dark tones, so faint detail still gets a character. The small offset $\varepsilon$ varies from cell to cell and prevents flat areas from repeating one symbol.

### Branches in the wind

In Silver Lake and Forest, every branch is a damped spring carried by the branch it grows from. $\boldsymbol\theta$ is how far it has turned, $\mathbf h$ its direction and $\mathbf a$ the wind at its tip:

```math
\ddot{\boldsymbol\theta} = \omega^2\left(k\,\mathbf h \times \mathbf a - \boldsymbol\theta\right) - 2\zeta\omega\,\dot{\boldsymbol\theta},
\qquad \omega = 2\pi f
```

Thick limbs swing slowly and barely move ($f$ around 0.4 Hz). Twigs are quick and loose ($f$ around 1.9 Hz). That difference is most of what makes the tree look alive.

The wind is a sum of waves that travel across the tree. A slow swell moves everything, while $P$ switches gusts and flurries on and off:

```math
a = 0.03 + 0.12\,S + P\,(0.12 + 0.15\,G + 0.06\,F)
```

Fallen leaves are tracked one by one. A pile steeper than a slope of 0.42, about 23°, slides until it is stable.

### Watch gears

Two meshed gears turn in opposite directions, at speeds set by their numbers of teeth:

```math
\omega_{n+1} = -\,\omega_n\,\frac{N_n}{N_{n+1}}
```

### Lake waves

The lake uses the JONSWAP spectrum, measured in the North Sea. Here $g$ is gravity. The formula says how much energy each wave frequency has when wind blows over water:

```math
S(\omega) \propto \frac{g^2}{\omega^5}
\exp\!\left[-\frac54\left(\frac{\omega_p}{\omega}\right)^4\right]
3.3^{\,\exp\left[-\frac{(\omega-\omega_p)^2}{2\sigma^2\omega_p^2}\right]},
\qquad \omega = \sqrt{g\,k}
```

In Forest, stronger wind makes longer waves, and energy is spread around the wind's direction by the angle $\phi$ between wave and wind:

```math
D(\phi) \propto \cos^8\!\left(\tfrac{\phi}{2}\right) + 0.018
```

So waves run with the wind, and turn when it turns. Each wave then moves on its own, and the surface height is the sum of them all:

```math
\eta(\mathbf x,t) = \sum_{\mathbf k} \left[h_0(\mathbf k)\,e^{-i\omega t} + h_0^*(-\mathbf k)\,e^{i\omega t}\right] e^{i\mathbf k\cdot\mathbf x}
```

That is 65,536 waves. A **fast Fourier transform** adds them in 16 short passes on the graphics card.

### Sky and sunset

Air scatters blue light more than red. The amounts per meter used for red, green and blue are:

```math
\beta_R = (5.8,\ 13.5,\ 33.1)\times 10^{-6}, \qquad \beta_R \propto \lambda^{-4}
```

Light that survives a path through air is

```math
T = \exp\!\left(-\int \beta(s)\,ds\right)
```

At noon the path is short, so sunlight is white and the sky is blue. At sunset it is much longer, the blue is gone and gold remains. The sunset color is not painted in. It follows from this formula, and the **Golden hour warmth** slider adds a little more on top.

How much light turns toward your eye depends on the angle to the sun, with $\mu = \cos\theta$. Air uses the first formula. Haze uses the second, with $g = 0.76$, which makes the glow around the sun:

```math
p_R = \frac{3}{16\pi}(1+\mu^2), \qquad
p_M = \frac{3}{8\pi}\,\frac{(1-g^2)(1+\mu^2)}{(2+g^2)(1+g^2-2g\mu)^{3/2}}
```

The finished sky then lights the whole scene.

### Fog and sun rays

Each line of sight is walked in 46 steps. A step adds the light $L_i$ that reaches the fog there, and dims everything behind it:

```math
L = \sum_i T_i\left(1 - e^{-\sigma_i \Delta s_i}\right) L_i, \qquad
T_{i+1} = T_i\,e^{-\sigma_i \Delta s_i}
```

$L_i$ is dark wherever the tree, a mountain or a cloud blocks the sun. Those dark lanes between bright ones are the sun rays.

### Light through leaves

Light fades with the depth $d$ of leaves it has crossed. One part fades quickly and one slowly, which gives the crown a bright edge and a warm inside:

```math
I(d) = 0.62\,e^{-d/75} + 0.38\,e^{-d/330}
```

Shadows soften in a similar spirit. The blur grows with the distance between the leaf that casts the shadow and the ground that receives it.

### Reflections

A ray $\mathbf d$ bounces off water with normal $\mathbf n$. Water mirrors weakly when you look down and strongly at a flat angle:

```math
\mathbf r = \mathbf d - 2(\mathbf d\cdot\mathbf n)\,\mathbf n, \qquad
F = 0.025 + 0.975\,(1-\cos\theta)^5
```

Forest's lake looks that ray up in a second picture of the world drawn upside down. Puddles, and all of Silver Lake, follow the ray through the finished picture instead, which leaves the slightly broken look.

### The island

The lake is an ellipse with half axes $a = 4200$ and $b = 3300$. The tree stands at a focus, not at the center:

```math
c = \sqrt{a^2 - b^2} \approx 2598
```

### Aurora

Each line of sight crosses 42 layers of the curtains. A curtain is brightest at its center $x_c$ and fades to both sides over a width $s$. The total $L$ is then compressed so it glows without burning out:

```math
\rho = \exp\!\left[-5.5\left(\frac{x-x_c}{s}\right)^2\right], \qquad
C = 1 - e^{-2.18\,L}
```

### Photo depth

A single photo has no depth, so it is guessed. Here $r$ is the distance from the middle of the picture, $b$ its blurred brightness and $v$ how low the point is:

```math
z = 0.15 + 0.39\,e^{-6r^2} + 0.35\,b + 0.1\,v
```

### Final color

A filmic curve keeps Forest's bright sky and dark water visible together:

```math
f(x) = \frac{x\,(2.51x + 0.03)}{x\,(2.43x + 0.59) + 0.14}
```

## Credits

The peonies adapt techniques from luminous_peonies.py by diamondart.dev.

Further reading: [Character shape and contrast in ASCII rendering](https://alexharri.com/blog/ascii-rendering)
