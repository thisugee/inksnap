import { describe, expect, it } from "vitest";
import {
  fitOutline,
  recognizeStroke,
  shapeName,
  shapePath,
  type RecognizedBox,
  type RecognizedCurve,
  type RecognizedElbow,
  type RecognizedPolygon,
} from "./index";

type Point = { x: number; y: number };

function rotatePoint(x: number, y: number, centerX: number, centerY: number, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  const dx = x - centerX;
  const dy = y - centerY;
  return {
    x: centerX + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: centerY + dx * Math.sin(radians) + dy * Math.cos(radians),
  };
}

/** A seeded wobble, so a stroke looks drawn by hand and every run draws the same one. */
function wobbler(seed: number, amount: number) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return ((state / 2147483647) * 2 - 1) * amount;
  };
}

/** Points along `corners` in order, `step` apart, each nudged by the wobble. */
function trace(corners: Point[], { step = 4, wobble = 2, seed = 7 } = {}): number[] {
  const nudge = wobbler(seed, wobble);
  const points: number[] = [];
  for (let i = 0; i < corners.length - 1; i++) {
    const a = corners[i]!;
    const b = corners[i + 1]!;
    const steps = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      points.push(a.x + (b.x - a.x) * t + nudge(), a.y + (b.y - a.y) * t + nudge());
    }
  }
  const last = corners.at(-1)!;
  points.push(last.x, last.y);
  return points;
}

function rectangle(x: number, y: number, width: number, height: number, rotation = 0): Point[] {
  const corners = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y },
  ];
  return corners.map(point => rotatePoint(point.x, point.y, x, y, rotation));
}

function ellipse(cx: number, cy: number, rx: number, ry: number, sweep = 360): Point[] {
  const points: Point[] = [];
  for (let degrees = 0; degrees <= sweep; degrees += 5) {
    const radians = (degrees * Math.PI) / 180;
    points.push({ x: cx + Math.cos(radians) * rx, y: cy + Math.sin(radians) * ry });
  }
  return points;
}

function expectBox(found: ReturnType<typeof recognizeStroke>, expected: Omit<RecognizedBox, "center">, tolerance = 8) {
  expect(found?.kind).toBe("box");
  const box = found as RecognizedBox;
  expect(box.geometry).toBe(expected.geometry);
  expect(Math.abs(box.x - expected.x)).toBeLessThan(tolerance);
  expect(Math.abs(box.y - expected.y)).toBeLessThan(tolerance);
  expect(Math.abs(box.width - expected.width)).toBeLessThan(tolerance * 2);
  expect(Math.abs(box.height - expected.height)).toBeLessThan(tolerance * 2);
  expect(Math.abs(box.rotation - expected.rotation)).toBeLessThan(4);
}

describe("recognizeStroke", () => {
  it("finds a rectangle in a closed four-cornered stroke", () => {
    const found = recognizeStroke(trace(rectangle(100, 100, 240, 140)));
    expectBox(found, { kind: "box", geometry: "rectangle", x: 100, y: 100, width: 240, height: 140, rotation: 0 });
  });

  it("finds an ellipse in a closed round stroke", () => {
    const found = recognizeStroke(trace(ellipse(300, 200, 120, 70)));
    expectBox(found, { kind: "box", geometry: "ellipse", x: 180, y: 130, width: 240, height: 140, rotation: 0 });
  });

  it("finds a diamond in a closed stroke whose corners are its sides' middles", () => {
    const found = recognizeStroke(
      trace([
        { x: 200, y: 50 },
        { x: 300, y: 130 },
        { x: 200, y: 210 },
        { x: 100, y: 130 },
        { x: 200, y: 50 },
      ])
    );
    expectBox(found, { kind: "box", geometry: "diamond", x: 100, y: 50, width: 200, height: 160, rotation: 0 });
  });

  it("forgives a gap between a closed stroke's ends", () => {
    const corners = rectangle(0, 0, 200, 120);
    // Stops 20 short of where it began
    corners[corners.length - 1] = { x: 0, y: 20 };
    expect(recognizeStroke(trace(corners))?.kind).toBe("box");
  });

  it("forgives an overshoot past where a closed stroke began", () => {
    const corners = [...rectangle(0, 0, 200, 120), { x: 40, y: 0 }];
    const found = recognizeStroke(trace(corners));
    expectBox(found, { kind: "box", geometry: "rectangle", x: 0, y: 0, width: 200, height: 120, rotation: 0 });
  });

  it("squares up a box drawn a little crooked", () => {
    const found = recognizeStroke(trace(rectangle(100, 100, 240, 140, 5)));
    expect((found as RecognizedBox).rotation).toBe(0);
  });

  it("keeps the turn of a box drawn clearly turned, about its top left corner as rectangles turn", () => {
    const found = recognizeStroke(trace(rectangle(100, 100, 240, 140, 30)));
    expectBox(found, { kind: "box", geometry: "rectangle", x: 100, y: 100, width: 240, height: 140, rotation: 30 });
  });

  it("finds a line in a nearly straight open stroke", () => {
    const found = recognizeStroke(
      trace([
        { x: 10, y: 20 },
        { x: 310, y: 60 },
      ])
    );
    expect(found?.kind).toBe("line");
    if (found?.kind !== "line") return;
    expect(Math.hypot(found.start.x - 10, found.start.y - 20)).toBeLessThan(6);
    expect(Math.hypot(found.end.x - 310, found.end.y - 60)).toBeLessThan(6);
  });

  it("finds an arrow in a straight stroke that ends in a head drawn without lifting", () => {
    const found = recognizeStroke(
      trace([
        { x: 0, y: 100 },
        { x: 300, y: 100 },
        { x: 270, y: 80 },
        { x: 300, y: 100 },
        { x: 270, y: 120 },
      ])
    );
    expect(found?.kind).toBe("arrow");
    if (found?.kind !== "arrow") return;
    expect(Math.hypot(found.start.x - 0, found.start.y - 100)).toBeLessThan(6);
    expect(Math.hypot(found.end.x - 300, found.end.y - 100)).toBeLessThan(8);
  });

  it("finds an arrow whose head is a single barb back from the tip", () => {
    const found = recognizeStroke(
      trace([
        { x: 0, y: 0 },
        { x: 200, y: 200 },
        { x: 200, y: 165 },
      ])
    );
    expect(found?.kind).toBe("arrow");
  });

  it("leaves a wavy line alone", () => {
    const wave = Array.from({ length: 40 }, (_, i) => ({ x: i * 10, y: Math.sin(i / 3) * 40 }));
    expect(recognizeStroke(trace(wave))).toBeNull();
  });

  it("leaves handwriting alone", () => {
    const zigzag = Array.from({ length: 12 }, (_, i) => ({ x: i * 20, y: i % 2 === 0 ? 0 : 40 }));
    expect(recognizeStroke(trace(zigzag))).toBeNull();
  });

  it("leaves a dot or a tick alone", () => {
    expect(recognizeStroke([10, 10, 11, 11, 12, 10])).toBeNull();
    expect(
      recognizeStroke(
        trace([
          { x: 0, y: 0 },
          { x: 6, y: 6 },
        ])
      )
    ).toBeNull();
  });

  it("leaves a closed shape with too many corners alone, such as a star", () => {
    const star = Array.from({ length: 11 }, (_, i) => {
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const radius = i % 2 === 0 ? 140 : 56;
      return { x: 200 + Math.cos(angle) * radius, y: 200 + Math.sin(angle) * radius };
    });
    expect(recognizeStroke(trace(star))).toBeNull();
  });
});

/** A closed path through `corners`, back to the first. */
function closed(corners: Point[]): Point[] {
  return [...corners, corners[0]!];
}

function regularCorners(cx: number, cy: number, radius: number, count: number, startDegrees = -90): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = ((startDegrees + (i * 360) / count) * Math.PI) / 180;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}

function asPolygon(found: ReturnType<typeof recognizeStroke>, name: RecognizedPolygon["name"]): RecognizedPolygon {
  expect(found?.kind).toBe("polygon");
  const polygon = found as RecognizedPolygon;
  expect(polygon.name).toBe(name);
  return polygon;
}

function sides(points: Point[]): Point[] {
  return points.map((point, i) => ({
    x: points[(i + 1) % points.length]!.x - point.x,
    y: points[(i + 1) % points.length]!.y - point.y,
  }));
}

const lengthOf = (side: Point) => Math.hypot(side.x, side.y);
/** The angle between two sides' lines, in degrees. */
function between(a: Point, b: Point): number {
  const angle = (Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y)) * 180) / Math.PI;
  return Math.min(angle, 180 - angle);
}

describe("polygons", () => {
  it("finds a triangle, and makes one drawn nearly even equilateral", () => {
    const polygon = asPolygon(recognizeStroke(trace(closed(regularCorners(200, 200, 120, 3)))), "triangle");
    const lengths = sides(polygon.points).map(lengthOf);
    for (const length of lengths) expect(Math.abs(length - lengths[0]!)).toBeLessThan(0.5);
    // Standing on a level side
    expect(Math.min(...sides(polygon.points).map(side => Math.abs(side.y)))).toBeLessThan(0.5);
    expect(polygon.center.x).toBeCloseTo(200, -1);
  });

  it("squares a triangle's nearly right corner", () => {
    const polygon = asPolygon(
      recognizeStroke(
        trace(
          closed([
            { x: 104, y: 100 },
            { x: 260, y: 300 },
            { x: 100, y: 302 },
          ])
        )
      ),
      "triangle"
    );
    const [a, b, c] = sides(polygon.points) as [Point, Point, Point];
    const square = [between(a, b), between(b, c), between(c, a)].some(angle => Math.abs(angle - 90) < 0.5);
    expect(square).toBe(true);
  });

  it("makes a triangle with two nearly equal sides symmetric", () => {
    const polygon = asPolygon(
      recognizeStroke(
        trace(
          closed([
            { x: 200, y: 60 },
            { x: 300, y: 262 },
            { x: 96, y: 258 },
          ])
        )
      ),
      "triangle"
    );
    const lengths = sides(polygon.points)
      .map(lengthOf)
      .sort((a, b) => a - b);
    expect(Math.abs(lengths[1]! - lengths[2]!)).toBeLessThan(0.5);
    // Its apex is first: clockwise from the top
    expect(polygon.points[0]!.y).toBeLessThan(polygon.points[1]!.y);
  });

  it("keeps an uneven triangle's corners where they were drawn", () => {
    const polygon = asPolygon(
      recognizeStroke(
        trace(
          closed([
            { x: 100, y: 100 },
            { x: 380, y: 170 },
            { x: 170, y: 300 },
          ])
        )
      ),
      "triangle"
    );
    const near = (x: number, y: number) => polygon.points.some(point => Math.hypot(point.x - x, point.y - y) < 10);
    expect(near(100, 100) && near(380, 170) && near(170, 300)).toBe(true);
  });

  it("finds a parallelogram, with its opposite sides parallel and the top level", () => {
    const polygon = asPolygon(
      recognizeStroke(
        trace(
          closed([
            { x: 140, y: 100 },
            { x: 380, y: 104 },
            { x: 330, y: 240 },
            { x: 88, y: 238 },
          ])
        )
      ),
      "parallelogram"
    );
    const [a, b, c, d] = sides(polygon.points) as [Point, Point, Point, Point];
    expect(between(a, c)).toBeLessThan(0.01);
    expect(between(b, d)).toBeLessThan(0.01);
    expect(Math.abs(a.y)).toBeLessThan(0.5);
  });

  it("finds a trapezoid, symmetric when its legs are nearly equal", () => {
    const polygon = asPolygon(
      recognizeStroke(
        trace(
          closed([
            { x: 160, y: 100 },
            { x: 320, y: 102 },
            { x: 404, y: 260 },
            { x: 80, y: 258 },
          ])
        )
      ),
      "trapezoid"
    );
    const [top, right, bottom, left] = sides(polygon.points) as [Point, Point, Point, Point];
    expect(between(top, bottom)).toBeLessThan(0.01);
    expect(Math.abs(lengthOf(right) - lengthOf(left))).toBeLessThan(0.5);
  });

  it("calls another four-sided polygon a quadrilateral", () => {
    const found = recognizeStroke(
      trace(
        closed([
          { x: 150, y: 80 },
          { x: 350, y: 120 },
          { x: 300, y: 300 },
          { x: 80, y: 200 },
        ])
      )
    );
    expect(asPolygon(found, "quadrilateral").points).toHaveLength(4);
  });

  it("finds a pentagon and a hexagon", () => {
    const pentagon = asPolygon(recognizeStroke(trace(closed(regularCorners(200, 200, 120, 5)))), "pentagon");
    const lengths = sides(pentagon.points).map(lengthOf);
    for (const length of lengths) expect(Math.abs(length - lengths[0]!)).toBeLessThan(0.5);
    const hexagon = asPolygon(recognizeStroke(trace(closed(regularCorners(200, 200, 120, 6, 0)))), "hexagon");
    expect(hexagon.points).toHaveLength(6);
  });

  it("still takes a box for a box, and a circle for an ellipse", () => {
    expect(recognizeStroke(trace(rectangle(100, 100, 240, 140)))?.kind).toBe("box");
    expect(recognizeStroke(trace(rectangle(100, 100, 200, 200)))?.kind).toBe("box");
    const circle = recognizeStroke(trace(ellipse(200, 200, 120, 120)));
    expect(circle?.kind === "box" && circle.geometry).toBe("ellipse");
    const oval = recognizeStroke(trace(ellipse(200, 200, 180, 60)));
    expect(oval?.kind === "box" && oval.geometry).toBe("ellipse");
  });

  it("makes an ellipse drawn nearly round a level circle, wherever its stroke began", () => {
    for (const start of [0, 20, 45, 70]) {
      const round = ellipse(300, 200, 100, 96).map(point => rotatePoint(point.x, point.y, 300, 200, start));
      const found = recognizeStroke(trace(round, { seed: start + 1 })) as RecognizedBox;
      expect(found.geometry).toBe("ellipse");
      expect(found.rotation).toBe(0);
      expect(found.width).toBe(found.height);
      expect(Math.abs(found.center.x - 300)).toBeLessThan(4);
      expect(Math.abs(found.center.y - 200)).toBeLessThan(4);
    }
  });

  it("keeps an oval an oval, with its turn", () => {
    const oval = ellipse(300, 200, 140, 70).map(point => rotatePoint(point.x, point.y, 300, 200, 30));
    const found = recognizeStroke(trace(oval)) as RecognizedBox;
    expect(found.geometry).toBe("ellipse");
    expect(Math.abs(found.rotation - 30)).toBeLessThan(4);
    expect(Math.abs(found.width - 280)).toBeLessThan(16);
    expect(Math.abs(found.height - 140)).toBeLessThan(16);
  });
});

function arcPoints(cx: number, cy: number, radius: number, fromDegrees: number, toDegrees: number): Point[] {
  const points: Point[] = [];
  const step = fromDegrees < toDegrees ? 4 : -4;
  for (let degrees = fromDegrees; step > 0 ? degrees <= toDegrees : degrees >= toDegrees; degrees += step) {
    const radians = (degrees * Math.PI) / 180;
    points.push({ x: cx + Math.cos(radians) * radius, y: cy + Math.sin(radians) * radius });
  }
  return points;
}

describe("arcs and curved arrows", () => {
  it("finds an arc on the circle it was drawn round", () => {
    const found = recognizeStroke(trace(arcPoints(200, 200, 100, 0, 180)));
    expect(found?.kind).toBe("arc");
    const arc = found as RecognizedCurve;
    expect(Math.hypot(arc.center.x - 200, arc.center.y - 200)).toBeLessThan(6);
    expect(Math.abs(arc.radius - 100)).toBeLessThan(6);
    // Round the bottom, clockwise on screen, through its lowest point
    expect(Math.abs(arc.sweep - 180)).toBeLessThan(6);
    expect(Math.abs(arc.through.y - 300)).toBeLessThan(6);
  });

  it("finds a shallow arc, and gives an anticlockwise one a negative sweep", () => {
    const found = recognizeStroke(trace(arcPoints(200, 400, 300, -60, -120))) as RecognizedCurve;
    expect(found?.kind).toBe("arc");
    expect(found.sweep).toBeLessThan(-50);
    expect(found.sweep).toBeGreaterThan(-70);
  });

  it("finds a curved arrow whose head is drawn back along the curve", () => {
    const shaft = arcPoints(200, 300, 160, 200, 340);
    const tip = shaft.at(-1)!;
    // The curve runs clockwise, so at its tip it heads along (-sin, cos) of 340°
    const radians = (340 * Math.PI) / 180;
    const back = { x: Math.sin(radians), y: -Math.cos(radians) };
    const barb = (degrees: number) => rotatePoint(tip.x + back.x * 26, tip.y + back.y * 26, tip.x, tip.y, degrees);
    const found = recognizeStroke(trace([...shaft, barb(30), tip, barb(-30)], { step: 3, wobble: 1 }));
    expect(found?.kind).toBe("curved-arrow");
    const arrow = found as RecognizedCurve;
    expect(Math.hypot(arrow.end.x - tip.x, arrow.end.y - tip.y)).toBeLessThan(8);
  });

  it("leaves an S-curve alone", () => {
    const s = [...arcPoints(150, 150, 60, 90, 270), ...arcPoints(150, 270, 60, -90, 90).reverse()];
    expect(recognizeStroke(trace(s))).toBeNull();
  });
});

function asElbow(found: ReturnType<typeof recognizeStroke>, kind: RecognizedElbow["kind"]): RecognizedElbow {
  expect(found?.kind).toBe(kind);
  return found as RecognizedElbow;
}

function expectNear(point: Point, x: number, y: number, tolerance = 6) {
  expect(Math.hypot(point.x - x, point.y - y)).toBeLessThan(tolerance);
}

/** The elbow's runs, from its start through each corner to its end. */
function runs(elbow: RecognizedElbow): Point[] {
  return sides([elbow.start, ...elbow.corners, elbow.end]).slice(0, -1);
}

describe("elbows and elbow arrows", () => {
  it("finds an elbow in a stroke that runs level, then turns square to run upright", () => {
    const elbow = asElbow(
      recognizeStroke(
        trace([
          { x: 100, y: 100 },
          { x: 300, y: 100 },
          { x: 300, y: 260 },
        ])
      ),
      "elbow"
    );
    expectNear(elbow.start, 100, 100);
    expect(elbow.corners).toHaveLength(1);
    expectNear(elbow.corners[0]!, 300, 100);
    expectNear(elbow.end, 300, 260);
  });

  it("makes each run exactly level or upright", () => {
    const elbow = asElbow(
      recognizeStroke(
        trace([
          { x: 100, y: 100 },
          { x: 260, y: 112 },
          { x: 248, y: 220 },
          { x: 420, y: 230 },
        ])
      ),
      "elbow"
    );
    expect(elbow.corners).toHaveLength(2);
    for (const run of runs(elbow)) expect(Math.min(Math.abs(run.x), Math.abs(run.y))).toBeLessThan(0.01);
  });

  it("finds an elbow arrow whose head is drawn back along its last run", () => {
    const elbow = asElbow(
      recognizeStroke(
        trace([
          { x: 100, y: 100 },
          { x: 100, y: 240 },
          { x: 320, y: 240 },
          { x: 294, y: 222 },
          { x: 320, y: 240 },
          { x: 294, y: 258 },
        ])
      ),
      "elbow-arrow"
    );
    expectNear(elbow.start, 100, 100);
    expect(elbow.corners).toHaveLength(1);
    expectNear(elbow.corners[0]!, 100, 240);
    expectNear(elbow.end, 320, 240, 8);
  });

  it("finds an elbow arrow whose head is a single barb", () => {
    const elbow = asElbow(
      recognizeStroke(
        trace([
          { x: 400, y: 100 },
          { x: 200, y: 100 },
          { x: 200, y: 200 },
          { x: 100, y: 200 },
          { x: 124, y: 182 },
        ])
      ),
      "elbow-arrow"
    );
    expect(elbow.corners).toHaveLength(2);
    expectNear(elbow.end, 100, 200, 8);
  });

  it("squares a corner drawn rounded", () => {
    const elbow = asElbow(
      recognizeStroke(
        trace([{ x: 100, y: 100 }, ...arcPoints(260, 140, 40, -90, 0), { x: 300, y: 300 }], { wobble: 1.5 })
      ),
      "elbow"
    );
    expect(elbow.corners).toHaveLength(1);
    expectNear(elbow.corners[0]!, 300, 100);
  });

  it("leaves a corner cut across by a long diagonal alone, or one with a spike drawn out from it", () => {
    const cut = trace([
      { x: 100, y: 100 },
      { x: 450, y: 100 },
      { x: 500, y: 150 },
      { x: 500, y: 260 },
    ]);
    expect(recognizeStroke(cut)).toBeNull();
    const spike = trace([
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 380, y: 20 },
      { x: 300, y: 100 },
      { x: 300, y: 260 },
    ]);
    expect(recognizeStroke(spike)).toBeNull();
  });

  it("finds an elbow that turns back on itself, as a connector between two sides facing the same way", () => {
    const elbow = asElbow(
      recognizeStroke(
        trace([
          { x: 100, y: 100 },
          { x: 300, y: 100 },
          { x: 300, y: 260 },
          { x: 120, y: 260 },
        ])
      ),
      "elbow"
    );
    expect(elbow.corners).toHaveLength(2);
  });

  it("still takes a straight stroke for a line or an arrow, and a curve for an arc", () => {
    expect(
      recognizeStroke(
        trace([
          { x: 0, y: 0 },
          { x: 300, y: 0 },
        ])
      )?.kind
    ).toBe("line");
    expect(
      recognizeStroke(
        trace([
          { x: 0, y: 100 },
          { x: 300, y: 100 },
          { x: 270, y: 80 },
          { x: 300, y: 100 },
          { x: 270, y: 120 },
        ])
      )?.kind
    ).toBe("arrow");
    expect(recognizeStroke(trace(arcPoints(200, 200, 100, 0, 180)))?.kind).toBe("arc");
  });

  it("leaves a stroke whose runs aren't level and upright alone, such as a check mark or a V", () => {
    const check = trace([
      { x: 100, y: 160 },
      { x: 150, y: 220 },
      { x: 280, y: 60 },
    ]);
    expect(recognizeStroke(check)).toBeNull();
    const turned = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 260 },
    ].map(point => rotatePoint(point.x, point.y, 200, 180, 40));
    expect(recognizeStroke(trace(turned))).toBeNull();
  });

  it("leaves a staircase of more than four corners alone", () => {
    const stairs = Array.from({ length: 4 }, (_, i) => [
      { x: 100 + i * 40, y: 100 + i * 40 },
      { x: 140 + i * 40, y: 100 + i * 40 },
    ]).flat();
    expect(recognizeStroke(trace(stairs))).toBeNull();
  });

  it("leaves a stroke that doubles back along its own run alone", () => {
    const back = trace([
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 220 },
      { x: 300, y: 140 },
    ]);
    expect(recognizeStroke(back)).toBeNull();
  });

  it("names elbows for shapes, and leaves one out when it isn't asked for", () => {
    const stroke = trace([
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 260 },
    ]);
    expect(shapeName(recognizeStroke(stroke)!)).toBe("elbow");
    expect(recognizeStroke(stroke, { shapes: ["line", "arrow"] })).toBeNull();
    expect(recognizeStroke(stroke, { shapes: ["elbow"] })?.kind).toBe("elbow");
  });
});

/** A head at `tip` of a shaft that leaves it toward `toward`: barb, tip, barb, or one barb and the tip. */
function headAt(tip: Point, toward: Point, barbs: 1 | 2 = 2, size = 28): Point[] {
  const length = Math.hypot(toward.x - tip.x, toward.y - tip.y);
  const back = { x: tip.x + ((toward.x - tip.x) / length) * size, y: tip.y + ((toward.y - tip.y) / length) * size };
  const barb = (degrees: number) => rotatePoint(back.x, back.y, tip.x, tip.y, degrees);
  return barbs === 2 ? [barb(32), tip, barb(-32)] : [barb(32)];
}

describe("arrows with a head at the start", () => {
  const a = { x: 100, y: 200 };
  const b = { x: 400, y: 220 };

  it("finds a straight arrow with a head at both ends, of two barbs or one", () => {
    for (const barbs of [1, 2] as const) {
      const found = recognizeStroke(trace([...headAt(a, b, barbs), a, b, ...headAt(b, a, barbs)]));
      expect(found).toMatchObject({ kind: "arrow", startHead: true });
      if (found?.kind !== "arrow") return;
      expectNear(found.start, a.x, a.y, 8);
      expectNear(found.end, b.x, b.y, 8);
    }
  });

  it("finds an elbow arrow with a head at both ends", () => {
    const corner = { x: 340, y: 100 };
    const start = { x: 100, y: 100 };
    const end = { x: 340, y: 300 };
    const found = recognizeStroke(trace([...headAt(start, corner), start, corner, end, ...headAt(end, corner)]));
    const elbow = asElbow(found, "elbow-arrow");
    expect(elbow.startHead).toBe(true);
    expectNear(elbow.start, start.x, start.y, 8);
    expect(elbow.corners).toHaveLength(1);
    expectNear(elbow.end, end.x, end.y, 8);
  });

  it("finds a curved arrow with a head at both ends", () => {
    const shaft = arcPoints(200, 300, 160, 200, 340);
    const [start, end] = [shaft[0]!, shaft.at(-1)!];
    const found = recognizeStroke(
      trace([...headAt(start, shaft[3]!), ...shaft, ...headAt(end, shaft.at(-4)!)], { step: 3, wobble: 1 })
    );
    expect(found).toMatchObject({ kind: "curved-arrow", startHead: true });
    const arrow = found as RecognizedCurve;
    expectNear(arrow.start, start.x, start.y, 8);
    expectNear(arrow.end, end.x, end.y, 8);
  });

  it("turns an arrow with a head at its start only round, to end at its head", () => {
    const straight = recognizeStroke(trace([...headAt(a, b), a, b]));
    expect(straight?.kind).toBe("arrow");
    if (straight?.kind !== "arrow") return;
    expect(straight.startHead).toBeUndefined();
    expectNear(straight.start, b.x, b.y, 8);
    expectNear(straight.end, a.x, a.y, 8);

    const corners = [
      { x: 100, y: 100 },
      { x: 240, y: 100 },
      { x: 240, y: 220 },
      { x: 400, y: 220 },
    ];
    const elbow = asElbow(recognizeStroke(trace([...headAt(corners[0]!, corners[1]!), ...corners])), "elbow-arrow");
    expectNear(elbow.end, 100, 100, 8);
    expectNear(elbow.corners[0]!, 240, 220, 8);
    expectNear(elbow.corners[1]!, 240, 100, 8);

    const shaft = arcPoints(200, 300, 160, 200, 340);
    const curve = recognizeStroke(trace([...headAt(shaft[0]!, shaft[3]!), ...shaft], { step: 3, wobble: 1 }));
    expect(curve?.kind).toBe("curved-arrow");
    // Drawn clockwise, so from its other end it runs anticlockwise
    expect((curve as RecognizedCurve).sweep).toBeLessThan(0);
    expectNear((curve as RecognizedCurve).end, shaft[0]!.x, shaft[0]!.y, 8);
  });

  it("leaves startHead out of an arrow with a head at its end only", () => {
    const found = recognizeStroke(trace([a, b, ...headAt(b, a)]));
    expect(found?.kind).toBe("arrow");
    expect(found).not.toHaveProperty("startHead");
  });

  it("leaves a narrow N alone, its short strokes too close to the long one to be barbs", () => {
    const narrow = trace([
      { x: 100, y: 160 },
      { x: 100, y: 100 },
      { x: 136, y: 280 },
      { x: 136, y: 220 },
    ]);
    expect(recognizeStroke(narrow)).toBeNull();
  });

  it("doesn't take a single short stroke before a line for a head, as in a 1 or a check mark", () => {
    const one = trace([
      { x: 100, y: 150 },
      { x: 140, y: 100 },
      { x: 140, y: 300 },
    ]);
    expect(recognizeStroke(one)?.kind).not.toBe("arrow");
    const check = trace([
      { x: 100, y: 160 },
      { x: 130, y: 210 },
      { x: 230, y: 20 },
    ]);
    expect(recognizeStroke(check)?.kind).not.toBe("arrow");
  });
});

describe("fitOutline", () => {
  const hexagon = [
    { x: 0.25, y: 0 },
    { x: 0.75, y: 0 },
    { x: 1, y: 0.5 },
    { x: 0.75, y: 1 },
    { x: 0.25, y: 1 },
    { x: 0, y: 0.5 },
  ];
  const parallelogram = [
    { x: 0.2, y: 0 },
    { x: 1, y: 0 },
    { x: 0.8, y: 1 },
    { x: 0, y: 1 },
  ];

  it("stretches an outline over a recognized polygon", () => {
    const corners = hexagon.map(point => ({ x: 100 + point.x * 200, y: 100 + point.y * 160 }));
    const polygon = asPolygon(recognizeStroke(trace(closed(corners))), "hexagon");
    const box = fitOutline(polygon, hexagon)!;
    expect(box).not.toBeNull();
    expect(Math.abs(box.x - 100)).toBeLessThan(6);
    expect(Math.abs(box.y - 100)).toBeLessThan(6);
    expect(Math.abs(box.width - 200)).toBeLessThan(10);
    expect(Math.abs(box.height - 160)).toBeLessThan(10);
    expect(box.rotation).toBe(0);
  });

  it("turns the box when the polygon was drawn turned", () => {
    const corners = parallelogram.map(point => rotatePoint(100 + point.x * 240, 100 + point.y * 120, 220, 160, 30));
    const polygon = asPolygon(recognizeStroke(trace(closed(corners))), "parallelogram");
    const box = fitOutline(polygon, parallelogram)!;
    expect(box).not.toBeNull();
    expect(Math.abs(box.rotation - 30)).toBeLessThanOrEqual(2);
    expect(Math.hypot(box.center.x - 220, box.center.y - 160)).toBeLessThan(6);
  });

  it("doesn't mirror an outline, so one leaning the other way fits only turned on its side", () => {
    const leaning = parallelogram.map(point => ({ x: 100 + (1 - point.x) * 240, y: 100 + point.y * 120 }));
    const polygon = asPolygon(recognizeStroke(trace(closed(leaning))), "parallelogram");
    expect(Math.abs(fitOutline(polygon, parallelogram)!.rotation)).toBeGreaterThan(45);
  });

  it("matches no outline with another number of corners, or one far from the polygon", () => {
    const polygon = asPolygon(recognizeStroke(trace(closed(regularCorners(200, 200, 120, 5)))), "pentagon");
    expect(fitOutline(polygon, hexagon)).toBeNull();
    const kite = [
      { x: 0.5, y: 0 },
      { x: 1, y: 0.2 },
      { x: 0.5, y: 1 },
      { x: 0, y: 0.2 },
    ];
    const trapezoid = asPolygon(
      recognizeStroke(
        trace(
          closed([
            { x: 160, y: 100 },
            { x: 320, y: 102 },
            { x: 404, y: 260 },
            { x: 80, y: 258 },
          ])
        )
      ),
      "trapezoid"
    );
    expect(fitOutline(trapezoid, kite)).toBeNull();
  });
});

describe("input and options", () => {
  const flat = trace(rectangle(100, 100, 240, 140));
  const pairs = Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2]!, flat[i * 2 + 1]!, 0.5]);
  const objects = pairs.map(([x, y]) => ({ x: x!, y: y! }));

  it("reads [x, y, pressure] pairs and { x, y } points as it reads a flat list", () => {
    const expected = recognizeStroke(flat);
    expect(expected?.kind).toBe("box");
    expect(recognizeStroke(pairs)).toEqual(expected);
    expect(recognizeStroke(objects)).toEqual(expected);
    expect(recognizeStroke([])).toBeNull();
  });

  it("leaves out points that aren't finite numbers", () => {
    const expected = recognizeStroke(flat);
    expect(recognizeStroke([...flat.slice(0, 40), NaN, NaN, ...flat.slice(40)])).toEqual(expected);
    expect(
      recognizeStroke([
        [NaN, NaN],
        [NaN, NaN],
        [Infinity, 0],
      ])
    ).toBeNull();
  });

  it("reads a stroke of any length", () => {
    const long = Array.from({ length: 300_000 }, (_, i) => [i / 1000, (i / 1000) * 0.5]);
    expect(recognizeStroke(long)?.kind).toBe("line");
  });

  it("gives a box's middle, wherever its turn puts it", () => {
    const found = recognizeStroke(trace(rectangle(100, 100, 240, 140, 30))) as RecognizedBox;
    const middle = rotatePoint(220, 170, 100, 100, 30);
    expect(Math.hypot(found.center.x - middle.x, found.center.y - middle.y)).toBeLessThan(8);
  });

  it("looks only for the shapes it's given, leaving one clearly left out as ink", () => {
    const circle = trace(ellipse(300, 200, 100, 100));
    expect(recognizeStroke(circle, { shapes: ["rectangle", "ellipse"] })).toMatchObject({ geometry: "ellipse" });
    expect(recognizeStroke(circle, { shapes: ["rectangle", "arrow"] })).toBeNull();
    const arrow = trace([
      { x: 0, y: 100 },
      { x: 300, y: 100 },
      { x: 270, y: 80 },
      { x: 300, y: 100 },
      { x: 270, y: 120 },
    ]);
    expect(recognizeStroke(arrow, { shapes: ["line"] })).toBeNull();
    expect(recognizeStroke(arrow, { shapes: ["arrow"] })?.kind).toBe("arrow");
  });

  it("names each shape as shapes lists it, and leaves out a polygon or arc not asked for", () => {
    const triangle = trace(
      closed([
        { x: 100, y: 0 },
        { x: 200, y: 180 },
        { x: 0, y: 180 },
      ])
    );
    const arc = trace(arcPoints(200, 200, 100, 0, 180));
    expect(shapeName(recognizeStroke(triangle)!)).toBe("triangle");
    expect(shapeName(recognizeStroke(arc)!)).toBe("arc");
    expect(shapeName(recognizeStroke(trace(rectangle(100, 100, 240, 140)))!)).toBe("rectangle");
    const boxesAndLines = ["line", "arrow", "rectangle", "ellipse", "diamond"] as const;
    expect(recognizeStroke(triangle, { shapes: boxesAndLines })).toBeNull();
    expect(recognizeStroke(arc, { shapes: boxesAndLines })).toBeNull();
  });

  it("takes a smallest size and how near level a box squares up", () => {
    expect(recognizeStroke(flat, { minSize: 400 })).toBeNull();
    const crooked = trace(rectangle(100, 100, 240, 140, 5));
    expect((recognizeStroke(crooked, { levelSnap: 2 }) as RecognizedBox).rotation).toBe(5);
  });
});

describe("shapePath", () => {
  it("draws a line, and an arrow with its head", () => {
    expect(shapePath({ kind: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } })).toBe("M0 0L100 0");
    expect(shapePath({ kind: "arrow", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } }, { headLength: 10 })).toBe(
      "M0 0L100 0M91.34 -5L100 0L91.34 5"
    );
  });

  it("draws each box outline in its turn", () => {
    const box = { kind: "box", x: 0, y: 0, width: 100, height: 50, rotation: 0, center: { x: 50, y: 25 } } as const;
    expect(shapePath({ ...box, geometry: "rectangle" })).toBe("M0 0L100 0L100 50L0 50Z");
    expect(shapePath({ ...box, geometry: "diamond" })).toBe("M50 0L100 25L50 50L0 25Z");
    expect(shapePath({ ...box, geometry: "ellipse" })).toBe("M100 25A50 25 0 1 1 0 25A50 25 0 1 1 100 25Z");
    expect(shapePath({ ...box, geometry: "rectangle", rotation: 90 })).toBe("M0 0L0 100L-50 100L-50 0Z");
  });

  it("draws a polygon through its corners, and an arc or curved arrow round its circle", () => {
    const corners = [
      { x: 50, y: 0 },
      { x: 100, y: 80 },
      { x: 0, y: 80 },
    ];
    expect(shapePath({ kind: "polygon", name: "triangle", points: corners, center: { x: 50, y: 53.33 } })).toBe(
      "M50 0L100 80L0 80Z"
    );
    const arc = {
      start: { x: 100, y: 0 },
      through: { x: 0, y: 100 },
      end: { x: -100, y: 0 },
      center: { x: 0, y: 0 },
      radius: 100,
      sweep: 180,
    };
    expect(shapePath({ kind: "arc", ...arc })).toBe("M100 0A100 100 0 0 1 -100 0");
    // Clockwise round the bottom, it ends heading up, so its head's wings point down
    expect(shapePath({ kind: "curved-arrow", ...arc }, { headLength: 10 })).toBe(
      "M100 0A100 100 0 0 1 -100 0M-105 8.66L-100 0L-95 8.66"
    );
  });

  it("draws an elbow through its corners, and an elbow arrow's head along its last run", () => {
    const elbow = { start: { x: 0, y: 0 }, corners: [{ x: 100, y: 0 }], end: { x: 100, y: 50 } };
    expect(shapePath({ kind: "elbow", ...elbow })).toBe("M0 0L100 0L100 50");
    expect(shapePath({ kind: "elbow-arrow", ...elbow }, { headLength: 10 })).toBe(
      "M0 0L100 0L100 50M105 41.34L100 50L95 41.34"
    );
  });

  it("draws the head at an arrow's start, along the way it leaves", () => {
    const line = { start: { x: 0, y: 0 }, end: { x: 100, y: 0 } };
    expect(shapePath({ kind: "arrow", ...line, startHead: true }, { headLength: 10 })).toBe(
      "M0 0L100 0M91.34 -5L100 0L91.34 5M8.66 5L0 0L8.66 -5"
    );
    const elbow = { start: { x: 0, y: 0 }, corners: [{ x: 100, y: 0 }], end: { x: 100, y: 50 } };
    expect(shapePath({ kind: "elbow-arrow", ...elbow, startHead: true }, { headLength: 10 })).toBe(
      "M0 0L100 0L100 50M105 41.34L100 50L95 41.34M8.66 5L0 0L8.66 -5"
    );
  });
});
