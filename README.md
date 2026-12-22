# inksnap

[![npm version](https://img.shields.io/npm/v/inksnap)](https://www.npmjs.com/package/inksnap)
[![size](https://img.shields.io/bundlephobia/minzip/inksnap)](https://bundlephobia.com/package/inksnap)
[![CI](https://github.com/thisugee/inksnap/actions/workflows/ci.yml/badge.svg)](https://github.com/thisugee/inksnap/actions/workflows/ci.yml)

![A hand-drawn box, triangle and ellipse, an arrow and a curved arrow, each snapping to a clean shape as the pen lifts](https://raw.githubusercontent.com/thisugee/inksnap/main/assets/demo.gif)

Recognize the shape a hand-drawn stroke was meant to be (a line, an arrow, an arc or a curved arrow, an elbow or an elbow arrow, a rectangle, an ellipse, a diamond, or a polygon such as a triangle or a hexagon) and get it back as clean geometry, ready to snap to. When a stroke isn't clearly one of them, you get `null` and the ink stays ink. A wrong guess is worse than none.

- **Snap it, or just read it.** You get the shape's kind, place, size and turn, so it works for gestures and suggestions as well as snapping.
- **Turned boxes.** A box drawn at an angle keeps its angle. One drawn a little crooked is squared up, and an ellipse drawn nearly round comes out a circle.
- **Tidy polygons.** Triangles, parallelograms, trapezoids, pentagons and hexagons come out with sharp corners. One drawn nearly regular is made regular, a nearly square corner square, nearly parallel sides parallel.
- **Arrows drawn in one go.** A straight, curved or elbowed run with a head drawn back from its tip, one barb or both, without lifting the pen. A head at each end works too.
- **Elbows.** A stroke that runs level and upright by turns, as a diagram's connector does, comes out with square corners, even ones drawn rounded.
- **Forgiving.** A closed shape whose ends stop a little short or run a little past is still closed. Fast and slow drawing read the same.
- **Small and standalone:** about 7 KB minified and gzipped, no dependencies and no DOM. It runs in browsers, workers, Node and anywhere else JavaScript does.

## Install

```sh
npm install inksnap
```

## Usage

```ts
import { recognizeStroke, shapePath } from "inksnap";

const shape = recognizeStroke(points);

if (shape) {
  // Draw the clean shape in the stroke's place
  path.setAttribute("d", shapePath(shape));
}
```

`points` can be `[x, y]` or `[x, y, pressure]` pairs, `{ x, y }` objects, or one flat list `[x0, y0, x1, y1, ...]`, so it takes the points you already draw ink from.

### As you draw

Draw the ink while the pen moves, and snap it when the pen lifts:

```ts
import { recognizeStroke, shapePath } from "inksnap";

let points: number[][] = [];

svg.addEventListener("pointerdown", event => {
  points = [[event.offsetX, event.offsetY, event.pressure]];
});

svg.addEventListener("pointermove", event => {
  if (event.buttons !== 1) return;
  points.push([event.offsetX, event.offsetY, event.pressure]);
  ink.setAttribute("d", inkPath(points)); // however you draw ink
});

svg.addEventListener("pointerup", () => {
  const shape = recognizeStroke(points);
  if (shape) ink.setAttribute("d", shapePath(shape)); // and style it as an outline
});
```

The [demo](./demo/main.ts) (`pnpm demo`) draws its ink with [perfect-freehand](https://github.com/steveruizok/perfect-freehand), and also snaps a stroke when the pen holds still at its end.

### On a canvas

`shapePath` gives SVG path data, which a 2D canvas draws through `Path2D`:

```ts
context.stroke(new Path2D(shapePath(shape)));
```

### Only some shapes

A flowchart might take boxes and arrows but no ellipses. Pass `shapes`, and a stroke that's clearly a shape you left out comes back `null` rather than as the nearest one you allowed:

```ts
recognizeStroke(points, { shapes: ["rectangle", "diamond", "arrow"] });
```

`shapeName(shape)` gives a result's name as `shapes` lists it: `"triangle"` for a triangle, `"ellipse"` for an ellipse.

### Polygons as your own shapes

If your app's shapes are outlines drawn in a box, as a flowchart's hexagon is, `fitOutline` finds the box that stretches and turns your outline onto a recognized polygon, or `null` when it doesn't match. Give the outline's corners as shares of its box:

```ts
import { fitOutline, recognizeStroke } from "inksnap";

const hexagon = [
  { x: 0.25, y: 0 },
  { x: 0.75, y: 0 },
  { x: 1, y: 0.5 },
  { x: 0.75, y: 1 },
  { x: 0.25, y: 1 },
  { x: 0, y: 0.5 },
];

const shape = recognizeStroke(points);
const box = shape?.kind === "polygon" ? fitOutline(shape, hexagon) : null;
// box is { x, y, width, height, rotation, center }, as a recognized box's
```

An outline is turned but never mirrored, so a parallelogram leaning the other way from yours fits only turned on its side. If your shapes can't be flipped, leave a fit turned more than 45 degrees as ink.

## What you get back

```ts
type RecognizedShape =
  | { kind: "line" | "arrow"; start: Point; end: Point; startHead?: true }
  | {
      kind: "arc" | "curved-arrow";
      start: Point;
      through: Point; // halfway along it
      end: Point;
      center: Point; // of its circle
      radius: number;
      sweep: number; // degrees it turns through: positive clockwise on screen
      startHead?: true;
    }
  | {
      kind: "elbow" | "elbow-arrow";
      start: Point;
      corners: Point[]; // one to four, in order
      end: Point;
      startHead?: true;
    }
  | {
      kind: "polygon";
      name: "triangle" | "parallelogram" | "trapezoid" | "quadrilateral" | "pentagon" | "hexagon";
      points: Point[]; // clockwise on screen, from the top
      center: Point;
    }
  | {
      kind: "box";
      geometry: "rectangle" | "ellipse" | "diamond";
      x: number; // the top left corner before it's turned
      y: number;
      width: number;
      height: number;
      rotation: number; // degrees, about (x, y): SVG's rotate(rotation, x, y)
      center: Point;
    };
```

`shapeName` names a result, and `shapes` takes the names:

```ts
type ShapeName =
  | "line"
  | "arrow"
  | "arc"
  | "curved-arrow"
  | "elbow"
  | "elbow-arrow"
  | "rectangle"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "parallelogram"
  | "trapezoid"
  | "quadrilateral"
  | "pentagon"
  | "hexagon";
```

For an arrow, a curved arrow or an elbow arrow, `end` is the tip its head was drawn at. One drawn with a head at both ends has `startHead: true`, and one with a head only where the stroke began is turned round, so its head is always at `end`. An elbow's runs are exactly level and upright by turns, from `start` through each corner to `end`, along the middle of where each was drawn. An ellipse drawn nearly round is a circle: as wide as it is tall, and level. A diamond stands on a corner: its corners are the middles of its box's sides. A rectangle or a diamond is a box, never a polygon: a four-cornered polygon is a parallelogram when both pairs of its opposite sides run parallel, a trapezoid when one pair does, and a quadrilateral otherwise.

A polygon is tidied as a box is squared up. One drawn nearly regular is made regular, a triangle's nearly square corner square, nearly parallel sides parallel, and two nearly equal sides equal, so an isosceles triangle or trapezoid comes out symmetric. A side within `levelSnap` of level or upright is made so. An uneven polygon keeps its corners where they were drawn.

## API

Every type named here is exported.

### `recognizeStroke(points, options?): RecognizedShape | null`

The shape the stroke was drawn as, or `null`. `points` is a `StrokeInput`: any of the forms above.

| Option      | Type          | Default |                                                                                                        |
| ----------- | ------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `shapes`    | `ShapeName[]` | all     | The shapes to look for                                                                                 |
| `minSize`   | `number`      | `24`    | Strokes smaller than this across are dots and ticks, never shapes                                      |
| `levelSnap` | `number`      | `10`    | A box turned less than this many degrees is squared up, and so is a polygon's side to level or upright |

### `shapeName(shape): ShapeName`

The result's name as `shapes` lists it.

### `fitOutline(polygon, outline, options?): FittedBox | null`

The box (`{ x, y, width, height, rotation, center }`) that stretches and turns `outline`, its corners as shares of its box (`Point[]`), onto a recognized polygon, or `null` when the outline has another number of corners or no box matches it closely.

| Option      | Type     | Default |                                                                 |
| ----------- | -------- | ------- | --------------------------------------------------------------- |
| `tolerance` | `number` | `0.08`  | How closely it must match, as a share of the box's average side |
| `levelSnap` | `number` | `10`    | A fit turned less than this many degrees is squared up          |

### `shapePath(shape, options?): string`

SVG path data for the shape's outline, with an arrow's head, or both of them.

| Option       | Type     | Default |                                           |
| ------------ | -------- | ------- | ----------------------------------------- |
| `headLength` | `number` | `16`    | How long an arrow's head is, from its tip |

## How it works

1. The stroke is evened out to 96 points along its length, so the speed it was drawn at doesn't matter.
2. It's **closed** when its end comes back near its start: within a fifth of its size, over the last third of the stroke, so an overshoot counts.
3. An **open** stroke is a line when the run to its farthest point stays straight, and an arrow when a short head follows that points back along the shaft. Otherwise it's an elbow when it runs level and upright by turns, each run straight and each turn close to the corner where the runs meet, and an elbow arrow when a head follows its last run. Otherwise it's an arc when it stays close to a circle, turning one way, and a curved arrow when a head follows. A head at the start is looked for first: barbs drawn to a tip, with the shaft leaving from there. With no head at the other end it needs both barbs, since one short stroke and a long one is a 1 or a check mark.
4. A **closed** stroke is measured against a rectangle and an ellipse in the smallest box that holds it, and a diamond along its longest diagonal. The outline it strays from least wins, if it strays little enough. When a square fits both as a rectangle and as a diamond, the one that sits level was meant.
5. It's also measured against a **polygon** through the corners it turns sharply at. Each side is the straight line nearest the stroke between two corners, and each corner is where two sides meet, so a corner drawn rounded comes out sharp. The polygon wins when it fits clearly better than the ellipse and the boxes, and when four corners don't make a box.

Gesture recognizers such as $1 and $P compare a stroke with templates you give them and tell you which it looks most like. inksnap has no templates: it fits each outline to the stroke, so it gives back the shape itself, with its place, size and turn, ready to draw.

## Limits

- Elbows run level and upright, each run within 20 degrees of it, and turn at most four times: one drawn turned stays ink.
- Polygons up to six corners, concave ones too, and arcs of a circle. A shape with more corners comes back an ellipse when it's nearly round, the polygon its sharp corners make when the rest are shallow, and `null` otherwise, as stars, waves, spirals and handwriting do.
- One stroke at a time: a box drawn in four strokes isn't one shape.
- Sizes are in the units of the points you give it. Scale `minSize` if yours aren't pixels.

## Contributing

A stroke it gets wrong is the most useful thing you can send: draw it in the demo (`pnpm demo`), press **Copy stroke** and [open an issue](https://github.com/thisugee/inksnap/issues/new?template=bug_report.yml) with the points. See [CONTRIBUTING.md](./CONTRIBUTING.md) for working on the code.

## License

MIT
