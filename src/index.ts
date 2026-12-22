/**
 * inksnap: what a hand-drawn stroke was meant to be. Open strokes can be a line, an arrow, an arc, a
 * curved arrow, an elbow or an elbow arrow; closed ones a rectangle, an ellipse, a diamond, or a
 * polygon of three to six corners. A stroke that matches none of them well gives null, so it can stay as ink: a wrong guess
 * is worse than none.
 *
 * It works on the stroke's geometry alone (no templates, no model): the stroke is evened out to a
 * fixed number of points, found to be open or closed, and measured against each outline.
 */

export interface Point {
  x: number;
  y: number;
}

/**
 * A stroke's points, in any of the forms drawing code keeps them in: `[x, y]` pairs (as
 * perfect-freehand takes them, a pressure after them is ignored), `{ x, y }` objects, or one flat
 * list `[x0, y0, x1, y1, ...]`.
 */
export type StrokeInput = readonly (readonly number[])[] | readonly Readonly<Point>[] | readonly number[];

export interface RecognizedLine {
  kind: "line" | "arrow";
  start: Point;
  /** The line's far end: for an arrow, the tip its head was drawn at. */
  end: Point;
  /** Set when an arrow has a head at its start too. */
  startHead?: true;
}

export type BoxGeometry = "rectangle" | "ellipse" | "diamond";

/**
 * A box, with the outline drawn in it. `x` and `y` are its top left corner before it's turned, and
 * it turns `rotation` degrees (clockwise, with y down) about that corner, as an SVG
 * `rotate(rotation, x, y)` does. `center` is its middle, wherever the turn puts it.
 */
export interface RecognizedBox {
  kind: "box";
  geometry: BoxGeometry;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  center: Point;
}

/**
 * A circular arc from `start` to `end`, passing through `through` halfway along it, on the circle
 * at `center` with `radius`. `sweep` is the angle it turns through in degrees: positive clockwise on
 * screen (with y down), negative anticlockwise. For a curved arrow, `end` is the tip its head was
 * drawn at.
 */
export interface RecognizedCurve {
  kind: "arc" | "curved-arrow";
  start: Point;
  through: Point;
  end: Point;
  center: Point;
  radius: number;
  sweep: number;
  /** Set when a curved arrow has a head at its start too. */
  startHead?: true;
}

/**
 * The polygons a closed stroke can be. A four-cornered one is a parallelogram when both pairs of its
 * opposite sides run parallel, a trapezoid when one pair does, and a quadrilateral otherwise.
 * Rectangles and diamonds are boxes, not polygons.
 */
export type PolygonName = "triangle" | "parallelogram" | "trapezoid" | "quadrilateral" | "pentagon" | "hexagon";

/**
 * A polygon of three to six corners. `points` are its corners clockwise on screen (with y down),
 * from the top one (the leftmost, when two are level at the top). `center` is their average.
 *
 * Polygons are tidied as boxes are squared up: one drawn nearly regular is made regular, a nearly
 * right corner of a triangle square, sides nearly parallel parallel, and two sides nearly equal
 * equal, so an isosceles triangle or trapezoid is symmetric. A side within `levelSnap` of level or
 * upright is made so.
 */
export interface RecognizedPolygon {
  kind: "polygon";
  name: PolygonName;
  points: Point[];
  center: Point;
}

/**
 * A path of level and upright runs turning square at each corner, as a diagram's elbow connector
 * takes: from `start` through `corners`, one to four of them in order, to `end`. For an elbow arrow,
 * `end` is the tip its head was drawn at.
 */
export interface RecognizedElbow {
  kind: "elbow" | "elbow-arrow";
  start: Point;
  corners: Point[];
  end: Point;
  /** Set when an elbow arrow has a head at its start too. */
  startHead?: true;
}

export type RecognizedShape = RecognizedLine | RecognizedCurve | RecognizedElbow | RecognizedBox | RecognizedPolygon;

/** The shapes a stroke can be recognized as. */
export type ShapeName = "line" | "arrow" | "arc" | "curved-arrow" | "elbow" | "elbow-arrow" | BoxGeometry | PolygonName;

const ALL_SHAPES: readonly ShapeName[] = [
  "line",
  "arrow",
  "arc",
  "curved-arrow",
  "elbow",
  "elbow-arrow",
  "rectangle",
  "ellipse",
  "diamond",
  "triangle",
  "parallelogram",
  "trapezoid",
  "quadrilateral",
  "pentagon",
  "hexagon",
];

export interface RecognizeOptions {
  /** Strokes smaller than this across are dots and ticks, never shapes. 24 by default. */
  minSize?: number;
  /**
   * A box turned less than this many degrees is squared up: it was meant to be level. So is a
   * polygon's side, to level or upright. 10 by default.
   */
  levelSnap?: number;
  /**
   * The shapes to look for. All of them by default. A stroke that's clearly one left out gives
   * null, not the nearest one allowed: a flowchart that takes only boxes and arrows leaves a circle
   * as ink.
   */
  shapes?: readonly ShapeName[];
}

/** The name `shapes` gives a recognized shape by. */
export function shapeName(shape: RecognizedShape): ShapeName {
  if (shape.kind === "box") return shape.geometry;
  if (shape.kind === "polygon") return shape.name;
  return shape.kind;
}

const MIN_SIZE = 24;
/** Points a stroke is evened out to, so fast and slow drawing read the same. */
const SAMPLES = 96;
/** How far, as a share of the stroke's size, its end may stop from its start and still close it. */
const CLOSE_GAP = 0.2;
/** Share of the stroke's end that may come back to its start, an overshoot included. */
const CLOSING_TAIL = 0.35;
/** How far, as a share of its half-size, a closed stroke may stray from an outline on average. */
const OUTLINE_FIT = 0.1;
/** How far, as a share of its length, a line may bow and still be straight. */
const STRAIGHT = 0.07;
/** The most, in degrees, a diamond may lean off standing on its corner. */
const MAX_DIAMOND_TILT = 20;
const LEVEL_SNAP = 10;
/** How far, in degrees, a corner of a polygon turns at least. */
const CORNER_TURN = 40;
/** Neighbors on each side a corner's turn is measured across, of the 96 points. */
const CORNER_SPAN = 3;
/** How much better than an ellipse, as a share of its error, a polygon must fit to be taken for one. */
const POLYGON_MARGIN = 0.85;
/** The farthest, as a share of its half-size, a closed stroke may stray from a polygon at any point. */
const POLYGON_WORST = 0.25;
/** Degrees within which sides are taken as parallel, a corner as square or a polygon as regular. */
const TIDY_ANGLE = 10;
/** Share of their average within which sides are taken as equal. */
const TIDY_LENGTH = 0.1;
/** How far a stroke may stray from a circle and still be an arc: on average, and at most, as shares of its chord. */
const ARC_FIT = 0.03;
const ARC_WORST = 0.08;
/** The most an arc may turn through, in degrees: further round, it's an unclosed ellipse. */
const MAX_SWEEP = 320;
/** How far, in degrees, an elbow's run may lean off level or upright. */
const ELBOW_LEAN = 20;
/** The most corners an elbow turns at: more is a staircase or handwriting. */
const MAX_ELBOW_CORNERS = 4;
/** The shortest an elbow's run may be, as a share of the stroke's length. */
const ELBOW_RUN = 0.06;
/**
 * How close, as shares of the shorter of its two runs, the stroke comes to an elbow's corner as it
 * turns there (a corner cut across is no corner), and the farthest it strays from it.
 */
const CORNER_CUT = 0.2;
const CORNER_REACH = 0.5;
/** Where a head at the start ends at the latest, as a share of the stroke: the shaft and any head at its end follow. */
const START_HEAD = 0.45;
/** The most, in degrees, a head's barb at the start may lean off the shaft. */
const START_BARB_LEAN = 60;
/** The least, in degrees, it leans off the shaft: closer, it's a stroke of a letter, as in a narrow N. */
const START_BARB_SPREAD = 15;
/** Neighbors on each side a point's heading is measured across, of the 96 points, to tell an elbow's runs. */
const ELBOW_SPAN = 3;

/** The shape a stroke was drawn as, or null when it isn't clearly one. */
export function recognizeStroke(points: StrokeInput, options: RecognizeOptions = {}): RecognizedShape | null {
  const raw = toPoints(points);
  if (raw.length < 2) return null;
  const diagonal = boundsDiagonal(raw);
  if (diagonal < (options.minSize ?? MIN_SIZE)) return null;
  const samples = resample(raw, SAMPLES);
  const levelSnap = options.levelSnap ?? LEVEL_SNAP;
  const found = isClosed(samples, diagonal) ? recognizeClosed(samples, levelSnap) : recognizeOpen(samples);
  // A shape left out still competed, so a stroke that's clearly one isn't taken for another
  return found && (options.shapes ?? ALL_SHAPES).includes(shapeName(found)) ? found : null;
}

/** The stroke as points, leaving out any that aren't finite numbers. */
function toPoints(input: StrokeInput): Point[] {
  const first = input[0];
  if (first === undefined) return [];
  let points: Point[];
  if (typeof first === "number") {
    const flat = input as readonly number[];
    points = [];
    for (let i = 0; i + 1 < flat.length; i += 2) points.push({ x: flat[i]!, y: flat[i + 1]! });
  } else if (Array.isArray(first)) {
    points = (input as readonly (readonly number[])[]).map(([x = 0, y = 0]) => ({ x, y }));
  } else {
    points = (input as readonly Readonly<Point>[]).map(({ x, y }) => ({ x, y }));
  }
  return points.filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y));
}

function rotatePoint(x: number, y: number, centerX: number, centerY: number, degrees: number): Point {
  if (!degrees) return { x, y };
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = x - centerX;
  const dy = y - centerY;
  return { x: centerX + dx * cos - dy * sin, y: centerY + dx * sin + dy * cos };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pathLength(points: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1]!, points[i]!);
  return length;
}

function boundsDiagonal(points: readonly Point[]): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return Math.hypot(maxX - minX, maxY - minY);
}

/** `count` points evenly spaced along the stroke. */
function resample(points: readonly Point[], count: number): Point[] {
  const step = pathLength(points) / (count - 1);
  if (step === 0) return [points[0]!];
  const result: Point[] = [points[0]!];
  let carried = 0;
  for (let i = 1; i < points.length; i++) {
    let from = points[i - 1]!;
    const to = points[i]!;
    let segment = distance(from, to);
    while (carried + segment >= step && result.length < count) {
      const t = (step - carried) / segment;
      const next = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      result.push(next);
      segment -= step - carried;
      from = next;
      carried = 0;
    }
    carried += segment;
  }
  if (result.length < count) result.push(points.at(-1)!);
  return result;
}

/** Whether the stroke comes back to where it began, stopping a little short or running a little past. */
function isClosed(samples: readonly Point[], diagonal: number): boolean {
  const start = samples[0]!;
  const tail = samples.slice(Math.floor(samples.length * (1 - CLOSING_TAIL)));
  return tail.some(point => distance(point, start) <= diagonal * CLOSE_GAP);
}

// Open strokes

type OpenShape = RecognizedLine | RecognizedElbow | RecognizedCurve;

/** An arrow with a head at its start, or else what the whole stroke is as a shaft with a head at its end or none. */
function recognizeOpen(samples: readonly Point[]): OpenShape | null {
  return recognizeStartHead(samples) ?? recognizeShaft(samples);
}

/** A straight line or arrow, else an elbow or an elbow arrow, else an arc or a curved arrow. */
function recognizeShaft(samples: readonly Point[]): OpenShape | null {
  return recognizeStraight(samples) ?? recognizeElbow(samples) ?? recognizeCurved(samples);
}

/**
 * An arrow whose stroke begins with a head: one barb or both drawn to the tip, then the shaft from
 * there. With a head at its end too, it has `startHead`. With none, it's turned round to end at its
 * head, and the head must have both barbs: one short stroke and a long one is a 1 or a check mark.
 */
function recognizeStartHead(samples: readonly Point[]): OpenShape | null {
  const tipIndex = startHeadEnd(samples);
  if (tipIndex === 0) return null;
  const shape = recognizeShaft(samples.slice(tipIndex));
  if (!shape) return null;
  const tip = shape.start;
  const way = startWay(shape);
  const length = distance(tip, shape.kind === "elbow" || shape.kind === "elbow-arrow" ? shape.corners[0]! : shape.end);
  const head = samples.slice(0, tipIndex);
  const barb = farthestFrom(tip, head);
  const reach = distance(barb, tip);
  if (reach < length * 0.06 || reach > length * 0.35) return null;
  const along = (barb.x - tip.x) * way.x + (barb.y - tip.y) * way.y;
  if (along < reach * Math.cos((START_BARB_LEAN * Math.PI) / 180)) return null;
  // How far the head reaches either side of the shaft
  const aside = head.map(point => (point.y - tip.y) * way.x - (point.x - tip.x) * way.y);
  const spread = reach * Math.sin((START_BARB_SPREAD * Math.PI) / 180);
  const left = Math.min(...aside) <= -spread;
  const right = Math.max(...aside) >= spread;
  if (shape.kind === "arrow" || shape.kind === "elbow-arrow" || shape.kind === "curved-arrow") {
    return left || right ? { ...shape, startHead: true } : null;
  }
  if (!left || !right) return null;
  const turned = { start: shape.end, end: shape.start };
  if (shape.kind === "arc") return { ...shape, ...turned, kind: "curved-arrow", sweep: -shape.sweep };
  if (shape.kind === "elbow") return { ...turned, kind: "elbow-arrow", corners: [...shape.corners].reverse() };
  return { ...turned, kind: "arrow" };
}

/** Where a head at the start gives way to the shaft: the last sharp turn in the stroke's first part, or 0 when there's none. */
function startHeadEnd(samples: readonly Point[]): number {
  for (let i = Math.floor(samples.length * START_HEAD); i > 0; i--) {
    let turn = turnAt(samples, i, 3, false);
    if (turn < 100) continue;
    // On to where it turns most
    for (let before = turnAt(samples, i - 1, 3, false); i > 1 && before > turn; i--) {
      turn = before;
      before = turnAt(samples, i - 2, 3, false);
    }
    return i;
  }
  return 0;
}

/** The way an open shape leaves its start, as a unit vector. */
function startWay(shape: OpenShape): Point {
  if (shape.kind === "arc" || shape.kind === "curved-arrow") return arcTangent(shape, shape.start);
  const next = shape.kind === "elbow" || shape.kind === "elbow-arrow" ? shape.corners[0]! : shape.end;
  const length = distance(shape.start, next) || 1;
  return { x: (next.x - shape.start.x) / length, y: (next.y - shape.start.y) / length };
}

function farthestFrom(origin: Point, points: readonly Point[]): Point {
  return points.reduce((far, point) => (distance(point, origin) > distance(far, origin) ? point : far));
}

/**
 * A line when the stroke runs straight. An arrow when a straight run ends in a short head drawn
 * back from its tip without lifting: one barb, or both. The tip is where the stroke first gets
 * (nearly) as far from its start as it ever does, since barbs point back toward it and a pen
 * drawing both comes back to the tip between them.
 */
function recognizeStraight(samples: readonly Point[]): RecognizedLine | null {
  const start = samples[0]!;
  const farthest = Math.max(...samples.map(point => distance(point, start)));
  let tipIndex = samples.findIndex(point => distance(point, start) >= farthest * 0.97);
  // On to where that first approach turns back
  while (
    tipIndex + 1 < samples.length &&
    distance(samples[tipIndex + 1]!, start) >= distance(samples[tipIndex]!, start)
  ) {
    tipIndex++;
  }
  const tip = samples[tipIndex]!;
  const shaft = distance(start, tip);
  // The run to the tip keeps close to straight
  const bend = Math.max(...samples.slice(0, tipIndex + 1).map(point => distanceToLine(point, start, tip)));
  if (bend > Math.max(4, shaft * STRAIGHT)) return null;

  const head = samples.slice(tipIndex + 1);
  const reach = Math.max(0, ...head.map(point => distance(point, tip)));
  // A hook too small to be a head is the pen lifting: still a line
  if (reach < shaft * 0.06) return { kind: "line", start, end: tip };
  if (reach > shaft * 0.35 || shaft < reach * 2) return null;
  // The head points back along the shaft: its farthest point lies behind the tip, not beside it
  const barb = farthestFrom(tip, head);
  const back = { x: (start.x - tip.x) / shaft, y: (start.y - tip.y) / shaft };
  const cosine = ((barb.x - tip.x) * back.x + (barb.y - tip.y) * back.y) / reach;
  if (cosine < Math.cos((75 * Math.PI) / 180)) return null;
  return { kind: "arrow", start, end: tip };
}

function distanceToLine(point: Point, a: Point, b: Point): number {
  const length = distance(a, b);
  if (length === 0) return distance(point, a);
  return Math.abs((b.x - a.x) * (a.y - point.y) - (a.x - point.x) * (b.y - a.y)) / length;
}

/** Points `from` to `to` of a stroke, heading upright or level. */
interface Stretch {
  from: number;
  to: number;
  upright: boolean;
}

/**
 * A run of an elbow, made square: upright or level, at `offset` across (its x when upright, its y
 * when level), heading `way` along it, drawn from point `from` to point `to`.
 */
interface ElbowRun extends Stretch {
  offset: number;
  way: 1 | -1;
}

/**
 * An elbow when the stroke runs level and upright by turns, with one to four corners between. An
 * elbow arrow when its last run ends in a head, as a straight arrow's does. Each run is made exactly
 * level or upright along the middle of where it was drawn, and the corners are where the runs meet,
 * so a corner drawn rounded comes out square.
 */
function recognizeElbow(samples: readonly Point[]): RecognizedElbow | null {
  const stretches = levelAndUpright(samples);
  // The last run, with its head, is the longest stretch to the end that reads as a line or an
  // arrow: from a later one it would be only a barb. It's read from the middle of the turn before it
  let lastIndex = 1;
  let last: RecognizedLine | null = null;
  for (; lastIndex < stretches.length && !last; lastIndex++) {
    const { from } = stretches[lastIndex]!;
    const middle = Math.round((stretches[lastIndex - 1]!.to + from) / 2);
    last = recognizeStraight([samples[middle]!, ...samples.slice(from)]);
  }
  if (!last) return null;
  const tip = samples.indexOf(last.end);
  const length = pathLength(samples.slice(0, tip + 1));
  // It starts on its first run, give or take where the pen landed
  if (pathLength(samples.slice(0, stretches[0]!.from + 1)) > length * ELBOW_RUN) return null;
  const parts = stretches.slice(0, lastIndex);
  parts[parts.length - 1] = { ...parts.at(-1)!, to: tip };
  const runs: ElbowRun[] = [];
  for (const part of parts) {
    let run = elbowRun(samples, part.from, part.to);
    const previous = runs.at(-1);
    if (run && previous?.upright === run.upright) {
      // Runs the same way round with a wobble between are one, and going back the way it came is no elbow
      if (previous.way !== run.way) return null;
      run = elbowRun(samples, previous.from, run.to);
      runs.pop();
    }
    if (!run) return null;
    runs.push(run);
  }
  if (runs.length < 2 || runs.length > MAX_ELBOW_CORNERS + 1) return null;
  const onRun = (run: ElbowRun, point: Point) =>
    run.upright ? { x: run.offset, y: point.y } : { x: point.x, y: run.offset };
  const meet = (a: ElbowRun, b: ElbowRun) => (a.upright ? { x: a.offset, y: b.offset } : { x: b.offset, y: a.offset });
  const points = [
    onRun(runs[0]!, samples[0]!),
    ...runs.slice(1).map((run, i) => meet(runs[i]!, run)),
    onRun(runs.at(-1)!, samples[tip]!),
  ];
  // Each run, made square, still goes the way it was drawn, and far enough to be one
  const lengths = runs.map(({ upright, way }, i) =>
    upright ? (points[i + 1]!.y - points[i]!.y) * way : (points[i + 1]!.x - points[i]!.x) * way
  );
  if (lengths.some(along => along < length * ELBOW_RUN)) return null;
  // Each corner is where the stroke turned: not off past a diagonal drawn across it, and with
  // nothing drawn far from it on the way round
  for (let i = 1; i < runs.length; i++) {
    const shorter = Math.min(lengths[i - 1]!, lengths[i]!);
    const turn = samples.slice(runs[i - 1]!.to, runs[i]!.from + 1).map(point => distance(point, points[i]!));
    if (Math.min(...turn) > shorter * CORNER_CUT || Math.max(...turn) > shorter * CORNER_REACH) return null;
  }
  return {
    kind: last.kind === "arrow" ? "elbow-arrow" : "elbow",
    start: points[0]!,
    corners: points.slice(1, -1),
    end: points.at(-1)!,
  };
}

/**
 * The stretches of the stroke heading level or upright, in order. A point's heading is taken from
 * `ELBOW_SPAN` points before it to as many after, and a stretch of fewer than three points is a
 * wobble, not a run.
 */
function levelAndUpright(samples: readonly Point[]): Stretch[] {
  const stretches: Stretch[] = [];
  let current: Stretch | null = null;
  for (let i = 0; i <= samples.length; i++) {
    let upright: boolean | null = null;
    if (i < samples.length) {
      const before = samples[Math.max(0, i - ELBOW_SPAN)]!;
      const after = samples[Math.min(samples.length - 1, i + ELBOW_SPAN)]!;
      const lean = lineAngle(minus(after, before), { x: 1, y: 0 });
      upright = lean >= 90 - ELBOW_LEAN ? true : lean <= ELBOW_LEAN ? false : null;
    }
    if (current && current.upright === upright) {
      current.to = i;
      continue;
    }
    if (current && current.to - current.from >= 2) stretches.push(current);
    current = upright === null ? null : { from: i, to: i, upright };
  }
  return stretches;
}

/**
 * Points `from` to `to` as an elbow's run, or null when they bow or lean too far off level or
 * upright to be one.
 */
function elbowRun(samples: readonly Point[], from: number, to: number): ElbowRun | null {
  const points = samples.slice(from, to + 1);
  if (points.length < 2) return null;
  const line = fitLine(points);
  const lean = lineAngle(line.direction, { x: 1, y: 0 });
  const upright = lean > 45;
  if ((upright ? 90 - lean : lean) > ELBOW_LEAN) return null;
  const across = { x: line.point.x + line.direction.x, y: line.point.y + line.direction.y };
  const bow = Math.max(...points.map(point => distanceToLine(point, line.point, across)));
  if (bow > Math.max(4, distance(samples[from]!, samples[to]!) * STRAIGHT)) return null;
  const moved = upright ? samples[to]!.y - samples[from]!.y : samples[to]!.x - samples[from]!.x;
  return { from, to, upright, offset: upright ? line.point.x : line.point.y, way: moved < 0 ? -1 : 1 };
}

/**
 * An arc when the stroke follows a circle, turning one way. A curved arrow when such a run ends in a
 * head drawn back along it from its tip: the tip is the first sharp turn in the stroke's last part.
 * A shaky hand can look like such a turn, so with no head there the whole stroke is tried as an arc.
 */
function recognizeCurved(samples: readonly Point[]): RecognizedCurve | null {
  const tipIndex = headStart(samples);
  if (tipIndex < samples.length - 1) {
    const arc = fitArc(samples.slice(0, tipIndex + 1));
    if (arc && hasHead(arc, samples.slice(tipIndex + 1))) return { kind: "curved-arrow", ...arc };
  }
  const arc = fitArc(samples);
  return arc && { kind: "arc", ...arc };
}

/** Whether `head` is an arrowhead at the arc's end: short, and drawn back along the curve's way. */
function hasHead(arc: Arc, head: readonly Point[]): boolean {
  const tip = arc.end;
  const chord = distance(arc.start, arc.end);
  const barb = farthestFrom(tip, head);
  const reach = distance(barb, tip);
  if (reach < chord * 0.03 || reach > chord * 0.35) return false;
  const way = arcTangent(arc, tip);
  const cosine = (-(barb.x - tip.x) * way.x - (barb.y - tip.y) * way.y) / reach;
  return cosine >= Math.cos((75 * Math.PI) / 180);
}

/** Where a head begins: the first sharp turn in the stroke's last part, or its end when there's none. */
function headStart(samples: readonly Point[]): number {
  const last = samples.length - 1;
  for (let i = Math.floor(samples.length * 0.55); i < last; i++) {
    if (turnAt(samples, i, 3, false) >= 100) return i;
  }
  return last;
}

/** How far, in degrees, the stroke turns at `i`, measured `span` points either side. */
function turnAt(points: readonly Point[], i: number, span: number, cyclic: boolean): number {
  const count = points.length;
  const at = (index: number) =>
    cyclic ? points[((index % count) + count) % count]! : points[Math.max(0, Math.min(count - 1, index))]!;
  const before = at(i - span);
  const point = at(i);
  const after = at(i + span);
  const ax = point.x - before.x;
  const ay = point.y - before.y;
  const bx = after.x - point.x;
  const by = after.y - point.y;
  const lengths = Math.hypot(ax, ay) * Math.hypot(bx, by);
  if (lengths === 0) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / lengths))) * 180) / Math.PI;
}

type Arc = Omit<RecognizedCurve, "kind">;

/**
 * The arc the points follow: close to a circle all along, turning one way, through more than a
 * line's bow and less than nearly all the way round. Its ends are the points' ends, put on the circle.
 */
function fitArc(points: readonly Point[]): Arc | null {
  if (points.length < 8) return null;
  const circle = fitCircle(points);
  if (!circle) return null;
  const { center, radius } = circle;
  const chord = distance(points[0]!, points.at(-1)!);
  if (chord === 0) return null;
  let total = 0;
  let worst = 0;
  for (const point of points) {
    const off = Math.abs(distance(point, center) - radius);
    total += off;
    worst = Math.max(worst, off);
  }
  if (total / points.length > chord * ARC_FIT || worst > chord * ARC_WORST) return null;
  // Its angle round the circle, unwrapped, moves one way: back-and-forth is not an arc. Taken a few
  // points apart, so a shaky hand isn't taken for one going back
  let angle = Math.atan2(points[0]!.y - center.y, points[0]!.x - center.x);
  const first = angle;
  let forward = 0;
  let backward = 0;
  const stride = Math.max(1, Math.floor(points.length / 16));
  const steps = points.filter((_, i) => i > 0 && (i % stride === 0 || i === points.length - 1));
  for (const point of steps) {
    let step = Math.atan2(point.y - center.y, point.x - center.x) - angle;
    if (step > Math.PI) step -= 2 * Math.PI;
    if (step < -Math.PI) step += 2 * Math.PI;
    if (step > 0) forward += step;
    else backward -= step;
    angle += step;
  }
  const turned = angle - first;
  if (Math.min(forward, backward) > (8 * Math.PI) / 180) return null;
  const sweep = Math.abs(turned);
  // Bowing less than a line may is a line; nearly all the way round is an ellipse left open
  if (Math.tan(sweep / 4) / 2 < STRAIGHT || (sweep * 180) / Math.PI > MAX_SWEEP) return null;
  const on = (radians: number) => ({
    x: center.x + Math.cos(radians) * radius,
    y: center.y + Math.sin(radians) * radius,
  });
  return {
    start: on(first),
    through: on(first + turned / 2),
    end: on(angle),
    center,
    radius,
    sweep: (turned * 180) / Math.PI,
  };
}

/** The circle nearest the points, by least squares (Kåsa's fit), or null when they lie in a line. */
function fitCircle(points: readonly Point[]): { center: Point; radius: number } | null {
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  let uu = 0;
  let uv = 0;
  let vv = 0;
  let uR = 0;
  let vR = 0;
  let rr = 0;
  for (const point of points) {
    const u = point.x - meanX;
    const v = point.y - meanY;
    const squared = u * u + v * v;
    uu += u * u;
    uv += u * v;
    vv += v * v;
    uR += u * squared;
    vR += v * squared;
    rr += squared;
  }
  const determinant = uu * vv - uv * uv;
  if (Math.abs(determinant) < 1e-9 * (uu + vv) * (uu + vv)) return null;
  // x² + y² + Du + Ev + F = 0 in coordinates about the mean
  const d = (-uR * vv + vR * uv) / determinant;
  const e = (-vR * uu + uR * uv) / determinant;
  const f = -rr / points.length;
  const radius = Math.sqrt((d * d + e * e) / 4 - f);
  if (!Number.isFinite(radius)) return null;
  return { center: { x: meanX - d / 2, y: meanY - e / 2 }, radius };
}

/** The way an arc runs at a point on it, as a unit vector. */
function arcTangent(arc: Pick<Arc, "center" | "radius" | "sweep">, point: Point): Point {
  const way = arc.sweep >= 0 ? 1 : -1;
  return { x: (-(point.y - arc.center.y) / arc.radius) * way, y: ((point.x - arc.center.x) / arc.radius) * way };
}

// Closed strokes

/** A box around the stroke: its middle, axis direction in degrees and size along and across it. */
interface Frame {
  center: Point;
  angle: number;
  width: number;
  height: number;
}

interface Candidate {
  geometry: RecognizedBox["geometry"];
  frame: Frame;
  error: number;
}

/**
 * The outline the stroke strays from least, if it stays close to it: a rectangle or an ellipse
 * in the smallest box that holds the stroke, a diamond along its longest diagonal, or a polygon
 * through the corners it turns at. A four-cornered polygon is taken only when no box fits.
 */
function recognizeClosed(samples: readonly Point[], levelSnap: number): RecognizedBox | RecognizedPolygon | null {
  const box = closedBox(samples);
  if (!box) return null;
  const polygon = fitPolygon(samples, box.tight);
  if (
    polygon &&
    polygon.error <= OUTLINE_FIT &&
    !(polygon.corners.length === 4 && boxLike(polygon.corners)) &&
    polygon.error < box.boxy.error &&
    polygon.error < box.ellipse.error * POLYGON_MARGIN
  ) {
    return toPolygon(polygon.corners, levelSnap);
  }
  if (box.best.error > OUTLINE_FIT) return null;
  const { geometry, frame } = box.best;
  return toBox(geometry, geometry === "ellipse" ? roundOff(frame) : frame, levelSnap);
}

/**
 * An ellipse drawn nearly round, made a circle: as wide as it is tall, level, about the same
 * middle. A circle has no turn of its own, so the box it's measured in would give it whichever
 * turn its outline happened to lean at.
 */
function roundOff(frame: Frame): Frame {
  if (!nearlyEqual(frame.width, frame.height)) return frame;
  const size = (frame.width + frame.height) / 2;
  return { center: frame.center, angle: 0, width: size, height: size };
}

/**
 * Whether four corners were meant as a box: square corners make a rectangle, and four sides of a
 * length a diamond. Their box fits are left to say which, and how it's turned.
 */
function boxLike(corners: readonly Point[]): boolean {
  if (cornerAngles(corners).every(angle => Math.abs(angle - 90) <= TIDY_ANGLE * 1.5)) return true;
  const lengths = sideLengths(corners);
  const mean = lengths.reduce((sum, length) => sum + length, 0) / 4;
  return lengths.every(length => Math.abs(length - mean) <= TIDY_LENGTH * mean);
}

/**
 * The box outlines measured against the stroke: the ellipse, the better of the rectangle and the
 * diamond (`boxy`), and the best of all. `tight` is the smallest box that holds the stroke.
 */
function closedBox(
  samples: readonly Point[]
): { tight: Frame; ellipse: Candidate; boxy: Candidate; best: Candidate } | null {
  const hull = convexHull(samples);
  if (hull.length < 3) return null;
  const tight = smallestFrame(hull);
  const diagonal = diagonalFrame(hull);
  const candidates: Candidate[] = [
    { geometry: "rectangle", frame: tight, error: outlineError(samples, tight, (u, v) => Math.max(u, v)) },
    { geometry: "ellipse", frame: tight, error: outlineError(samples, tight, (u, v) => Math.hypot(u, v)) },
    { geometry: "diamond", frame: diagonal, error: outlineError(samples, diagonal, (u, v) => u + v) },
  ];
  const [rectangle, ellipse, level] = candidates as [Candidate, Candidate, Candidate];
  // A diamond stands on a corner. One turned well off that is a square or a tilted box
  const diamond = tilt(level.frame) <= MAX_DIAMOND_TILT ? level : { ...level, error: Infinity };
  // When both fit, the one that sits level was meant: a square drawn level is not a diamond
  const bothFit = rectangle.error <= OUTLINE_FIT && diamond.error <= OUTLINE_FIT;
  const boxy = bothFit
    ? tilt(diamond.frame) < tilt(rectangle.frame)
      ? diamond
      : rectangle
    : diamond.error < rectangle.error
      ? diamond
      : rectangle;
  const best = ellipse.error < boxy.error ? ellipse : boxy;
  return { tight, ellipse, boxy, best };
}

/**
 * How far the stroke strays from an outline, on average, as a share of the frame's half-size.
 * `norm` measures a point given as shares of the half-width and half-height: 1 is on the outline.
 */
function outlineError(samples: readonly Point[], frame: Frame, norm: (u: number, v: number) => number): number {
  if (frame.width === 0 || frame.height === 0) return Infinity;
  const radians = (frame.angle * Math.PI) / 180;
  const along = { x: Math.cos(radians), y: Math.sin(radians) };
  let total = 0;
  for (const point of samples) {
    const dx = point.x - frame.center.x;
    const dy = point.y - frame.center.y;
    const u = Math.abs(dx * along.x + dy * along.y) / (frame.width / 2);
    const v = Math.abs(-dx * along.y + dy * along.x) / (frame.height / 2);
    total += Math.abs(norm(u, v) - 1);
  }
  return total / samples.length;
}

/** Andrew's monotone chain. */
function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: Point[] = [];
  for (const point of sorted.reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, point) <= 0) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** The hull's extent along `angle` and across it, as a frame. */
function frameAt(hull: readonly Point[], angle: number): Frame {
  const radians = (angle * Math.PI) / 180;
  const along = { x: Math.cos(radians), y: Math.sin(radians) };
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const point of hull) {
    const u = point.x * along.x + point.y * along.y;
    const v = -point.x * along.y + point.y * along.x;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  return {
    center: { x: midU * along.x - midV * along.y, y: midU * along.y + midV * along.x },
    angle,
    width: maxU - minU,
    height: maxV - minV,
  };
}

/** The smallest-area box that holds the hull: one of its sides lies along a hull edge. */
function smallestFrame(hull: readonly Point[]): Frame {
  let best: Frame | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const frame = frameAt(hull, (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);
    if (!best || frame.width * frame.height < best.width * best.height) best = frame;
  }
  return best!;
}

/** The box along the hull's longest diagonal, which a diamond's corners touch at their middles. */
function diagonalFrame(hull: readonly Point[]): Frame {
  let longest = 0;
  let angle = 0;
  for (let i = 0; i < hull.length; i++) {
    for (let j = i + 1; j < hull.length; j++) {
      const length = distance(hull[i]!, hull[j]!);
      if (length > longest) {
        longest = length;
        angle = (Math.atan2(hull[j]!.y - hull[i]!.y, hull[j]!.x - hull[i]!.x) * 180) / Math.PI;
      }
    }
  }
  return frameAt(hull, angle);
}

/** How far a frame is turned from level, in degrees, whichever way round it lies. */
function tilt(frame: Frame): number {
  const quarter = ((frame.angle % 90) + 90) % 90;
  return Math.min(quarter, 90 - quarter);
}

/**
 * The frame as a rectangle shape's box. Its turn is brought within 45 degrees of level, swapping
 * width and height for each quarter turn taken off, and squared up when it's nearly level.
 */
function toBox(geometry: BoxGeometry, frame: Frame, levelSnap: number): RecognizedBox {
  let { angle, width, height } = frame;
  while (angle > 45) {
    angle -= 90;
    [width, height] = [height, width];
  }
  while (angle <= -45) {
    angle += 90;
    [width, height] = [height, width];
  }
  const rotation = Math.abs(angle) < levelSnap ? 0 : Math.round(angle);
  const { center } = frame;
  // A rectangle turns about its top left corner: put that corner where the turned box's is
  const corner = rotatePoint(center.x - width / 2, center.y - height / 2, center.x, center.y, rotation);
  return {
    kind: "box",
    geometry,
    x: corner.x,
    y: corner.y,
    width,
    height,
    rotation,
    center: { x: center.x, y: center.y },
  };
}

// Polygons

interface PolygonFit {
  corners: Point[];
  /** How far the stroke strays from the polygon on average, as a share of its half-size. */
  error: number;
}

/**
 * The polygon through the corners a closed stroke turns at, three to six of them, or null. Each
 * side is the straight line nearest the stroke between two corners, and each corner where two such
 * lines meet, so a corner drawn rounded or a little short comes out sharp. A corner too weak to
 * stand (its sides nearly parallel, or one too short) is dropped and the sides fitted again.
 */
function fitPolygon(samples: readonly Point[], frame: Frame): PolygonFit | null {
  const loop = closedLoop(samples);
  const count = loop.length;
  const turns = loop.map((_, i) => turnAt(loop, i, CORNER_SPAN, true));
  let corners: number[] = [];
  for (let i = 0; i < count; i++) {
    if (turns[i]! < CORNER_TURN) continue;
    let peak = true;
    for (let offset = -CORNER_SPAN; offset <= CORNER_SPAN && peak; offset++) {
      const other = turns[(i + offset + count) % count]!;
      if (offset !== 0 && (other > turns[i]! || (other === turns[i]! && offset < 0))) peak = false;
    }
    if (peak) corners.push(i);
  }
  const perimeter = pathLength([...loop, loop[0]!]);
  const halfSize = (frame.width + frame.height) / 4;
  if (halfSize === 0) return null;
  while (corners.length >= 3) {
    if (corners.length > 6) return null;
    const weak = weakCorner(loop, corners, turns, perimeter);
    if (weak !== null) {
      corners = corners.filter(index => index !== weak);
      continue;
    }
    const points = cornerPoints(loop, corners)!;
    let total = 0;
    let worst = 0;
    for (const point of loop) {
      const off = distanceToPolygon(point, points);
      total += off;
      worst = Math.max(worst, off);
    }
    if (worst / halfSize > POLYGON_WORST) return null;
    return { corners: points, error: total / count / halfSize };
  }
  return null;
}

/** The stroke as one loop, its overshoot past where it began cut off. */
function closedLoop(samples: readonly Point[]): Point[] {
  const start = samples[0]!;
  let end = samples.length;
  let nearest = Infinity;
  for (let i = Math.floor(samples.length * (1 - CLOSING_TAIL)); i < samples.length; i++) {
    const gap = distance(samples[i]!, start);
    if (gap < nearest) {
      nearest = gap;
      end = i;
    }
  }
  const loop = samples.slice(0, end);
  return loop.length >= 12 ? loop : [...samples];
}

/** A side's line: a point on it and its direction. */
interface Line {
  point: Point;
  direction: Point;
}

/**
 * The corner to drop, or null when all of them stand: one between two nearly parallel sides, else
 * the weaker end of a side too short to be one.
 */
function weakCorner(
  loop: readonly Point[],
  corners: readonly number[],
  turns: readonly number[],
  perimeter: number
): number | null {
  const sides = sideLines(loop, corners);
  const points: Point[] = [];
  for (let i = 0; i < corners.length; i++) {
    const meeting = intersect(sides[(i - 1 + sides.length) % sides.length]!, sides[i]!);
    if (!meeting) return corners[i]!;
    points.push(meeting);
  }
  for (let i = 0; i < corners.length; i++) {
    const next = (i + 1) % corners.length;
    if (distance(points[i]!, points[next]!) < perimeter * 0.06) {
      return turns[corners[i]!]! < turns[corners[next]!]! ? corners[i]! : corners[next]!;
    }
  }
  return null;
}

/**
 * Where the sides between `corners` (indexes into the loop) meet, each side the line nearest the
 * loop between its two corners. Null when two neighboring sides are nearly parallel.
 */
function cornerPoints(loop: readonly Point[], corners: readonly number[]): Point[] | null {
  const sides = sideLines(loop, corners);
  const points: Point[] = [];
  for (let i = 0; i < sides.length; i++) {
    const meeting = intersect(sides[(i - 1 + sides.length) % sides.length]!, sides[i]!);
    if (!meeting) return null;
    points.push(meeting);
  }
  return points;
}

/** Each side's line: the line nearest the loop from one corner to the next. */
function sideLines(loop: readonly Point[], corners: readonly number[]): Line[] {
  const count = loop.length;
  return corners.map((from, i) => {
    const to = corners[(i + 1) % corners.length]!;
    const length = (to - from + count) % count || count;
    // Leave out the rounding at each end
    const trim = length > 8 ? 2 : 0;
    const along: Point[] = [];
    for (let step = trim; step <= length - trim; step++) along.push(loop[(from + step) % count]!);
    return fitLine(along);
  });
}

/** The line nearest the points, through their middle along their main direction. */
function fitLine(points: readonly Point[]): Line {
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const point of points) {
    xx += (point.x - meanX) ** 2;
    xy += (point.x - meanX) * (point.y - meanY);
    yy += (point.y - meanY) ** 2;
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  return { point: { x: meanX, y: meanY }, direction: { x: Math.cos(angle), y: Math.sin(angle) } };
}

/** Where two lines cross, or null when they're within 12 degrees of parallel. */
function intersect(a: Line, b: Line): Point | null {
  const cross = a.direction.x * b.direction.y - a.direction.y * b.direction.x;
  if (Math.abs(cross) < Math.sin((12 * Math.PI) / 180)) return null;
  const t = ((b.point.x - a.point.x) * b.direction.y - (b.point.y - a.point.y) * b.direction.x) / cross;
  return { x: a.point.x + a.direction.x * t, y: a.point.y + a.direction.y * t };
}

function distanceToPolygon(point: Point, corners: readonly Point[]): number {
  let nearest = Infinity;
  for (let i = 0; i < corners.length; i++) {
    nearest = Math.min(nearest, distanceToSegment(point, corners[i]!, corners[(i + 1) % corners.length]!));
  }
  return nearest;
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return distance(point, { x: a.x + dx * t, y: a.y + dy * t });
}

/** The corners as a polygon: named, tidied, levelled and put clockwise from the top. */
function toPolygon(corners: readonly Point[], levelSnap: number): RecognizedPolygon {
  let points = clockwise(corners);
  let name: PolygonName;
  if (points.length === 3) {
    name = "triangle";
    points = tidyTriangle(points);
  } else if (points.length === 4) {
    ({ name, points } = tidyQuadrilateral(points));
  } else {
    name = points.length === 5 ? "pentagon" : "hexagon";
    points = regular(points) ?? points;
  }
  points = fromTop(level(points, levelSnap));
  return { kind: "polygon", name, points, center: centroid(points) };
}

function centroid(points: readonly Point[]): Point {
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}

/** The points clockwise on screen, with y down. */
function clockwise(points: readonly Point[]): Point[] {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return area >= 0 ? [...points] : [...points].reverse();
}

/** The points from the top one round, the leftmost of those level at the top. */
function fromTop(points: readonly Point[]): Point[] {
  let top = 0;
  for (let i = 1; i < points.length; i++) {
    const point = points[i]!;
    const best = points[top]!;
    if (point.y < best.y - 0.5 || (Math.abs(point.y - best.y) <= 0.5 && point.x < best.x)) top = i;
  }
  return [...points.slice(top), ...points.slice(0, top)];
}

function sideLengths(points: readonly Point[]): number[] {
  return points.map((point, i) => distance(point, points[(i + 1) % points.length]!));
}

/** The angle inside the polygon at each corner, in degrees. */
function cornerAngles(points: readonly Point[]): number[] {
  return points.map((point, i) => {
    const before = points[(i - 1 + points.length) % points.length]!;
    const after = points[(i + 1) % points.length]!;
    const a = Math.atan2(before.y - point.y, before.x - point.x);
    const b = Math.atan2(after.y - point.y, after.x - point.x);
    let angle = Math.abs(a - b);
    if (angle > Math.PI) angle = 2 * Math.PI - angle;
    return (angle * 180) / Math.PI;
  });
}

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= TIDY_LENGTH * ((a + b) / 2);
}

/** The regular polygon a nearly regular one was meant to be, about its middle, or null. */
function regular(points: readonly Point[]): Point[] | null {
  const count = points.length;
  const lengths = sideLengths(points);
  const mean = lengths.reduce((sum, length) => sum + length, 0) / count;
  const corner = ((count - 2) * 180) / count;
  if (lengths.some(length => Math.abs(length - mean) > TIDY_LENGTH * 1.5 * mean)) return null;
  if (cornerAngles(points).some(angle => Math.abs(angle - corner) > TIDY_ANGLE)) return null;
  const center = centroid(points);
  const radius = points.reduce((sum, point) => sum + distance(point, center), 0) / count;
  const first = Math.atan2(points[0]!.y - center.y, points[0]!.x - center.x);
  return points.map((_, i) => {
    const angle = first + (i * 2 * Math.PI) / count;
    return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
  });
}

/** An equilateral, right or isosceles triangle, when it was nearly drawn as one. */
function tidyTriangle(points: Point[]): Point[] {
  const even = regular(points);
  if (even) return even;
  const angles = cornerAngles(points);
  const right = angles.findIndex(angle => Math.abs(angle - 90) <= TIDY_ANGLE);
  if (right !== -1) {
    // Keep the corner and its longer side; the other side stands square to it
    const corner = points[right]!;
    let long = points[(right + 1) % 3]!;
    let short = points[(right + 2) % 3]!;
    const swapped = distance(corner, short) > distance(corner, long);
    if (swapped) [long, short] = [short, long];
    const longLength = distance(corner, long);
    let shortLength = distance(corner, short);
    const along = { x: (long.x - corner.x) / longLength, y: (long.y - corner.y) / longLength };
    let across = { x: -along.y, y: along.x };
    if ((short.x - corner.x) * across.x + (short.y - corner.y) * across.y < 0) across = { x: along.y, y: -along.x };
    // Two sides nearly equal about the square corner are equal
    const equal = nearlyEqual(longLength, shortLength);
    const legs = equal ? (longLength + shortLength) / 2 : longLength;
    if (equal) shortLength = legs;
    const newLong = { x: corner.x + along.x * legs, y: corner.y + along.y * legs };
    const newShort = { x: corner.x + across.x * shortLength, y: corner.y + across.y * shortLength };
    const result = [...points];
    result[(right + 1) % 3] = swapped ? newShort : newLong;
    result[(right + 2) % 3] = swapped ? newLong : newShort;
    return result;
  }
  // Two sides nearly equal: the corner between them stands square over the middle of the third
  const lengths = sideLengths(points);
  for (let apex = 0; apex < 3; apex++) {
    const before = (apex + 2) % 3;
    if (!nearlyEqual(lengths[before]!, lengths[apex]!)) continue;
    const a = points[(apex + 1) % 3]!;
    const b = points[before]!;
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const base = distance(a, b);
    const normal = { x: -(b.y - a.y) / base, y: (b.x - a.x) / base };
    const height = (points[apex]!.x - middle.x) * normal.x + (points[apex]!.y - middle.y) * normal.y;
    const result = [...points];
    result[apex] = { x: middle.x + normal.x * height, y: middle.y + normal.y * height };
    return result;
  }
  return points;
}

/** How far apart two directions are, in degrees, either way along a line. */
function lineAngle(a: Point, b: Point): number {
  const angle = Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y)) * (180 / Math.PI);
  return Math.min(angle, 180 - angle);
}

function minus(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

/** A parallelogram, a trapezoid, or another four-sided polygon, tidied as each was meant to be. */
function tidyQuadrilateral(points: Point[]): { name: PolygonName; points: Point[] } {
  const sides = points.map((point, i) => minus(points[(i + 1) % 4]!, point));
  const parallel = [lineAngle(sides[0]!, sides[2]!) <= TIDY_ANGLE, lineAngle(sides[1]!, sides[3]!) <= TIDY_ANGLE];
  if (parallel[0] && parallel[1]) {
    // Opposite sides as their average, about the middle
    const across = { x: (sides[0]!.x - sides[2]!.x) / 2, y: (sides[0]!.y - sides[2]!.y) / 2 };
    const down = { x: (sides[1]!.x - sides[3]!.x) / 2, y: (sides[1]!.y - sides[3]!.y) / 2 };
    const center = centroid(points);
    const first = { x: center.x - (across.x + down.x) / 2, y: center.y - (across.y + down.y) / 2 };
    return {
      name: "parallelogram",
      points: [
        first,
        { x: first.x + across.x, y: first.y + across.y },
        { x: first.x + across.x + down.x, y: first.y + across.y + down.y },
        { x: first.x + down.x, y: first.y + down.y },
      ],
    };
  }
  if (parallel[0] || parallel[1]) {
    // Turn the parallel pair so it's rotated to start at 0: sides 0 (points 0 to 1) and 2 (points 2 to 3)
    const shift = parallel[0] ? 0 : 1;
    const turned = [...points.slice(shift), ...points.slice(0, shift)];
    const [a, b, c, d] = turned as [Point, Point, Point, Point];
    const top = distance(a, b);
    const bottom = distance(c, d);
    // Both parallel sides along their average direction, each about its own middle
    const unitTop = { x: (b.x - a.x) / top, y: (b.y - a.y) / top };
    const unitBottom = { x: (c.x - d.x) / bottom, y: (c.y - d.y) / bottom };
    const way = { x: unitTop.x + unitBottom.x, y: unitTop.y + unitBottom.y };
    const wayLength = Math.hypot(way.x, way.y);
    const along = { x: way.x / wayLength, y: way.y / wayLength };
    const topMiddle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let bottomMiddle = { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 };
    // Legs nearly equal: the bottom's middle stands square under the top's, so it's symmetric
    if (nearlyEqual(distance(b, c), distance(d, a))) {
      const across = { x: -along.y, y: along.x };
      const depth = (bottomMiddle.x - topMiddle.x) * across.x + (bottomMiddle.y - topMiddle.y) * across.y;
      bottomMiddle = { x: topMiddle.x + across.x * depth, y: topMiddle.y + across.y * depth };
    }
    const tidied = [
      { x: topMiddle.x - (along.x * top) / 2, y: topMiddle.y - (along.y * top) / 2 },
      { x: topMiddle.x + (along.x * top) / 2, y: topMiddle.y + (along.y * top) / 2 },
      { x: bottomMiddle.x + (along.x * bottom) / 2, y: bottomMiddle.y + (along.y * bottom) / 2 },
      { x: bottomMiddle.x - (along.x * bottom) / 2, y: bottomMiddle.y - (along.y * bottom) / 2 },
    ];
    return { name: "trapezoid", points: [...tidied.slice(4 - shift), ...tidied.slice(0, 4 - shift)] };
  }
  return { name: "quadrilateral", points };
}

/** The polygon turned about its middle so its side nearest level or upright is exactly so, if that's within `levelSnap` degrees. */
function level(points: readonly Point[], levelSnap: number): Point[] {
  let turn = Infinity;
  for (let i = 0; i < points.length; i++) {
    const side = minus(points[(i + 1) % points.length]!, points[i]!);
    const angle = (Math.atan2(side.y, side.x) * 180) / Math.PI;
    const quarter = ((angle % 90) + 90) % 90;
    const off = quarter < 45 ? quarter : quarter - 90;
    if (Math.abs(off) < Math.abs(turn)) turn = off;
  }
  if (Math.abs(turn) >= levelSnap || turn === 0) return [...points];
  const center = centroid(points);
  return points.map(point => rotatePoint(point.x, point.y, center.x, center.y, -turn));
}

// Fitting an outline in a box

/** A box: its top left corner before it's turned, its size, and its turn, as a recognized box's. */
export interface FittedBox {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  center: Point;
}

export interface FitOutlineOptions {
  /**
   * How far the polygon's corners may sit from the outline's, as a share of the box's average side,
   * at the root mean square. 0.08 by default.
   */
  tolerance?: number;
  /** A fit turned less than this many degrees is squared up. 10 by default. */
  levelSnap?: number;
}

/**
 * The box to stretch and turn an outline to so it matches a recognized polygon, for apps whose
 * shapes are an outline drawn in a box. `outline` is the outline's corners as shares of its box,
 * `{ x: 0, y: 0 }` its top left and `{ x: 1, y: 1 }` its bottom right: a hexagon with pointed sides is
 * `[{ x: 0.25, y: 0 }, { x: 0.75, y: 0 }, { x: 1, y: 0.5 }, { x: 0.75, y: 1 }, { x: 0.25, y: 1 }, { x: 0, y: 0.5 }]`.
 * Null when the outline has another number of corners or no box makes it match closely.
 *
 * The outline is stretched and turned but never mirrored, so a polygon can match it only turned far
 * round: a parallelogram leaning the other way matches the outline turned on its side. An app whose
 * shapes can't be flipped may want to leave a fit turned more than 45 degrees as ink.
 */
export function fitOutline(
  polygon: RecognizedPolygon,
  outline: readonly Point[],
  options: FitOutlineOptions = {}
): FittedBox | null {
  const count = polygon.points.length;
  if (outline.length !== count) return null;
  const shape = clockwise(outline);
  const center = centroid(polygon.points);
  type Fit = {
    score: number;
    turn: number;
    offset: number;
    box: { x: number; y: number; width: number; height: number };
  };
  const fitAt = (turn: number, offset: number): Fit | null => {
    const local = polygon.points.map(point => rotatePoint(point.x, point.y, center.x, center.y, -turn));
    const across = shape.map((_, i) => shape[(i + offset) % count]!);
    const x = fitAxis(
      local.map(point => point.x),
      across.map(point => point.x - 0.5)
    );
    const y = fitAxis(
      local.map(point => point.y),
      across.map(point => point.y - 0.5)
    );
    if (!x || !y || x.scale <= 0 || y.scale <= 0) return null;
    const residual = Math.sqrt((x.residual + y.residual) / count);
    return {
      score: residual / ((x.scale + y.scale) / 2),
      turn,
      offset,
      box: { x: x.middle, y: y.middle, width: x.scale, height: y.scale },
    };
  };
  let best: Fit | null = null;
  for (let turn = -179; turn <= 180; turn++) {
    for (let offset = 0; offset < count; offset++) {
      const fit = fitAt(turn, offset);
      if (
        fit &&
        (!best ||
          fit.score < best.score - 1e-9 ||
          (Math.abs(fit.score - best.score) <= 1e-9 && Math.abs(turn) < Math.abs(best.turn)))
      ) {
        best = fit;
      }
    }
  }
  const tolerance = options.tolerance ?? 0.08;
  if (!best || best.score > tolerance) return null;
  if (best.turn !== 0 && Math.abs(best.turn) < (options.levelSnap ?? LEVEL_SNAP)) {
    const levelled = fitAt(0, best.offset);
    if (levelled && levelled.score <= tolerance) best = levelled;
  }
  const { turn, box } = best;
  // The box's middle, turned back to where the polygon is
  const middle = rotatePoint(box.x, box.y, center.x, center.y, turn);
  const corner = rotatePoint(middle.x - box.width / 2, middle.y - box.height / 2, middle.x, middle.y, turn);
  return { x: corner.x, y: corner.y, width: box.width, height: box.height, rotation: turn, center: middle };
}

/** `values` as `middle + scale * shares`, by least squares, with the squared misses left over. */
function fitAxis(values: readonly number[], shares: readonly number[]) {
  const count = values.length;
  const meanValue = values.reduce((sum, value) => sum + value, 0) / count;
  const meanShare = shares.reduce((sum, share) => sum + share, 0) / count;
  let spread = 0;
  let together = 0;
  for (let i = 0; i < count; i++) {
    spread += (shares[i]! - meanShare) ** 2;
    together += (shares[i]! - meanShare) * (values[i]! - meanValue);
  }
  if (spread === 0) return null;
  const scale = together / spread;
  const middle = meanValue - scale * meanShare;
  let residual = 0;
  for (let i = 0; i < count; i++) residual += (values[i]! - (middle + scale * shares[i]!)) ** 2;
  return { scale, middle, residual };
}

// Drawing

export interface ShapePathOptions {
  /** How long an arrow's head is, from its tip. 16 by default. */
  headLength?: number;
}

/** SVG path data (`d`) for a recognized shape's outline: its shaft and heads for an arrow. */
export function shapePath(shape: RecognizedShape, options: ShapePathOptions = {}): string {
  const at = (point: Point) => `${round(point.x)} ${round(point.y)}`;
  // An open head at `end`, its wings back along `back` (a unit vector)
  const head = (end: Point, back: Point, length: number) => {
    const size = Math.min(options.headLength ?? 16, length / 2);
    const wing = (degrees: number) => rotatePoint(end.x + back.x * size, end.y + back.y * size, end.x, end.y, degrees);
    return `M${at(wing(30))}L${at(end)}L${at(wing(-30))}`;
  };
  const startHead = (arrow: OpenShape, length: number) =>
    arrow.startHead ? head(arrow.start, startWay(arrow), length) : "";
  if (shape.kind === "polygon") return `M${shape.points.map(at).join("L")}Z`;
  if (shape.kind === "arc" || shape.kind === "curved-arrow") {
    const { start, end, radius, sweep } = shape;
    const large = Math.abs(sweep) > 180 ? 1 : 0;
    const curve = `M${at(start)}A${round(radius)} ${round(radius)} 0 ${large} ${sweep > 0 ? 1 : 0} ${at(end)}`;
    if (shape.kind === "arc") return curve;
    const way = arcTangent(shape, end);
    const length = (radius * Math.abs(sweep) * Math.PI) / 180;
    return `${curve}${head(end, { x: -way.x, y: -way.y }, length)}${startHead(shape, length)}`;
  }
  if (shape.kind === "elbow" || shape.kind === "elbow-arrow") {
    const { start, corners, end } = shape;
    const path = `M${[start, ...corners, end].map(at).join("L")}`;
    const from = corners.at(-1) ?? start;
    const length = distance(from, end);
    if (shape.kind === "elbow" || length === 0) return path;
    const atEnd = head(end, { x: (from.x - end.x) / length, y: (from.y - end.y) / length }, length);
    return `${path}${atEnd}${startHead(shape, distance(start, corners[0] ?? end))}`;
  }
  if (shape.kind !== "box") {
    const { start, end } = shape;
    const shaft = `M${at(start)}L${at(end)}`;
    if (shape.kind === "line") return shaft;
    const length = distance(start, end);
    if (length === 0) return shaft;
    const atEnd = head(end, { x: (start.x - end.x) / length, y: (start.y - end.y) / length }, length);
    return `${shaft}${atEnd}${startHead(shape, length)}`;
  }
  const { x, y, width, height, rotation } = shape;
  const turned = (px: number, py: number) => rotatePoint(x + px, y + py, x, y, rotation);
  if (shape.geometry === "ellipse") {
    const rx = width / 2;
    const ry = height / 2;
    const right = turned(width, ry);
    const left = turned(0, ry);
    const arc = (to: Point) => `A${round(rx)} ${round(ry)} ${round(rotation)} 1 1 ${at(to)}`;
    return `M${at(right)}${arc(left)}${arc(right)}Z`;
  }
  const corners =
    shape.geometry === "rectangle"
      ? [turned(0, 0), turned(width, 0), turned(width, height), turned(0, height)]
      : [turned(width / 2, 0), turned(width, height / 2), turned(width / 2, height), turned(0, height / 2)];
  return `M${corners.map(at).join("L")}Z`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
