// The systems map's content (src/data/sistemas.yaml): nodes, links and the geometry of the diagram.
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import type { L } from './estrategia';

export interface MapNode {
  label: L;
  time: L;
  kind: 'suelo' | 'agua' | 'perdida' | 'decision' | 'cultivo' | 'mercado';
  pos: { x: number; y: number };
  note: L;
}
export interface MapLink {
  id: string;
  from: string;
  to: string;
  sign: '+' | '−';
  delay?: boolean;
  strong?: boolean; // a bigger sign and a thicker line: the effect weighs more than that of other arrows
  bend?: number;
  arch?: number; // leaves the top of the first box straight up and comes down on the top of the second; the number is its height as a share of the distance between them
  lift?: number; // control point raised this far above the arrow (with arrive: above its start), so it scales with wherever the nodes sit
  arrive?: { x: number; y: number }; // like ctrl2 but as an offset from the target node, so it follows the node when it moves
  ctrl2?: { x: number; y: number }; // with ctrl, makes the arrow a cubic: it leaves towards ctrl and arrives from ctrl2
  ctrl?: { x: number; y: number }; // absolute control point, for an arrow that must go round the outside
  at?: number; // where along the arrow the sign sits (0–1), 0.5 unless two signs would collide
  why: L;
}
export interface Scenario {
  label: L;
  story: L;
  states: Record<string, ['up' | 'down', 'good' | 'bad']>; // nodes left out show no arrow
}
// A feedback loop named on the map. Its label sits at the middle of the `anchor` nodes plus `offset`, so it
// follows them when they are dragged.
export interface MapLoop {
  id: string;
  name: L;
  why: L;
  paths: string[][]; // node ids in order, closing back on the first; several when the loop has variants
  anchor: string[];
  offset?: { x: number; y: number };
  small?: boolean; // no room for the name: show only the numbered circle
}
export interface Sistemas {
  eyebrow: L;
  title: L;
  intro: L;
  footnote: L;
  stage?: { w: number; h: number }; // defaults to STAGE
  box?: { w: number; h: number }; // node size, defaults to BOX
  curve?: number; // bend given to every arrow that has none of its own, so all of them are arcs
  frame?: boolean; // false draws the diagram without its bordered box
  kinds: Record<string, L>;
  nodes: Record<string, MapNode>;
  links: MapLink[];
  scenarios: Record<string, Scenario>;
  walk: string[];
  loops?: MapLoop[];
}

const cache = new Map<string, Sistemas>();
// One map per file in src/data (sistemas.yaml, sistemas-mercado.yaml, ...).
export function loadSistemas(name = 'sistemas.yaml'): Sistemas {
  let s = cache.get(name);
  if (!s || import.meta.env.DEV) {
    s = yaml.load(fs.readFileSync(path.join(process.cwd(), 'src/data', name), 'utf8')) as Sistemas;
    cache.set(name, s);
  }
  return s;
}

// Stage size and node box, in the diagram's own units.
export const STAGE = { w: 1000, h: 620 };
export const BOX = { w: 180, h: 76 };
export const boxOf = (s: Sistemas) => s.box ?? BOX;
export const stageOf = (s: Sistemas) => s.stage ?? STAGE;

export interface Edge {
  link: MapLink;
  d: string;
  mid: { x: number; y: number };
  tick: { x: number; y: number; a: number } | null; // where the delay mark sits, and its angle
}

// Where the line from `a` towards `b` leaves a's box, with a small gap.
function edgePoint(a: { x: number; y: number }, b: { x: number; y: number }, gap: number, BOX: { w: number; h: number }) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const k = Math.min((BOX.w / 2 + gap) / Math.abs(dx || 1e-6), (BOX.h / 2 + gap) / Math.abs(dy || 1e-6));
  return { x: a.x + dx * k, y: a.y + dy * k };
}

export function edges(s: Sistemas): Edge[] {
  const box = boxOf(s);
  return s.links.map((link) => {
    const a = s.nodes[link.from].pos, b = s.nodes[link.to].pos;
    // The control point sits off the middle of the two centres by `bend` × their distance; the curve leaves
    // each box in the direction of that control point, so a strong bend leaves from the side it bows towards.
    const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / dist, ny = (b.x - a.x) / dist; // right of the direction of travel
    const H = link.arch != null ? link.arch * dist : 0;
    const c = link.arch != null ? { x: a.x, y: a.y - H } : link.lift != null ? (link.arrive ? { x: a.x + (b.x - a.x) * 0.3, y: a.y - link.lift } : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - link.lift }) : link.ctrl ?? { x: (a.x + b.x) / 2 + nx * (link.bend ?? s.curve ?? 0) * dist, y: (a.y + b.y) / 2 + ny * (link.bend ?? 0) * dist };
    const c2 = link.arch != null ? { x: b.x, y: b.y - H } : link.arrive ? { x: b.x + link.arrive.x, y: b.y + link.arrive.y } : link.ctrl2;
    const p0 = edgePoint(a, c, 3, box), p1 = edgePoint(b, c2 ?? c, 7, box);
    const q = (t: number) => {
      const u = 1 - t;
      return c2
        ? { x: u ** 3 * p0.x + 3 * u * u * t * c.x + 3 * u * t * t * c2.x + t ** 3 * p1.x, y: u ** 3 * p0.y + 3 * u * u * t * c.y + 3 * u * t * t * c2.y + t ** 3 * p1.y }
        : { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y };
    };
    let tick = null;
    if (link.delay) {
      const t0 = q(0.28), t1 = q(0.3);
      tick = { ...t0, a: (Math.atan2(t1.y - t0.y, t1.x - t0.x) * 180) / Math.PI };
    }
    const f = (n: number) => n.toFixed(1);
    return { link, d: c2 ? `M${f(p0.x)} ${f(p0.y)} C${f(c.x)} ${f(c.y)} ${f(c2.x)} ${f(c2.y)} ${f(p1.x)} ${f(p1.y)}` : `M${f(p0.x)} ${f(p0.y)} Q${f(c.x)} ${f(c.y)} ${f(p1.x)} ${f(p1.y)}`, mid: q(link.at ?? 0.5), tick };
  });
}
