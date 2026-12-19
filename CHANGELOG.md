# Changelog

## Unreleased

- `recognizeStroke` finds elbows and elbow arrows: an open stroke that runs level and upright by turns, at one to four corners, comes back as `{ kind: "elbow" | "elbow-arrow", start, corners, end }` with exactly level and upright runs and square corners, even ones drawn rounded. An elbow arrow's head is drawn as a straight arrow's is. `shapePath` draws them, and `shapes` takes `"elbow"` and `"elbow-arrow"`.
- `RecognizedShape` and `ShapeName` have the elbow's kinds, so code that switches over every kind needs a case for them. Pass `shapes` without them to leave elbows as ink.

## 0.1.0

First release.

- `recognizeStroke` snaps a stroke to a line, an arrow, an arc, a curved arrow, a rectangle, an ellipse, a diamond, or a polygon (a triangle, parallelogram, trapezoid, quadrilateral, pentagon or hexagon), or returns `null`.
- Polygons are tidied: one drawn nearly regular is made regular, a nearly square corner square, nearly parallel sides parallel and nearly equal sides equal.
- Takes `[x, y]` and `[x, y, pressure]` pairs (perfect-freehand's points), `{ x, y }` objects or a flat list.
- Boxes keep their turn, and a box drawn a little crooked is squared up (`levelSnap`). An ellipse drawn nearly round is made a level circle.
- `shapes` looks for only some shapes, and `shapeName` names a result as `shapes` does. `minSize` sets how small a stroke can be and still be a shape.
- `fitOutline` fits an app's own outline in a box, such as a hexagon, to a recognized polygon.
- `shapePath` draws a recognized shape as SVG path data, with an arrow's head.
