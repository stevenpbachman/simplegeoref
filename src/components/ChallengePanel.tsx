import { useEffect, useRef, useState } from "react";
import { Loader2, ShieldQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OR_MODELS, type OrSettings } from "@/lib/openrouter";
import { challengeGeoreference, type ChallengeInput, type ChallengeReport } from "@/lib/challenge";

export function ChallengePanel({ input, settings, report, onReport, disabled }: { input: ChallengeInput; settings: OrSettings; report: ChallengeReport | null; onReport: (report: ChallengeReport) => void; disabled: boolean }) {
  const [model, setModel] = useState("google/gemma-4-31b-it:free");
  const [useAi, setUseAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const signature = JSON.stringify(input);
  const latest = useRef(signature); latest.current = signature;
  const current = report && JSON.stringify(report.input) === signature ? report : null;
  const run = async () => {
    if (controller.current) return;
    const request = new AbortController(); controller.current = request;
    setBusy(true); setError("");
    try {
      const next = await challengeGeoreference(input, useAi && settings.key ? { key: settings.key, model } : null, request.signal);
      if (latest.current === signature) onReport(next);
      else setError("Georeference changed during the check; run Challenge again.");
    } catch (e) { if (!request.signal.aborted) setError(e instanceof Error ? e.message : "Challenge failed."); }
    finally { controller.current = null; setBusy(false); }
  };
  return <section aria-label="Georeference challenge" className="space-y-3 border-y border-border py-4 text-sm">
    <h2 className="font-display text-lg">Challenge georeference</h2>
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-xs"><Switch aria-label="Use AI challenger" checked={useAi && !!settings.key} disabled={!settings.key || busy} onCheckedChange={setUseAi} />AI challenger</label>
      <Button variant="outline" size="sm" disabled={disabled || busy} onClick={() => void run()}>{busy ? <Loader2 className="animate-spin" /> : <ShieldQuestion />}Challenge</Button>
    </div>
    {useAi && settings.key && <Select value={model} onValueChange={setModel} disabled={busy}><SelectTrigger aria-label="Challenger model" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{OR_MODELS.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}</SelectContent></Select>}
    {useAi && model === input.result.model && <p className="text-xs text-muted-foreground">Same model as the original search; choose another for a separate assessment.</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {report && !current && <p className="text-xs text-muted-foreground">Previous challenge is out of date after edits.</p>}
    {current && <div className="space-y-2 text-xs">
      <p className="font-semibold">{current.verdict === "supports" ? "No contradiction found in available evidence — not validated" : current.verdict === "doubtful" ? "Doubtful — inspect the evidence" : "Contradictions reported — inspect the evidence"}</p>
      <p className="text-muted-foreground">{current.model ? `Model assessment: ${current.model}` : "Evidence checks · no AI"} · {new Date(current.checkedAt).toLocaleString()}</p>
      <ul className="list-disc space-y-1 pl-4">{current.objections.map((s, i) => <li key={i}>{s}</li>)}</ul>
      <details><summary>Evidence and limitations</summary><ul className="mt-2 list-disc space-y-1 break-words pl-4">{[...current.evidence, ...current.limitations].map((s, i) => <li key={i}>{s}</li>)}</ul></details>
    </div>}
  </section>;
}