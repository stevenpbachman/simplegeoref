import { createFileRoute } from "@tanstack/react-router";
import { BatchPage } from "@/components/BatchPage";

export const Route = createFileRoute("/batch")({
  head: () => ({ meta: [
    { title: "GBIF batch review — Locality Georeferencer" },
    { name: "description", content: "Search GBIF species occurrences and review locality georeferences individually with a map and original-record change remarks." },
    { property: "og:title", content: "GBIF batch review — Locality Georeferencer" },
    { property: "og:description", content: "Sortable GBIF occurrences, locality-first map review and saved georeference changes." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: BatchPage,
});
