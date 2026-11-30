-- Run transactionally: no test data or service-setting changes survive.
BEGIN;
DO $$
DECLARE token uuid := gen_random_uuid(); other_token uuid := gen_random_uuid();
 locality text := 'nominatim:web:v1:regression-' || gen_random_uuid()::text;
 result jsonb; slot_wait integer; next_at timestamptz;
BEGIN
 UPDATE public.georef_service SET lease_until=NULL,lease_token=NULL,next_allowed=clock_timestamp(),interval_ms=1100 WHERE id=true;
 result := public.web_gazetteer_acquire(locality,'mw',token);
 IF result->>'state' <> 'acquired' OR result->>'searchUrl' <> 'https://nominatim.openstreetmap.org/search' THEN RAISE EXCEPTION 'Web service configuration failed'; END IF;
 result := public.web_gazetteer_acquire(locality || '-other','mw',other_token);
 IF result->>'state' <> 'busy' THEN RAISE EXCEPTION 'Concurrent client acquired the shared lease'; END IF;
 PERFORM public.georef_upstream_slot(token);
 slot_wait := public.georef_upstream_slot(token);
 IF slot_wait < 1000 THEN RAISE EXCEPTION 'Nominatim application-wide spacing below one second: %',slot_wait; END IF;
 UPDATE public.georef_service SET next_allowed=clock_timestamp()+interval '90 seconds' WHERE id=true RETURNING next_allowed INTO next_at;
 slot_wait := public.georef_upstream_slot(token);
 IF slot_wait < 80000 OR (SELECT next_allowed FROM public.georef_service WHERE id=true) IS DISTINCT FROM next_at THEN RAISE EXCEPTION 'Upstream cooldown not preserved'; END IF;
 UPDATE public.georef_service SET next_allowed=clock_timestamp() WHERE id=true;
 PERFORM public.georef_release(token,locality,'mw','{"status":"no_match","candidates":[]}'::jsonb);
 IF (SELECT next_allowed FROM public.georef_service WHERE id=true) < clock_timestamp()+interval '1 second' THEN RAISE EXCEPTION 'Completion spacing below one second'; END IF;
 result := public.web_gazetteer_acquire(locality,'mw',other_token);
 IF result->>'state' <> 'cached' OR result->'response'->>'status' <> 'no_match' THEN RAISE EXCEPTION 'Repeat-query cache failed'; END IF;
END $$;
ROLLBACK;