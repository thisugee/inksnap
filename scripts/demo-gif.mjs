// inksnap's README GIF: a box, a triangle and an ellipse, an arrow and a curved arrow, drawn by a
// wobbly hand, each snapping to its shape as the pen lifts. Record with `pnpm gif`.

/** Points `step` apart along `corners`, nudged by a slow wobble so they look drawn by hand. */
function byHand(corners, { step = 5, wobble = 3, seed = 1 } = {}) {
  const points = [];
  let travelled = 0;
  for (let index = 0; index < corners.length - 1; index++) {
    const [ax, ay] = corners[index];
    const [bx, by] = corners[index + 1];
    const length = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.round(length / step));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const along = travelled + length * t;
      const nudge = Math.sin(along / 37 + seed) * wobble + Math.sin(along / 11 + seed * 3) * wobble * 0.35;
      // Nudged across the segment's direction
      points.push([
        ax + (bx - ax) * t - ((by - ay) / length) * nudge,
        ay + (by - ay) * t + ((bx - ax) / length) * nudge,
      ]);
    }
    travelled += length;
  }
  points.push(corners.at(-1));
  return points;
}

function oval(cx, cy, rx, ry, { from = -100, to = 275, tilt = 0.06 } = {}) {
  const corners = [];
  for (let degrees = from; degrees <= to; degrees += 8) {
    const radians = (degrees * Math.PI) / 180;
    const x = Math.cos(radians) * rx;
    const y = Math.sin(radians) * ry;
    corners.push([cx + x - y * tilt, cy + y + x * tilt]);
  }
  return corners;
}

/** Points round a circle from one angle to another, in degrees, clockwise on screen when `to` is larger. */
function arcAround(cx, cy, radius, from, to) {
  const corners = [];
  const step = from < to ? 6 : -6;
  for (let degrees = from; step > 0 ? degrees <= to : degrees >= to; degrees += step) {
    const radians = (degrees * Math.PI) / 180;
    corners.push([cx + Math.cos(radians) * radius, cy + Math.sin(radians) * radius]);
  }
  return corners;
}

/** An arrowhead drawn at the end of `corners` without lifting the pen: one barb, back to the tip, the other. */
function withHead(corners, size = 18) {
  const [tx, ty] = corners.at(-1);
  const [px, py] = corners.at(-2);
  const length = Math.hypot(tx - px, ty - py);
  const back = [((px - tx) / length) * size, ((py - ty) / length) * size];
  const barb = degrees => {
    const radians = (degrees * Math.PI) / 180;
    return [
      tx + back[0] * Math.cos(radians) - back[1] * Math.sin(radians),
      ty + back[0] * Math.sin(radians) + back[1] * Math.cos(radians),
    ];
  };
  return [...corners, barb(30), [tx, ty], barb(-30)];
}

export default {
  url: "http://localhost:3830/?record",
  width: 720,
  height: 360,
  out: "assets/demo.gif",
  async play({ draw, hold }) {
    await hold(0.4);
    // A box, its last side running a little past where it began
    await draw(
      byHand(
        [
          [44, 124],
          [206, 118],
          [210, 276],
          [40, 282],
          [46, 112],
        ],
        { seed: 2 }
      ),
      { perFrame: 4 }
    );
    await hold(0.6);
    await draw(
      byHand(
        [
          [370, 104],
          [452, 272],
          [288, 268],
          [368, 100],
          [376, 116],
        ],
        { seed: 4 }
      ),
      { perFrame: 4 }
    );
    await hold(0.6);
    await draw(byHand(oval(610, 200, 86, 66), { wobble: 2.5, seed: 5 }), { perFrame: 4 });
    await hold(0.6);
    // An arrow from the box to the triangle, its head drawn without lifting the pen
    await draw(
      byHand(
        withHead([
          [224, 201],
          [312, 199],
        ]),
        { wobble: 1.2, seed: 9 }
      ),
      { perFrame: 3 }
    );
    await hold(0.6);
    // And a curved one over the top, from the triangle to the ellipse
    await draw(byHand(withHead(arcAround(500, 200, 140, 232, 316)), { wobble: 1.5, seed: 11 }), { perFrame: 3 });
    await hold(2);
  },
};
