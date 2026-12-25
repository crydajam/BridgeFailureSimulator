# Study guide

Try to answer each question before reading the answer.

**Why isn't the safety factor enough?**
It only uses averages. Failure depends on how much the load and strength distributions
overlap, which also depends on their spread.

**Can you derive the exact answer for the baseline?**
Mean of $g$: $768 - 480 = 288$ kN·m. Standard deviations are $0.08 \times 768 = 61.4$ for
strength, $0.10 \times 180 = 18$ for dead load and $0.25 \times 300 = 75$ for live load.
Variances of independent variables add, so
$\sigma_g = \sqrt{61.4^2 + 18^2 + 75^2} = 98.6$.
Then $\beta = 288 / 98.6 = 2.92$ and $P(\text{fail}) = \Phi(-2.92) \approx 0.0017$.

**We subtract the load, so why add its variance?**
$\text{Var}(aX + bY) = a^2\text{Var}(X) + b^2\text{Var}(Y)$ for independent variables.
The minus sign is squared away.

**Where does the binomial distribution appear?**
Each simulated beam is a Bernoulli trial that fails with probability $p$. The number of
failures in $n$ beams is Binomial$(n, p)$, so the standard error of $\hat p$ is
$\sqrt{p(1-p)/n}$.

**What does the 95% confidence interval mean?**
If we repeated the whole simulation many times, at least about 95% of the intervals would
contain the true $p$. It is not a 95% probability about one particular interval.

**Why does Design A need so many samples?**
The relative standard error is about $1/\sqrt{np}$. For 10% we need $np \approx 100$
failures. With $p = 0.0000016$, that takes about 62.5 million beams.

**You saw zero failures. Is the beam safe?**
Not necessarily. After zero failures in $n$ trials, a one-sided 95% upper bound on $p$ is
about $3/n$ (the rule of three).

**How can importance sampling be fair if it aims at failures?**
Each sample is weighted by how likely it was under the original distribution divided by
how likely it was under the shifted one. The weights cancel the bias exactly on average.

**Why use the lognormal?**
Strengths and loads can't be negative, and a lognormal is always positive. It also has a
heavier upper tail, which makes extreme loads more likely.

## Predict, then test in the simulator

1. Halve the live load CoV, or halve the strength CoV. Which helps the baseline more?
2. Double the dead load CoV. Does the failure probability change much?
3. Start with Design B and raise the safety factor to 2. Is it as safe as Design A yet?

<details>
<summary>Answers (exact, normal inputs)</summary>

The baseline starts at 0.0017.

1. Live load. Halving its CoV gives 0.000052, and halving the strength CoV gives 0.00026.
2. Only a little. It rises to 0.0027.
3. No. It is 0.0037, still about 2,300 times Design A's 0.0000016.

</details>
