# Simulator source

These files build `docs/index.html`, a single page with no dependencies. You need Node.js,
but there are no packages to install.

```bash
node simulator/build.mjs                  # writes docs/index.html
python -m pytest tests/test_simulator.py  # checks the maths and that the page is up to date
```

Edit the files here, never `docs/index.html`. Commit the rebuilt page with your change, or
the test that compares them will fail.

## Files

| File | Contents |
|---|---|
| `page.html` | The page layout. `%NAME%` marks where the build inserts each part |
| `style.css` | Layout, theme colours and the material colours of the machine |
| `engine.js` | The maths: probabilities, random beams and confidence intervals. It never touches the page |
| `app.js` | Controls, running tests, animation timing and the charts |
| `scene.mjs` | The parts of the machine that never move. Drawn once, at build time |
| `live.mjs` | The parts that move: girder, deck, truck, needle, knobs, button and ripples. Drawn in the browser |
| `build.mjs` | Puts everything together |
| `kit/` | Two unmodified files from the Anatomy isometric drawing kit, with its MIT licence |

## How the drawing works

Positions are `[x, y, z]`: x runs along the span, y comes toward the viewer and z points up.
The top of the bench is `z = 0`. Sizes that the fixed and moving parts share, such as the
span and the road height, are in `RIG` in `scene.mjs`.

SVG has no depth, so **later parts cover earlier ones**. `page.html` draws from back to front:
load frame, river and left bank, girder, deck, truck, near rail, right bank, console.

Each group of parts has a material class such as `m-violet`. To recolour one, change its `--m`
value in `style.css`; the shading and outlines follow. The girder, deck and truck match the
colours of strength, dead load and live load in the charts, so change those together.

## What the animation shows

One test draws a random strength, dead load and live load from `engine.js`. As the truck
crosses, the gauge shows

    (dead + live × (1 − distance from midspan ÷ half span)) ÷ capacity

This is the bending moment at midspan as a share of the beam's strength. The beam breaks when
it reaches 100%, which can be before the truck gets to the middle. The bending is exaggerated
and the fall is only for show.

## Common changes

- **A design preset:** edit `DESIGNS` in `engine.js` and the matching beam in
  `bridge_risk/model.py`. A test checks that they agree.
- **A slider's range:** edit `min`, `max` and `step` in `page.html`. The knob follows, and the
  tests check the maths at the new limits.
- **The maths:** edit `engine.js`. The tests compare it with `bridge_risk` and SciPy.
