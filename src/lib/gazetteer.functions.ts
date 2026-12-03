import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { WebLookup } from "./gazetteer.server";

export const webQuerySchema = z.object({ locality: z.string().trim().min(1).max(300), country: z.string().trim().max(100).default(""), reverse: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional() });
export type WebQuery = z.infer<typeof webQuerySchema>;

// App-internal POST: Start's CSRF middleware blocks cross-site invocation.
// OpenRouter keys and model calls never enter this function.
export const fetchGazetteer = createServerFn({ method: "POST" })
  .inputValidator(webQuerySchema)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { lookupNominatim } = await import("./gazetteer.server");
    // GeoJSON has variable-depth coordinate arrays; transmit its provider JSON
    // rather than requiring Start to infer serialization of unknown geometry.
    return JSON.stringify(await lookupNominatim(data, getRequest()));
  });

export async function lookupGazetteer(input: { data: WebQuery }): Promise<WebLookup> {
  return JSON.parse(await fetchGazetteer(input)) as WebLookup;
}