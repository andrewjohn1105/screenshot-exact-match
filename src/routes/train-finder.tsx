import { createFileRoute } from "@tanstack/react-router";

import { TrainDatabase } from "@/components/railkural/TrainDatabase";
import { pageHead } from "@/lib/railkural/head";

export const Route = createFileRoute("/train-finder")({
  head: () => pageHead("Train Finder & Database", "Search and manage RailKural train records."),
  component: TrainDatabase,
});
