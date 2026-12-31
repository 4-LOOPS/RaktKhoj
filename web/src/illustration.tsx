import { useId } from "react";

export type Artwork = "family" | "hospital" | "phone" | "results";

/** Decorative artwork shared by the role picker and its destination. */
export function Illustration({ kind }: { kind: Artwork }) {
  const id = useId();
  const ruby = `url(#${id}-ruby)`;
  const paper = `url(#${id}-paper)`;
  const heart = "M80 108C74 103 25 75 25 44C25 14 60 4 80 30C100 4 135 14 135 44C135 75 86 103 80 108Z";
  return (
    <svg className="illustration" viewBox="0 0 160 128" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id+"-ruby"} x1="0" y1="0" x2=".65" y2="1">
          <stop stopColor="#ff948d"/><stop offset=".38" stopColor="#f63a50"/>
          <stop offset=".8" stopColor="#c4012d"/><stop offset="1" stopColor="#870826"/>
        </linearGradient>
        <linearGradient id={id+"-paper"} x1=".35" y1=".05" x2=".55" y2="1">
          <stop stopColor="#fff"/><stop offset=".65" stopColor="#fff1ed"/><stop offset="1" stopColor="#f7b4bb"/>
        </linearGradient>
        <radialGradient id={id+"-shade"}>
          <stop stopColor="#840020" stopOpacity=".28"/><stop offset="1" stopColor="#970020" stopOpacity="0"/>
        </radialGradient>
      </defs>
      <ellipse cx="80" cy="116" rx="62" ry="9" fill={`url(#${id}-shade)`}/>
      {kind === "family" && <g transform="rotate(-9 80 64)">
        <path d={heart} fill="#900224" transform="translate(0 4)"/>
        <path d={heart} fill={ruby}/>
        <path d="M30 44C33 16 59 14 72 29C55 22 41 32 30 44" fill="#fff" opacity=".55"/>
        <path d="M80 30Q102 5 123 26Q105 16 87 41Z" fill="#fff" opacity=".24"/>
        <path d="M40 58H62L70 45L81 76L91 53L97 58H120" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
      </g>}
      {kind === "hospital" && <g strokeLinejoin="round">
        <path d="M15 53L80 42L145 53V103L80 111L15 103Z" fill={paper} stroke="#f6bac2"/>
        <path d="M15 53L80 42L145 53M15 60L80 49L145 60" stroke={ruby} strokeWidth="5"/>
        {[24,39,113,128].map(x => <path key={x} transform={`translate(${x} 68)`} fill="#81354b" d="M0 0H9V10H0ZM0 17H9V27H0Z"/>)}
        <path d="M51 28L80 15L109 28V108L80 114L51 108Z" fill={paper} stroke="#efacb3"/>
        <path d="M80 16L109 28V108L80 114Z" fill="#bc2546" opacity=".09"/>
        <path d="M50 28L80 14L110 28" stroke={ruby} strokeWidth="7"/>
        <path d="M74 34H86V45H97V57H86V68H74V57H63V45H74Z" fill={ruby}/>
        <path d="M66 110V82H94V110L80 113Z" fill="#713149"/>
        <path d="M80 82V113" stroke="#ffc9ca" strokeWidth="2"/>
        <path d="M60 80H100" stroke="#c4012d" strokeWidth="6"/>
      </g>}
      {kind === "phone" && <g transform="rotate(8 80 64)">
        <path d="M24 51L74 14Q80 10 86 14L136 51V101Q136 109 128 109H32Q24 109 24 101Z" fill="#990626"/>
        <rect x="35" y="20" width="90" height="79" rx="8" fill={paper} stroke="#ffd6d3"/>
        <path d={heart} fill={ruby} transform="translate(50 28) scale(.375)"/>
        <path d="M24 51L80 84L136 51V102Q136 110 128 110H32Q24 110 24 102Z" fill={ruby}/>
        <path d="M25 106L74 76Q80 73 86 76L135 106Q132 110 128 110H32Q27 110 25 106" fill={ruby} stroke="#ff8293"/>
      </g>}
      {kind === "results" && <g fill={ruby}>
        {[36,62,94].map((h,i) => <rect key={h} x={26+i*39} y={110-h} width="30" height={h} rx="8"/>)}
      </g>}
    </svg>
  );
}
