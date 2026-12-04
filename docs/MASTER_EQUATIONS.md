# Master Equation Reference: BWRX-300 Reactor Shift Studio

Every equation in the retained simulator engine, with what it is used for and where it lives in the code.

- Physics engine: `public/reactor/js/model.js`
- Display-derived formulas: `public/reactor/js/views.js`, `public/reactor/js/ui.js`
- Scenario pass/fail and clock: `src/simulator/scenarios.ts`

**Conventions.** `S.x` is simulator state. `dt` is the step in simulated seconds. `clamp(x,a,b) = max(a, min(b, x))`. Thermal powers are in MW (MWt unless noted). Temperatures are in °C and pressures in MPa. Level and power use percent or fraction as noted. This is a **teaching model**: it is not a licensed plant simulator, and several constants are tuned for gameplay rather than taken from the BWRX-300 design.

---

## 0. Constants (`C` in model.js)

| Symbol | Value | Meaning / use |
|---|---|---|
| MWT | 870 MWt | Rated thermal power; converts fractional power to MW |
| MWE | 300 MWe | Rated electrical output |
| ETA | 0.348 | Thermal-to-electric efficiency (300/870 ≈ 0.345) |
| CTH | 45 MJ/°C | Lumped heat capacity of the vessel and coolant (**sets how fast the plant heats**) |
| LOSS | 0.06 MW/°C | Heat-loss coefficient to ambient above 30 °C |
| PSET | 7.2 MPa | Turbine pressure-control setpoint |
| P_BYP | 7.45 MPa | Bypass valves begin opening |
| P_IC | 8.0 MPa | Isolation condenser auto-open |
| P_SCRAM | 8.3 MPa | High-pressure trip |
| P_SRV / reseat | 8.6 / 8.0 MPa | Relief valve lift / reseat |
| P_SYNC | 6.3 MPa | Turbine rolls and syncs to the grid |
| P_OK | 6.8 MPa | "Operating pressure reached" |
| TURB_MAX | 900 MWt | Turbine steam-demand cap |
| QB_MAX | 200 MWt | Bypass capacity at full condenser |
| IC_MAX | 70 MWt | Isolation condenser capacity |
| KP, KT | 0.12, 0.10 | Power and temperature feedback gains |
| WORTH | 0.6 | Control-rod reactivity worth |
| RC | 0.30 | Critical rod position |
| ROD_RATE | 0.05 /s | Rod speed (a full stroke takes 20 s) |
| NSRC | 0.002 | Source-range floor (0.2 % power) |
| HEAT_LIM | 150 | Heat-up-rate limit. **The code comment says °C/min; the UI text says °C/h.** `S.rate` is computed per minute. |
| TOL | 12 MWe | Grid-following tolerance |
| LVL_ALARM / SCRAM / FUEL | 85 / 62 / 35 % | Level alarm, trip, and fuel-damage thresholds |
| N_SCRAM | 1.12 | High-power trip (112 %) |
| CPOOL | 3000 | Suppression pool thermal capacity |
| PC_ALARM / VENT / FAIL | 300 / 400 / 600 kPa | Containment pressure thresholds |

---

## 1. Time integration (`ui.js` `frame()`)

```
acc += min(0.5, (t_now − t_last)/1000 × simSpeed)
while acc ≥ 0.05:  step(S, 0.05);  acc −= 0.05
```

- **Use:** fixed-step simulation clock. Each real second contributes `simSpeed` simulated seconds, and the physics always advances in 0.05 s steps.
- The per-frame cap of 0.5 s means that below about 2 fps at 1x the simulation runs slower than the wall clock.
- A second `setInterval` (250 ms) repeats the same stepping while the tab is hidden.

---

## 2. Steam properties (`model.js` `psat`; `views.js` `tsat`)

```
psat(T) = P_a + (P_b − P_a)·(T − T_a)/(T_b − T_a)        T_a ≤ T ≤ T_b
```
- **Use:** saturation pressure from a 12-point steam table (20 to 330 °C), linearly interpolated. It sets the vessel pressure `S.p = psat(Tc)`, so pressure is a pure function of core temperature. The same function gives the condenser vacuum.

```
tsat(P):  bisection on psat over [20, 330] °C, 24 iterations
```
- **Use:** inverse lookup for display (condenser steam temperature, turbine exhaust temperature).

---

## 3. Reactor kinetics (`phys`)

### 3.1 Demand and flow cap
```
cap   = 1                        (natural circulation)
      = 0.30 + 0.70·fl           (pump-driven)
nDem  = max(NSRC, min(lever/100, cap))
fl   += (ftgt − fl)·min(1, dt/6)      (core flow lag, τ = 6 s)
```
- **Use:** the operator lever requests a power fraction. Core flow limits the maximum achievable power.

### 3.2 Automatic rod-control signal
```
rc = 0.35 · ln( nDem / max(n, 1e-7) )
rc = clamp(rc, max(−0.12, −0.06/max(n,0.01)), min(0.14, 0.022/max(n,0.01)))
```
- **Use:** a logarithmic "period controller". Rods are driven in proportion to the log of the demand-to-actual power ratio. The clamp limits the startup rate, which is tighter at low power.

### 3.3 Feedback reactivity
```
Tn = clamp((Tc − 30)/258, 0, 1.15)
fb = KP·nLag + KT·Tn + 0.9·boron + 0.003·max(0, 95 − level)
```
- **Use:** negative feedback from power, temperature, dissolved boron (SLC), and low level. *Which physical effect each term stands for (Doppler, moderator, void) is my interpretation. The code only has the coefficients.* `nLag` is the lagged power from 3.5.

### 3.4 Rod motion and reactivity
```
tgt  = 0                                   if scram with rods in
     = rodCmd/100                          if manual rod mode
     = clamp(RC + (rc + fb)/WORTH, 0, 1)   if auto
rod += clamp(tgt − rod, −ins·dt, rRate·dt)     ins = 0.6 /s (scram) or rRate;  rRate = 0.05 (auto) or 0.02 (manual)
ρ    = WORTH·(rod − RC) − fb
```
- **Use:** rod position, with insertion faster than withdrawal. `ρ` is the net reactivity, and it is expressed as an inverse period (1/s).

### 3.5 Neutron population
```
n_new = clamp( n · exp(ρ·dt), 1e-7, 1.5 )          (normal)
n_new = clamp( n · exp(−0.5·dt), … )               (scram: period = 2 s)
nLag += (n − nLag)·dt/8                            (τ = 8 s)
```
- **Use:** exponential power growth or decay, `dn/dt = ρ·n`. This is a one-group exponential, not full point kinetics. **There are no delayed-neutron precursor groups.** The 0.35 gain and the clamps in 3.2 probably stand in for them, but that is my inference and the code doesn't say so.

### 3.6 Decay heat and thermal power
```
h     = max( h·exp(−dt/2000), 0.06·n )
S.pth = (0.94·n + h) · MWT
```
- **Use:** 94 % of power is prompt fission heat and about 6 % is decay heat. After a scram, decay heat falls with a 2000 s time constant, and its floor tracks 6 % of the current power. At full power `pth = (0.94 + 0.06)·870 = 870 MWt`. Xenon is not modelled.

### 3.7 Period (display)
```
dln += ((ln n − ln n_prev)/dt − dln)·min(1, dt/2)
period = 1/dln              (shown if |dln| > 0.004)
ρ_display(mK) = dln · 12    (shown only if |dln| ≥ 0.0005)
```
- **Use:** startup-rate and period meter, and the criticality status text. The factor 12 is a display heuristic (not a derived β_eff conversion).

---

## 4. Vessel heat balance and pressure (`phys`)

```
dTc/dt = ( pth − qt − qb − qic − qsrv − qrcic − qsdc − LOSS·max(Tc − 30, 0) ) / CTH
S.p    = max(0.10, psat(Tc))
S.rate += ((Tc − Tc_prev)/dt · 60 − rate) · min(1, dt/3)        [°C per minute]
```
- **Use:** the core of the plant model. One lumped energy balance sets temperature, and pressure follows from saturation. Heat sources are `pth`. Sinks are turbine steam `qt`, bypass `qb`, isolation condenser `qic`, relief valves `qsrv`, RCIC steam `qrcic`, shutdown cooling `qsdc`, and ambient loss. `S.rate` is the heat-up rate used for scoring and the alarm.

---

## 5. Turbine, bypass, generator, condenser

```
condCap = (offsite AND sea) ? cw/3 : 0               cw = 0…3 pumps
condOK  = condCap ≥ 0.3  AND  vac < 30 kPa
sf      = clamp((p − 0.5)/1.5, 0, 1)                 (low-pressure steam-flow fade-in)
```
- **Use:** whether the condenser can take steam. If `condOK` is false for more than 3 s with `p > 1.5`, the MSIVs close.

```
qt   += (clamp(pth + 450·(p − PSET), 0, TURB_MAX) − qt) · min(1, dt/0.6)
```
- **Use:** turbine steam demand. It follows reactor power plus a pressure-regulation term of 450 MW per MPa above 7.2, with a 0.6 s lag.

```
qbMax = QB_MAX · condCap · (msiv ? 1 : 0)
qbCmd = manual ? byMan/100·qbMax·sf  :  clamp(1200·(p − P_BYP), 0, qbMax)
qb   += (qbCmd − qb) · min(1, dt/0.25)
```
- **Use:** bypass valves dump excess steam to the condenser (a proportional controller, 1200 MW per MPa, 0.25 s lag).

```
mwe += ( ETA · clamp(1 − 0.0045·(vac − 4), 0.75, 1.02) · qt  −  mwe ) · min(1, dt/1.5)
```
- **Use:** electrical output. It is η × steam heat, with a vacuum penalty of 0.45 % per kPa above 4 kPa and a 1.5 s lag.

```
rpm += ( (spin ? 1500 : 0) − rpm ) · min(1, dt/(spin ? 3 : 40))
```
- **Use:** turbine speed. Run-up takes about 3 s and coast-down about 40 s.

```
cwFlow = condCap · 21                      [m³/s]
dTl    = (0.652·qt + qb) / (cwFlow · 4.18) [K lake temperature rise]
tcond  = lakeT + dTl + 6
vacT   = cwFlow>0 ? max(2.5, psat(min(tcond,99))·1000) : 75   [kPa]
vac   += (vacT − vac) · min(1, dt/6)
```
- **Use:** condenser heat rejection `Q = ṁ·cp·ΔT`. The rejected heat is `(1 − ETA)·qt + qb`, and 0.652 = 1 − 0.348. Cooling water has cp = 4.18 MJ/(m³·K). The condenser temperature then sets the vacuum through the steam table.

---

## 6. Passive and active safety systems

| Equation | Use |
|---|---|
| `qic = IC_MAX · clamp((Tc − 120)/60, 0, 1)` when open | Isolation condenser heat removal (opens at p > 8.0 MPa or on scram; ramps in from 120 to 180 °C) |
| `qsrv = min(1200, 125·p)·sf` when lifted (p > 8.6, reseat < 8.0, or ADS) | Relief-valve steam discharge into the suppression pool |
| `qrcic = 6·sf` if RCIC running (needs DC and p > 0.8) | RCIC turbine steam draw |
| `inj = 0.07·[RCIC] + 0.35·[HPCF] + 0.5·[LPCI] + 0.06·[alt]` | Total emergency injection flow (fraction of rated feed) |
| `qrhr = 90 · clamp((pT − 30)/30, 0, 1)` | RHR pool cooling (needs AC and lake water) |
| `qsdc = 70 · clamp((Tc − 30)/60, 0, 1)`, p < 1.2 | Shutdown cooling |
| Auto start: RCIC level < 80 (stop > 98), HPCF level < 72 (stop > 95) | Level-based hysteresis for ECCS |
| `qvent = 150 · clamp((pc − 101)/200, 0, 1)` | Filtered containment vent heat removal |

---

## 7. Suppression pool and containment

```
dpT/dt = ( qsrv + qrcic − qrhr − qvent − 0.5·(pT − 30) ) / CPOOL        (pT clamped 25…160 °C)
pc     = 101 + 6·max(0, pT − 45)                                         [kPa]
release += 0.01·dt        if vent open and pc > 150
```
- **Use:** pool temperature rises from steam discharged by relief valves and RCIC, and falls through RHR, the vent, and a 0.5 MW/°C ambient loss. Containment pressure is a linear function of pool temperature (6 kPa per °C above 45 °C).

---

## 8. Water inventory (`phys`)

```
boil  = Tc > 200 ? max(0, pth − qic − qsdc)/MWT : 0
fwCmd = manual ? fwMan/100·1.3 : clamp(boil + 0.08·(lvlSet − level), 0, 1.3)
fw    = min(fwCmd, 1.3·avail)           avail = 1 (main FW ok) or 0.8 (standby pump)
level = clamp( level + 2.5·(fw + inj − boil)·dt, 0, 110 )
```
- **Use:** reactor water level (%). Boil-off is proportional to steam production. A simple feedwater controller (steam-flow term plus a level-error term; feedwater flow itself is not fed back) fills it back up. The factor 2.5 is the level-per-unit-flow gain.

---

## 9. Electrical power sources

```
edgRun  after 8 s of demand   (loss of offsite or manual)
gtgRun  after 15 s of demand
ac      = offsite OR edgRun OR gtgRun
batt   += (ac ? +0.3 : −0.4)·dt      clamp 0…100 %
```
- **Use:** station blackout logic. Batteries drain at 0.4 %/s, so they last about 250 s; DC is lost at 0 %.

---

## 10. Boron (SLC) and cleanup (RWCU)

```
boron += 0.012·dt        (while SLC on, tank > 0, AC available)   max 1
tank  −= dt              (100 s of injection)
boron −= 0.003·dt·rwcu/100       (cleanup removes boron)
```
- **Use:** ATWS mitigation. Boron adds negative reactivity through `0.9·boron` in 3.3.

---

## 11. Protection logic

```
Trip if: p > 8.3  OR  n > 1.12  OR  level < 62
Fail if: pc > 600 kPa  OR  level < 35
Recovery requires: n<0.05 (or ARI/boron ≥ 0.35 under ATWS), level ≥ 75, p < 8.0, AC, feed source
```
- **Use:** reactor protection system, plant failure conditions, and the SCRAM-reset interlock.

---

## 12. Game logic, scoring, and grade (`game()`, `summary()`)

```
Heat-up scoring (35 < Tc < 275):   score += dt                if rate ≤ HEAT_LIM
                                   score −= 3·dt, heatBad+=dt  if rate > HEAT_LIM
Power phase:                       hold 3 s at mwe ≥ 285 → grid phase
Grid following:                    if |mwe − disp| ≤ 12 MWe → accNum += dt, score += 2·dt
                                   (accDen += dt except during events/grace)
Grace after a demand change:       grace = min(30, 4 + |Δdisp|/5)
Dispatch profile (SEG):            300 →200 →300 →150 →300 MWe over 45/40/35/40/50 s = 210 s total
Event timing:                      feedwater trip at 18–24 s into grid phase; grid emergency at 130–134 s
Event pass:                        +250 each; turbine trip −75; completion +300; vent −100
acc   = accNum/accDen
heat  = 1 − heatBad/heatT
stars = 1 + (acc ≥ 0.7) + (heat ≥ 0.9)        (only if the shift completes)
```
- `scenarios.ts` `operatorGrade`: grade A for 3 stars, B for 2, C for 1, Retry on failure.
- `scenarios.ts` `clock(s)` formats seconds as `m:ss`.

### Scenario pass conditions (`scenarioSafe`)
```
all:        level ≥ 75 AND p < 8.0
grid:       |mwe − 300| ≤ 12  AND  not scrammed  AND  n < 1.12
feedwater:  level ≥ 85  AND  (standby pump on OR lever ≤ 45)
earthquake: scrammed AND n < 0.05 AND icOpen AND qic > 0
```
Each scenario must hold its conditions for 5 s, and the scenario length is 60 s.

---

## 13. Display-derived formulas (not part of the physics, but shown to the user)

| Formula | Where | Use |
|---|---|---|
| `kg/s = (qt + qb)/1.85` | views.js | Steam mass flow. 1.85 MJ/kg is the enthalpy rise from about 215 °C feedwater to saturated steam at about 7 MPa. |
| `hfg = max(900, 2257 − 4.04·max(0, Tc − 100))` kJ/kg | views.js IC | Latent heat approximation |
| `kg/s(IC) = q·1000/hfg` | views.js IC | Isolation condenser steam condensing rate |
| `tonnes = icE/2.257/1000` | views.js IC | Cumulative condensate (`icE += qic·0.05` per step) |
| `level_m = 14.2·level/100` | views.js | Water level in metres |
| `load = clamp(qt/MWT, 0, 1.1)`; `gov = clamp(qt/MWT·100, 0, 100)` | views.js | Governor valve opening |
| `hpP = p·(0.12 + 0.1·load)` | views.js | HP turbine exhaust pressure |
| `lpT = tsat(hpP) + 30` | views.js | Reheater outlet temperature |
| `fwT = 40 + 175·clamp(qt/600, 0, 1)` | views.js | Feedwater temperature (40 to 215 °C) |
| `stator = 45 + 55·(mwe/300)²` | views.js | Generator stator temperature (I²R-style quadratic) |
| `vib = 12 + 10·rpm/1500 + 25·max(0, vac − 12)/60` µm | views.js | Shaft vibration |
| `natCirc = clamp(pth/300, 0.08, 1)` | views.js | Natural circulation strength |
| `steamF = clamp((qt + qb + qic)/MWT·1.4, 0, 1)` | views.js | Steam animation intensity |
| `warm% = (Tc − 30)/(285 − 30)·100` | ui.js | Warm-up progress |
| `coreColor(√n·0.9 + 2h)` | views.js / renderer3d.js | Core glow colour |
| `flow opacity = 0.35 + 0.65·√f`, `duration = 1.7 − 1.3·√f` s | views.js | Flow-animation mapping |
| `humGain = 0.12 + 0.12·power` | audio.ts | Plant hum volume |

---

## 14. Simulated time vs real time

**There is no single conversion.** The model mixes two time bases:

| Group | Time base |
|---|---|
| Fast plant and protection: scram (2 s period), rod speed (20 s stroke), turbine lag (0.6 s), bypass (0.25 s), diesel start (8 s), flow lag (6 s), **decay heat (τ = 2000 s)** | Roughly **1:1** with real plant behaviour. For decay heat: 6 % × e^(−3600/2000) ≈ 1 % after one hour, close to the real value of about 1.3 %. |
| Slow thermal heat-up (`CTH = 45`, 150 °C/min limit) | **Compressed** so a start-up takes minutes |

At **1x** the simulator advances 1 simulated second per wall-clock second (section 1). The question is how many *real plant seconds* a simulated thermal second stands for.

### Method A: match the heat-up-rate limit (anchored in the sim's own code)
```
Sim limit:   150 °C/min = 9000 °C/h          (HEAT_LIM, the scoring and alarm threshold)
Real limit:  55.6 °C/h  (100 °F/h, typical BWR heat-up limit)   ← my figure, not from the repo
Compression  = 9000 / 55.6 ≈ 162×
```
| Simulated | Real equivalent (Method A) |
|---|---|
| 1 s | ≈ 162 s ≈ **2.7 min** |
| 1 min | ≈ 2.7 h |
| 1 h | ≈ 6.75 days |
| Cold start 30 → 285 °C at the limit: 255/150 = 1.7 min | 255/55.6 = **4.6 h** |
| 210 s grid-following shift | ≈ 9.4 h |
| 26 s feedwater event window | ≈ 70 min |

### Method B: match thermal inertia (first-principles cross-check)
At equal heating power the time ratio equals the heat-capacity ratio, `C_real / CTH`.
```
CTH = 45 MJ/°C.
C_real ≈ 0.5–1 GJ/°C   ← my ROUGH ESTIMATE of RPV water + steel; not from the repo, please verify
Compression ≈ 11–22×  →  1 sim s ≈ 11–22 real s
```

### Why the two disagree, and what it means
- Method A compares the **limits**: the sim's 150 °C/min against a real 55.6 °C/h. That gives 162×.
- Method B compares the **heat capacity** (45 MJ/°C against a guessed real value). That gives about 11–22×.
- They measure different things, so they don't have to agree. The 150 °C/min limit corresponds to about 112 MW going into the vessel (`150/60 × 45`), which is 13 % power. That is far more aggressive than a real heat-up, so the sim's limit is looser than a real one as well as its vessel being lighter.
- I have no sourced real-plant heating power, so I can't split the 162× into its causes. Treat both methods as order-of-magnitude.

### Answers to your questions
- **Does it take a day or two at 1x?** No. Heating from 30 to 285 °C at the 150 °C/min limit takes about **1.7 minutes** of wall-clock time at 1x. That is a **lower bound** from the code constants, because I haven't timed a real run. The actual time depends on how fast the player raises the lever, and the sim also starts from 0.2 % power. The real day or two is mostly checks, vacuum draw, and holds, and none of those are modelled.
- **What is one simulated second in real life?** There is no exact value. Use **about 160 s (2.7 min)** if you quote the heat-up-limit match, or **about 11–22 s** if you quote the thermal-inertia match. For fast protection and electrical events it is **1 s**.
- For a capstone report, I would state Method A as the headline and show Method B as the sensitivity, and I would flag that the real-plant inputs (55.6 °C/h and 0.5–1 GJ/°C) need a source.

### Things that affect the number in practice
- Speed buttons are 1x, 2x, and 5x. The `fastToFullPower` handler sets `simSpeed = 4` but highlights the **5x** button, so the UI shows 5x while the sim runs at 4x (ui.js:300–301).
- The fast-forward buttons (`fastTo100C`, `fastWarmUp`) set temperature and pressure directly, so they skip the physics and have **no time conversion**.
- `HEAT_LIM` is labelled °C/min in `model.js` and °C/h in the UI text (ui.js:722). `S.rate` is computed per minute, so the UI text is wrong by 60×.

---

## 15. Known modelling simplifications

- Point kinetics without precursor groups, and no xenon or samarium.
- Single-node thermal model, so there is no void or axial dependence. The pressure is slaved to the temperature through `psat`.
- Decay heat is an exponential with a 6 % floor tied to current power, not the Way–Wigner curve.
- The 0.652 and 1.85 constants assume a fixed cycle (η = 0.348, feedwater near 215 °C) regardless of the actual operating point.
- Time bases are mixed (section 14).

*Equations were taken directly from the source files listed at the top. I did not run the simulator or the tests. The real-plant numbers in section 14 (55.6 °C/h and 0.5–1 GJ/°C) are my assumptions, not repo data.*
