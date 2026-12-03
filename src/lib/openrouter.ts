/** Browser-side OpenRouter calls with the user's own key (kept in localStorage only). */
export const OR_SETTINGS = "locality-openrouter-v1";
export interface OrSettings { key: string; model: string }
export const FREE_ROUTER = "openrouter/free";
export const OR_MODELS = [
  { id: FREE_ROUTER, label: "Auto-pick a free open model (recommended)" },
  { id: "google/gemma-4-31b-it:free", label: "Gemma 4 31B (free)" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra (free)" },
  { id: "qwen/qwen3.6-flash", label: "Qwen 3.6 Flash (open, low cost)" },
  { id: "deepseek/deepseek-chat", label: "DeepSeek V3 (open, low cost)" },
];

export function loadOrSettings(): OrSettings {
  try { return { key: "", model: FREE_ROUTER, ...JSON.parse(localStorage.getItem(OR_SETTINGS) ?? "{}") }; }
  catch { return { key: "", model: FREE_ROUTER }; }
}
export function saveOrSettings(s: OrSettings) { localStorage.setItem(OR_SETTINGS, JSON.stringify(s)); }

async function readError(res: Response) {
  const t = await res.text();
  try { const j = JSON.parse(t); return String(j.error?.metadata?.raw ?? j.error?.message ?? t).slice(0, 300); }
  catch { return t.slice(0, 300) || res.statusText; }
}

/** Pull the first JSON object out of a model reply (some free models wrap it in prose or fences). */
export function extractJson<T>(text: string): T {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("The model did not return JSON");
  return JSON.parse(text.slice(a, b + 1)) as T;
}

export async function chatJson<T>(s: OrSettings, system: string, user: string, options: { signal?: AbortSignal; retries?: boolean } = {}): Promise<T> {
  let model = s.model;
  for (let attempt = 0; ; attempt++) {
    options.signal?.throwIfAborted();
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      ...(options.signal ? { signal: options.signal } : {}),
      headers: { Authorization: `Bearer ${s.key}`, "Content-Type": "application/json", "HTTP-Referer": window.location.origin, "X-Title": "SimpleGeoRef" },
      body: JSON.stringify({ model, temperature: 0, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    });
    // A busy free model: switch to the free router, which picks one with capacity.
    if (options.retries !== false && res.status === 429 && model.endsWith(":free") && attempt < 3) { model = FREE_ROUTER; continue; }
    if (options.retries !== false && res.status === 429 && attempt < 3) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 8000 * (attempt + 1);
      await new Promise((r) => setTimeout(r, Math.min(wait, 30000)));
      continue;
    }
    if (res.status === 401) throw new Error("OpenRouter rejected your key. Check it in AI settings.");
    if (res.status === 402) throw new Error("Your OpenRouter account is out of credit for this model. Pick a free model.");
    if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${await readError(res)}`);
    const j = await res.json();
    if (j.error) throw new Error(`OpenRouter: ${j.error.message ?? "unknown error"}`);
    const content = j.choices?.[0]?.message?.content ?? "";
    try { return extractJson<T>(content); }
    catch (e) { if (options.retries !== false && attempt < 2) continue; throw e; }
  }
}

export async function testOpenRouterKey(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key}` } });
    if (res.status === 401) return { ok: false, message: "OpenRouter rejected this key. Check it was copied in full and is still active." };
    if (!res.ok) return { ok: false, message: `OpenRouter replied ${res.status}: ${await readError(res)}` };
    const d = (await res.json()).data ?? {};
    return { ok: true, message: `Key works (${d.is_free_tier ? "free tier" : "paid account"}).` };
  } catch (e) {
    return { ok: false, message: `Couldn't reach OpenRouter: ${(e as Error).message}` };
  }
}
