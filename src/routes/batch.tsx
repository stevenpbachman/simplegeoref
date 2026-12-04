import { createFileRoute } from "@tanstack/react-router";
import { BatchPage } from "@/components/BatchPage";

export const Route = createFileRoute("/batch")({
  head: () => ({ meta: [
    { title: "Batch review — SimpleGeoRef" },
    { name: "description", content: "Review occurrence georeferences one at a time with a map and change remarks, from a GBIF species search or your own specimen file." },
    { property: "og:title", content: "Batch review — SimpleGeoRef" },
    { property: "og:description", content: "Sortable occurrences from GBIF or an uploaded specimen file, locality-first map review and saved georeference changes." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: BatchPage,
});
