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

## Run it in a terminal

![The terminal version, showing a beam that has just broken](docs/terminal.png)

Nothing is installed, and everything it used is deleted when you quit. On Linux and macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/crydajam/BridgeFailureSimulator/main/bridge.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://raw.githubusercontent.com/crydajam/BridgeFailureSimulator/main/bridge.ps1 | iex
```

Each file is the whole app, so you can read it first, or keep a copy and run it offline with
`sh bridge.sh` or `powershell -ExecutionPolicy Bypass -File bridge.ps1`. Offline, it needs Node, Bun
or Deno on your computer.

It uses Node, Bun or Deno if you have one. If not, it borrows a 2 MB runtime until you quit. The
**System** screen shows exactly what it used. [How it works](tui/README.md).

| Screen | What it does |
|---|---|
| Bench | Change a beam, drive a truck over it, and test up to 100 million more |
| Charts | See where load and strength overlap, and testing close in on the true risk |
| Factor | Find the safety factor that makes a beam as safe as you want |
| Guess | Pick the safer of two beams. The bigger safety factor isn't always right |
| System | See what the app found, borrowed and will delete |

## Run the code

You need Python 3.11 or newer.

```bash
pip install -r requirements.txt
python run_experiments.py   # rebuilds every figure and results.json
python -m pytest            # runs the tests
```

Or open the repository in a GitHub Codespace, which sets up Python 3.13, Node.js 22 and the
packages for you.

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
| `bridge.sh`, `bridge.ps1` | The terminal version, built from `tui/` |
| `tui/` | The terminal version's source, with [its own guide](tui/README.md) |
| `tests/` | Checks against hand calculations, integration and SciPy |

## Tests

`tests/test_reliability.py` checks the Python methods against answers worked out separately.
`tests/test_simulator.py` runs the simulator's JavaScript maths in Node.js and compares it
with the Python version. It also checks that `docs/index.html` matches its source. Tests that
need Node.js are skipped if it isn't installed. `tests/test_tui.py` runs the terminal version in real
sessions, ends them in every way it can, and checks that no files are left.

## Limits, licence and credits

The input values are illustrative. Don't use this to design a real structure. `REPORT.md`
lists what the model leaves out.

This project is under the [MIT licence](LICENSE). The isometric drawing uses the Anatomy kit,
copyright 2026 Ryan, under [its own MIT licence](simulator/kit/LICENSE).
