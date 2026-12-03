# Search timing, batch auto-mode and an adversarial checker

## 1. Search timing
Each Find records how long it took, split into stages, and shows it in "How it was found".
- Stages: AI parsing, gazetteer lookup (noting a cache hit), AI candidate pick, total.
- Gazetteer-only searches show only the lookup and total.
- Timing goes into the exported remarks only as a short note, e.g. "Resolved in 2.4 s (AI 1.9 s, gazetteer 0.5 s)". It does not go into any Darwin Core field.
- In batch mode, each saved review keeps its timing, and the Reviewed CSV gets a `searchSeconds` column.

## 2. Batch auto-mode: "Find all"
An "Auto-find" button on the Not reviewed tab runs Find on each record with no coordinates, one at a time.
- It is one explicit click for a run the user chose, with a visible queue: "12 of 80, Stop".
- It goes strictly one after another, at the existing global spacing of 1 request per second. It never runs in parallel or retries. A busy or no-match result marks that row and moves on.
- A per-run cap of 100 records by default. The OSMF policy allows small bulk jobs at 1 request per second, but not systematic mass geocoding.
- Results are saved as **drafts** ("auto-found, awaiting review"), not as Reviewed. A record moves to Reviewed only when the user opens a draft and clicks Save. That keeps the rule that only Save counts as a decision.
- Records that already have coordinates are skipped. Those need a person, or the checker below.
- AI use follows the AI switch. With AI, the user's OpenRouter key pays for every row, so the confirm dialog shows the estimated number of calls first.

## 3. Adversarial checker ("Challenge")
A second model tries to find reasons a georeference is wrong, rather than agreeing with it. It works on georeferences you created and on ones already in the record.

How it works:
1. Collect the evidence: the locality text, country and admin areas, elevation, the proposed point, radius and footprint, plus facts the app works out itself:
   - the reverse-geocoded place at the point (one gazetteer call)
   - whether the point falls in the stated country and province
   - the terrain elevation at the point compared with the recorded elevation band
   - the distance and bearing from the reference place compared with any stated offset
   - common mistakes, such as a swapped latitude and longitude, a missing minus sign, a country-centroid point, or 0,0
2. The checker model gets that evidence with an instruction to argue *against* the georeference. It must list specific objections, each tied to evidence, plus a verdict: supports, doubtful or contradicts.
3. The app shows the objections next to the existing Valid / Not valid toggles. It advises and never changes the decision or the coordinates by itself.
4. You can choose a different model from the one that made the georeference, so it does not just mark its own homework.

Most checks are plain calculations and work without AI. The model only adds judgement about the wording, e.g. "the locality says 'near river', but the point is 8 km from any river".

The checker can also run inside auto-mode as a "challenge all" pass on drafts. It is subject to the same queue, cap and spacing rules.

## Technical details
- Timing: `performance.now()` around the stages in `src/lib/resolve.ts`, giving `Result.timing = { parseMs, gazetteerMs, pickMs, totalMs, cached }`. The server function returns `cached`.
- Auto-mode: a new `src/lib/batch-auto.ts` queue with an AbortController and sequential awaits, reusing `resolveLocality`. Drafts are stored in localStorage under a separate key, apart from `SavedBatchReview`. A new "Drafts" status badge in `BatchOccurrenceTable`.
- Checker: a new `src/lib/challenge.ts`. Deterministic checks live in pure functions, tested in `src/test/challenge.test.ts`. A reverse lookup goes through the existing safeguarded gazetteer server function, extended with a `reverse` mode that uses the same cache, throttle and lease. Elevation comes from the existing terrain tiles. The model call uses the browser-only OpenRouter `chatJson`.
- AGENTS.md: update "every provider call stays tied to a user action" so a user-started, capped, sequential auto-run counts as a user action.

## Open choice
Auto-mode needs your agreement to loosen the current "one lookup per click" rule to "one click starts a capped, one-at-a-time run".
