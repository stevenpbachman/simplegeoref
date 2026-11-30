import { createFileRoute } from "@tanstack/react-router";
import { GeoreferenceWorkspace } from "@/components/GeoreferenceWorkspace";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Locality Georeferencer — locality text to coordinates" },
      { name: "description", content: "Turn a specimen locality description into decimal latitude and longitude with an uncertainty radius or WKT area." },
      { property: "og:title", content: "Locality Georeferencer" },
      { property: "og:description", content: "Locality text to decimal coordinates with uncertainty, using open AI models and Nominatim / OpenStreetMap." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});
function Index() { return <GeoreferenceWorkspace />; }
