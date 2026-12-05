import { useEffect, useMemo, useRef, useState } from "react";
import { Command as CommandPrimitive } from "cmdk";
import { SearchIcon, CornerDownLeftIcon, HistoryIcon } from "lucide-react";
import { CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { parseQuery, type Query } from "@core/check/query";
import { fmtInt, middle } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface Example {
  label: string;
  value: string;
}

interface Props {
  value: string;
  onSubmit: (value: string) => void;
  examples: Example[];
  maxHeight: number;
  error: string | null;
}

const RECENT_KEY = "recent-queries";
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function loadRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]").slice(0, 5);
  } catch {
    return [];
  }
}

/** What the field currently recognises, shown live inside the field. */
export function recognise(raw: string, maxHeight: number): string | null {
  const s = raw.trim();
  if (!s) return null;
  const q = parseQuery(s);
  switch (q.kind) {
    case "height":
      return "Block height";
    case "range":
      return `Range · ${fmtInt(Math.min(q.to, maxHeight) - q.from + 1)} blocks`;
    case "txid":
      return "Transaction ID";
    case "blockhash":
      return "Block hash";
    case "address":
      return "Address";
    default:
      if (/^[0-9a-f]{8,63}$/i.test(s)) return `Transaction ID · ${s.length} of 64`;
      return "Not recognized";
  }
}

function actionLabel(q: Query): string | null {
  switch (q.kind) {
    case "height":
      return `Check block ${fmtInt(q.height)}`;
    case "range":
      return `Check blocks ${fmtInt(q.from)} to ${fmtInt(q.to)}`;
    case "txid":
      return `Check transaction ${middle(q.txid, 8, 6)}`;
    case "blockhash":
      return `Look up block ${middle(q.hash, 8, 6)}`;
    case "address":
      return `Check address ${middle(q.address, 8, 6)}`;
    default:
      return null;
  }
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => matchMedia("(max-width: 639px)").matches);
  useEffect(() => {
    const mq = matchMedia("(max-width: 639px)");
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

export function SmartSearch({ value, onSubmit, examples, maxHeight, error }: Props) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const narrow = useNarrow();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => setText(value), [value]);

  // Cmd/Ctrl+K or "/" focuses the field from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const q = useMemo(() => parseQuery(text), [text]);
  const chip = recognise(text, maxHeight);
  const action = actionLabel(q);
  const hashMode = /^[0-9a-f]{16,}$/i.test(text.trim());

  const submit = (v: string) => {
    const s = v.trim();
    if (!s) return;
    const next = [s, ...recent.filter((r) => r !== s)].slice(0, 5);
    setRecent(next);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    setText(s);
    setOpen(false);
    inputRef.current?.blur();
    onSubmit(s);
  };

  return (
    <CommandPrimitive ref={boxRef} shouldFilter={false} loop className="relative w-full" label="Search">
      <div
        className={cn(
          "flex h-12 items-center gap-3 rounded-xl border bg-card pl-4 pr-2 transition-[border-color,box-shadow] duration-150",
          "border-input/60 focus-within:border-ring focus-within:shadow-[inset_0_0_0_1px_var(--ring)]",
          error && "border-destructive focus-within:border-destructive",
        )}
      >
        <SearchIcon className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
        <CommandPrimitive.Input
          ref={inputRef}
          value={text}
          onValueChange={(v) => {
            setText(v);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (text) setText("");
              else inputRef.current?.blur();
              setOpen(false);
            }
          }}
          placeholder={narrow ? "Block, range, tx ID or address" : "Block height, range, transaction ID or address"}
          aria-label="Check a block, range, transaction or address"
          aria-describedby={error ? "search-error" : undefined}
          spellCheck={false}
          autoComplete="off"
          className={cn(
            "h-full min-w-0 flex-1 bg-transparent text-[17px] tracking-[-0.01em] outline-none placeholder:text-muted-foreground/80 max-md:text-base",
            hashMode && "t-hash text-[14px] max-md:text-base",
          )}
        />
        <span aria-live="polite" className="shrink-0">
          {chip ? (
            <span className={cn("t-small rounded-md border px-2 py-0.5 whitespace-nowrap", chip === "Not recognized" ? "text-muted-foreground" : "text-foreground")}>
              {chip}
            </span>
          ) : (
            <Kbd className="max-md:hidden">{isMac ? "⌘" : "Ctrl"} K</Kbd>
          )}
        </span>
      </div>
      {error && (
        <p id="search-error" className="t-small mt-2 text-destructive">
          {error}
        </p>
      )}
      {open && (
        <div className="absolute inset-x-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-xl border bg-popover shadow-float animate-in fade-in-0 duration-100">
          <CommandList className="max-h-80 p-1">
            {action && (
              <CommandGroup heading="Check">
                <CommandItem value={`go:${text}`} onSelect={() => submit(text)} className="gap-3 py-2">
                  <CornerDownLeftIcon className="size-4 text-muted-foreground" />
                  <span>{action}</span>
                </CommandItem>
              </CommandGroup>
            )}
            {!text.trim() && (
              <CommandGroup heading="Try">
                {examples.map((ex) => (
                  <CommandItem key={ex.value} value={`ex:${ex.value}`} onSelect={() => submit(ex.value)} className="justify-between gap-3 py-2">
                    <span>{ex.label}</span>
                    <span className="t-hash truncate text-muted-foreground">{middle(ex.value, 12, 6)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {!text.trim() && recent.length > 0 && (
              <CommandGroup heading="Recent">
                {recent.map((r) => (
                  <CommandItem key={r} value={`recent:${r}`} onSelect={() => submit(r)} className="gap-3 py-2">
                    <HistoryIcon className="size-4 text-muted-foreground" />
                    <span className="t-hash truncate">{middle(r, 18, 8)}</span>
                  </CommandItem>
                ))}
                <CommandItem
                  value="recent:clear"
                  onSelect={() => {
                    setRecent([]);
                    localStorage.removeItem(RECENT_KEY);
                  }}
                  className="t-small py-2 text-muted-foreground"
                >
                  Clear recent searches
                </CommandItem>
              </CommandGroup>
            )}
            {text.trim() && !action && (
              <p className="t-small px-3 py-3 text-muted-foreground">
                Enter a block height, a range such as 1-500, a 64-character transaction ID, or a Bitcoin address.
              </p>
            )}
          </CommandList>
        </div>
      )}
    </CommandPrimitive>
  );
}
