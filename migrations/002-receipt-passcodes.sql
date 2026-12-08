BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS device_passcode_hash text,
  ADD COLUMN IF NOT EXISTS contact_passcode_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS orders_device_passcode_key ON public.orders (device_passcode_hash)
  WHERE device_passcode_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS orders_contact_passcode_key ON public.orders (contact_passcode_hash)
  WHERE contact_passcode_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION public.save_passcode_order(p_order jsonb, p_items jsonb, p_device_hash text, p_contact_hash text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  receipt jsonb;
BEGIN
  IF coalesce(p_device_hash, '') !~ '^[0-9a-f]{64}$' OR p_contact_hash !~ '^[0-9a-f]{64}$'
     OR coalesce(p_order->>'tracking_code_hash', '') !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid receipt digest';
  END IF;
  receipt := public.save_checkout_order(p_order, p_items);
  UPDATE public.orders SET device_passcode_hash = p_device_hash, contact_passcode_hash = p_contact_hash
    WHERE tracking_code_hash = p_order->>'tracking_code_hash';
  RETURN receipt;
END;
$$;

REVOKE ALL ON FUNCTION public.save_passcode_order(jsonb, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_passcode_order(jsonb, jsonb, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
