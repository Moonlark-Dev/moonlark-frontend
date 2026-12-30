/**
 * 年度报告《月光备忘录》V3 矢量数据艺术几何计算模块
 * 与后端 renderer.py 保持一致的星夜 → 破晓 → 白昼手帐艺术构图，并扩展前端交互所需的完整数值字段。
 */

const ROMAN_MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"] as const;
const CN_SEAL_DIGITS = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"] as const;
const PHASE_NAMES = ["新月 · 静待微光", "蛾眉月 · 初生微亮", "上弦月 · 渐入佳境", "盈凸月 · 热烈相伴", "满月 · 月光最盛"] as const;

export const CN_CHAPTERS = ["壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"] as const;

export const FAV_STAGES = [
    { key: "stranger", name: "素昧平生" },
    { key: "acquaintance", name: "点头之交" },
    { key: "familiar", name: "知心相伴" },
    { key: "close_friend", name: "挚友" },
    { key: "cyber_partner", name: "灵魂耦合" },
] as const;

function round1(n: number): number {
    return Math.round(n * 10) / 10;
}

function round2(n: number): number {
    return Math.round(n * 100) / 100;
}

function createSeededRng(seedStr: string): () => number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seedStr.length; i += 1) {
        h ^= seedStr.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    let state = h >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function toRomanYear(year: number): string {
    let num = Math.max(1, Math.min(3999, Math.trunc(year)));
    const table: ReadonlyArray<[number, string]> = [
        [1000, "M"],
        [900, "CM"],
        [500, "D"],
        [400, "CD"],
        [100, "C"],
        [90, "XC"],
        [50, "L"],
        [40, "XL"],
        [10, "X"],
        [9, "IX"],
        [5, "V"],
        [4, "IV"],
        [1, "I"],
    ];
    let out = "";
    for (const [val, sym] of table) {
        while (num >= val) {
            out += sym;
            num -= val;
        }
    }
    return out;
}

export function toChineseSealYear(year: number): string {
    const two = String(Math.abs(Math.trunc(year)) % 100).padStart(2, "0");
    return `${CN_SEAL_DIGITS[Number(two[0])]}${CN_SEAL_DIGITS[Number(two[1])]}`;
}

export function star4Path(x: number, y: number, s: number): string {
    const d = round1(s * 0.22);
    return (
        `M ${x},${round1(y - s)} ` +
        `L ${round1(x + d)},${round1(y - d)} ` +
        `L ${round1(x + s)},${y} ` +
        `L ${round1(x + d)},${round1(y + d)} ` +
        `L ${x},${round1(y + s)} ` +
        `L ${round1(x - d)},${round1(y + d)} ` +
        `L ${round1(x - s)},${y} ` +
        `L ${round1(x - d)},${round1(y - d)} Z`
    );
}

function smoothPath(pts: Array<[number, number]>, yMin?: number, yMax?: number): string {
    if (!pts.length) return "";
    const parts: string[] = [`M ${pts[0][0]},${pts[0][1]}`];
    const n = pts.length;
    const clamp = (v: number): number => {
        let out = v;
        if (yMin != null) out = Math.max(yMin, out);
        if (yMax != null) out = Math.min(yMax, out);
        return round1(out);
    };
    for (let i = 0; i < n - 1; i += 1) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(n - 1, i + 2)];
        const cp1x = round1(p1[0] + (p2[0] - p0[0]) / 6);
        const cp1y = clamp(p1[1] + (p2[1] - p0[1]) / 6);
        const cp2x = round1(p2[0] - (p3[0] - p1[0]) / 6);
        const cp2y = clamp(p2[1] - (p3[1] - p1[1]) / 6);
        parts.push(`C ${cp1x},${cp1y} ${cp2x},${cp2y} ${p2[0]},${p2[1]}`);
    }
    return parts.join(" ");
}

export interface StarDot {
    x: number;
    y: number;
    r: number;
    o: number;
    sparkle: boolean;
    delay: string;
}

export function buildStarfield(seed: string, count: number, width: number, height: number, maxR = 1.6): StarDot[] {
    const rng = createSeededRng(`moonlark-stars-${seed}`);
    const stars: StarDot[] = [];
    for (let idx = 0; idx < count; idx += 1) {
        const r = round2(0.35 + rng() ** 2.4 * maxR);
        stars.push({
            x: round1(rng() * width),
            y: round1(rng() * height),
            r,
            o: round2(0.22 + rng() * 0.68),
            sparkle: idx % 17 === 0 && r > 0.7,
            delay: `${round1(rng() * 5)}s`,
        });
    }
    return stars;
}

export interface BokehDot {
    x: number;
    y: number;
    r: number;
    o: number;
}

export function buildBokeh(seed: string, count: number, width: number, height: number): BokehDot[] {
    const rng = createSeededRng(`moonlark-bokeh-${seed}`);
    const list: BokehDot[] = [];
    for (let i = 0; i < count; i += 1) {
        list.push({
            x: round1(rng() * width),
            y: round1(rng() * height),
            r: round1(6 + rng() * 26),
            o: round2(0.05 + rng() * 0.14),
        });
    }
    return list;
}

export interface MoonPoint {
    month: number;
    roman: string;
    value: number;
    phase: 0 | 1 | 2 | 3 | 4;
    phaseName: string;
    isPeak: boolean;
    cx: number;
    cy: number;
    r: number;
    labelY: number;
    opacity: number;
}

export interface MoonSkyGeometry {
    width: number;
    height: number;
    moons: MoonPoint[];
    trail: string;
    hasData: boolean;
}

export function buildMoonSky(monthlyActivity: number[], peakMonth: number): MoonSkyGeometry {
    const width = 760;
    const height = 300;
    const maxVal = monthlyActivity.length ? Math.max(...monthlyActivity) : 0;
    const moons: MoonPoint[] = [];
    const pts: Array<[number, number]> = [];

    for (let idx = 0; idx < 12; idx += 1) {
        const val = Number(monthlyActivity[idx] ?? 0);
        const ratio = maxVal > 0 ? val / maxVal : 0;
        let phase: 0 | 1 | 2 | 3 | 4 = 0;
        if (val > 0) {
            if (ratio < 0.25) phase = 1;
            else if (ratio < 0.55) phase = 2;
            else if (ratio < 0.85) phase = 3;
            else phase = 4;
        }
        const isPeak = idx + 1 === peakMonth && maxVal > 0;
        const cx = round1(46 + idx * (668 / 11));
        const wobble = Math.sin(idx * 1.35 + 0.6) * 9;
        const cy = round1(val > 0 ? 238 - ratio * 168 + wobble : 246 + wobble * 0.4);
        const r = val > 0 ? round1(6.5 + ratio * 14.5 + (isPeak ? 3.5 : 0)) : 5.5;
        pts.push([cx, cy]);
        moons.push({
            month: idx + 1,
            roman: ROMAN_MONTHS[idx],
            value: val,
            phase,
            phaseName: PHASE_NAMES[phase],
            isPeak,
            cx,
            cy,
            r,
            labelY: round1(cy + r + 17),
            opacity: val > 0 ? round2(0.35 + 0.65 * ratio) : 0.3,
        });
    }

    return {
        width,
        height,
        moons,
        trail: smoothPath(pts),
        hasData: maxVal > 0,
    };
}

export interface ConstellationNode {
    x: number;
    y: number;
    name: string;
    state: "passed" | "current" | "future";
    labelY: number;
}

export interface BondConstellationGeometry {
    width: number;
    height: number;
    nodes: ConstellationNode[];
    segments: Array<{ x1: number; y1: number; x2: number; y2: number; lit: boolean }>;
}

export function buildBondConstellation(favLevelKey: string): BondConstellationGeometry {
    const activeIdx = Math.max(
        0,
        FAV_STAGES.findIndex(s => s.key === favLevelKey),
    );
    const coords: ReadonlyArray<[number, number]> = [
        [34, 176],
        [176, 140],
        [318, 156],
        [468, 96],
        [626, 50],
    ];
    const labelDy = [30, -20, 31, -21, 34];
    const nodes: ConstellationNode[] = FAV_STAGES.map((stage, idx) => {
        const [x, y] = coords[idx];
        const state: ConstellationNode["state"] =
            idx === activeIdx ? "current" : idx < activeIdx ? "passed" : "future";
        return {
            x,
            y,
            name: stage.name,
            state,
            labelY: round1(y + labelDy[idx]),
        };
    });
    const segments = nodes.slice(0, -1).map((a, idx) => {
        const b = nodes[idx + 1];
        return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, lit: idx < activeIdx };
    });
    return { width: 720, height: 214, nodes, segments };
}

export interface PolarPetal {
    hour: number;
    count: number;
    d: string;
    tipX: number;
    tipY: number;
    ratio: number;
    isPeak: boolean;
    isNight: boolean;
}

export interface PolarClockGeometry {
    size: number;
    cx: number;
    cy: number;
    rInner: number;
    rMid: number;
    rMax: number;
    rRing: number;
    rArc: number;
    petals: PolarPetal[];
    ticks: Array<{ x1: number; y1: number; x2: number; y2: number; isCardinal: boolean }>;
    nightArc: string;
    nightSector: string;
    hasData: boolean;
}

export function buildPolarClock(hourlyCounts: number[], peakHour: number): PolarClockGeometry {
    const size = 400;
    const cx = size / 2;
    const cy = size / 2;
    const rInner = 44;
    const rMax = 150;
    const rRing = 162;
    const maxVal = hourlyCounts.length ? Math.max(...hourlyCounts) : 0;

    const petals: PolarPetal[] = [];
    const ticks: PolarClockGeometry["ticks"] = [];

    for (let hour = 0; hour < 24; hour += 1) {
        const val = Number(hourlyCounts[hour] ?? 0);
        const ratio = maxVal > 0 ? val / maxVal : 0;
        const angle = (hour / 24) * 2 * Math.PI - Math.PI / 2;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const isCardinal = hour % 6 === 0;
        const tickOuter = rRing + (isCardinal ? 9 : 4);
        ticks.push({
            x1: round1(cx + rRing * cosA),
            y1: round1(cy + rRing * sinA),
            x2: round1(cx + tickOuter * cosA),
            y2: round1(cy + tickOuter * sinA),
            isCardinal,
        });
        if (val <= 0) continue;

        const rVal = rInner + (rMax - rInner) * (0.16 + 0.84 * ratio);
        const halfW = 3.2 + 7.5 * ratio;
        const midR = rInner + (rVal - rInner) * 0.52;
        const px = -sinA;
        const py = cosA;
        const x0 = round1(cx + (rInner + 2) * cosA);
        const y0 = round1(cy + (rInner + 2) * sinA);
        const x1 = round1(cx + rVal * cosA);
        const y1 = round1(cy + rVal * sinA);
        const c1x = round1(cx + midR * cosA + px * halfW * 1.9);
        const c1y = round1(cy + midR * sinA + py * halfW * 1.9);
        const c2x = round1(cx + midR * cosA - px * halfW * 1.9);
        const c2y = round1(cy + midR * sinA - py * halfW * 1.9);
        petals.push({
            hour,
            count: val,
            d: `M ${x0},${y0} Q ${c1x},${c1y} ${x1},${y1} Q ${c2x},${c2y} ${x0},${y0} Z`,
            tipX: x1,
            tipY: y1,
            ratio: round2(ratio),
            isPeak: hour === peakHour && maxVal > 0,
            isNight: hour < 5 || hour >= 22,
        });
    }

    const startAng = (22 / 24) * 2 * Math.PI - Math.PI / 2;
    const endAng = (5 / 24) * 2 * Math.PI - Math.PI / 2;
    const rArc = rRing + 22;
    const nx1 = round1(cx + rArc * Math.cos(startAng));
    const ny1 = round1(cy + rArc * Math.sin(startAng));
    const nx2 = round1(cx + rArc * Math.cos(endAng));
    const ny2 = round1(cy + rArc * Math.sin(endAng));
    const nightArc = `M ${nx1},${ny1} A ${rArc},${rArc} 0 0,1 ${nx2},${ny2}`;

    const sx1 = round1(cx + rRing * Math.cos(startAng));
    const sy1 = round1(cy + rRing * Math.sin(startAng));
    const sx2 = round1(cx + rRing * Math.cos(endAng));
    const sy2 = round1(cy + rRing * Math.sin(endAng));
    const nightSector = `M ${cx},${cy} L ${sx1},${sy1} A ${rRing},${rRing} 0 0,1 ${sx2},${sy2} Z`;

    return {
        size,
        cx,
        cy,
        rInner,
        rMid: round1((rInner + rMax) / 2),
        rMax,
        rRing,
        rArc,
        petals,
        ticks,
        nightArc,
        nightSector,
        hasData: maxVal > 0,
    };
}

export interface FireworkBurst {
    name: string;
    count: number;
    cx: number;
    cy: number;
    r: number;
    core: number;
    rays: Array<{ x1: number; y1: number; x2: number; y2: number; dotR: number }>;
    sparks: Array<{ x: number; y: number; r: number }>;
    trail: string;
    colorKey: string;
    fontSize: number;
}

export interface FireworksGeometry {
    width: number;
    height: number;
    bursts: FireworkBurst[];
}

export function buildFireworks(
    topCommands: Array<{ name: string; count: number }>,
    seed: string,
): FireworksGeometry | null {
    const items = topCommands.slice(0, 4).filter(c => c.count > 0);
    if (!items.length) return null;
    const width = 760;
    const height = 372;
    const slots: ReadonlyArray<[number, number]> = [
        [214, 150],
        [508, 128],
        [664, 268],
        [372, 286],
    ];
    const palette = ["seal", "paper_accent", "#3C5A80", "#6B5A8E"];
    const rng = createSeededRng(`moonlark-fireworks-${seed}`);
    const maxCnt = Math.max(...items.map(c => c.count));

    const bursts: FireworkBurst[] = items.map((item, idx) => {
        const ratio = maxCnt > 0 ? Math.sqrt(item.count / maxCnt) : 0;
        const [cx, cy] = slots[idx];
        const r = 40 + 66 * ratio;
        const core = Math.max(25, r * 0.3);
        const nRays = 18 + Math.floor(ratio * 12);
        const rays: FireworkBurst["rays"] = [];
        for (let j = 0; j < nRays; j += 1) {
            const ang = (2 * Math.PI * j) / nRays + (rng() * 0.12 - 0.06);
            const rOut = r * (0.78 + rng() * 0.22);
            const rIn = core + 6 + rng() * (r * 0.12);
            rays.push({
                x1: round1(cx + rIn * Math.cos(ang)),
                y1: round1(cy + rIn * Math.sin(ang)),
                x2: round1(cx + rOut * Math.cos(ang)),
                y2: round1(cy + rOut * Math.sin(ang)),
                dotR: round2(1.2 + rng() * 1.6),
            });
        }
        const sparks: FireworkBurst["sparks"] = [];
        const nSparks = Math.floor(nRays / 2);
        for (let j = 0; j < nSparks; j += 1) {
            const ang = (2 * Math.PI * (j + 0.5)) / nSparks + (rng() * 0.2 - 0.1);
            const rr = r * (1.04 + rng() * 0.16);
            sparks.push({
                x: round1(cx + rr * Math.cos(ang)),
                y: round1(cy + rr * Math.sin(ang)),
                r: round2(0.7 + rng() * 0.9),
            });
        }
        const launchX = round1(cx + (rng() * 120 - 60));
        const ctrlX = round1((launchX + cx) / 2 + (rng() * 60 - 30));
        const trail = `M ${launchX},${height} Q ${ctrlX},${round1((height + cy) / 2)} ${cx},${round1(cy + r * 0.92)}`;
        return {
            name: item.name,
            count: item.count,
            cx,
            cy,
            r: round1(r),
            core: round1(core),
            rays,
            sparks,
            trail,
            colorKey: palette[idx % palette.length],
            fontSize: round1(13 + 7 * ratio),
        };
    });

    return { width, height, bursts };
}

export interface LuckMountainsGeometry {
    width: number;
    height: number;
    linePath: string;
    areaPath: string;
    backLine: string;
    backArea: string;
    maxPt: { x: number; y: number; v: number; anchor: "start" | "middle" | "end" };
    minPt: { x: number; y: number; v: number; anchor: "start" | "middle" | "end" };
}

function anchorFor(x: number, width: number): "start" | "middle" | "end" {
    if (x < width * 0.18) return "start";
    if (x > width * 0.82) return "end";
    return "middle";
}

export function buildLuckMountains(values: number[]): LuckMountainsGeometry | null {
    if (values.length < 5) return null;
    const width = 760;
    const height = 256;
    const padX = 34;
    const padTop = 46;
    const baselineY = height - 8;
    const innerW = width - padX * 2;
    const innerH = baselineY - padTop - 34;
    const n = values.length;

    const pts = values.map((val, i) => {
        const clamped = Math.max(0, Math.min(100, Math.trunc(val)));
        const x = round1(padX + (innerW * i) / Math.max(1, n - 1));
        const y = round1(padTop + innerH * (1 - clamped / 100) + 20);
        return { x, y, v: clamped };
    });

    const xy: Array<[number, number]> = [
        [0, round1((pts[0].y + baselineY) / 2)],
        ...pts.map(p => [p.x, p.y] as [number, number]),
        [width, round1((pts[n - 1].y + baselineY) / 2)],
    ];
    const linePath = smoothPath(xy, padTop - 6, baselineY);
    const areaPath = `${linePath} L ${width},${baselineY} L 0,${baselineY} Z`;

    const backPts: Array<[number, number]> = [[0, round1(padTop + innerH * 0.45)]];
    for (let i = 0; i < n; i += 1) {
        let sum = 0;
        let cnt = 0;
        for (let j = Math.max(0, i - 2); j < Math.min(n, i + 3); j += 1) {
            sum += pts[j].v;
            cnt += 1;
        }
        const avg = sum / cnt;
        const y = padTop + innerH * (1 - avg / 100) - 18 + Math.sin(i * 0.9) * 10;
        backPts.push([pts[i].x, round1(Math.max(padTop - 30, y))]);
    }
    backPts.push([width, round1(padTop + innerH * 0.5)]);
    const backLine = smoothPath(backPts);
    const backArea = `${backLine} L ${width},${baselineY} L 0,${baselineY} Z`;

    let maxPt = pts[0];
    let minPt = pts[0];
    for (const p of pts) {
        if (p.v > maxPt.v) maxPt = p;
        if (p.v < minPt.v) minPt = p;
    }

    return {
        width,
        height,
        linePath,
        areaPath,
        backLine,
        backArea,
        maxPt: { ...maxPt, anchor: anchorFor(maxPt.x, width) },
        minPt: { ...minPt, anchor: anchorFor(minPt.x, width) },
    };
}

export interface TopicCloudItem {
    text: string;
    size: number;
    tilt: number;
    tone: "ink" | "accent" | "seal" | "blue";
    lift: number;
}

export function buildTopicCloud(topics: string[]): TopicCloudItem[] {
    const sizes = [34, 21, 27, 18, 24, 19, 29, 17, 22, 20];
    const tilts = [-3, 2, -1, 3.5, -2.5, 1.5, -4, 2.5, -1.5, 3];
    const tones: TopicCloudItem["tone"][] = [
        "ink",
        "accent",
        "ink",
        "seal",
        "blue",
        "ink",
        "accent",
        "ink",
        "seal",
        "blue",
    ];
    return topics.slice(0, 10).map((text, i) => ({
        text,
        size: sizes[i % 10],
        tilt: tilts[i % 10],
        tone: tones[i % 10],
        lift: ((i * 7) % 13) - 6,
    }));
}
