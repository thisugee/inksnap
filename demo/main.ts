import { getStroke } from "perfect-freehand";
import { recognizeStroke, shapePath, type RecognizedShape } from "../src/index";

// perfect-freehand draws the ink; inksnap says what it was meant to be. Hold the pen still at the
// end of a stroke to snap it there and then, or let it snap when the pen lifts.

const SVG = "http://www.w3.org/2000/svg";
/** How long the pen rests before a stroke snaps. */
const HOLD_MS = 450;
/** How far the pen may drift and still be resting, in pixels. */
const HOLD_SLOP = 4;

const PROMPT =
  "Draw a box, an ellipse, a triangle, a hexagon, a line, an arc or an arrow, straight, curved or elbowed.";

const canvas = document.querySelector<SVGSVGElement>("#canvas")!;
const status = document.querySelector<HTMLElement>("#status")!;
const onRelease = document.querySelector<HTMLInputElement>("#on-release")!;
document.querySelector("#clear")!.addEventListener("click", () => {
  canvas.replaceChildren();
  status.textContent = PROMPT;
});

// The last stroke's points as JSON, for a bug report: a stroke that snapped wrongly becomes a test
const copy = document.querySelector<HTMLButtonElement>("#copy")!;
let lastStroke: number[][] = [];
copy.addEventListener("click", async () => {
  const rounded = lastStroke.map(point => point.map(value => Math.round(value * 10) / 10));
  await navigator.clipboard.writeText(JSON.stringify(rounded));
  status.textContent = `Copied the stroke's ${rounded.length} points.`;
});

// Recording for the README, a frame can take longer to capture than a hold: snap only on lifting
const recording = new URLSearchParams(location.search).has("record");
if (recording) document.body.classList.add("record");

let points: number[][] = [];
let ink: SVGPathElement | null = null;
let holdTimer = 0;
let snapped = false;

canvas.addEventListener("pointerdown", event => {
  canvas.setPointerCapture(event.pointerId);
  points = [penAt(event)];
  snapped = false;
  ink = document.createElementNS(SVG, "path");
  ink.setAttribute("class", "ink");
  canvas.append(ink);
  drawInk();
  waitForHold();
});

canvas.addEventListener("pointermove", event => {
  if (!ink || snapped || event.buttons === 0) return;
  const last = points.at(-1)!;
  const point = penAt(event);
  points.push(point);
  drawInk();
  if (Math.hypot(point[0]! - last[0]!, point[1]! - last[1]!) > HOLD_SLOP) waitForHold();
});

canvas.addEventListener("pointerup", () => {
  window.clearTimeout(holdTimer);
  lastStroke = points;
  copy.disabled = false;
  if (ink && !snapped && onRelease.checked) snap();
  else if (ink && !snapped) status.textContent = "Left as ink.";
  ink = null;
});

/** Where the pen is on the canvas, with its pressure: [x, y, pressure], as perfect-freehand takes points. */
function penAt(event: PointerEvent): number[] {
  const box = canvas.getBoundingClientRect();
  return [event.clientX - box.left, event.clientY - box.top, event.pressure || 0.5];
}

function waitForHold() {
  window.clearTimeout(holdTimer);
  if (recording) return;
  holdTimer = window.setTimeout(() => {
    if (ink && !snapped) snap();
  }, HOLD_MS);
}

/** Puts the shape in the ink's place, or leaves the ink when it isn't clearly one. */
function snap() {
  const shape = recognizeStroke(points);
  if (!shape) {
    status.textContent = "Not clearly a shape: left as ink.";
    return;
  }
  snapped = true;
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("class", "shape");
  path.setAttribute("d", shapePath(shape));
  ink!.replaceWith(path);
  status.textContent = `Snapped to ${describe(shape)}.`;
}

function describe(shape: RecognizedShape): string {
  switch (shape.kind) {
    case "line":
      return "a line";
    case "arrow":
      return `an arrow${heads(shape)}`;
    case "arc":
      return `an arc of ${Math.round(Math.abs(shape.sweep))}°`;
    case "curved-arrow":
      return `a curved arrow of ${Math.round(Math.abs(shape.sweep))}°${heads(shape)}`;
    case "elbow":
    case "elbow-arrow": {
      const corners = shape.corners.length === 1 ? "one corner" : `${shape.corners.length} corners`;
      return `${shape.kind === "elbow" ? "an elbow" : "an elbow arrow"} with ${corners}${heads(shape)}`;
    }
    case "polygon":
      return `a ${shape.name}`;
    case "box": {
      const turn = shape.rotation ? `, turned ${shape.rotation}°` : "";
      const name = shape.geometry === "ellipse" ? "an ellipse" : `a ${shape.geometry}`;
      return `${name}, ${Math.round(shape.width)} × ${Math.round(shape.height)}${turn}`;
    }
  }
}

function heads(shape: { startHead?: true }): string {
  return shape.startHead ? ", with a head at both ends" : "";
}

function drawInk() {
  ink!.setAttribute("d", outlinePath(getStroke(points, { size: 8, thinning: 0.5, smoothing: 0.5, streamline: 0.4 })));
}

/** perfect-freehand's outline points as SVG path data, smoothed with quadratic curves. */
function outlinePath(outline: number[][]): string {
  if (outline.length < 4) return "";
  const mid = (a: number[], b: number[]) => [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];
  let d = `M${mid(outline[0]!, outline[1]!).join(" ")}`;
  for (let i = 1; i < outline.length; i++) {
    const point = outline[i]!;
    const next = mid(point, outline[(i + 1) % outline.length]!);
    d += `Q${point[0]} ${point[1]} ${next[0]} ${next[1]}`;
  }
  return `${d}Z`;
}
