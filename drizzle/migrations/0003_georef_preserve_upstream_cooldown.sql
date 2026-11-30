CREATE OR REPLACE FUNCTION public.georef_upstream_slot(p_token uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.georef_service; wait_ms integer; slot timestamptz;
BEGIN
 SELECT * INTO s FROM public.georef_service WHERE id=true FOR UPDATE;
 IF s.lease_token IS DISTINCT FROM p_token OR s.lease_until <= clock_timestamp() THEN RAISE EXCEPTION 'Expired gazetteer lease'; END IF;
 slot:=greatest(clock_timestamp(),s.next_allowed);
 wait_ms:=greatest(0,ceil(extract(epoch FROM (slot-clock_timestamp()))*1000)::integer);
 IF wait_ms > 15000 THEN RETURN wait_ms; END IF;
 UPDATE public.georef_service SET next_allowed=slot+make_interval(secs=>s.interval_ms/1000.0),lease_until=slot+interval '30 seconds' WHERE id=true;
 RETURN wait_ms;
END $$;
REVOKE ALL ON FUNCTION public.georef_upstream_slot(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.georef_upstream_slot(uuid) TO service_role;