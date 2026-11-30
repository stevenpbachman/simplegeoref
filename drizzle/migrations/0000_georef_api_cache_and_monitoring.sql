CREATE TABLE public.georef_cache (
 locality_key text NOT NULL, country_key text NOT NULL DEFAULT '', response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(locality_key,country_key)
);
GRANT ALL ON public.georef_cache TO service_role;
ALTER TABLE public.georef_cache ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.georef_requests (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, requested_at timestamptz NOT NULL DEFAULT now(),
 ip_hash text NOT NULL, query jsonb NOT NULL, status text NOT NULL
);
GRANT ALL ON public.georef_requests TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.georef_requests_id_seq TO service_role;
ALTER TABLE public.georef_requests ENABLE ROW LEVEL SECURITY;
CREATE INDEX georef_requests_time ON public.georef_requests(requested_at);
CREATE TABLE public.georef_service (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), search_url text,
 interval_ms integer NOT NULL DEFAULT 1100 CHECK(interval_ms >= 1100),
 lease_token uuid, lease_until timestamptz, next_allowed timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.georef_service TO service_role;
ALTER TABLE public.georef_service ENABLE ROW LEVEL SECURITY;
INSERT INTO public.georef_service(id) VALUES(true);
CREATE FUNCTION public.georef_acquire(p_locality text,p_country text,p_token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.georef_service; cached jsonb;
BEGIN
 SELECT * INTO s FROM public.georef_service WHERE id=true FOR UPDATE;
 SELECT response INTO cached FROM public.georef_cache WHERE locality_key=p_locality AND country_key=p_country;
 IF cached IS NOT NULL THEN RETURN jsonb_build_object('state','cached','response',cached); END IF;
 IF s.search_url IS NULL THEN RETURN jsonb_build_object('state','unconfigured'); END IF;
 IF s.lease_until > clock_timestamp() THEN RETURN jsonb_build_object('state','busy','retryAfterSeconds',1); END IF;
 UPDATE public.georef_service SET lease_token=p_token,lease_until=clock_timestamp()+interval '30 seconds' WHERE id=true;
 RETURN jsonb_build_object('state','acquired','searchUrl',s.search_url);
END $$;
REVOKE ALL ON FUNCTION public.georef_acquire(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.georef_acquire(text,text,uuid) TO service_role;
CREATE FUNCTION public.georef_upstream_slot(p_token uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.georef_service; wait_ms integer; slot timestamptz;
BEGIN
 SELECT * INTO s FROM public.georef_service WHERE id=true FOR UPDATE;
 IF s.lease_token IS DISTINCT FROM p_token OR s.lease_until <= clock_timestamp() THEN RAISE EXCEPTION 'Expired gazetteer lease'; END IF;
 slot:=greatest(clock_timestamp(),s.next_allowed);
 wait_ms:=greatest(0,ceil(extract(epoch FROM (slot-clock_timestamp()))*1000)::integer);
 UPDATE public.georef_service SET next_allowed=slot+make_interval(secs=>s.interval_ms/1000.0),lease_until=slot+interval '30 seconds' WHERE id=true;
 RETURN wait_ms;
END $$;
REVOKE ALL ON FUNCTION public.georef_upstream_slot(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.georef_upstream_slot(uuid) TO service_role;
CREATE FUNCTION public.georef_release(p_token uuid,p_locality text,p_country text,p_response jsonb DEFAULT NULL,p_retry integer DEFAULT 0) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.georef_service WHERE id=true AND lease_token=p_token AND lease_until>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Expired gazetteer lease'; END IF;
 IF p_response IS NOT NULL THEN
 INSERT INTO public.georef_cache(locality_key,country_key,response) VALUES(p_locality,p_country,p_response) ON CONFLICT DO NOTHING;
 END IF;
 UPDATE public.georef_service SET lease_token=NULL,lease_until=NULL,next_allowed=greatest(next_allowed,clock_timestamp()+make_interval(secs=>least(greatest(p_retry,0),86400))) WHERE id=true AND lease_token=p_token;
END $$;
REVOKE ALL ON FUNCTION public.georef_release(uuid,text,text,jsonb,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.georef_release(uuid,text,text,jsonb,integer) TO service_role;