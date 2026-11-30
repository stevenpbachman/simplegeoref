CREATE TABLE public.georef_limits (
 ip_hash text NOT NULL, window_start timestamptz NOT NULL, requests integer NOT NULL DEFAULT 0,
 PRIMARY KEY(ip_hash,window_start)
);
GRANT ALL ON public.georef_limits TO service_role;
ALTER TABLE public.georef_limits ENABLE ROW LEVEL SECURITY;
CREATE INDEX georef_limits_window ON public.georef_limits(window_start);
CREATE FUNCTION public.georef_take_limit(p_ip_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE window_at timestamptz:=date_trunc('minute',clock_timestamp()); count_now integer;
BEGIN
 DELETE FROM public.georef_limits WHERE window_start < clock_timestamp()-interval '1 hour';
 INSERT INTO public.georef_limits(ip_hash,window_start,requests) VALUES(p_ip_hash,window_at,1)
 ON CONFLICT(ip_hash,window_start) DO UPDATE SET requests=public.georef_limits.requests+1
 WHERE public.georef_limits.requests<60 RETURNING requests INTO count_now;
 IF count_now IS NULL THEN RETURN jsonb_build_object('allowed',false,'retryAfterSeconds',greatest(1,ceil(extract(epoch FROM(window_at+interval '1 minute'-clock_timestamp())))::integer)); END IF;
 RETURN jsonb_build_object('allowed',true,'retryAfterSeconds',0);
END $$;
REVOKE ALL ON FUNCTION public.georef_take_limit(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.georef_take_limit(text) TO service_role;