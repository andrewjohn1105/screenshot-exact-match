import { cn } from "@/lib/utils";

export const OFFICIAL_LOGO_SRC = "/assets/aistudio/RailKural__Voice_of_Every_Station_eceaa4a9.png";

export function LogoMark({ className }: { className?: string }) {
  return (
    <img
      src={OFFICIAL_LOGO_SRC}
      alt=""
      aria-hidden="true"
      width={1774}
      height={887}
      decoding="async"
      className={cn("aspect-[2/1] h-auto object-contain select-none", className)}
    />
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <img
      src={OFFICIAL_LOGO_SRC}
      alt="RailKural – The Voice of Every Station"
      width={1774}
      height={887}
      decoding="async"
      className={cn("block aspect-[2/1] max-w-full object-contain select-none", className)}
    />
  );
}
