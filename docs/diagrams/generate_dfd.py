"""Generate CodePulse DFDs (context + level 1) as SVG and draw.io from one model.
Notation (Yourdon/DeMarco): external entity = rectangle, process = circle,
data store = open-ended rectangle with ID, data flow = labelled arrow."""
import math, sys, html, os

OUT = sys.argv[1]
FONT = "Arial, Helvetica, sans-serif"
INK = "#1f2937"
COL = {"entity": ("#eef2ff", "#4338ca"), "process": ("#f5f3ff", "#6d28d9"), "store": ("#ecfdf5", "#047857")}


class D:
    def __init__(s, name, title, w, h):
        s.name, s.title, s.w, s.h = name, title, w, h
        s.nodes, s.edges = {}, []

    def entity(s, id, x, y, text, w=170, h=76): s.nodes[id] = dict(k="entity", x=x, y=y, w=w, h=h, t=text)
    def process(s, id, x, y, num, text, r=78): s.nodes[id] = dict(k="process", x=x, y=y, w=2*r, h=2*r, r=r, num=num, t=text)
    def store(s, id, x, y, sid, text, w=220, h=42): s.nodes[id] = dict(k="store", x=x, y=y, w=w, h=h, sid=sid, t=text)
    def flow(s, a, b, label, via=(), lpos=None, lseg=None, exact=False): s.edges.append(dict(a=a, b=b, l=label, via=list(via), lpos=lpos, lseg=lseg, exact=exact))


def clip(n, px, py):
    """Point on node n's border along the line from its centre towards (px,py)."""
    cx, cy = n["x"], n["y"]; dx, dy = px - cx, py - cy
    if n["k"] == "process":
        d = math.hypot(dx, dy) or 1; return cx + dx / d * n["r"], cy + dy / d * n["r"]
    hw, hh = n["w"] / 2, n["h"] / 2
    t = min(hw / abs(dx) if dx else 1e9, hh / abs(dy) if dy else 1e9)
    return cx + dx * t, cy + dy * t


def lines(t): return t.split("\n")


def svg(d):
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{d.w}" height="{d.h}" viewBox="0 0 {d.w} {d.h}" font-family="{FONT}">',
         '<defs><marker id="arr" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">'
         f'<path d="M0,0 L10,5 L0,10 z" fill="{INK}"/></marker></defs>',
         f'<rect width="{d.w}" height="{d.h}" fill="#ffffff"/>',
         f'<text x="{d.w/2}" y="40" text-anchor="middle" font-size="22" font-weight="700" fill="{INK}">{html.escape(d.title)}</text>']
    labels = []
    for e in d.edges:
        A, B = d.nodes[e["a"]], d.nodes[e["b"]]
        pts = [(A["x"], A["y"])] + e["via"] + [(B["x"], B["y"])]
        if e["exact"]: pts = list(e["via"])
        else: pts[0] = clip(A, *pts[1]); pts[-1] = clip(B, *pts[-2])
        o.append(f'<polyline points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="none" stroke="{INK}" stroke-width="1.6" marker-end="url(#arr)"/>')
        if e["lpos"]: lx, ly = e["lpos"]
        else:
            i = e["lseg"] if e["lseg"] is not None else (len(pts) - 2) // 2
            (x1, y1), (x2, y2) = pts[i], pts[i + 1]; lx, ly = (x1 + x2) / 2, (y1 + y2) / 2
        labels.append((lx, ly, e["l"]))
    for n in d.nodes.values():
        fill, stroke = COL[n["k"]]; x, y, w, h = n["x"], n["y"], n["w"], n["h"]
        if n["k"] == "entity":
            o.append(f'<rect x="{x-w/2}" y="{y-h/2}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>')
            ls = lines(n["t"]); y0 = y - (len(ls) - 1) * 9
            for i, l in enumerate(ls):
                o.append(f'<text x="{x}" y="{y0+i*18+5}" text-anchor="middle" font-size="{15 if i==0 else 12.5}" font-weight="{700 if i==0 else 400}" fill="{INK}">{html.escape(l)}</text>')
        elif n["k"] == "process":
            o.append(f'<circle cx="{x}" cy="{y}" r="{n["r"]}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>')
            ls = lines(n["t"]); y0 = y - (len(ls)) * 8.5
            o.append(f'<text x="{x}" y="{y0-2}" text-anchor="middle" font-size="13" font-weight="700" fill="{stroke}">{n["num"]}</text>')
            o.append(f'<line x1="{x-n["r"]*0.6}" y1="{y0+4}" x2="{x+n["r"]*0.6}" y2="{y0+4}" stroke="{stroke}" stroke-width="1"/>')
            for i, l in enumerate(ls):
                o.append(f'<text x="{x}" y="{y0+22+i*17}" text-anchor="middle" font-size="13.5" font-weight="600" fill="{INK}">{html.escape(l)}</text>')
        else:
            l, t = x - w / 2, y - h / 2
            o.append(f'<rect x="{l}" y="{t}" width="{w}" height="{h}" fill="{fill}" stroke="none"/>')
            o.append(f'<path d="M{l+w},{t} H{l} V{t+h} H{l+w}" fill="none" stroke="{stroke}" stroke-width="2"/>')
            o.append(f'<line x1="{l+46}" y1="{t}" x2="{l+46}" y2="{t+h}" stroke="{stroke}" stroke-width="2"/>')
            o.append(f'<text x="{l+23}" y="{y+5}" text-anchor="middle" font-size="13.5" font-weight="700" fill="{stroke}">{n["sid"]}</text>')
            o.append(f'<text x="{l+56}" y="{y+5}" font-size="13.5" font-weight="600" fill="{INK}">{html.escape(n["t"])}</text>')
    for lx, ly, t in labels:
        ls = lines(t); wmax = max(len(s) for s in ls) * 6.3 + 10; hh = len(ls) * 15 + 4
        o.append(f'<rect x="{lx-wmax/2}" y="{ly-hh/2}" width="{wmax}" height="{hh}" rx="3" fill="#ffffff" opacity="0.95"/>')
        for i, s in enumerate(ls):
            o.append(f'<text x="{lx}" y="{ly-hh/2+14+i*15}" text-anchor="middle" font-size="12" font-style="italic" fill="#374151">{html.escape(s)}</text>')
    o.append('</svg>'); return "\n".join(o)


def drawio(d):
    cells, cid = [], [2]
    def nid(): cid[0] += 1; return f"c{cid[0]}"
    ids = {}
    esc = lambda s: html.escape(s).replace("\n", "&lt;br&gt;")
    for k, n in d.nodes.items():
        fill, stroke = COL[n["k"]]; i = ids[k] = nid(); x, y = n["x"] - n["w"] / 2, n["y"] - n["h"] / 2
        if n["k"] == "entity":
            st, val = f"rounded=0;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};strokeWidth=2;fontStyle=1;", esc(n["t"])
        elif n["k"] == "process":
            st = f"ellipse;whiteSpace=wrap;html=1;aspect=fixed;fillColor={fill};strokeColor={stroke};strokeWidth=2;fontStyle=1;"
            val = esc(f'{n["num"]}\n' + n["t"])
        else:
            st = f"html=1;shape=partialRectangle;right=0;fillColor={fill};strokeColor={stroke};strokeWidth=2;align=left;spacingLeft=10;fontStyle=1;"
            val = esc(f'{n["sid"]} | {n["t"]}')
        cells.append(f'<mxCell id="{i}" value="{val}" style="{st}" vertex="1" parent="1"><mxGeometry x="{x:.0f}" y="{y:.0f}" width="{n["w"]}" height="{n["h"]}" as="geometry"/></mxCell>')
    for e in d.edges:
        extra = ""
        if e["exact"]:
            A, B = d.nodes[e["a"]], d.nodes[e["b"]]; (ax, ay), (bx, by) = e["via"][0], e["via"][-1]
            rel = lambda n, x, y: ((x - (n["x"] - n["w"] / 2)) / n["w"], (y - (n["y"] - n["h"] / 2)) / n["h"])
            (ex, ey), (nx, ny) = rel(A, ax, ay), rel(B, bx, by)
            extra = f"exitX={ex:.3f};exitY={ey:.3f};exitPerimeter=0;entryX={nx:.3f};entryY={ny:.3f};entryPerimeter=0;"
        pts = "" if e["exact"] else "".join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in e["via"])
        cells.append(f'<mxCell id="{nid()}" value="{esc(e["l"])}" style="endArrow=block;endFill=1;html=1;rounded=0;strokeWidth=1.5;fontStyle=2;labelBackgroundColor=#ffffff;edgeStyle=none;{extra}" edge="1" parent="1" source="{ids[e["a"]]}" target="{ids[e["b"]]}">'
                     f'<mxGeometry relative="1" as="geometry">{"<Array as=\"points\">"+pts+"</Array>" if pts else ""}</mxGeometry></mxCell>')
    return (f'<mxfile host="CodePulse"><diagram name="{html.escape(d.title)}"><mxGraphModel dx="1400" dy="900" grid="1" gridSize="10" page="1" pageWidth="{d.w}" pageHeight="{d.h}" math="0" shadow="0">'
            f'<root><mxCell id="0"/><mxCell id="1" parent="0"/>{"".join(cells)}</root></mxGraphModel></diagram></mxfile>')


# ---------- Context diagram (Level 0) ----------
c = D("01-context-diagram", "CodePulse: Context Diagram (Level 0 DFD)", 1240, 560)
c.entity("user", 170, 250, "User\nStudent / Developer / Team", w=210, h=86)
c.process("sys", 820, 250, "0", "CodePulse\nSoftware Project\nAnalysis Platform", r=125)
c.entity("ci", 820, 490, "CI/CD Service\ne.g. GitHub Actions", w=210, h=70)
c.flow("user", "sys", "account details, project details + source code,\nmanual build records", via=[(275, 220), (701, 220)], lpos=(488, 190), exact=True)
c.flow("sys", "user", "health score + dashboard, code issues & metrics,\nUML diagrams, refactoring advice, project report", via=[(701, 280), (275, 280)], lpos=(488, 315), exact=True)
c.flow("ci", "sys", "build & test results", lpos=(890, 400))

# ---------- Level 1 DFD ----------
l = D("02-dfd-level-1", "CodePulse: Level 1 Data Flow Diagram", 1440, 960)
l.entity("user", 120, 330, "User\nStudent / Developer / Team", w=200, h=80)
l.entity("ci", 300, 840, "CI/CD Service\ne.g. GitHub Actions", w=200, h=70)
l.process("p1", 380, 180, "1.0", "Manage Account,\nProjects &\nCode Upload")
l.process("p2", 820, 180, "2.0", "Analyze\nSource Code")
l.process("p3", 1250, 180, "3.0", "Generate UML &\nRefactoring\nAdvice")
l.process("p4", 520, 660, "4.0", "Collect\nCI/CD Data")
l.process("p5", 1080, 660, "5.0", "Build Health\nDashboard &\nReport")
l.store("d1", 380, 430, "D1", "Users & Projects", w=210)
l.store("d2", 610, 330, "D2", "Source Files", w=180)
l.store("d3", 1035, 380, "D3", "Metrics & Code Issues", w=230)
l.store("d4", 1250, 470, "D4", "UML & Recommendations", w=240)
l.store("d5", 800, 660, "D5", "Pipeline Runs", w=180)

l.flow("user", "p1", "account details,\nproject details + source code", lpos=(190, 205))
l.flow("p1", "d1", "user account +\nproject metadata", lpos=(445, 330))
l.flow("p1", "d2", "validated files", lpos=(565, 252))
l.flow("d2", "p2", "source files", lpos=(785, 300))
l.flow("p2", "p3", "classes, attributes,\nmethods & relationships", lpos=(1035, 150))
l.flow("p2", "d3", "metrics + detected issues", lpos=(985, 280))
l.flow("d3", "p3", "detected issues", lpos=(1190, 305))
l.flow("p3", "d4", "UML diagram +\nrecommendations", lpos=(1315, 340))
l.flow("user", "p4", "manual build records", lpos=(250, 520))
l.flow("ci", "p4", "build & test results", lpos=(370, 755))
l.flow("p4", "d5", "build runs", lpos=(660, 640))
l.flow("d5", "p5", "build status,\nduration, failures", lpos=(930, 615))
l.flow("d1", "p5", "project info", via=[(380, 520), (1000, 520)], lpos=(700, 520))
l.flow("d3", "p5", "quality metrics + issues", lpos=(975, 470))
l.flow("d4", "p5", "UML + recommendations", lpos=(1240, 570))
l.flow("p5", "user", "health score + dashboard,\nUML, recommendations, report", via=[(1080, 910), (120, 910)], lpos=(640, 910), )

os.makedirs(OUT, exist_ok=True)
for d in (c, l):
    open(f"{OUT}/{d.name}.svg", "w").write(svg(d))
    open(f"{OUT}/{d.name}.drawio", "w").write(drawio(d))
print("ok")
