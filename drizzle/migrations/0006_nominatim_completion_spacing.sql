CREATE OR REPLACE FUNCTION public.georef_release(p_token uuid,p_locality text,p_country text,p_response jsonb DEFAULT NULL,p_retry integer DEFAULT 0) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.georef_service WHERE id=true AND lease_token=p_token AND lease_until>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Expired gazetteer lease'; END IF;
 IF p_response IS NOT NULL THEN
 INSERT INTO public.georef_cache(locality_key,country_key,response) VALUES(p_locality,p_country,p_response) ON CONFLICT DO NOTHING;
 END IF;
 -- Space from completion, not just reservation: delayed calls cannot bunch up.
 UPDATE public.georef_service SET lease_token=NULL,lease_until=NULL,next_allowed=greatest(next_allowed,clock_timestamp()+make_interval(secs=>greatest(1.0,interval_ms/1000.0,least(greatest(p_retry,0),86400)))) WHERE id=true AND lease_token=p_token;
END $$;
REVOKE ALL ON FUNCTION public.georef_release(uuid,text,text,jsonb,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.georef_release(uuid,text,text,jsonb,integer) TO service_role;
COMMENT ON COLUMN public.georef_service.web_search_url IS 'Single runtime Nominatim search endpoint setting; change here to switch the provider host without editing application code.';