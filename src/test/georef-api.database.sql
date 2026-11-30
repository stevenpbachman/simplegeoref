-- Database regression tests: run transactionally so no test data survives.
BEGIN;
DO $$
DECLARE
  ip text := encode(sha256(convert_to('georef-test-' || gen_random_uuid()::text, 'UTF8')), 'hex');
  old_ip text := encode(sha256(convert_to('georef-old-' || gen_random_uuid()::text, 'UTF8')), 'hex');
  token uuid := gen_random_uuid();
  other_token uuid := gen_random_uuid();
  locality text := 'georef-regression-' || gen_random_uuid()::text;
  result jsonb;
  slot_wait integer;
  next_at timestamptz;
  i integer;
BEGIN
  -- Fixed window: the first 60 requests pass, the 61st fails.
  FOR i IN 1..60 LOOP
    result := public.georef_take_limit(ip);
    IF (result->>'allowed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Request % of 60 was rejected', i; END IF;
  END LOOP;
  result := public.georef_take_limit(ip);
  IF (result->>'allowed')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION '61st request was accepted'; END IF;
  IF (result->>'retryAfterSeconds')::integer NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Invalid retry delay'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.georef_limits WHERE ip_hash=ip AND window_start=date_trunc('minute',clock_timestamp()) AND requests=60) THEN RAISE EXCEPTION 'Window is not fixed to the minute'; END IF;

  -- Old limiter rows disappear automatically during the next limit check.
  INSERT INTO public.georef_limits(ip_hash,window_start,requests) VALUES(old_ip,clock_timestamp()-interval '2 hours',1);
  PERFORM public.georef_take_limit(ip);
  IF EXISTS (SELECT 1 FROM public.georef_limits WHERE ip_hash=old_ip) THEN RAISE EXCEPTION 'Old limiter row survived'; END IF;

  -- Global lease and spacing are shared, not per IP or worker.
  UPDATE public.georef_service SET geonames_username='test-account',lease_until=NULL,lease_token=NULL,next_allowed=clock_timestamp(),interval_ms=1100 WHERE id=true;
  result := public.georef_acquire(locality,'',token);
  IF result->>'state' <> 'acquired' THEN RAISE EXCEPTION 'Failed to acquire global lease'; END IF;
  result := public.georef_acquire(locality || '-other','',other_token);
  IF result->>'state' <> 'busy' THEN RAISE EXCEPTION 'Concurrent worker acquired the lease'; END IF;
  PERFORM public.georef_upstream_slot(token);
  slot_wait := public.georef_upstream_slot(token);
  IF slot_wait < 1000 THEN RAISE EXCEPTION 'Global call spacing is too short: %',slot_wait; END IF;

  -- Requests during a long upstream cooldown must not extend the deadline.
  UPDATE public.georef_service SET next_allowed=clock_timestamp()+interval '90 seconds' WHERE id=true RETURNING next_allowed INTO next_at;
  slot_wait := public.georef_upstream_slot(token);
  IF slot_wait < 80000 THEN RAISE EXCEPTION 'Upstream cooldown was ignored'; END IF;
  IF (SELECT next_allowed FROM public.georef_service WHERE id=true) IS DISTINCT FROM next_at THEN RAISE EXCEPTION 'Cooldown extended by rejected call'; END IF;

  -- GeoNames credits are shared across app/API and capped per UTC hour/day.
  UPDATE public.georef_service SET credit_hour=date_trunc('hour',clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',hour_calls=999,credit_day=date_trunc('day',clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',day_calls=9999 WHERE id=true;
  result := public.geonames_outgoing(token,ip,false);
  IF (result->>'allowed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Last valid GeoNames credit rejected'; END IF;
  IF (SELECT hour_calls FROM public.georef_service WHERE id=true) <> 1000 OR (SELECT day_calls FROM public.georef_service WHERE id=true) <> 10000 THEN RAISE EXCEPTION 'Credit counters incorrect'; END IF;
  result := public.geonames_outgoing(token,ip,false);
  IF (result->>'allowed')::boolean IS DISTINCT FROM false OR (result->>'retryAfterSeconds')::integer NOT BETWEEN 1 AND 86400 THEN RAISE EXCEPTION 'Daily GeoNames cap ignored'; END IF;
  UPDATE public.georef_service SET day_calls=1 WHERE id=true;
  result := public.geonames_outgoing(token,ip,false);
  IF (result->>'allowed')::boolean IS DISTINCT FROM false OR (result->>'retryAfterSeconds')::integer NOT BETWEEN 1 AND 3600 THEN RAISE EXCEPTION 'Hourly GeoNames cap ignored'; END IF;
  UPDATE public.georef_service SET credit_hour=credit_hour-interval '1 hour',credit_day=credit_day-interval '1 day' WHERE id=true;
  result := public.geonames_outgoing(token,ip,false);
  IF (result->>'allowed')::boolean IS DISTINCT FROM true OR (SELECT hour_calls FROM public.georef_service WHERE id=true)<>1 OR (SELECT day_calls FROM public.georef_service WHERE id=true)<>1 THEN RAISE EXCEPTION 'GeoNames counters failed to roll over'; END IF;

  -- Successful/no-match responses are persisted and returned without a lease.
  PERFORM public.georef_release(token,locality,'','{"status":"no_match"}'::jsonb);
  result := public.georef_acquire(locality,'',other_token);
  IF result->>'state' <> 'cached' OR result->'response'->>'status' <> 'no_match' THEN RAISE EXCEPTION 'Cache read-back failed'; END IF;
END $$;
ROLLBACK;