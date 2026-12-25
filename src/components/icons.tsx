type Icon = { className?: string };
const line = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export const MicIcon = ({ className = "size-6" }: Icon) => <svg {...line} className={className}><rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor" /><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5V22M8.5 22h7" /></svg>;
export const SendIcon = ({ className = "size-6" }: Icon) => <svg {...line} strokeWidth={2.4} className={className}><path d="M12 20V4M5 11l7-7 7 7" /></svg>;
export const ShieldIcon = ({ className = "size-5", bad = false }: Icon & { bad?: boolean }) => <svg {...line} strokeWidth={2.4} className={className}><path d="M12 2.5 20 6v6c0 5-3.5 8.5-8 9.5-4.5-1-8-4.5-8-9.5V6Z" />{bad ? <path d="m9 9 6 6M15 9l-6 6" /> : <path d="m8.5 12 2.5 2.5 4.5-5" />}</svg>;

/** The square veg / non-veg mark printed on every food packet in India. */
export function VegMark({ type }: { type: "veg" | "egg" | "nonveg" }) {
  const [color, label] = { veg: ["#1a7f37", "Vegetarian"], egg: ["#b7791f", "Contains egg"], nonveg: ["#9b2c1c", "Non-vegetarian"] }[type];
  return (
    <span role="img" aria-label={label} title={label} className="mt-1 grid size-3.5 shrink-0 place-items-center rounded-[3px] border-[1.5px] bg-paper" style={{ borderColor: color }}>
      <span className="size-1.5 rounded-full" style={{ background: color }} />
    </span>
  );
}
