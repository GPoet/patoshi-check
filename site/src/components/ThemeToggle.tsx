import { useEffect, useState } from "react";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Mode = "system" | "light" | "dark";
const ORDER: Mode[] = ["system", "light", "dark"];
const ICON = { system: MonitorIcon, light: SunIcon, dark: MoonIcon };

function apply(mode: Mode) {
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function ThemeToggle() {
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem("theme") as Mode) ?? "system");

  useEffect(() => {
    apply(mode);
    if (mode === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", mode);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => mode === "system" && apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mode]);

  const Icon = ICON[mode];
  const label = `Theme: ${mode}`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-lg" aria-label={label} onClick={() => setMode(ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length])} />}
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
