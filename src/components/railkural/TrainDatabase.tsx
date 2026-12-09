import { Plus, Trash2, TrainFront } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useNavigate } from "@tanstack/react-router";

import { DemoTag, EmptyState, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";
import type { SampleTrain } from "@/lib/railkural/types";

const STORAGE_KEY = "railkural.custom-trains.v1";

export function TrainDatabase() {
  const navigate = useNavigate();
  const { form, replaceForm } = useRailKural();
  const [custom, setCustom] = useState<SampleTrain[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [via, setVia] = useState("");
  const [departs, setDeparts] = useState("");
  const [arrives, setArrives] = useState("");
  const [platform, setPlatform] = useState("1");
  const [coaches, setCoaches] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) setCustom(parsed as SampleTrain[]);
      }
    } catch {
      toast.error("Saved train records could not be read.");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
    } catch {
      toast.error("Browser storage is unavailable. Your records may not persist after this visit.");
    }
  }, [custom, loaded]);

  const trains = useMemo(
    () =>
      [...SAMPLE_TRAINS, ...custom].filter((train) =>
        [train.number, train.name, train.origin, train.destination, ...train.via].some((value) =>
          value.toLowerCase().includes(query.trim().toLowerCase()),
        ),
      ),
    [custom, query],
  );

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanNumber = number.trim();
    if (!/^\d{4,6}$/.test(cleanNumber) || !name.trim() || !origin.trim() || !destination.trim()) {
      toast.error("Enter a 4–6 digit number, train name, origin and destination.");
      return;
    }
    if (SAMPLE_TRAINS.some((train) => train.number === cleanNumber)) {
      toast.error("That number is reserved for a built-in demo train.");
      return;
    }
    const record: SampleTrain = {
      number: cleanNumber,
      name: name.trim(),
      origin: origin.trim(),
      destination: destination.trim(),
      via: via
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
      departs: departs.trim() || "--:--",
      arrives: arrives.trim() || "--:--",
      platform: Math.max(1, Math.min(12, Number(platform) || 1)),
      coaches: coaches
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    };
    setCustom((current) =>
      [...current.filter((item) => item.number !== cleanNumber), record].sort((a, b) =>
        a.number.localeCompare(b.number),
      ),
    );
    setNumber("");
    setName("");
    setOrigin("");
    setDestination("");
    setVia("");
    setDeparts("");
    setArrives("");
    setPlatform("1");
    setCoaches("");
    toast.success("Train saved in this browser.");
  };

  return (
    <>
      <PageHeader eyebrow="Phase 2 · Train Database" title="Train Finder & Database">
        Search built-in demo trains or manage your own train records. Custom records are saved in
        this browser; this is not a live or official railway database.
      </PageHeader>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <DemoTag>Built-in demonstration records</DemoTag>
        <span className="rounded-full border px-3 py-1 text-xs text-muted-foreground">
          {SAMPLE_TRAINS.length} demo · {custom.length} custom
        </span>
      </div>
      <Panel title="Add a train" className="mb-5">
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            aria-label="Train number"
            placeholder="Train number (4–6 digits)"
            value={number}
            onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
          <Input
            aria-label="Train name"
            placeholder="Train name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            aria-label="Origin station"
            placeholder="Origin station"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
          />
          <Input
            aria-label="Destination station"
            placeholder="Destination station"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          />
          <Input
            aria-label="Via stations"
            placeholder="Via stations (comma-separated)"
            value={via}
            onChange={(e) => setVia(e.target.value)}
          />
          <Input
            aria-label="Coach composition"
            placeholder="Coaches (e.g. S1,S2,B1)"
            value={coaches}
            onChange={(e) => setCoaches(e.target.value)}
          />
          <Input
            aria-label="Departure time"
            placeholder="Departure (HH:MM)"
            value={departs}
            onChange={(e) => setDeparts(e.target.value)}
          />
          <Input
            aria-label="Arrival time"
            placeholder="Arrival (HH:MM)"
            value={arrives}
            onChange={(e) => setArrives(e.target.value)}
          />
          <Input
            aria-label="Platform number"
            type="number"
            min="1"
            max="12"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          />
          <div className="sm:col-span-2 lg:col-span-3">
            <Button type="submit">
              <Plus aria-hidden="true" /> Save train
            </Button>
          </div>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">
          Required: number, name, origin and destination. Timings, via stations, platform and
          coaches are optional illustrative details.
        </p>
      </Panel>
      <div className="mb-5 max-w-xl">
        <Input
          aria-label="Search trains"
          placeholder="Search by train number, name or station"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {trains.length === 0 ? (
        <EmptyState title="No trains found">
          Try another search or add a custom train above.
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {trains.map((train) => {
            const isCustom = custom.some((item) => item.number === train.number);
            return (
              <Panel
                key={train.number}
                title={isCustom ? "Your saved train" : "Demonstration train"}
                aside={
                  isCustom ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete train ${train.number}`}
                      onClick={() =>
                        setCustom((current) =>
                          current.filter((item) => item.number !== train.number),
                        )
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  ) : (
                    <DemoTag />
                  )
                }
              >
                <p className="font-mono text-sm text-primary">{train.number}</p>
                <h2 className="mt-1 font-display text-xl font-semibold">{train.name}</h2>
                <p className="mt-2 text-sm">
                  {train.origin} → {train.destination}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Via {train.via.length ? train.via.join(", ") : "Not specified"}
                </p>
                <p className="mt-3 font-mono text-xs text-muted-foreground">
                  Dep {train.departs} · Arr {train.arrives} · PF {train.platform}
                </p>
                {train.coaches.length ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Coaches: {train.coaches.join(" · ")}
                  </p>
                ) : null}
                <Button
                  className="mt-4"
                  onClick={() => {
                    replaceForm(applySampleTrain(form, train));
                    void navigate({ to: "/" });
                  }}
                >
                  <TrainFront aria-hidden="true" /> Use this train
                </Button>
              </Panel>
            );
          })}
        </div>
      )}
    </>
  );
}
