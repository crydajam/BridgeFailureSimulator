# Will this bridge fail?

Two bridge beams have the same safety factor, 1.6. One is about 20,000 times more
likely to fail than the other. This project uses probability to show why.

![The interactive simulator, showing a beam that has just broken](docs/simulator.png)

| Design at safety factor 1.6 | Strength CoV | Live load CoV | P(fail), normal | P(fail), lognormal |
|---|---|---|---|---|
| A, tight control | 5% | 15% | 0.0000016 | 0.000023 |
| Baseline | 8% | 25% | 0.0017 | 0.0049 |
| B, loose control | 15% | 35% | 0.033 | 0.036 |

CoV is the standard deviation divided by the mean. B fails 20,763 times as often as
A with normal inputs and 1,583 times as often with lognormal inputs. The curves show the
reason: both beams have the same averages, but B's load and strength overlap far more.

![Demand and capacity for two designs with the same safety factor](figures/same_safety_factor.png)

## Try the simulator

Download the repository and open `docs/index.html` in a browser. It is one file, needs no
install and works offline. Change the settings with the sliders or the knobs on the machine,
then test random beams to see how many break.

## Run the code

You need Python 3.11 or newer.

```bash
pip install -r requirements.txt
python run_experiments.py   # rebuilds every figure and results.json
python -m pytest            # runs the tests
```

To analyse a beam of your own:

```python
from bridge_risk import BASELINE, exact_normal, importance_sampling

beam = BASELINE.with_(sf=2.0, p_cov=0.30)       # safety factor 2, live load CoV 30%
beta, pf = exact_normal(beam)                   # closed form, normal inputs only
print(f"{pf:.2g}")                              # 3e-05

est = importance_sampling(beam.with_(dist="lognormal"))
print(f"{est.pf:.2g} ({est.lo:.2g} to {est.hi:.2g})")   # 0.0007 (0.00069 to 0.00071)
```

| Function | What it gives | Works for |
|---|---|---|
| `exact_normal` | Reliability index and exact failure probability | Normal inputs |
| `monte_carlo` | Estimate from counting failures, with a 95% interval | Any beam, but slow for rare failures |
| `importance_sampling` | Estimate from samples aimed at failures, with a 95% interval | Any beam, including rare failures |
| `form` | Reliability index and most likely failure point | Exact for normal, approximate for lognormal |
| `importance_factors` | Share of the uncertainty due to each input | Same as `form` |

## What's here

| Path | Contents |
|---|---|
| `REPORT.md` | Method, results and limitations |
| `STUDY_GUIDE.md` | Questions you may be asked, with answers |
| `bridge_risk/` | The beam model (`model.py`) and the methods above (`reliability.py`) |
| `run_experiments.py` | Every number and figure in the report |
| `results.json`, `figures/` | Output of `run_experiments.py` |
| `docs/index.html` | The simulator, built from `simulator/` |
| `simulator/` | The simulator's source, with [its own guide](simulator/README.md) |
| `tests/` | Checks against hand calculations, integration and SciPy |

## Tests

`tests/test_reliability.py` checks the Python methods against answers worked out separately.
`tests/test_simulator.py` runs the simulator's JavaScript maths in Node.js and compares it
with the Python version. It also checks that `docs/index.html` matches its source. Tests that
need Node.js are skipped if it isn't installed.

## Limits and credits

The input values are illustrative. Don't use this to design a real structure. `REPORT.md`
lists what the model leaves out.

The isometric drawing uses the Anatomy kit, copyright 2026 Ryan, under the
[MIT licence](simulator/kit/LICENSE).
