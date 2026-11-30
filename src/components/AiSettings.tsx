import { useState } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { OR_MODELS, testOpenRouterKey, type OrSettings } from "@/lib/openrouter";

export function AiSettings({ value, onSave }: { value: OrSettings; onSave: (s: OrSettings) => void }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(value.key);
  const [model, setModel] = useState(value.model);
  const [custom, setCustom] = useState(!OR_MODELS.some((m) => m.id === value.model));
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const save = (s: OrSettings) => { onSave(s); setOpen(false); };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setKey(value.key); setModel(value.model); setCustom(!OR_MODELS.some((m) => m.id === value.model)); setTest(null); } }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5"><Settings2 className="h-3.5 w-3.5" />AI settings</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>AI settings</DialogTitle>
          <DialogDescription>
            Add an OpenRouter key so an open model can read offsets, directions and elevations in the locality. Your key stays in this browser and is sent only to OpenRouter.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <label className="block space-y-1">
            <span className="font-medium">OpenRouter key</span>
            <input type="password" value={key} onChange={(e) => { setKey(e.target.value.trim()); setTest(null); }} placeholder="sk-or-…" className="w-full rounded-md border border-input bg-background px-3 py-2" />
            <span className="text-xs text-muted-foreground">Get one free at <a className="underline" href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">openrouter.ai/keys</a>. Free models have daily limits.</span>
          </label>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" disabled={!key || testing} onClick={async () => { setTesting(true); setTest(await testOpenRouterKey(key)); setTesting(false); }}>{testing ? "Testing…" : "Test key"}</Button>
            {test && <span className={test.ok ? "text-primary" : "text-destructive"}>{test.message}</span>}
          </div>
          <label className="block space-y-1">
            <span className="font-medium">Model</span>
            <select value={custom ? "custom" : model} onChange={(e) => { if (e.target.value === "custom") setCustom(true); else { setCustom(false); setModel(e.target.value); } }} className="w-full rounded-md border border-input bg-background px-3 py-2">
              {OR_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              <option value="custom">Other OpenRouter model…</option>
            </select>
            {custom && <input value={model} onChange={(e) => setModel(e.target.value.trim())} placeholder="provider/model-name" className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2" />}
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => { setKey(""); save({ key: "", model }); }}>Remove key</Button>
          <Button onClick={() => save({ key, model: model || OR_MODELS[0]!.id })}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
