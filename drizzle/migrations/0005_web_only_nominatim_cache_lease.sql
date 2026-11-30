ALTER TABLE public.georef_service ADD COLUMN web_search_url text NOT NULL DEFAULT 'https://nominatim.openstreetmap.org/search';
COMMENT ON COLUMN public.georef_service.geonames_username IS 'DEPRECATED: public GeoNames API removed; retained for historical settings.';
CREATE OR REPLACE FUNCTION public.web_gazetteer_acquire(p_locality text, p_country text, p_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE s public.georef_service; cached jsonb;
BEGIN
 SELECT * INTO s FROM public.georef_service WHERE id=true FOR UPDATE;
 SELECT response INTO cached FROM public.georef_cache WHERE locality_key=p_locality AND country_key=p_country;
 IF cached IS NOT NULL THEN RETURN jsonb_build_object('state','cached','response',cached); END IF;
 IF length(trim(s.web_search_url))=0 THEN RETURN jsonb_build_object('state','unconfigured'); END IF;
 IF s.lease_until > clock_timestamp() THEN RETURN jsonb_build_object('state','busy','retryAfterSeconds',1); END IF;
 UPDATE public.georef_service SET lease_token=p_token,lease_until=clock_timestamp()+interval '30 seconds' WHERE id=true;
 RETURN jsonb_build_object('state','acquired','searchUrl',s.web_search_url);
END $$;
REVOKE ALL ON FUNCTION public.web_gazetteer_acquire(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.web_gazetteer_acquire(text,text,uuid) TO service_role;