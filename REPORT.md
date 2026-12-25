# Same safety factor, different risk

## Summary

A safety factor compares average strength with average load, so it ignores how much
either one varies. We simulated a steel bridge beam with random strength and random
loads. At the same safety factor of 1.6, the failure probability ranged from 0.0000016
to 0.033 depending only on the variability of the inputs.

## Model

The beam is simply supported with span $L = 12$ m. It carries a uniform dead load $w$
and a live load $P$ at midspan. It fails when bending demand exceeds capacity:

$$g = R - S = F_y Z - \left(\frac{wL^2}{8} + \frac{PL}{4}\right) < 0$$

| Variable | Mean | CoV: A | CoV: baseline | CoV: B |
|---|---|---|---|---|
| Steel strength $F_y$ | 280 MPa | 5% | 8% | 15% |
| Dead load $w$ | 10 kN/m | 10% | 10% | 10% |
| Live load $P$ | 100 kN | 15% | 25% | 35% |

The three variables are independent. Mean demand is $180 + 300 = 480$ kN·m. The section
modulus $Z$ is chosen so that mean capacity is $1.6 \times 480 = 768$ kN·m in every design.

## Methods

**Exact, for normal inputs.** $g$ is a linear combination of independent normals, so it
is normal too. With $\beta = \mu_g / \sigma_g$, the failure probability is $\Phi(-\beta)$.
For the baseline, $\beta = 288 / 98.6 = 2.92$.

**Monte Carlo.** Draw a million random beams and count failures. The count is binomial,
so the 95% interval is the Clopper-Pearson interval.

**Importance sampling.** Draw samples around the most likely failure point, where about
half of them fail, then reweight each one so the estimate stays unbiased.

**Numerical integration.** This gives a reference answer for lognormal inputs, which
have no closed form.

## Results

### 1. Variability drives the risk

| Design | Exact | Monte Carlo, n = 1,000,000 (95% interval) | Importance sampling, n = 100,000 (95% interval) |
|---|---|---|---|
| A | 1.600e-6 | 2.0e-6 (0.24e-6 to 7.2e-6) | 1.612e-6 (1.589e-6 to 1.635e-6) |
| Baseline | 1.747e-3 | 1.709e-3 (1.629e-3 to 1.792e-3) | 1.741e-3 (1.721e-3 to 1.760e-3) |
| B | 3.322e-2 | 3.333e-2 (3.298e-2 to 3.369e-2) | 3.317e-2 (3.287e-2 to 3.348e-2) |

All values use normal inputs. Every interval contains the exact answer.

![Failure probability against safety factor](figures/safety_factor_sweep.png)

Design B would need a safety factor of 3.94 to be as safe as A is at 1.6. Adding steel
also has a limit: with normal inputs, $\beta$ can never exceed $1/\text{CoV}(F_y)$, which
is 6.67 for B, because a bigger beam scales up the strength uncertainty as well.

### 2. Rare failures are hard to simulate

![Monte Carlo convergence](figures/convergence.png)

Monte Carlo error shrinks like $1/\sqrt{n}$. Over 200 repeated runs, the typical relative
error for the baseline fell from 77% at 1,000 samples to 2.5% at 1,000,000.

A 10% relative standard error takes about 2,900 samples for B, 57,000 for the baseline
and 62.5 million for A. In 400 runs of 20,000 samples each, 393 runs of Design A saw no
failures at all. That does not mean its failure probability is zero.

### 3. The distribution matters most in the tails

![Normal and lognormal failure probabilities](figures/distribution_choice.png)

Switching from normal to lognormal, with the same means and CoVs, multiplies the failure
probability by 14 for A, 2.8 for the baseline and 1.1 for B. The safest design is the
most sensitive because its failures happen furthest into the tail.

### 4. What to control first

![Share of uncertainty by variable](figures/importance_factors.png)

For the baseline with normal inputs, live load contributes 58% of the variance of $g$,
steel strength 39% and dead load 3%. Measuring the dead load more precisely would barely
help. In Design B, steel strength is the largest source, at 54%.

## Checks

- Importance sampling intervals contained the exact answer in 94% to 95% of 400 runs.
- Two separately written numerical integrations agreed on the lognormal results.
- The test suite also checks the beam formulas, intervals and edge cases.
- The browser simulator matched the Python code to within one part in a million, for
  probabilities above 1e-8, at 57 slider settings with each distribution.

## Limitations

- The means and CoVs are illustrative, not taken from a design code or measured data.
- Only midspan bending is modelled, not shear, deflection, fatigue or corrosion.
- The variables are assumed independent, and each beam faces one load rather than years
  of traffic. These are not annual failure probabilities.
- A normal distribution allows negative loads and strengths. The lognormal does not.
- The smallest probabilities depend on tail shapes that real data can rarely confirm.
