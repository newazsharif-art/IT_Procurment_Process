import type { CSSProperties } from "react";

/** Material Symbols Outlined icon (decorative unless a label is given). */
export default function Icon({ name, size = 20, fill = false, label, style, className }: { name: string; size?: number; fill?: boolean; label?: string; style?: CSSProperties; className?: string }) {
  return (
    <span
      className={`material-symbols-outlined${className ? " " + className : ""}`}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      style={{ fontSize: size, lineHeight: 1, verticalAlign: "middle", fontVariationSettings: `'FILL' ${fill ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24`, userSelect: "none", ...style }}
    >
      {name}
    </span>
  );
}
