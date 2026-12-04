# Operator Control Feedback Loops: BWRX-300 Reactor Shift Studio

Two views of the same plant, both drawn from the simulator code (`public/reactor/js/model.js`):

1. **Reactor loops**: what happens inside the plant after the operator moves a control.
2. **Grid loop**: how the operator follows the grid dispatch, and what the grid and offsite supply do back to the plant.

The diagrams are Mermaid. They render in GitHub, in VS Code (Markdown Preview Mermaid Support extension), and on mermaid.live.

**Reading the diagrams**
- Solid arrow: signal or energy flowing forward.
- Dashed arrow labelled "feedback": the signal that closes the loop.
- Red boxes are protection actions that override the operator.
- Blue boxes are things the operator does or reads.
- Time constants (τ) are simulated seconds. See `MASTER_EQUATIONS.md` section 14 for what they mean in real plant time.

---

## 1. Reactor control loops

The reactor is really **four nested loops** that share one energy balance: power, pressure, level, and protection.

```mermaid
flowchart LR
    classDef op fill:#dbeafe,stroke:#1d4ed8,color:#0f172a
    classDef ctl fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef plant fill:#fef3c7,stroke:#b45309,color:#0f172a
    classDef trip fill:#fee2e2,stroke:#b91c1c,color:#0f172a

    OP["OPERATOR<br/>power lever 0-100 percent<br/>rod mode auto or manual"]:::op

    subgraph PWR["LOOP 1: POWER (neutron level)"]
        direction LR
        DEM["Demand n_dem<br/>= lever/100<br/>capped by core flow"]:::ctl
        SUM(("error"))
        RC["Period controller<br/>rc = 0.35 x ln of n_dem over n<br/>clamped (startup-rate limit)"]:::ctl
        ROD["Control rods<br/>rate 0.05 per s auto<br/>0.02 per s manual<br/>full stroke about 20 s"]:::plant
        RHO["Reactivity<br/>rho = 0.6 x (rod - 0.30) - fb"]:::plant
        NEU["Neutron power n<br/>n x exp of rho x dt<br/>no precursor groups"]:::plant
        FB["Feedback fb<br/>0.12 x n_lag (tau 8 s)<br/>0.10 x coolant temp<br/>0.9 x boron<br/>0.003 x low level"]:::ctl
        DEM --> SUM --> RC --> ROD --> RHO --> NEU
        NEU -. "feedback: n" .-> SUM
        NEU -. "feedback" .-> FB
        FB -. "negative feedback" .-> RHO
    end

    PTH["Thermal power<br/>pth = 0.94 n + decay heat h x 870 MWt<br/>h decays tau 2000 s"]:::plant
    HEAT["Vessel heat balance<br/>dTc/dt = pth - all sinks / 45<br/>p = psat of Tc"]:::plant

    subgraph PRS["LOOP 2: PRESSURE"]
        direction LR
        TURB["Turbine steam qt<br/>= pth + 450 x (p - 7.2)<br/>lag 0.6 s"]:::ctl
        BYP["Bypass valves qb<br/>= 1200 x (p - 7.45)<br/>lag 0.25 s, max 200 MW"]:::ctl
        IC["Isolation condenser<br/>opens above 8.0 MPa or on trip<br/>up to 70 MW, passive"]:::ctl
        SRV["Relief valves<br/>lift 8.6, reseat 8.0 MPa"]:::ctl
    end

    subgraph LVL["LOOP 3: WATER LEVEL"]
        direction LR
        FWC["Feedwater demand<br/>= boil-off + 0.08 x (setpoint - level)"]:::ctl
        INV["Level = 2.5 x (feed + injection - boil-off)<br/>integrated"]:::plant
        ECCS["Auto injection<br/>RCIC below 80, HPCF below 72"]:::ctl
        FWC --> INV
        ECCS --> INV
        INV -. "feedback: level" .-> FWC
    end

    subgraph PRT["LOOP 4: PROTECTION (overrides operator)"]
        direction LR
        TRP["TRIP if<br/>p above 8.3 MPa<br/>or n above 112 percent<br/>or level below 62 percent"]:::trip
        SCR["Rods in at 0.6 per s<br/>power period 2 s<br/>turbine off, IC opens"]:::trip
        TRP --> SCR
    end

    OP --> DEM
    NEU --> PTH --> HEAT
    HEAT -- "pressure p" --> TURB
    HEAT -- "pressure p" --> BYP
    HEAT -- "pressure p" --> IC
    HEAT -- "pressure p" --> SRV
    TURB -. "steam removes heat" .-> HEAT
    BYP -. "steam removes heat" .-> HEAT
    IC -. "removes heat" .-> HEAT
    SRV -. "removes heat" .-> HEAT
    HEAT -- "boil-off rate" --> INV
    HEAT -. "temperature" .-> FB
    INV -. "low level" .-> FB

    HEAT --> TRP
    NEU --> TRP
    INV --> TRP
    SCR ==> ROD
    SCR ==> TURB

    OP -- "manual scram" --> TRP
    OP -- "feedwater mode, setpoint" --> FWC
    OP -- "bypass, IC, RCIC, HPCF, RHR, ADS" --> PRS
    OP -- "SLC boron, ARI" --> FB
```

### How the loops close, in plain terms

| Loop | What is measured | Controller | Actuator | What the operator sees |
|---|---|---|---|---|
| **1. Power** | neutron power `n` | log-ratio period controller `0.35 x ln(n_dem / n)` with startup-rate clamps | control rods (20 s full stroke) | power %, period / startup-rate meter, criticality status |
| **2. Pressure** | vessel pressure `p` | turbine: steam demand rises 450 MW per MPa above 7.2. Bypass: opens 1200 MW per MPa above 7.45. IC and relief valves are passive setpoints. | turbine governor, bypass valves, isolation condenser, relief valves | pressure gauge, governor %, bypass %, IC status |
| **3. Level** | water level % | feedwater demand = boil-off plus 0.08 per % of level error | feed pumps; RCIC / HPCF as backup | level gauge, LOW LEVEL alarm at 85 % |
| **4. Protection** | `p`, `n`, level | fixed trip setpoints (8.3 MPa, 112 %, 62 %) | scram, turbine trip, IC opening | REACTOR TRIP annunciator and event log |

### Why loop 1 is stable (the key operator idea)
Raising `n` raises `fb` (power feedback, coolant temperature feedback). That makes `rho` smaller, so the power rise **limits itself**. The operator only picks the demand. The period controller and the feedback find the rod position. That is why the lever sets **power** and not **rod position** in auto mode.

### Interactions between the loops (what surprises new operators)
- **Power to pressure to power.** More power makes more steam and raises `p`. The turbine takes more steam (loop 2), which removes heat. This is the main way a power increase turns into electricity.
- **Pressure to level.** Boil-off is `pth / 870` once the core is above 200 °C. So more power means level falls faster unless feedwater tracks it. A feedwater trip drops level at the boil-off rate.
- **Level to power.** Below 95 % level, `0.003 x (95 - level)` adds feedback, so low level pushes power down a little before it trips.
- **Condenser to everything.** If the condenser can't take steam for 3 s, the MSIVs close, the turbine trips, and pressure climbs with only the IC and relief valves to hold it.

### Loop delays (why the plant feels slow or fast)

| Element | Time constant (simulated) |
|---|---|
| Bypass valves | 0.25 s |
| Turbine steam demand | 0.6 s |
| Generator output | 1.5 s |
| Core flow response | 6 s |
| Power feedback lag | 8 s |
| Rods, auto full stroke | 20 s |
| Scram power decay | period 2 s |
| Decay heat | 2000 s |

---

## 2. Grid loop

The simulator has **no grid frequency model**. "The grid" is two things: a **dispatch demand** (`disp`, in MWe) the operator must follow, and **offsite power**, which either holds or drops. The diagram shows exactly that.

```mermaid
flowchart LR
    classDef op fill:#dbeafe,stroke:#1d4ed8,color:#0f172a
    classDef ctl fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef plant fill:#fef3c7,stroke:#b45309,color:#0f172a
    classDef grid fill:#dcfce7,stroke:#15803d,color:#0f172a
    classDef trip fill:#fee2e2,stroke:#b91c1c,color:#0f172a

    subgraph GRID["GRID / DISPATCH (outside the plant)"]
        direction TB
        DISP["Dispatch demand disp<br/>300 then 200 then 300 then 150 then 300 MWe<br/>segments 45, 40, 35, 40, 50 s"]:::grid
        EVT["Grid events<br/>feedwater pump trip at 18-24 s<br/>grid emergency at about 130 s:<br/>demand drops to 60 MWe, 12 s warning"]:::grid
        OFF["Offsite power<br/>available or lost (LOOP)"]:::grid
    end

    CMP(("compare<br/>disp - mwe"))
    OP["OPERATOR<br/>moves power lever<br/>about 1 percent = 3 MWe"]:::op
    TOL{"within 12 MWe?"}:::op

    subgraph PLANT["PLANT (reactor loops, section 1)"]
        direction LR
        N["Reactor power n<br/>rods and feedback"]:::plant
        PTH["Thermal pth<br/>MWt"]:::plant
        QT["Turbine steam qt<br/>lag 0.6 s"]:::plant
        MWE["Generator mwe<br/>= 0.348 x vacuum factor x qt<br/>lag 1.5 s"]:::plant
        N --> PTH --> QT --> MWE
    end

    BRK{"Breaker closed?<br/>turbine on AND offsite OK"}:::ctl
    OUT["MWe delivered to grid"]:::grid
    SCORE["Score and grade<br/>+2 per s inside tolerance<br/>accuracy percent, stars"]:::op

    DISP --> CMP
    OP --> N
    MWE -. "feedback: measured MWe" .-> CMP
    CMP --> OP
    CMP --> TOL
    TOL -- "yes" --> SCORE
    TOL -- "no" --> OP

    MWE --> BRK --> OUT
    OUT -. "load on grid" .-> DISP

    OFF -- "lost" --> LOOP["Loss of offsite power"]:::trip
    LOOP ==> TTRIP["Turbine trips, reactor scrams,<br/>circulating water lost"]:::trip
    TTRIP ==> N
    TTRIP ==> QT
    LOOP -- "diesel after 8 s, gas turbine after 15 s" --> AC["AC power restored"]:::ctl
    OFF -- "available" --> BRK

    EVT -- "emergency: cut power under 25 percent" --> OP
    EVT -- "if not reduced in 12 s" --> TT["Turbine trips for 12 s<br/>steam dumped via bypass"]:::trip
    TT ==> QT
```

### The operator's grid-following routine

1. **Read the target.** The dispatch demand `disp` is what the grid asks for now.
2. **Read the output.** `mwe` is what the plant delivers. It lags the lever by about 1.5 s for the generator, plus the rod and feedback response.
3. **Compute the error** `disp - mwe`. The goal is to stay within **±12 MWe**.
4. **Move the lever** in small steps. A full lever (100 %) is about 300 MWe, so 1 % is about 3 MWe. Large jumps overshoot because rods take about 20 s for a full stroke and feedback has an 8 s lag.
5. **Wait for the plant to settle** before correcting again. Acting faster than the loop delays makes it oscillate.
6. **Watch the other loops** while you maneuver: pressure (loop 2) and level (loop 3).

Note that after each demand change the code gives a **grace period** of `min(30, 4 + |change|/5)` seconds before accuracy is scored, so the plant has time to respond.

### Grid events and what the loop expects

| Event | Trigger (from code) | Correct operator response | What closes the loop |
|---|---|---|---|
| **Feedwater pump trip** | 18-24 s into the grid phase | start the standby feedwater pump, or cut power to 45 % or below | fixed after 4.5 s of response; +250 score |
| **Grid emergency** | about 130-134 s; demand drops to 60 MWe | cut power to 28 % or below (about 75-85 MWe) within 12 s | if not done, the turbine trips for 12 s (-75 score) |
| **Loss of offsite power** | injected by the instructor, or in free play | none needed first: the reactor scrams, the IC opens passively, and diesels start after 8 s | AC returns; level and pressure held by passive systems |
| **Loss of lake water** | injected fault | the condenser loses its heat sink; use IC and RHR | MSIVs close after 3 s without condenser |

### What the grid does *not* feed back (modelling limits)
- There is no frequency or voltage. The grid cannot push back on the generator.
- `mwe` is limited by the plant, not by grid load. The generator follows steam, so the "load on grid" arrow in the diagram only shows that the output is delivered, not that it is regulated.
- The dispatch profile is a fixed script (210 s). Only the feedwater and emergency events vary in timing, from the seeded random generator.

---

## 3. One-page operator summary

```
 GRID DISPATCH (disp) ──► OPERATOR ──► POWER LEVER ──► RODS ──► NEUTRON POWER n
        ▲                    ▲                                        │
        │                    │ reads: MWe, power %, period,           ▼
        │                    │        pressure, level, alarms   THERMAL POWER pth
        │                    │                                        │
        │                    └──────────────  VESSEL HEAT BALANCE ◄───┘
        │                                      (Tc ► pressure p)
        │                                       │       │        │
        │                          turbine ◄────┘   bypass/IC   level ► feedwater
        │                             │              (pressure)   (inventory)
        └── measured MWe ◄── GENERATOR ◄┘
                                    │
   PROTECTION (p, n, level) ═══► SCRAM: rods in, turbine off, IC opens
```

**Priorities when something goes wrong** (the order the code itself uses): shutdown first (scram and rods), then heat removal (IC, bypass, RHR), then inventory (feedwater, RCIC, HPCF), then power (diesels, offsite).

---

*Everything above comes from `model.js`. Constants (0.35, 450, 1200, 0.08 and so on) are the simulator's tuning values, not BWRX-300 design values. I haven't run the simulator to confirm the behaviour. The lever-to-MWe ratio (about 3 MWe per 1 %) comes from the rated 300 MWe at 100 %, and I haven't checked it in a live run.*
