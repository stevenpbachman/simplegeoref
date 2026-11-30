ALTER TABLE public.georef_service ADD COLUMN geonames_username text;
ALTER TABLE public.georef_service ADD COLUMN credit_hour timestamptz;
ALTER TABLE public.georef_service ADD COLUMN hour_calls integer NOT NULL DEFAULT 0;
ALTER TABLE public.georef_service ADD COLUMN credit_day timestamptz;
ALTER TABLE public.georef_service ADD COLUMN day_calls integer NOT NULL DEFAULT 0;
UPDATE public.georef_service SET search_url='https://secure.geonames.org/searchJSON',interval_ms=1100 WHERE id=true;
CREATE OR REPLACE FUNCTION public.georef_acquire(p_locality text,p_country text,p_token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.georef_service; cached jsonb;
BEGIN
 SELECT * INTO s FROM public.georef_service WHERE id=true FOR UPDATE;
 SELECT response INTO cached FROM public.georef_cache WHERE locality_key=p_locality AND country_key=p_country;
 IF cached IS NOT NULL THEN RETURN jsonb_build_object('state','cached','response',cached); END IF;
 IF s.geonames_username IS NULL OR length(trim(s.geonames_username))=0 THEN RETURN jsonb_build_object('state','unconfigured'); END IF;
 IF s.lease_until > clock_timestamp() THEN RETURN jsonb_build_object('state','busy','retryAfterSeconds',1); END IF;
 UPDATE public.georef_service SET lease_token=p_token,lease_until=clock_timestamp()+interval '30 seconds' WHERE id=true;
 RETURN jsonb_build_object('state','acquired','searchUrl','https://secure.geonames.org/searchJSON','username',s.geonames_username);
END $$;
REVOKE ALL ON FUNCTION public.georef_acquire(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.georef_acquire(text,text,uuid) TO service_role;
CREATE FUNCTION public.geonames_outgoing(p_token uuid,p_ip_hash text,p_count_ip boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.georef_service; hour_at timestamptz; day_at timestamptz; hours integer; days integer; allowance jsonb; deadline timestamptz;
BEGIN
 SELECT * INTO s FROM public.georef_service WHERE id=true FOR UPDATE;
 IF s.lease_token IS DISTINCT FROM p_token OR s.lease_until <= clock_timestamp() THEN RAISE EXCEPTION 'Expired gazetteer lease'; END IF;
 hour_at:=date_trunc('hour',clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
 day_at:=date_trunc('day',clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
 hours:=CASE WHEN s.credit_hour=hour_at THEN s.hour_calls ELSE 0 END;
 days:=CASE WHEN s.credit_day=day_at THEN s.day_calls ELSE 0 END;
 IF days>=10000 OR hours>=1000 THEN
 deadline:=CASE WHEN days>=10000 THEN day_at+interval '1 day' ELSE hour_at+interval '1 hour' END;
 RETURN jsonb_build_object('allowed',false,'retryAfterSeconds',greatest(1,ceil(extract(epoch FROM(deadline-clock_timestamp())))::integer));
 END IF;
 IF p_count_ip THEN
 allowance:=public.georef_take_limit(p_ip_hash);
 IF NOT (allowance->>'allowed')::boolean THEN RETURN allowance; END IF;
 END IF;
 UPDATE public.georef_service SET credit_hour=hour_at,hour_calls=hours+1,credit_day=day_at,day_calls=days+1 WHERE id=true;
 RETURN jsonb_build_object('allowed',true,'retryAfterSeconds',0);
END $$;
REVOKE ALL ON FUNCTION public.geonames_outgoing(uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.geonames_outgoing(uuid,text,boolean) TO service_role;