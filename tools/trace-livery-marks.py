"""Rebuild the airline outlines from the locally archived reference photographs.

The four inscriptions are traced separately, preserving the right-side reading
order and the actual letterforms. Coordinates below refer to a 1140 px proof
of each full frame. The tracing itself uses the original resolution.
"""
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "references/phase14-liveries"
LEFT = "b5701_peacock_left_3222x2148.jpg"
RIGHT = "b5701_peacock_right_4632x3088.jpg"
JAL = "ja05rk_jinbei_left_hnd_2499x1666.jpg"
TITLES = [
    ("中國東方航空", LEFT, (382, 386, 492, 407), 41),
    ("雲南公司", LEFT, (661, 386, 739, 406), 40),
    ("空航方東國中", RIGHT, (668, 404, 796, 428), 77),
    ("司公南雲", RIGHT, (383, 403, 467, 428), 75),
]


def crop(file, bounds):
    with Image.open(REF / file) as im:
        scale = im.width / 1140
        return np.asarray(im.convert("RGB").crop(tuple(round(v*scale) for v in bounds)), dtype=np.float32)


def mask(photo, color, threshold):
    r, g, b = np.moveaxis(photo, 2, 0)
    channel = r - g if color == "red" else b - r
    # A small optical blur removes Bayer/JPEG noise without joining thin
    # counters. Subpixel interpolation captures the actual antialiased edge.
    channel = cv2.GaussianBlur(channel, (3, 3), .55)
    channel = cv2.resize(channel, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    result = (channel > threshold).astype("uint8")
    count, marks, stats, _ = cv2.connectedComponentsWithStats(result)
    for k in range(1, count):
        if stats[k, cv2.CC_STAT_AREA] < 12:
            result[marks == k] = 0
    return result


def trace(mask_image, origin):
    paths, _ = cv2.findContours(mask_image, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    outlines = []
    for contour in sorted(paths, key=cv2.contourArea, reverse=True):
        if cv2.contourArea(contour) < 10:
            continue
        corners = cv2.approxPolyDP(contour, 1.4, True).reshape(-1, 2) - origin
        if len(corners) < 3:
            continue
        # Midpoint quadratic Beziers on smooth contours; keep sharp
        # intersections of two long straight edges as real corners.
        segments = []
        for previous, point, following in zip(np.roll(corners, 1, 0), corners, np.roll(corners, -1, 0)):
            a, b = previous - point, following - point
            la, lb = np.linalg.norm(a), np.linalg.norm(b)
            mid = ((point + following) / 2).round().astype(int)
            if la*lb and min(la, lb) > 8 and np.dot(a, b)/(la*lb) > -.65:
                segments.append(f"L{point[0]} {point[1]} {mid[0]} {mid[1]}")
            else:
                segments.append(f"Q{point[0]} {point[1]} {mid[0]} {mid[1]}")
        first = ((corners[-1] + corners[0]) / 2).round().astype(int)
        outlines.append(f"M{first[0]} {first[1]}" + "".join(segments) + "Z")
    return "".join(outlines)


def shape(parts):
    union = np.maximum.reduce(parts)
    x, y, w, h = cv2.boundingRect(union)
    return [w, h, *(trace(part, (x, y)) for part in parts)]


def main():
    titles = {text: shape([mask(crop(file, bounds), "red", threshold)]) for text, file, bounds, threshold in TITLES}
    marks = {}
    specs = [
        ("peacock", LEFT, (902.5, 274, 956, 329), [("red", 61), ("blue", 59)]),
        ("jinbei", JAL, (940, 275, 1018, 356), [("red", 67)]),
    ]
    for key, file, bounds, channels in specs:
        photo = crop(file, bounds)
        parts = [mask(photo, color, threshold) for color, threshold in channels]
        if key == "peacock":
            # Where the red and blue fields meet, JPEG chroma interpolation
            # briefly desaturates the boundary. Restore their shared edge.
            red, blue = parts
            dr = cv2.distanceTransform(1-red, cv2.DIST_L2, 5)
            db = cv2.distanceTransform(1-blue, cv2.DIST_L2, 5)
            seam = (red+blue == 0) & (dr+db < 6.5)
            red[seam & (dr <= db)] = 1
            blue[seam & (dr > db)] = 1
        marks[key] = shape(parts)
    out = ROOT / "dist/livery-marks.js"
    data = lambda obj: json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    source = """// Regenerate with tools/trace-livery-marks.py.
/*! Outline adaptations: B-5701 both sides, byeangel (CC BY-SA 2.0);
 * JA05RK left, Steven Byles (CC BY-SA 2.0). Source and license links in the airframe HTML. */
"""
    source += "const titles=" + data(titles) + ";\nconst badges=" + data(marks) + ";\n"
    source += """
export const marksURL=import.meta.url;
const paths=new Map();
function surface(ctx, key, shape, x, y, width, height, colors) {
  let layers=paths.get(key);
  if(!layers){layers=shape.slice(2).map(outline=>new Path2D(outline));paths.set(key,layers);}
  ctx.save();
  ctx.translate(x-width/2,y-height/2);
  ctx.scale(width/shape[0],height/shape[1]);
  for(let i=0;i<layers.length;i++){ctx.fillStyle=colors[i];ctx.fill(layers[i],'evenodd');}
  ctx.restore();
}
// Local screen coordinates: y down. Width can be signed to reverse the
// swallow on the opposite fin without reversing any fuselage inscription.
export function drawAirlineTitle(ctx, phrase, x, y, width, height, color='#a61939') {
  const shape=titles[phrase];
  if(shape)surface(ctx,phrase,shape,x,y,width,height,[color]);
}
export function drawTailMark(ctx, airline, x, y, width, height) {
  const shape=badges[airline];
  if(shape)surface(ctx,airline,shape,x,y,width,height,airline==='jinbei'?['#bf1636']:['#c61e36','#14377d']);
}
"""
    out.write_text(source, encoding="utf-8")


if __name__ == "__main__":
    main()
