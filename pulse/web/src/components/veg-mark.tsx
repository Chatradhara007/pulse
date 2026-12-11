import { cx } from "@/components/ui";

/** The Indian veg / non-veg square. */
export function VegMark({ veg }: { veg: boolean }) {
  return (
    <span role="img" aria-label={veg ? "Vegetarian" : "Non-vegetarian"}
      className={cx("grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[3px] border-[1.5px]", veg ? "border-[#2eb872]" : "border-[#c0392b]")}>
      <span className={cx("h-1.5 w-1.5 rounded-full", veg ? "bg-[#2eb872]" : "bg-[#c0392b]")} />
    </span>
  );
}
