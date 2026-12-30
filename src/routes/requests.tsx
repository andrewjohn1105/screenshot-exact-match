import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { normalizeTrainNumber, validateTrainNumber } from "@/lib/railkural/announcements";
import { pageHead } from "@/lib/railkural/head";
import { useRailKural } from "@/lib/railkural/store";

export const Route = createFileRoute("/requests")({
  head: () =>
    pageHead(
      "Requests",
      "Note the trains and announcements you would like RailKural to cover next.",
    ),
  component: RequestsPage,
});

export function RequestsPage() {
  const { requests, addRequest, removeRequest } = useRailKural();
  const [trainNumber, setTrainNumber] = useState("");
  const [trainName, setTrainName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  return (
    <>
      <PageHeader eyebrow="Requests" title="Request a train or announcement">
        Keep a personal list of trains and announcements you would like to cover next. Requests are
        saved locally in your browser and are not sent externally.
      </PageHeader>
      <div className="grid max-w-5xl gap-6 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]">
        <Panel title="New request">
          <form
            noValidate
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const cleanNumber = normalizeTrainNumber(trainNumber);
              const trainNumberError = validateTrainNumber(cleanNumber);
              if (trainNumberError) return setError(trainNumberError);
              if (trainName.trim().length < 2) return setError("Enter the train name.");
              if (note.length > 500) return setError("Keep the note under 500 characters.");
              setError("");
              addRequest({
                trainNumber: cleanNumber,
                trainName: trainName.trim(),
                note: note.trim(),
              });
              setTrainNumber("");
              setTrainName("");
              setNote("");
              toast.success("Request added to your list.");
            }}
          >
            <label className="grid gap-1.5 text-sm font-medium">
              Train number
              <Input
                inputMode="numeric"
                maxLength={6}
                placeholder="4–6 digits"
                className="font-mono"
                value={trainNumber}
                onChange={(e) => setTrainNumber(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Train name
              <Input value={trainName} onChange={(e) => setTrainName(e.target.value)} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              What would you like? (optional)
              <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {error ? (
              <p role="alert" className="text-xs font-medium text-stop">
                {error}
              </p>
            ) : null}
            <Button type="submit">Add request</Button>
          </form>
        </Panel>
        <div className="grid content-start gap-3">
          {requests.length === 0 ? (
            <EmptyState title="No requests yet">
              Add the trains you would like to see as demo entries.
            </EmptyState>
          ) : (
            requests.map((request) => (
              <Panel key={request.id}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0">
                    <p className="font-display text-lg font-semibold">
                      <span className="font-mono text-sm text-primary">{request.trainNumber}</span>{" "}
                      {request.trainName}
                    </p>
                    {request.note ? (
                      <p className="mt-1 text-sm text-muted-foreground">{request.note}</p>
                    ) : null}
                  </div>
                  <Button size="sm" variant="outline" onClick={() => removeRequest(request.id)}>
                    Remove
                  </Button>
                </div>
              </Panel>
            ))
          )}
        </div>
      </div>
    </>
  );
}
