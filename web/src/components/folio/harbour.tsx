// A decorative waterfront for EVI. No geographic data is encoded in the drawing.
const stone = ["#c87c54", "#e8ba74", "#ce9571", "#e4cfaa", "#b16044", "#e4a95c"];
function Facade({ i, x }: { i: number; x: number }) {
  const height = [37, 44, 31, 34, 41, 33, 40, 47, 37, 30, 39, 33][i % 12];
  const columns = i % 3 === 0 ? 4 : 3;
  return (
    <g transform={"translate(" + x + " " + (119 - height) + ")"}>
      <path fill="#375354" d="M-1 0 4 -9H23L29 0ZM6 -6v-8h3v7Z" />
      <path fill={stone[i % 6]} d={"M0 0h28v" + height + "H0Z"} />
      <path fill="#633421" opacity=".19" d={"M21 0h7v" + height + "h-7Z"} />
      <path fill="#fff4dd" opacity=".75" d="M0 0h28v1.5H0Z M0 20h28v1H0Z M12 -4l2 -3 2 3v3h-4Z" />
      {Array.from({ length: Math.floor((height - 3) / 9) * columns }, (_, j) => (
        <path
          key={j}
          d="M0 0h2.5v5H0Z"
          fill={j % 7 === 2 ? "#ffedbc" : "#354b4a"}
          opacity=".8"
          transform={
            "translate(" +
            (3 + (j % columns) * (21 / (columns - 1))) +
            " " +
            (4 + Math.floor(j / columns) * 9) +
            ")"
          }
        />
      ))}
      <path d={"M12 " + height + "v-6a2.5 2.5 0 0 1 5 0v6Z"} fill="#354541" />
    </g>
  );
}
function Spire({ left, spire }: { left: number; spire: boolean }) {
  return (
    <g transform={"translate(" + left + " 0)"}>
      <path d="M-10 115V64H10V115" fill="#b67752" />
      <path d="M0 115V64H10V115" fill="#613e38" opacity=".5" />
      <path
        d={
          spire
            ? "M-13 65 -9 55 -6 52 -2 23 0 4 2 23 6 52 9 55 13 65Z"
            : "M-13 65Q-4 58 -8 48Q-12 42 -3 35L0 21 3 35Q12 42 8 48Q4 58 13 65Z"
        }
        fill="#235454"
      />
      <path d="M0 64V35L8 57 13 65Z" fill="#183839" />
      <path d={spire ? "M0 9V0M-3 4H3" : "M0 26V15M-3 18H3"} stroke="#263f3f" strokeWidth="1.25" />
      <circle cy="73" r="5.5" fill="#273737" />
      <circle cy="73" r="4" fill="#edc379" />
      <path d="M0 70V73L3 74" fill="none" stroke="#432d24" />
      <path d="M-6 97V85a2 2 0 0 1 4 0v12ZM2 97V85a2 2 0 0 1 4 0v12Z" fill="#392f2a" />
    </g>
  );
}
export function Harbour({ variant = 0 }: { variant?: number }) {
  const shift = [0, 24, -30, 42, -10][variant % 5];
  return (
    <svg viewBox="0 0 600 158" className="harbour" aria-hidden="true" focusable="false">
      <circle cx={375 - shift * 3} cy="65" r="42" fill="#efb268" opacity=".74" />
      <path
        fill="#91aca0"
        opacity=".46"
        d="M18 106q34 0 53-7t48-5Q146 86 166 96Q186 85 213 90T273 80Q304 73 334 83Q368 87 387 76T442 83Q447 65 479 79Q504 68 523 83T594 108V119H18Z"
      />
      <g fill="#76928e" opacity=".65">
        {Array.from({ length: 34 }, (_, i) => (
          <path
            key={i}
            transform={"translate(" + (55 + 14 * i) + " " + (102 - ((i * 19) % 23)) + ")"}
            d="M0 30V0L4 -5H12L16 0V30Z"
          />
        ))}
      </g>
      <g transform={"translate(" + shift + " 0)"}>
        <path d="M148 116V84h90v32M140 85l15 -17h75l14 17Z" fill="#974d37" />
        <Spire left={203} spire />
        <Spire left={327} spire={false} />
        {Array.from({ length: 12 }, (_, i) => (
          <Facade key={i} i={i + variant} x={105 + 28 * i} />
        ))}
        <g fill="#254e4a">
          {[84, 95, 101, 175, 182, 302, 308, 395, 406, 446, 459, 469].map((x, i) => (
            <ellipse key={i} cx={x} cy="110" rx={8 + (i % 6)} ry={10 + ((7 * i) % 14)} />
          ))}
        </g>
      </g>
      <path d="M32 119H571L553 123H62Z" fill="#2b524e" />
      {Array.from({ length: 66 }, (_, i) => (
        <path
          key={i}
          transform={"translate(" + (36 + ((i * 137) % 489)) + " " + (125 + ((i * 59) % 29)) + ")"}
          d={"M0 0h" + (8 + ((i * 7) % 45))}
          stroke={i % 5 ? "#527f7d" : "#bf663e"}
          strokeWidth={i % 3 === 0 ? 1 : 2.4}
          opacity={0.46 - ((i * 59) % 29) / 79}
        />
      ))}
      <g transform={"translate(" + (variant % 2 ? 109 : 472) + " 0)"}>
        <path d="M-26 128h54l-9 6h-37Z" fill="#253b3a" />
        <path d="M0 128V75" stroke="#23403e" strokeWidth="1.6" />
        <path
          d="M-3 83Q-20 99 -21 124H-3ZM3 95 19 124H3Z"
          fill="#fff5df"
          stroke="#bd8860"
          strokeWidth=".8"
        />
        <path d="M0 75H13L0 81Z" fill="#b45734" />
      </g>
      <path
        d="M75 54q6-2 12 3 3-6 10-7M109 37q8-1 14 5 4-6 13-7M97 66q5-1 9 3 3-4 8-5M458 45q5-1 9 4 4-5 10-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}
