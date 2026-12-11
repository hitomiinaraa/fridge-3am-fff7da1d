// The Fridge at 3 A.M.
// Cold shelves teach a slow kind of waiting that daylight never asks for.
// A tiny hand-rolled rasterizer + PNG encoder. No dependencies.
// Draws one 1024x1024 frame: an open fridge glowing in a dark kitchen,
// where a cake with a missing slice looks guilty, a leftover tub is
// caught mid-bite, a milk carton points the finger, and the eggs gasp.
// Deterministic: no Date, no Math.random. Supersampled 2x for smooth edges.

const fs = require("node:fs");
const zlib = require("node:zlib");

const W = 1024;
const H = 1024;
const SS = 2; // supersample factor
const RW = W * SS;
const RH = H * SS;
const buf = new Uint8ClampedArray(RW * RH * 3);

function rgb(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}
function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function blend(px, py, col, alpha) {
  if (px < 0 || py < 0 || px >= RW || py >= RH) return;
  const i = (py * RW + px) * 3;
  if (alpha >= 1) {
    buf[i] = col[0];
    buf[i + 1] = col[1];
    buf[i + 2] = col[2];
  } else if (alpha > 0) {
    buf[i] = buf[i] + (col[0] - buf[i]) * alpha;
    buf[i + 1] = buf[i + 1] + (col[1] - buf[i + 1]) * alpha;
    buf[i + 2] = buf[i + 2] + (col[2] - buf[i + 2]) * alpha;
  }
}

// Run fn(lx, ly) for every supersampled pixel inside a logical bbox.
function scan(x0, y0, x1, y1, fn) {
  const px0 = Math.max(0, Math.floor(x0 * SS));
  const py0 = Math.max(0, Math.floor(y0 * SS));
  const px1 = Math.min(RW - 1, Math.ceil(x1 * SS));
  const py1 = Math.min(RH - 1, Math.ceil(y1 * SS));
  for (let py = py0; py <= py1; py++) {
    const ly = (py + 0.5) / SS;
    for (let px = px0; px <= px1; px++) {
      fn((px + 0.5) / SS, ly, px, py);
    }
  }
}

function fillRect(x, y, w, h, col, alpha) {
  const a = alpha === undefined ? 1 : alpha;
  scan(x, y, x + w, y + h, (lx, ly, px, py) => {
    if (lx >= x && lx < x + w && ly >= y && ly < y + h) blend(px, py, col, a);
  });
}

function roundRect(x, y, w, h, r, col, alpha) {
  const a = alpha === undefined ? 1 : alpha;
  scan(x, y, x + w, y + h, (lx, ly, px, py) => {
    const cx = Math.max(x + r, Math.min(lx, x + w - r));
    const cy = Math.max(y + r, Math.min(ly, y + h - r));
    const dx = lx - cx;
    const dy = ly - cy;
    if (dx * dx + dy * dy <= r * r) blend(px, py, col, a);
  });
}

function ellipse(cx, cy, rx, ry, col, alpha, rot) {
  const a = alpha === undefined ? 1 : alpha;
  const t = rot || 0;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const ext = Math.max(rx, ry) + 2;
  scan(cx - ext, cy - ext, cx + ext, cy + ext, (lx, ly, px, py) => {
    let dx = lx - cx;
    let dy = ly - cy;
    if (t !== 0) {
      const ux = dx * cos + dy * sin;
      const uy = -dx * sin + dy * cos;
      dx = ux;
      dy = uy;
    }
    const d = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
    if (d <= 1) blend(px, py, col, a);
  });
}

function circle(cx, cy, r, col, alpha) {
  ellipse(cx, cy, r, r, col, alpha);
}

// Ellipse ring (outline), optionally only an angular span in radians.
function ellipseRing(cx, cy, rx, ry, width, col, alpha, a0, a1) {
  const a = alpha === undefined ? 1 : alpha;
  const ext = Math.max(rx, ry) + width + 2;
  scan(cx - ext, cy - ext, cx + ext, cy + ext, (lx, ly, px, py) => {
    const dx = lx - cx;
    const dy = ly - cy;
    const d = Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
    const approxDist = Math.abs(d - 1) * Math.min(rx, ry);
    if (approxDist > width / 2) return;
    if (a0 !== undefined) {
      let ang = Math.atan2(dy / ry, dx / rx);
      let lo = a0;
      let hi = a1;
      while (ang < lo) ang += Math.PI * 2;
      if (ang > hi) return;
    }
    blend(px, py, col, a);
  });
}

function poly(points, col, alpha) {
  const a = alpha === undefined ? 1 : alpha;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of points) {
    x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
  }
  scan(x0, y0, x1, y1, (lx, ly, px, py) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const xi = points[i][0], yi = points[i][1];
      const xj = points[j][0], yj = points[j][1];
      if (
        yi > ly !== yj > ly &&
        lx < ((xj - xi) * (ly - yi)) / (yj - yi) + xi
      ) {
        inside = !inside;
      }
    }
    if (inside) blend(px, py, col, a);
  });
}

function distToSeg(lx, ly, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((lx - x1) * dx + (ly - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = x1 + t * dx - lx;
  const qy = y1 + t * dy - ly;
  return Math.sqrt(qx * qx + qy * qy);
}

function line(x1, y1, x2, y2, width, col, alpha) {
  const a = alpha === undefined ? 1 : alpha;
  const pad = width / 2 + 2;
  scan(
    Math.min(x1, x2) - pad, Math.min(y1, y2) - pad,
    Math.max(x1, x2) + pad, Math.max(y1, y2) + pad,
    (lx, ly, px, py) => {
      if (distToSeg(lx, ly, x1, y1, x2, y2) <= width / 2) {
        blend(px, py, col, a);
      }
    }
  );
}

// Polyline through points (for wavy mouths, arms).
function path(points, width, col, alpha) {
  for (let i = 0; i + 1 < points.length; i++) {
    line(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], width, col, alpha);
  }
  for (const p of points) circle(p[0], p[1], width / 2, col, alpha);
}

function vGrad(x, y, w, h, top, bottom) {
  scan(x, y, x + w, y + h, (lx, ly, px, py) => {
    if (lx >= x && lx < x + w && ly >= y && ly < y + h) {
      blend(px, py, mix(top, bottom, (ly - y) / h), 1);
    }
  });
}

function glow(cx, cy, r, col, maxAlpha) {
  scan(cx - r, cy - r, cx + r, cy + r, (lx, ly, px, py) => {
    const dx = lx - cx;
    const dy = ly - cy;
    const d = Math.sqrt(dx * dx + dy * dy) / r;
    if (d < 1) blend(px, py, col, maxAlpha * (1 - d) * (1 - d));
  });
}

function shadow(cx, cy, rx, ry) {
  ellipse(cx, cy, rx, ry, rgb("#3a2a1a"), 0.16);
  ellipse(cx, cy, rx * 0.78, ry * 0.78, rgb("#3a2a1a"), 0.16);
  ellipse(cx, cy, rx * 0.55, ry * 0.55, rgb("#3a2a1a"), 0.16);
}

// Palette
const INK = rgb("#23202e");
const NIGHT_TOP = rgb("#070d24");
const NIGHT_BOT = rgb("#16224a");
const STEEL = rgb("#8fa3b8");
const STEEL_DARK = rgb("#5d7189");
const WALL_TOP = rgb("#fff6dc");
const WALL_BOT = rgb("#ffd9a3");
const SHELF = rgb("#eef4f8");
const SHELF_EDGE = rgb("#b9cbdc");
const PINK = rgb("#ff8fab");
const PINK_DARK = rgb("#e56b8c");
const CREAM = rgb("#fff1f6");
const SPONGE = rgb("#ffd166");
const JAM = rgb("#ef476f");
const MILK_BLUE = rgb("#4a90d9");
const TEAL = rgb("#2a9d8f");
const BROWN = rgb("#8a5a33");

// ---------- Night kitchen surround ----------
vGrad(0, 0, W, H, NIGHT_TOP, NIGHT_BOT);
// faint stars / dust in the dark
const stars = [
  [52, 210], [70, 420], [40, 640], [66, 850], [958, 180], [976, 470],
  [948, 700], [966, 900], [120, 60], [900, 52], [512, 26], [300, 34],
];
for (const s of stars) circle(s[0], s[1], 3, rgb("#cdd8ff"), 0.55);
// crescent moon, top-left corner
circle(64, 84, 34, rgb("#ffe9a8"));
circle(82, 72, 30, NIGHT_TOP);
// warm halo spilling from the fridge
glow(512, 512, 620, rgb("#ffca7a"), 0.30);

// ---------- Fridge body ----------
roundRect(118, 38, 788, 948, 34, STEEL_DARK);
roundRect(130, 50, 764, 924, 28, STEEL);
roundRect(158, 78, 708, 868, 20, rgb("#6e8299"));
// interior cavity
scan(166, 86, 858, 938, (lx, ly, px, py) => {
  if (lx >= 166 && lx < 858 && ly >= 86 && ly < 938) {
    blend(px, py, mix(WALL_TOP, WALL_BOT, (ly - 86) / 852), 1);
  }
});
// side wall shading inside
fillRect(166, 86, 26, 852, rgb("#e8b877"), 0.35);
fillRect(832, 86, 26, 852, rgb("#e8b877"), 0.35);
// door handle on the right outer edge + hinges on the left
roundRect(884, 300, 16, 300, 8, rgb("#d7e3ee"));
roundRect(884, 300, 16, 300, 8, STEEL_DARK, 0.25);
fillRect(118, 180, 14, 54, STEEL_DARK);
fillRect(118, 760, 14, 54, STEEL_DARK);

// ---------- Bulb + glow ----------
glow(512, 170, 430, rgb("#fff0bc"), 0.55);
line(512, 86, 512, 122, 6, INK);
circle(512, 146, 27, rgb("#fff7cf"));
ellipseRing(512, 146, 27, 27, 5, rgb("#e8a13c"));
for (let i = 0; i < 8; i++) {
  const ang = (i / 8) * Math.PI * 2 + 0.4;
  line(
    512 + Math.cos(ang) * 40, 146 + Math.sin(ang) * 40,
    512 + Math.cos(ang) * 58, 146 + Math.sin(ang) * 58,
    6, rgb("#f4b942"), 0.9
  );
}

// ---------- Clock showing 3:00 ----------
circle(232, 196, 62, rgb("#ffffff"));
ellipseRing(232, 196, 62, 62, 10, rgb("#d64550"));
for (let i = 0; i < 12; i++) {
  const ang = (i / 12) * Math.PI * 2;
  circle(232 + Math.cos(ang) * 46, 196 + Math.sin(ang) * 46, i % 3 === 0 ? 5 : 3, INK);
}
line(232, 196, 232, 158, 8, INK); // minute hand up
line(232, 196, 266, 196, 10, INK); // hour hand on 3
circle(232, 196, 7, rgb("#d64550"));

// ---------- Sleepy pickle jar, top right ----------
shadow(792, 300, 58, 12);
roundRect(742, 196, 100, 104, 16, rgb("#bfe3c0"));
roundRect(742, 196, 100, 104, 16, rgb("#5da65d"), 0.25);
fillRect(742, 196, 100, 22, rgb("#7fb069"));
ellipse(772, 262, 15, 30, rgb("#4c956c"), 1, 0.25);
ellipse(812, 262, 15, 30, rgb("#4c956c"), 1, -0.25);
roundRect(736, 176, 112, 26, 8, rgb("#d64550"));
// closed sleepy eyes
ellipseRing(772, 238, 11, 8, 5, INK, 1, 0.15 * Math.PI, 0.85 * Math.PI);
ellipseRing(812, 238, 11, 8, 5, K_INK(), 1, 0.15 * Math.PI, 0.85 * Math.PI);
function K_INK() { return INK; }

// ---------- Shelves ----------
function shelf(y) {
  fillRect(166, y, 692, 16, SHELF);
  fillRect(166, y + 16, 692, 8, SHELF_EDGE);
  fillRect(166, y + 24, 692, 10, rgb("#c98d4b"), 0.18);
}
shelf(668); // middle shelf: the crime scene
shelf(856); // lower shelf: the witnesses

// crisper drawer under the lower shelf
roundRect(196, 892, 632, 44, 12, rgb("#9fc5c0"));
roundRect(196, 892, 632, 44, 12, rgb("#5f8f8a"), 0.35);
roundRect(452, 906, 120, 12, 6, rgb("#4c7370"));

// ---------- Milk carton, the accuser (left) ----------
shadow(242, 672, 74, 14);
// body
roundRect(182, 392, 120, 276, 10, rgb("#ffffff"));
roundRect(182, 392, 120, 276, 10, MILK_BLUE, 0.10);
fillRect(182, 560, 120, 108, MILK_BLUE, 0.85);
fillRect(182, 560, 120, 10, rgb("#ffffff"), 0.85);
// gable top
poly([[182, 392], [242, 330], [302, 392]], rgb("#eaf3fd"));
poly([[242, 330], [302, 392], [242, 392]], MILK_BLUE);
line(182, 392, 242, 330, 6, rgb("#c9d9ea"));
line(242, 330, 302, 392, 6, rgb("#c9d9ea"));
// stern face
ellipse(218, 462, 17, 20, rgb("#ffffff"));
ellipse(266, 462, 17, 20, rgb("#ffffff"));
ellipseRing(218, 462, 17, 20, 4, INK, 0.85);
ellipseRing(266, 462, 17, 20, 4, INK, 0.85);
circle(225, 466, 8, INK);
circle(273, 466, 8, INK);
line(198, 430, 236, 444, 9, INK); // angry brows
line(286, 430, 248, 444, 9, INK);
ellipseRing(242, 528, 20, 14, 7, INK, 1, 1.15 * Math.PI, 1.85 * Math.PI); // frown
// feet
ellipse(212, 672, 24, 9, INK);
ellipse(276, 672, 24, 9, INK);

// Milk carton's accusing arm: drawn before the cake so it passes
// behind it and the pointing hand emerges on the far side.
path([[298, 448], [420, 322], [580, 322], [676, 428]], 34, rgb("#7d94ad"));
path([[298, 448], [420, 322], [580, 322], [676, 428]], 25, rgb("#ffffff"));
path([[298, 448], [420, 322], [580, 322], [676, 428]], 25, MILK_BLUE, 0.15);
circle(684, 434, 21, rgb("#7d94ad"));
circle(684, 434, 17, rgb("#ffffff"));
line(696, 444, 730, 468, 15, rgb("#7d94ad")); // pointing finger
line(696, 444, 730, 468, 10, rgb("#ffffff"));
circle(732, 470, 7, rgb("#ffffff"));

// ---------- The cake, missing a slice (hero, centre) ----------
const CAKE_X = 495;
const CAKE_Y = 468;
const CAKE_R = 168;
shadow(CAKE_X, 674, 218, 20);
// plate
ellipse(CAKE_X, 662, 220, 32, rgb("#dbe9f5"));
ellipse(CAKE_X, 656, 220, 32, rgb("#ffffff"));
ellipse(CAKE_X, 656, 176, 24, rgb("#e8f1f9"));
// body
circle(CAKE_X, CAKE_Y, CAKE_R, PINK);
ellipseRing(CAKE_X, CAKE_Y, CAKE_R - 4, CAKE_R - 4, 10, PINK_DARK, 0.55);
// frosting drips around the top rim
const drips = [
  [-134, -96, 27], [-93, -127, 32], [-43, -145, 29], [11, -150, 34],
  [63, -139, 27], [109, -116, 30], [-157, -52, 23], [145, -75, 23],
];
for (const d of drips) {
  circle(CAKE_X + d[0], CAKE_Y + d[1], d[2], CREAM);
}
ellipse(CAKE_X, CAKE_Y - 124, 134, 47, CREAM);
// sprinkles on the frosting
const sprinkles = [
  [-107, -134, "#ef476f", 0.6], [-62, -150, "#118ab2", -0.4],
  [-14, -136, "#ffd166", 0.9], [34, -152, "#06d6a0", 0.2],
  [82, -132, "#ef476f", -0.7], [-132, -104, "#118ab2", 0.1],
  [114, -105, "#ffd166", 0.5], [-36, -114, "#06d6a0", -0.9],
  [54, -114, "#118ab2", 0.8],
];
for (const s of sprinkles) {
  line(
    CAKE_X + s[0] - Math.cos(s[3]) * 11, CAKE_Y + s[1] - Math.sin(s[3]) * 11,
    CAKE_X + s[0] + Math.cos(s[3]) * 11, CAKE_Y + s[1] + Math.sin(s[3]) * 11,
    8, rgb(s[2])
  );
}
// cherry on top
line(CAKE_X - 86, CAKE_Y - 176, CAKE_X - 70, CAKE_Y - 206, 6, rgb("#5a7d2a"));
circle(CAKE_X - 90, CAKE_Y - 164, 25, rgb("#d90429"));
circle(CAKE_X - 99, CAKE_Y - 173, 7, rgb("#ffffff"), 0.85);

// --- the missing wedge (right side) ---
const wedgeHalf = 0.66; // radians either side of due-right
const wedgePts = [[CAKE_X, CAKE_Y]];
for (let i = 0; i <= 24; i++) {
  const ang = -wedgeHalf + (i / 24) * wedgeHalf * 2;
  wedgePts.push([
    CAKE_X + Math.cos(ang) * (CAKE_R + 6),
    CAKE_Y + Math.sin(ang) * (CAKE_R + 6),
  ]);
}
// paint the void with the warm wall colour behind it
poly(wedgePts, rgb("#ffe3ae"));
// cut faces: sponge bands along each radius, jam stripe inside
for (const sgn of [-1, 1]) {
  const ang = sgn * wedgeHalf;
  const ex = CAKE_X + Math.cos(ang) * CAKE_R;
  const ey = CAKE_Y + Math.sin(ang) * CAKE_R;
  line(CAKE_X, CAKE_Y, ex, ey, 30, SPONGE);
  const off = 0.10 * sgn;
  line(
    CAKE_X + Math.cos(ang + off) * 26, CAKE_Y + Math.sin(ang + off) * 26,
    CAKE_X + Math.cos(ang + off) * (CAKE_R - 14),
    CAKE_Y + Math.sin(ang + off) * (CAKE_R - 14),
    9, JAM
  );
  line(CAKE_X, CAKE_Y, ex, ey, 5, rgb("#c98d4b"), 0.7);
}
// smudged frosting where it tried to cover the gap
ellipse(CAKE_X + 122, CAKE_Y - 66, 28, 12, CREAM, 0.55, 0.7);
ellipse(CAKE_X + 114, CAKE_Y + 76, 26, 11, CREAM, 0.55, -0.7);

// guilty face, eyes sliding sideways toward the tub
ellipse(CAKE_X - 112, CAKE_Y - 24, 29, 35, rgb("#ffffff"));
ellipse(CAKE_X - 30, CAKE_Y - 24, 29, 35, rgb("#ffffff"));
ellipseRing(CAKE_X - 112, CAKE_Y - 24, 29, 35, 5, INK, 0.8);
ellipseRing(CAKE_X - 30, CAKE_Y - 24, 29, 35, 5, INK, 0.8);
circle(CAKE_X - 96, CAKE_Y - 20, 13, INK);
circle(CAKE_X - 14, CAKE_Y - 20, 13, INK);
circle(CAKE_X - 91, CAKE_Y - 26, 4, rgb("#ffffff"));
circle(CAKE_X - 9, CAKE_Y - 26, 4, rgb("#ffffff"));
// raised worried brows
ellipseRing(CAKE_X - 112, CAKE_Y - 74, 29, 15, 8, INK, 1, 1.08 * Math.PI, 1.92 * Math.PI);
ellipseRing(CAKE_X - 30, CAKE_Y - 74, 29, 15, 8, INK, 1, 1.08 * Math.PI, 1.92 * Math.PI);
// tight flat wavy mouth: "wasn't me"
path(
  [
    [CAKE_X - 128, CAKE_Y + 58], [CAKE_X - 104, CAKE_Y + 48],
    [CAKE_X - 80, CAKE_Y + 58], [CAKE_X - 56, CAKE_Y + 48],
    [CAKE_X - 32, CAKE_Y + 58],
  ],
  9, INK
);
// blush + a sweat drop
ellipse(CAKE_X - 148, CAKE_Y + 38, 22, 13, rgb("#ff6b9d"), 0.65);
poly(
  [
    [CAKE_X - 162, CAKE_Y - 108], [CAKE_X - 144, CAKE_Y - 76],
    [CAKE_X - 180, CAKE_Y - 76],
  ],
  rgb("#7fd4f7")
);
circle(CAKE_X - 162, CAKE_Y - 74, 15, rgb("#7fd4f7"));
circle(CAKE_X - 167, CAKE_Y - 79, 5, rgb("#ffffff"), 0.9);

// ---------- Crumb trail from cake to culprit ----------
const crumbs = [
  [672, 628, 8], [694, 652, 7], [716, 636, 8], [736, 656, 6],
  [660, 606, 6], [706, 618, 5], [750, 644, 7],
];
for (const c of crumbs) circle(c[0], c[1], c[2], BROWN);
for (const c of crumbs) circle(c[0] - 2, c[1] - 2, Math.max(2, c[2] - 4), SPONGE);

// ---------- Leftover tub, caught mid-bite (right) ----------
shadow(768, 674, 92, 14);
// the stolen slice on a little plate, dragged halfway to the tub
shadow(640, 662, 58, 10);
ellipse(640, 654, 58, 15, rgb("#b9cbdc"));
ellipse(640, 650, 58, 15, rgb("#ffffff"));
poly([[600, 648], [680, 648], [640, 586]], SPONGE);
poly([[616, 628], [664, 628], [640, 586]], JAM);
line(600, 648, 640, 586, 5, rgb("#c98d4b"));
line(680, 648, 640, 586, 5, rgb("#c98d4b"));
ellipse(640, 586, 42, 15, PINK);
ellipse(640, 582, 42, 13, rgb("#ffa8c0"));
circle(672, 614, 13, rgb("#ffe9c0")); // bite taken out of the slice
// tub body
roundRect(692, 512, 154, 156, 18, rgb("#fdfdfd"));
roundRect(692, 512, 154, 156, 18, TEAL, 0.12);
fillRect(692, 600, 154, 68, TEAL, 0.9);
fillRect(692, 600, 154, 8, rgb("#ffffff"), 0.9);
// lid flipped open, leaning on top
ellipse(738, 502, 68, 19, TEAL, 1, -0.20);
ellipse(738, 498, 68, 19, rgb("#35b5a5"), 1, -0.20);
// puffed cheeks
circle(712, 582, 27, rgb("#ffb3c1"));
circle(826, 582, 27, rgb("#ffb3c1"));
// wide eyes looking back at the cake
ellipse(738, 548, 19, 23, rgb("#ffffff"));
ellipse(796, 548, 19, 23, rgb("#ffffff"));
ellipseRing(738, 548, 19, 23, 4, INK, 0.8);
ellipseRing(796, 548, 19, 23, 4, INK, 0.8);
circle(728, 544, 9, INK);
circle(786, 544, 9, INK);
// mouth stuffed with cake
ellipse(767, 588, 17, 13, BROWN);
circle(758, 584, 6, SPONGE);
circle(776, 592, 5, PINK);
// arm up holding a fork with a bite on it
path([[838, 586], [856, 536], [852, 492]], 17, rgb("#ffffff"));
path([[838, 586], [856, 536], [852, 492]], 17, TEAL, 0.25);
circle(852, 490, 14, rgb("#ffffff"));
line(852, 490, 846, 438, 8, rgb("#9aa7b5"));
line(832, 438, 832, 410, 6, rgb("#9aa7b5"));
line(846, 438, 846, 408, 6, rgb("#9aa7b5"));
line(860, 438, 860, 410, 6, rgb("#9aa7b5"));
line(832, 438, 860, 438, 7, rgb("#9aa7b5"));
// bite of cake speared on the fork
roundRect(824, 372, 46, 38, 8, SPONGE);
fillRect(824, 372, 46, 13, PINK);
circle(838, 398, 5, JAM);
circle(856, 398, 5, JAM);
// feet
ellipse(726, 672, 24, 9, INK);
ellipse(810, 672, 24, 9, INK);

// ---------- Eggs below, gasping ----------
function egg(cx, cy, tilt, look) {
  shadow(cx, 856, 52, 10);
  ellipse(cx, cy, 47, 59, rgb("#fffaf0"), 1, tilt);
  ellipse(cx, cy, 47, 59, rgb("#e8d9bd"), 0.35, tilt);
  ellipse(cx - 14, cy - 22, 15, 24, rgb("#ffffff"), 0.9, tilt);
  // eyes looking up toward the crime
  circle(cx - 16 + look, cy - 16, 6, INK);
  circle(cx + 16 + look, cy - 16, 6, INK);
  // gasping O mouth
  ellipse(cx + look, cy + 20, 11, 15, rgb("#7a3b2e"));
  ellipse(cx + look, cy + 26, 7, 8, rgb("#c95d63"));
}
egg(318, 794, -0.06, 6);
egg(432, 788, 0.05, 8);
egg(546, 794, -0.04, 6);
egg(660, 788, 0.06, 4);
egg(768, 794, -0.05, 2);
// egg tray
roundRect(252, 840, 576, 26, 10, rgb("#c9a87c"));
for (let i = 0; i < 6; i++) {
  ellipse(300 + i * 96, 844, 30, 10, rgb("#a9855c"));
}
// jam jar witness on the left of the eggs
shadow(214, 856, 40, 9);
roundRect(182, 748, 66, 104, 14, rgb("#f6c6d3"));
roundRect(182, 748, 66, 104, 14, JAM, 0.30);
roundRect(176, 728, 78, 26, 8, rgb("#d64550"));
circle(202, 792, 6, INK);
circle(228, 792, 6, INK);
ellipse(215, 820, 9, 12, rgb("#7a3b2e"));

// ---------- Downsample 2x -> 1024 and encode PNG ----------
const out = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 3;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          sum += buf[((y * SS + dy) * RW + (x * SS + dx)) * 3 + c];
        }
      }
      out[o + c] = Math.round(sum / (SS * SS));
    }
  }
}

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // colour type: truecolour RGB
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0; // filter: none
  out.copy(raw, y * (1 + W * 3) + 1, y * W * 3, (y + 1) * W * 3);
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

fs.mkdirSync("/output", { recursive: true });
fs.writeFileSync("/output/entry.png", png);
console.log("wrote /output/entry.png", png.length, "bytes", W + "x" + H);
