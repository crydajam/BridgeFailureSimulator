# Will this bridge fail?

Two bridge beams have the same safety factor, 1.6. One is about 20,000 times more
likely to fail than the other. This project uses probability to show why.

![Demand and capacity for two designs with the same safety factor](figures/same_safety_factor.png)

| Design at safety factor 1.6 | Strength CoV | Live load CoV | P(fail), normal | P(fail), lognormal |
|---|---|---|---|---|
| A, tight control | 5% | 15% | 0.0000016 | 0.000023 |
| Baseline | 8% | 25% | 0.0017 | 0.0049 |
| B, loose control | 15% | 35% | 0.033 | 0.036 |

CoV is the standard deviation divided by the mean. B fails 20,763 times as often as
A with normal inputs and 1,583 times as often with lognormal inputs.

## Try it

Open `docs/index.html` in a browser for the interactive simulator. It needs no install.

To run the code:

```bash
pip install -r requirements.txt
python run_experiments.py   # rebuilds every figure and results.json
python -m pytest            # runs the tests
```

## What's here

| Path | Contents |
|---|---|
| `docs/index.html` | Interactive simulator, in one file with no dependencies |
| `REPORT.md` | Method, results and limitations |
| `STUDY_GUIDE.md` | Questions you may be asked, with answers |
| `bridge_risk/` | The beam model and four ways to find the failure probability |
| `run_experiments.py` | Every number and figure in the report |
| `simulator/` | Source for the simulator: the drawing, its moving parts and the page |
| `tests/` | Checks against hand calculations, integration and SciPy |

The simulator has its own copy of the maths in JavaScript. `tests/test_simulator.py` checks
it against the Python version, and is skipped if Node.js isn't installed.

`docs/index.html` is generated. To change it, edit the files in `simulator/` and run
`node simulator/build.mjs`. The isometric drawing uses the MIT-licensed Anatomy kit, copied
into `simulator/kit/`.

The input values are illustrative. Don't use this to design a real structure.
