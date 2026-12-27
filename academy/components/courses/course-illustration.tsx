import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/*
 * Course cover illustrations: one per course, keyed by the course slug in
 * lib/courses.ts, in the line-art style of the Page Header artwork.
 *
 * House rules, so a new drawing matches the others:
 *   - a 320×180 (16:9) canvas; the drawing stays within y 16–164 and is
 *     centred on x 160;
 *   - one 1.5px non-scaling line in the brand primary, softened by the
 *     svg's opacity, never a colour fill, text, gradient or border;
 *   - closed shapes take `paper`, the surface the drawing sits on, only so
 *     that a shape in front hides the lines behind it.
 *
 * Colours come from the theme tokens, so a single drawing serves light and
 * dark mode.
 */
const paper = "fill-surface-alt";

/* Fingers of the open hand: base position, angle, length and base width. */
const fingers = [
  { x: -17, y: 2, angle: -13, length: 50, width: 14 },
  { x: -5, y: -2, angle: -3, length: 57, width: 14 },
  { x: 7, y: -1, angle: 6, length: 52, width: 13.5 },
  { x: 18, y: 6, angle: 17, length: 40, width: 12 },
  { x: -15, y: 32, angle: -50, length: 45, width: 16 },
];

function fingerPath(length: number, width: number) {
  const base = width / 2;
  const tip = base * 0.72;
  const top = -length + tip;
  return `M${-base} 8C${-base} ${top * 0.5} ${-tip} ${top * 0.7} ${-tip} ${top}a${tip} ${tip} 0 0 1 ${tip * 2} 0C${tip} ${top * 0.7} ${base} ${top * 0.5} ${base} 8Z`;
}

/*
 * An open hand seen from the back, knuckles at the origin and wrist below.
 * The outline is drawn first and the fills over it, so the overlapping
 * fingers and palm read as one shape.
 */
function Hand({ manicured = false }: { manicured?: boolean }) {
  const shape = (
    <>
      <path d="M-24 2C-27 16-24 32-15 44-12 54-12 62-14 72Q0 76 15 72C13 62 13 54 17 44 25 32 27 18 24 6 12-6-12-8-24 2Z" />
      {fingers.map(({ x, y, angle, length, width }) => (
        <path
          key={angle}
          transform={`translate(${x} ${y}) rotate(${angle})`}
          d={fingerPath(length, width)}
        />
      ))}
    </>
  );

  return (
    <>
      <g strokeWidth={3}>{shape}</g>
      <g className={paper} stroke="none">
        {shape}
      </g>
      {manicured
        ? fingers.map(({ x, y, angle, length }) => (
            <path
              key={angle}
              transform={`translate(${x} ${y}) rotate(${angle}) translate(0 ${12 - length})`}
              className={paper}
              d="M-3.8 0C-4.4-7-3.4-13 0-15.5 3.4-13 4.4-7 3.8 0Q0 3.5-3.8 0Z"
            />
          ))
        : null}
    </>
  );
}

/* Lashes: root on the upper lid, then the curl's control point and tip. */
const lashes = [
  [62.2, 107.8, 49.4, 106.5, 43.6, 96.1],
  [71.1, 97.9, 58.9, 92.8, 52.8, 80.6],
  [81.6, 89.8, 70.8, 80.7, 65.2, 67],
  [93.3, 83.7, 85.1, 70.9, 80.7, 55.9],
  [105.9, 79.4, 101.2, 63.6, 98.6, 48.1],
  [119.2, 77.1, 118.4, 59.2, 118, 44.1],
  [132.7, 76.8, 136.1, 59.8, 138, 44.2],
  [146.3, 78.4, 153.5, 63.9, 157.5, 48.3],
  [159.6, 82, 169.9, 70.8, 175.5, 56],
  [172.2, 87.6, 184.8, 80.2, 191.5, 66.8],
  [183.9, 95.2, 197.8, 91.7, 204.9, 79.9],
];

const illustrations: Record<string, ReactNode> = {
  /* A powder brush, an open lipstick and a fine eye brush. */
  "makeup-artistry": (
    <>
      <g transform="translate(100 92) rotate(-22)">
        <path
          className={paper}
          d="M-11-16C-27-32-25-60 0-73 25-60 27-32 11-16Z"
        />
        <path d="M-6-24C-13-36-12-50-5-60M0-24V-52M6-24C11-33 12-42 10-50" />
        <path
          className={paper}
          d="M-6 6C-9 22-7 46-2.5 72a2.5 2.5 0 0 0 5 0C7 46 9 22 6 6Z"
        />
        <path className={paper} d="M-11-16H11L6 6H-6Z" />
        <path d="M-9.5-9H9.5" />
      </g>
      <g transform="translate(162 92)">
        <path className={paper} d="M-11-14v-31C-11-55 2-66 11-69V-14Z" />
        <path d="M-11-45C-3-46 7-55 11-69" />
        <rect className={paper} x="-14" y="-16" width="28" height="26" rx="2" />
        <path d="M-14-9H14" />
        <rect className={paper} x="-19" y="10" width="38" height="60" rx="4" />
        <path d="M-19 20H19" />
      </g>
      <g transform="translate(222 92) rotate(20)">
        <path className={paper} d="M-6-28C-13-44-9-62 3-72 11-60 12-42 6-28Z" />
        <path d="M0-35C-2-44-1-52 2-59" />
        <path
          className={paper}
          d="M-4-4C-6 14-5 42-2 72a2 2 0 0 0 4 0C5 42 6 14 4-4Z"
        />
        <path className={paper} d="M-6-28H6L4-4H-4Z" />
        <path d="M-5.5-21H5.5" />
      </g>
    </>
  ),

  /* A hairdryer, scissors and a tail comb. */
  "hair-styling": (
    <>
      <g transform="translate(96 76) rotate(-8)">
        <path
          className={paper}
          d="M-22 14C-21 34-25 52-31 72a5 5 0 0 0 5 6h13a6 6 0 0 0 6-5C-5 50 0 32 8 12Z"
        />
        <path
          className={paper}
          d="M-46-14C-46-36-30-46-10-43L38-33V3L-10 15C-30 19-46 8-46-14Z"
        />
        <path className={paper} d="M38-34 58-39V9L38 4Z" />
        <circle cx="-20" cy="-14" r="15" />
        <circle className={paper} cx="-20" cy="-14" r="6" />
        <path d="M8-22 28-19M8-8 28-11" />
        <path d="M-13 32-17 48" />
      </g>
      <g transform="translate(190 88) rotate(10)">
        <path className={paper} d="M17-72C22-54 17-34 5 0L-9 38-15 35-4 0Z" />
        <path className={paper} d="M-17-72C-22-54-17-34-5 0L9 38 15 35 4 0Z" />
        <circle className={paper} cx="0" cy="4" r="4" />
        <ellipse
          cx="-19"
          cy="52"
          rx="12"
          ry="17"
          transform="rotate(22 -19 52)"
        />
        <ellipse
          cx="19"
          cy="52"
          rx="12"
          ry="17"
          transform="rotate(-22 19 52)"
        />
        <path d="M30 63Q38 66 42 60" />
      </g>
      <g transform="translate(246 90) rotate(10)">
        <path d="M4-64H18M4-57H18M4-50H18M4-43H18M4-36H18M4-29H18M4-22H18M4-15H18M4-8H18M4-1H18" />
        <path
          className={paper}
          d="M-6-66a5 5 0 0 1 10 0V4C4 10 1 14 0 20L-2 70a1.5 1.5 0 0 1-3 0L-7 14Z"
        />
      </g>
    </>
  ),

  /* A manicured hand and a bottle of polish. */
  "nail-technology": (
    <>
      <g transform="translate(124 90) rotate(-6)">
        <Hand manicured />
      </g>
      <g transform="translate(220 90)">
        <path
          className={paper}
          d="M-8-68a4 4 0 0 1 4-4H4a4 4 0 0 1 4 4l4 56H-12Z"
        />
        <rect className={paper} x="-14" y="-12" width="28" height="9" rx="2" />
        <path
          className={paper}
          d="M-12-3H12C26 0 32 12 32 28V60a10 10 0 0 1-10 10H-22A10 10 0 0 1-32 60V28C-32 12-26 0-12-3Z"
        />
        <path
          className={paper}
          d="M-26 30C-14 24-6 36 6 31 14 28 20 27 26 30V56a8 8 0 0 1-8 8H-18a8 8 0 0 1-8-8Z"
        />
        <path d="M-22 21C-20 13-16 9-11 7" />
      </g>
    </>
  ),

  /* A lashed eye, with precision tweezers placing the outer lash. */
  "lash-artistry": (
    <>
      <path
        className={paper}
        d="M58 50C88 20 140 14 188 40 144 25 96 28 58 50Z"
      />
      <path
        className={paper}
        d="M56 118C82 66 164 62 200 112 170 152 96 156 56 118Z"
      />
      <circle className={paper} cx="126" cy="111" r="25" />
      <circle className={paper} cx="126" cy="111" r="12" />
      <circle className={paper} cx="134" cy="103" r="4" />
      {lashes.map(([x, y, cx, cy, tx, ty]) => (
        <path key={x} d={`M${x} ${y}Q${cx} ${cy} ${tx} ${ty}`} />
      ))}
      <path d="M190 101Q203 100 209 92" />
      <g transform="translate(209 92) rotate(40)">
        <path className={paper} d="M0 0C-13-28-13-58-5-92H0C-6-58-6-28 0 0Z" />
        <path className={paper} d="M0 0C13-28 13-58 5-92H0C6-58 6-28 0 0Z" />
        <rect className={paper} x="-6" y="-98" width="12" height="16" rx="3" />
      </g>
    </>
  ),

  /* A wrapped face in profile, with a serum bottle and a cream jar. */
  skincare: (
    <>
      <g transform="translate(6 0)">
        <path
          className={paper}
          d="M136 56C140 68 139 74 138 79 138 85 143 91 149 99 151 102 149 105 143 105.500 142 108 146 109 146 112 146 114 144 115 142.500 115.500 145 117 146 119 144 122 142 124 141 125 142.500 128 144 134 140 140 131 140 122 140 115 137 109 133 108 143 111 152 126 163H56C72 154 80 138 78 116L80 60Z"
        />
        <path
          className={paper}
          d="M141 67C145 40 124 18 95 18 62 18 42 42 48 72 52 94 64 110 80 118 84 94 108 74 141 67Z"
        />
        <path d="M141 67C112 62 78 72 62 103M134 42C104 36 70 48 50 80M112 21C90 22 66 32 50 52" />
        <path d="M121 85Q127 90 133 85M122 88l-2 3M127 89v4M118 77Q126 71 134 75" />
        <path d="M137 115.500H142M143 101Q139 101 139 104" />
        <path d="M92 97C97 92 104 96 101 104 99 109 96 111 94 109" />
        <circle className={paper} cx="95" cy="117" r="3.500" />
      </g>
      <g transform="translate(200 92)">
        <path className={paper} d="M-6-36V-59a6 6 0 0 1 12 0v23Z" />
        <rect className={paper} x="-11" y="-37" width="22" height="15" rx="2" />
        <path
          className={paper}
          d="M-10-22H10C18-20 21-14 21-6V62a8 8 0 0 1-8 8H-13a8 8 0 0 1-8-8V-6C-21-14-18-20-10-22Z"
        />
        <path
          className={paper}
          d="M0 12C6 20 9 25 9 30A9 9 0 0 1-9 30C-9 25-6 20 0 12Z"
        />
        <path d="M-15 0V52" />
      </g>
      <g transform="translate(255 92)">
        <path
          className={paper}
          d="M-23 36H23V58A12 12 0 0 1 11 70H-11A12 12 0 0 1-23 58Z"
        />
        <rect className={paper} x="-26" y="22" width="52" height="14" rx="3" />
        <path d="M-18 29H18" />
        <path d="M-16 45V56" />
      </g>
    </>
  ),

  /* Two hands massaging a resting back, beside warm stones and towels. */
  "massage-therapy": (
    <>
      <g transform="translate(116 0)">
        <path
          className={paper}
          d="M-10 44C-9 56-12 61-22 65-40 71-60 74-67 92-73 110-75 134-76 163H76C75 134 73 110 67 92 60 74 40 71 22 65 12 61 9 56 10 44Z"
        />
        <path d="M-51 163C-50 142-51 126-55 112M51 163C50 142 51 126 55 112M0 72V84" />
        <circle className={paper} cx="0" cy="21" r="7" />
        <path
          className={paper}
          d="M0 24C11 24 16 32 15 41 14 50 7 56 0 56S-14 50-15 41C-16 32-11 24 0 24Z"
        />
        <path d="M-10 36C-4 31 4 31 10 36" />
        <g transform="translate(-29 122) rotate(6) scale(-0.58 0.58)">
          <Hand />
        </g>
        <g transform="translate(29 122) rotate(-6) scale(0.58)">
          <Hand />
        </g>
      </g>
      <g transform="translate(244 92)">
        <ellipse className={paper} cx="1" cy="-31" rx="12" ry="7" />
        <ellipse className={paper} cx="-1" cy="-16" rx="19" ry="8" />
        <path
          className={paper}
          d="M-24-8H26a19 19.500 0 0 1 0 39H-24a19 19.500 0 0 1 0-39Z"
        />
        <path
          className={paper}
          d="M-24 31H26a19 19.500 0 0 1 0 39H-24a19 19.500 0 0 1 0-39Z"
        />
        <path d="M-24 0a11 11.500 0 1 1-11 11.500M-24 8a4 4 0 1 1-4 4M-24 39a11 11.500 0 1 1-11 11.500M-24 47a4 4 0 1 1-4 4" />
        <path d="M20-7V30M26-7V30M20 32V69M26 32V69" />
      </g>
    </>
  ),
};

/*
 * The course's illustration, or nothing for a course without one. Always
 * decorative: the course name sits beside it.
 */
export function CourseIllustration({
  slug,
  className,
}: {
  slug: string;
  className?: string;
}) {
  const drawing = illustrations[slug];
  if (!drawing) return null;

  return (
    <svg
      viewBox="0 0 320 180"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn(
        "aspect-video w-full text-primary opacity-40 **:[vector-effect:non-scaling-stroke]",
        className,
      )}
      aria-hidden="true"
    >
      {drawing}
    </svg>
  );
}
