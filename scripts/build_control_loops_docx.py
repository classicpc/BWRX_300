"""Build docs/CONTROL_LOOPS.docx from the control-loop notes.

Draws the two operator diagrams (reactor loops and grid loop) with matplotlib,
saves them as PNGs in docs/figures/, and assembles a Word document around them.

Usage (from the project root):
    pip install python-docx matplotlib
    python scripts/build_control_loops_docx.py
"""

from pathlib import Path

import matplotlib

matplotlib.use("Agg")  # no window, just write files
import matplotlib.pyplot as plt
from matplotlib.patches import Circle, FancyBboxPatch, Rectangle

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
FIGURES = DOCS / "figures"
OUTPUT = DOCS / "CONTROL_LOOPS.docx"

# Same colour coding as the Markdown version of the diagrams.
STYLE = {
    "op": ("#dbeafe", "#1d4ed8"),     # operator actions and readings
    "ctl": ("#f1f5f9", "#475569"),    # controllers and logic
    "plant": ("#fef3c7", "#b45309"),  # physical plant
    "grid": ("#dcfce7", "#15803d"),   # grid side
    "trip": ("#fee2e2", "#b91c1c"),   # protection that overrides the operator
}
INK = "#0f172a"
FEEDBACK = "#334155"
RED = "#b91c1c"


# ---------------------------------------------------------------------------
# A tiny block-diagram helper. Coordinates are in "grid units" so the layouts
# below read like a sketch on graph paper.
# ---------------------------------------------------------------------------
class Diagram:
    def __init__(self, width_units, height_units, inches_wide=13.0):
        self.w, self.h = width_units, height_units
        self.fig, self.ax = plt.subplots(
            figsize=(inches_wide, inches_wide * height_units / width_units)
        )
        self.ax.set_xlim(0, width_units)
        self.ax.set_ylim(0, height_units)
        self.ax.set_aspect("equal")
        self.ax.axis("off")
        self.nodes = {}

    def box(self, key, x, y, w, h, text, kind="ctl", size=8.0, bold_first=True):
        fill, edge = STYLE[kind]
        self.ax.add_patch(
            FancyBboxPatch(
                (x - w / 2, y - h / 2), w, h,
                boxstyle="round,pad=0.15,rounding_size=0.9",
                facecolor=fill, edgecolor=edge, linewidth=1.4, zorder=3,
            )
        )
        lines = text.split("\n")
        if bold_first and len(lines) > 1:
            # Title line in bold, details underneath.
            self.ax.text(x, y + h / 2 - 1.6, lines[0], ha="center", va="center",
                         fontsize=size + 0.5, fontweight="bold", color=INK, zorder=4)
            self.ax.text(x, y - 0.9, "\n".join(lines[1:]), ha="center", va="center",
                         fontsize=size, color=INK, linespacing=1.25, zorder=4)
        else:
            self.ax.text(x, y, text, ha="center", va="center", fontsize=size,
                         fontweight="bold", color=INK, linespacing=1.25, zorder=4)
        self.nodes[key] = ("box", x, y, w, h)

    def junction(self, key, x, y, r=1.5):
        self.ax.add_patch(Circle((x, y), r, facecolor="white", edgecolor=INK,
                                 linewidth=1.3, zorder=3))
        self.ax.text(x, y, "Σ", ha="center", va="center", fontsize=9, zorder=4)
        self.nodes[key] = ("circle", x, y, r, r)

    def frame(self, x0, y0, x1, y1, label, color="#64748b"):
        self.ax.add_patch(
            Rectangle((x0, y0), x1 - x0, y1 - y0, fill=False, edgecolor=color,
                      linewidth=1.1, linestyle=(0, (5, 3)), zorder=1)
        )
        self.ax.text(x0 + 0.8, y1 - 0.9, label, ha="left", va="top", fontsize=8.5,
                     fontweight="bold", color=color, zorder=2)

    def at(self, key, side, offset=0.0):
        """Point on the edge of a node. side is l, r, t or b; offset slides along it."""
        kind, x, y, w, h = self.nodes[key]
        if kind == "circle":
            r = w
            return {"l": (x - r, y), "r": (x + r, y), "t": (x, y + r), "b": (x, y - r)}[side]
        pad = 0.15
        return {
            "l": (x - w / 2 - pad, y + offset),
            "r": (x + w / 2 + pad, y + offset),
            "t": (x + offset, y + h / 2 + pad),
            "b": (x + offset, y - h / 2 - pad),
        }[side]

    def wire(self, points, color=INK, dashed=False, width=1.3, head=True,
             label=None, label_xy=None, label_color=None, label_size=7.5):
        """Draw a polyline; the last segment carries the arrowhead."""
        style = (0, (4, 2.5)) if dashed else "-"
        for (x0, y0), (x1, y1) in zip(points[:-2], points[1:-1]):
            self.ax.plot([x0, x1], [y0, y1], color=color, linewidth=width,
                         linestyle=style, zorder=2, solid_capstyle="butt")
        (x0, y0), (x1, y1) = points[-2], points[-1]
        if head:
            self.ax.annotate(
                "", xy=(x1, y1), xytext=(x0, y0), zorder=2,
                arrowprops=dict(arrowstyle="-|>", color=color, lw=width,
                                linestyle=style, shrinkA=0, shrinkB=0,
                                mutation_scale=12),
            )
        else:
            self.ax.plot([x0, x1], [y0, y1], color=color, linewidth=width,
                         linestyle=style, zorder=2)
        if label:
            lx, ly = label_xy
            self.ax.text(lx, ly, label, fontsize=label_size, ha="center", va="center",
                         color=label_color or color, zorder=5,
                         bbox=dict(facecolor="white", edgecolor="none", pad=0.6))

    def sign(self, x, y, s):
        self.ax.text(x, y, s, fontsize=10, fontweight="bold", ha="center",
                     va="center", color=INK, zorder=5)

    def save(self, path):
        self.fig.savefig(path, dpi=200, bbox_inches="tight", facecolor="white")
        plt.close(self.fig)


# ---------------------------------------------------------------------------
# Figure 1: reactor control loops
# ---------------------------------------------------------------------------
def draw_reactor(path):
    d = Diagram(122, 74)

    # Group outlines first so they sit behind everything.
    d.frame(14.0, 35.5, 88.0, 72.5, "LOOP 1 · POWER (neutron level)")
    d.frame(61.0, 8.5, 114.0, 31.0, "LOOP 2 · PRESSURE", color="#b45309")
    d.frame(1.0, 1.5, 41.5, 31.0, "LOOP 3 · WATER LEVEL", color="#1d4ed8")
    d.frame(42.5, 1.5, 58.5, 31.0, "LOOP 4 · PROTECTION", color=RED)

    # Loop 1: the forward path along the top.
    d.box("OP", 7, 60, 11, 10, "OPERATOR\npower lever\n0–100 %\nauto / manual rods", "op")
    d.box("DEM", 21, 60, 11.5, 10, "Power demand\nn_dem = lever/100\ncapped by\ncore flow", "ctl")
    d.junction("S1", 31, 60)
    d.box("RC", 43, 60, 15, 10, "Period controller\nrc = 0.35·ln(n_dem / n)\nstartup-rate clamp", "ctl")
    d.box("ROD", 57.5, 60, 11, 10, "Control rods\n0.05 /s auto\n0.02 /s manual\n≈ 20 s stroke", "plant")
    d.junction("S2", 67.5, 60)
    d.box("NEU", 79.5, 60, 13.5, 10, "Neutron power n\nn ← n·e^(ρ·dt)\n(one-group)", "plant")
    d.box("PTH", 101, 60, 19, 10, "Thermal power\npth = (0.94·n + h)·870 MWt\ndecay heat h, τ = 2000 s", "plant")
    d.box("HEAT", 101, 40, 21, 10, "Vessel heat balance\ndTc/dt = (pth − heat removed)/45\np = psat(Tc)", "plant")
    d.box("FB", 67.5, 42, 18.5, 10, "Reactivity feedback fb\n0.12·n_lag (τ 8 s) + 0.10·T\n+ 0.9·boron\n+ 0.003·(95 − level)", "ctl", size=7.5)

    d.wire([d.at("OP", "r"), d.at("DEM", "l")])
    d.wire([d.at("DEM", "r"), d.at("S1", "l")])
    d.sign(29.0, 62.2, "+")
    d.wire([d.at("S1", "r"), d.at("RC", "l")])
    d.wire([d.at("RC", "r"), d.at("ROD", "l")])
    d.wire([d.at("ROD", "r"), d.at("S2", "l")], label="rod worth", label_xy=(64.0, 63.2), label_size=6.5)
    d.sign(65.5, 57.6, "+")
    d.wire([d.at("S2", "r"), d.at("NEU", "l")], label="ρ", label_xy=(70.3, 61.6), label_size=8)
    d.wire([d.at("NEU", "r"), d.at("PTH", "l")])
    d.wire([d.at("PTH", "b"), d.at("HEAT", "t")])

    # Power feedback: measured n back to the first summing point.
    n_top = d.at("NEU", "t")
    d.wire([n_top, (n_top[0], 69.0), (31, 69.0), d.at("S1", "t")], color=FEEDBACK,
           dashed=True, label="feedback: measured power n", label_xy=(55, 69.0))
    d.sign(33.2, 62.6, "−")

    # Inputs to the feedback block: power and core temperature.
    fb_r = d.at("FB", "r", offset=2.2)
    d.wire([(79.5, 54.85), (79.5, fb_r[1]), fb_r], color=FEEDBACK, dashed=True,
           label="n", label_xy=(81.0, 48.5), label_size=7)
    fb_r2 = d.at("FB", "r", offset=-2.0)
    d.wire([d.at("HEAT", "l", offset=-2.0), fb_r2], color=FEEDBACK, dashed=True,
           label="coolant temp", label_xy=(84.0, 38.6), label_size=6.5)
    d.wire([d.at("FB", "t"), d.at("S2", "b")], color=FEEDBACK, dashed=True)
    d.sign(69.6, 56.6, "−")

    # Loop 2: pressure controllers fed from the vessel.
    d.box("TURB", 70, 20, 15, 9.5, "Turbine steam qt\n= pth + 450·(p − 7.2)\nlag 0.6 s", "ctl")
    d.box("BYP", 87, 20, 15, 9.5, "Bypass valves qb\n= 1200·(p − 7.45)\n≤ 200 MW, lag 0.25 s", "ctl")
    d.box("ICS", 104.5, 20, 16, 9.5, "Isolation condenser\n≤ 70 MW, opens > 8.0 MPa\nRelief valves 8.6 / 8.0 MPa", "ctl", size=7.3)

    heat_b = d.at("HEAT", "b")
    d.wire([heat_b, (heat_b[0], 27.5)], head=False)
    d.wire([(70, 27.5), (104.5, 27.5)], head=False)
    for key, x in (("TURB", 70), ("BYP", 87), ("ICS", 104.5)):
        d.wire([(x, 27.5), d.at(key, "t")])
    d.ax.text(103.2, 31.9, "pressure p", fontsize=7.5, ha="left", va="center", color=INK)

    for key, x in (("TURB", 70), ("BYP", 87), ("ICS", 104.5)):
        d.wire([d.at(key, "b"), (x, 11.0)], color=FEEDBACK, dashed=True, head=False)
    d.wire([(70, 11.0), (118.5, 11.0), (118.5, 40), d.at("HEAT", "r")], color=FEEDBACK,
           dashed=True, label="feedback: steam / heat removed (−)", label_xy=(90, 11.0))

    # Loop 3: water level.
    d.box("FWC", 10, 21, 15, 10, "Feedwater controller\nboil-off + 0.08·(set − level)\nlimit 130 %", "ctl", size=7.3)
    d.junction("S3", 22, 21)
    d.box("ECCS", 22, 10, 13, 5.5, "RCIC < 80 %\nHPCF < 72 %", "ctl", size=7, bold_first=False)
    d.box("INV", 34, 21, 12.5, 10, "Water level\nd(level)/dt =\n2.5·(fw + inj\n− boil-off)", "plant", size=7.3)

    d.wire([d.at("FWC", "r"), d.at("S3", "l")], label="fw", label_xy=(19.0, 22.4), label_size=6.5)
    d.sign(19.6, 18.9, "+")
    d.wire([d.at("ECCS", "t"), d.at("S3", "b")])
    d.sign(23.9, 18.4, "+")
    d.wire([d.at("S3", "r"), d.at("INV", "l")])

    # Boil-off from the vessel comes down to the level summing point.
    d.wire([d.at("HEAT", "b", offset=-8.0), (93.0, 33.0), (22, 33.0), d.at("S3", "t")],
           label="boil-off = pth / 870", label_xy=(48, 33.0))
    d.sign(24.0, 23.6, "−")

    inv_b = d.at("INV", "b")
    d.wire([inv_b, (inv_b[0], 3.5), (10, 3.5), d.at("FWC", "b")], color=FEEDBACK,
           dashed=True, label="feedback: measured level", label_xy=(22, 3.5))
    d.ax.annotate("", xy=d.at("FWC", "t"), xytext=(10, 29.3),
                  arrowprops=dict(arrowstyle="-|>", color=STYLE["op"][1], lw=1.2))
    d.ax.text(11.0, 29.6, "setpoint (operator)", fontsize=6.5, color=STYLE["op"][1], va="center")

    # Loop 4: protection.
    d.box("TRIP", 50.5, 21, 14, 10.5, "Reactor protection\ntrip if\np > 8.3 MPa\nn > 112 %\nlevel < 62 %", "trip", size=7.3)
    d.box("SCRAM", 50.5, 7.5, 14, 7.5, "SCRAM\nrods in 0.6 /s\nturbine off, IC opens", "trip", size=7)
    d.wire([d.at("INV", "r"), d.at("TRIP", "l")], label="level", label_xy=(42.0, 22.5), label_size=6.5)
    d.wire([d.at("TRIP", "b"), d.at("SCRAM", "t")], color=RED, width=1.8)
    d.ax.text(50.5, 28.2, "also reads p and n", fontsize=6.5, ha="center", color=RED)
    d.wire([d.at("SCRAM", "r"), (59.7, 7.5), (59.7, 54.85)], color=RED, width=2.2,
           label="overrides rods", label_xy=(59.7, 46.0), label_color=RED, label_size=6.5)

    d.save(path)


# ---------------------------------------------------------------------------
# Figure 2: grid-following loop
# ---------------------------------------------------------------------------
def draw_grid(path):
    d = Diagram(124, 62)

    d.frame(44.0, 32.5, 108.0, 47.5, "PLANT", color=STYLE["plant"][1])

    d.box("DISP", 9.5, 40, 16, 12, "GRID DISPATCH\ndemand disp (MWe)\n300 → 200 → 300\n→ 150 → 300\n210 s shift", "grid", size=7.5)
    d.junction("S", 23, 40)
    d.box("OP", 35.5, 40, 14, 10, "OPERATOR\nmoves power lever\n≈ 3 MWe per 1 %", "op")
    d.box("REAC", 52.5, 40, 13, 9, "Reactor\nloops in Figure 1\nn → pth", "plant")
    d.box("TURB", 67.5, 40, 12, 9, "Turbine\nsteam qt\nlag 0.6 s", "plant")
    d.box("GEN", 83, 40, 15, 9, "Generator\nmwe = 0.348·η_vac·qt\nlag 1.5 s", "plant")
    d.box("BRK", 99.5, 40, 13, 9, "Breaker\nclosed if turbine on\nand offsite OK", "ctl", size=7.3)
    d.box("OUT", 115, 40, 10, 9, "Power\nto grid", "grid", bold_first=False)

    d.wire([d.at("DISP", "r"), d.at("S", "l")])
    d.sign(20.8, 42.2, "+")
    d.wire([d.at("S", "r"), d.at("OP", "l")], label="error", label_xy=(26.4, 41.6), label_size=6.5)
    d.wire([d.at("OP", "r"), d.at("REAC", "l")], label="lever", label_xy=(44.6, 41.6), label_size=6.5)
    d.wire([d.at("REAC", "r"), d.at("TURB", "l")])
    d.wire([d.at("TURB", "r"), d.at("GEN", "l")])
    d.wire([d.at("GEN", "r"), d.at("BRK", "l")])
    d.wire([d.at("BRK", "r"), d.at("OUT", "l")])

    # Measured output back to the comparison point.
    gen_b = d.at("GEN", "b")
    d.wire([gen_b, (gen_b[0], 26), (23, 26), d.at("S", "b")], color=FEEDBACK, dashed=True,
           label="feedback: measured output mwe", label_xy=(62, 26))
    d.sign(25.2, 37.6, "−")

    d.box("SCORE", 26, 12, 22, 8, "Scoring\n|disp − mwe| ≤ 12 MWe → +2 points/s\naccuracy %, stars, grade", "op", size=7.3)
    d.wire([(26, 26), d.at("SCORE", "t")], color=STYLE["op"][1],
           label="graded", label_xy=(28.6, 21.0), label_size=6.5)

    # Scripted events.
    d.box("EVT", 35.5, 55, 26, 8, "GRID EVENTS\nfeedwater pump trip at 18–24 s\ngrid emergency ≈ 130 s: cut below 25 % in 12 s", "grid", size=7.2)
    d.wire([d.at("EVT", "b"), d.at("OP", "t")])
    evt_r = d.at("EVT", "r")
    d.wire([evt_r, (67.5, evt_r[1]), d.at("TURB", "t")], color=RED, dashed=True,
           label="too slow → turbine trips for 12 s", label_xy=(60, 56.6), label_size=6.5)

    # Offsite power and what happens if it's lost.
    d.box("OFF", 99.5, 55, 15, 7, "OFFSITE POWER\ngrid connection", "grid", size=7.3)
    d.wire([d.at("OFF", "b"), d.at("BRK", "t")], label="available", label_xy=(102.6, 49.6), label_size=6.5)
    d.box("LOOP", 85, 12, 22, 9, "LOSS OF OFFSITE POWER\nreactor scram + turbine trip\ndiesel 8 s, gas turbine 15 s", "trip", size=7.2)
    off_r = d.at("OFF", "r")
    d.wire([off_r, (121.5, off_r[1]), (121.5, 12), d.at("LOOP", "r")], color=RED,
           width=1.8, label="lost", label_xy=(121.5, 30), label_size=7)
    loop_l = d.at("LOOP", "l")
    d.wire([loop_l, (52.5, loop_l[1]), d.at("REAC", "b")], color=RED, width=2.0,
           label="scram", label_xy=(60.0, 12.0), label_size=7)

    d.save(path)


# ---------------------------------------------------------------------------
# Word document
# ---------------------------------------------------------------------------
def shade(cell, hex_fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    tc_pr.append(shd)


def add_table(doc, headers, rows, widths=None):
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, text in enumerate(headers):
        cell = table.rows[0].cells[i]
        cell.text = ""
        run = cell.paragraphs[0].add_run(text)
        run.bold = True
        run.font.size = Pt(9.5)
        shade(cell, "DBEAFE")
    for row in rows:
        cells = table.add_row().cells
        for i, text in enumerate(row):
            cells[i].text = ""
            para = cells[i].paragraphs[0]
            # **word** at the start of a cell is shown in bold, like the Markdown.
            if text.startswith("**") and "**" in text[2:]:
                end = text.index("**", 2)
                para.add_run(text[2:end]).bold = True
                para.add_run(text[end + 2:])
            else:
                para.add_run(text)
            for run in para.runs:
                run.font.size = Pt(9.5)
    if widths:
        for row in table.rows:
            for i, w in enumerate(widths):
                row.cells[i].width = Inches(w)
    doc.add_paragraph()
    return table


def add_bullets(doc, items):
    for item in items:
        para = doc.add_paragraph(style="List Bullet")
        if item.startswith("**") and "**" in item[2:]:
            end = item.index("**", 2)
            para.add_run(item[2:end]).bold = True
            para.add_run(item[end + 2:])
        else:
            para.add_run(item)


def add_numbered(doc, items):
    for item in items:
        para = doc.add_paragraph(style="List Number")
        end = item.index("**", 2)
        para.add_run(item[2:end]).bold = True
        para.add_run(item[end + 2:])


def add_figure(doc, path, caption, width_in):
    doc.add_picture(str(path), width=Inches(width_in))
    doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap = doc.add_paragraph(caption)
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for run in cap.runs:
        run.italic = True
        run.font.size = Pt(9.5)


def build_document(reactor_png, grid_png):
    doc = Document()

    # Landscape letter, narrow margins, so the diagrams can be read without zooming.
    section = doc.sections[0]
    section.orientation = WD_ORIENT.LANDSCAPE
    section.page_width, section.page_height = Inches(11), Inches(8.5)
    for side in ("left_margin", "right_margin"):
        setattr(section, side, Inches(0.6))
    section.top_margin = section.bottom_margin = Inches(0.6)
    usable = 11 - 1.2

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10.5)

    title = doc.add_heading("Operator Control Feedback Loops", level=0)
    title.alignment = WD_ALIGN_PARAGRAPH.LEFT
    sub = doc.add_paragraph("BWRX-300 Reactor Shift Studio")
    sub.runs[0].font.size = Pt(13)
    sub.runs[0].font.color.rgb = RGBColor(0x47, 0x55, 0x69)

    doc.add_paragraph(
        "Two views of the same plant, both taken from the simulator physics in "
        "public/reactor/js/model.js:"
    )
    add_numbered(doc, [
        "**Reactor loops**: what happens inside the plant after the operator moves a control.",
        "**Grid loop**: how the operator follows the grid dispatch, and what the grid and "
        "offsite supply do back to the plant.",
    ])

    doc.add_heading("Reading the diagrams", level=2)
    add_bullets(doc, [
        "**Solid arrow**: signal or energy flowing forward.",
        "**Dashed grey arrow**: a feedback signal that closes a loop.",
        "**Σ circle**: a summing point. The + and − signs show how each input counts.",
        "**Colours**: blue = operator, grey = controller or logic, amber = physical plant, "
        "green = grid, red = protection that overrides the operator.",
        "**Time constants (τ)** are simulated seconds. See MASTER_EQUATIONS.md section 14 "
        "for what they mean in real plant time.",
    ])

    # --- Reactor -----------------------------------------------------------
    doc.add_page_break()
    doc.add_heading("1. Reactor control loops", level=1)
    doc.add_paragraph(
        "The reactor is really four nested loops sharing one energy balance: power, "
        "pressure, water level, and protection."
    )
    add_figure(doc, reactor_png, "Figure 1. Reactor control loops (values from model.js).", usable)

    doc.add_heading("How the loops close", level=2)
    add_table(
        doc,
        ["Loop", "What is measured", "Controller", "Actuator", "What the operator sees"],
        [
            ["**1. Power**", "neutron power n",
             "log-ratio period controller 0.35·ln(n_dem / n) with startup-rate clamps",
             "control rods (≈ 20 s full stroke)",
             "power %, period / startup-rate meter, criticality status"],
            ["**2. Pressure**", "vessel pressure p",
             "turbine takes 450 MW more steam per MPa above 7.2; bypass opens 1200 MW per "
             "MPa above 7.45; IC and relief valves are fixed setpoints",
             "turbine governor, bypass valves, isolation condenser, relief valves",
             "pressure gauge, governor %, bypass %, IC status"],
            ["**3. Level**", "water level %",
             "feedwater demand = boil-off + 0.08 per % of level error",
             "feed pumps; RCIC / HPCF as backup",
             "level gauge, LOW LEVEL alarm at 85 %"],
            ["**4. Protection**", "p, n, level",
             "fixed trip setpoints: 8.3 MPa, 112 %, 62 %",
             "scram, turbine trip, IC opening",
             "REACTOR TRIP annunciator and event log"],
        ],
        widths=[1.1, 1.4, 3.1, 2.1, 2.1],
    )

    doc.add_heading("Why loop 1 is stable", level=2)
    doc.add_paragraph(
        "Raising n raises fb (power and coolant-temperature feedback). That makes ρ smaller, "
        "so a power rise limits itself. The operator only picks the demand; the period "
        "controller and the feedback find the rod position. That is why, in auto mode, the "
        "lever sets power and not rod position."
    )

    doc.add_heading("How the loops affect each other", level=2)
    add_bullets(doc, [
        "**Power → pressure → power.** More power makes more steam and raises p. The turbine "
        "takes more steam (loop 2), which removes heat. This is how a power increase turns "
        "into electricity.",
        "**Pressure → level.** Boil-off is pth / 870 once the core is above 200 °C, so more "
        "power drains level faster unless feedwater keeps up. A feedwater trip drops level "
        "at the boil-off rate.",
        "**Level → power.** Below 95 % level, 0.003·(95 − level) adds negative feedback, so "
        "low level pushes power down slightly before it trips.",
        "**Condenser → everything.** If the condenser can't take steam for 3 s, the MSIVs "
        "close, the turbine trips, and pressure climbs with only the IC and relief valves "
        "to hold it.",
    ])

    doc.add_heading("Loop delays", level=2)
    add_table(
        doc,
        ["Element", "Time constant (simulated)"],
        [
            ["Bypass valves", "0.25 s"],
            ["Turbine steam demand", "0.6 s"],
            ["Generator output", "1.5 s"],
            ["Core flow response", "6 s"],
            ["Power feedback lag", "8 s"],
            ["Control rods, auto full stroke", "≈ 20 s"],
            ["Scram power decay", "period 2 s"],
            ["Decay heat", "2000 s"],
        ],
        widths=[3.5, 2.5],
    )

    # --- Grid --------------------------------------------------------------
    doc.add_page_break()
    doc.add_heading("2. Grid loop", level=1)
    doc.add_paragraph(
        "The simulator has no grid frequency model. To the plant, \"the grid\" is two things: "
        "a dispatch demand (disp, in MWe) that the operator has to follow, and offsite power, "
        "which is either there or lost. The diagram shows exactly that."
    )
    add_figure(doc, grid_png, "Figure 2. Grid-following loop (values from model.js).", usable)

    doc.add_heading("The operator's grid-following routine", level=2)
    add_numbered(doc, [
        "**Read the target.** The dispatch demand disp is what the grid is asking for right now.",
        "**Read the output.** mwe is what the plant is delivering. It trails the lever by "
        "about 1.5 s for the generator, plus the rod and feedback response.",
        "**Work out the error** disp − mwe. The goal is to stay within ±12 MWe.",
        "**Move the lever in small steps.** A full lever is about 300 MWe, so 1 % is about "
        "3 MWe. Big jumps overshoot, because rods take about 20 s for a full stroke and "
        "feedback lags by 8 s.",
        "**Let the plant settle** before correcting again. Correcting faster than the loop "
        "delays makes it oscillate.",
        "**Keep an eye on the other loops** while manoeuvring: pressure (loop 2) and level (loop 3).",
    ])
    doc.add_paragraph(
        "After each demand change the code allows a grace period of min(30, 4 + |change|/5) "
        "seconds before accuracy is scored, so the plant has time to respond."
    )

    doc.add_heading("Grid events and what the loop expects", level=2)
    add_table(
        doc,
        ["Event", "Trigger (from code)", "Correct operator response", "What closes the loop"],
        [
            ["**Feedwater pump trip**", "18–24 s into the grid phase",
             "start the standby feedwater pump, or cut power to 45 % or below",
             "cleared after 4.5 s of response; +250 points"],
            ["**Grid emergency**", "≈ 130–134 s; demand drops to 60 MWe",
             "cut power to 28 % or below (≈ 75–85 MWe) within 12 s",
             "if too slow, the turbine trips for 12 s (−75 points)"],
            ["**Loss of offsite power**", "injected by the instructor, or in free play",
             "nothing needed at first: the reactor scrams, the IC opens on its own, and "
             "diesels start after 8 s",
             "AC returns; level and pressure held by passive systems"],
            ["**Loss of lake water**", "injected fault",
             "the condenser loses its heat sink; use the IC and RHR",
             "MSIVs close after 3 s without a condenser"],
        ],
        widths=[1.7, 2.0, 3.3, 2.8],
    )

    doc.add_heading("What the grid does not feed back (modelling limits)", level=2)
    add_bullets(doc, [
        "There is no frequency or voltage, so the grid can't push back on the generator.",
        "mwe is limited by the plant, not by grid load. The generator follows the steam, so "
        "\"power to grid\" only shows the output being delivered, not regulated.",
        "The dispatch profile is a fixed 210 s script. Only the timing of the feedwater and "
        "emergency events varies, from the seeded random generator.",
    ])

    doc.add_heading("Priorities when something goes wrong", level=2)
    doc.add_paragraph(
        "In the order the code itself uses: shut down first (scram and rods), then remove "
        "heat (IC, bypass, RHR), then protect inventory (feedwater, RCIC, HPCF), then restore "
        "power (diesels, offsite)."
    )

    note = doc.add_paragraph(
        "Everything above comes from model.js. Constants such as 0.35, 450, 1200 and 0.08 are "
        "the simulator's tuning values, not BWRX-300 design values. The lever-to-MWe ratio "
        "(≈ 3 MWe per 1 %) comes from the rated 300 MWe at 100 % and hasn't been checked in a "
        "live run."
    )
    for run in note.runs:
        run.italic = True
        run.font.size = Pt(9)
        run.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

    doc.save(OUTPUT)


def main():
    FIGURES.mkdir(parents=True, exist_ok=True)
    reactor_png = FIGURES / "reactor_control_loops.png"
    grid_png = FIGURES / "grid_control_loop.png"
    draw_reactor(reactor_png)
    draw_grid(grid_png)
    build_document(reactor_png, grid_png)
    print(f"wrote {OUTPUT}")
    print(f"wrote {reactor_png}")
    print(f"wrote {grid_png}")


if __name__ == "__main__":
    main()
