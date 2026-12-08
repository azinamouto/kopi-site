BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS archived_at timestamptz CHECK (archived_at IS NULL OR status IN ('COMPLETED', 'CANCELLED')),
  ADD COLUMN IF NOT EXISTS archived_by text;

CREATE INDEX IF NOT EXISTS orders_queue_recent ON public.orders (created_at DESC, id DESC) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS orders_archive_recent ON public.orders (archived_at DESC, id DESC) WHERE archived_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.archive_finished_orders(p_actor text)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  affected integer;
BEGIN
  UPDATE public.orders SET archived_at = statement_timestamp(), archived_by = p_actor
    WHERE archived_at IS NULL AND status IN ('COMPLETED', 'CANCELLED');
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

CREATE OR REPLACE FUNCTION public.order_day_totals()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH shop AS (SELECT (now() AT TIME ZONE 'Asia/Manila')::date AS today)
  SELECT jsonb_build_object('orders', count(*), 'sales', coalesce(sum(total_amount) FILTER (WHERE status <> 'CANCELLED'), 0))
  FROM public.orders, shop
  WHERE created_at >= (shop.today::timestamp AT TIME ZONE 'Asia/Manila')
    AND created_at < ((shop.today + 1)::timestamp AT TIME ZONE 'Asia/Manila');
$$;

REVOKE ALL ON FUNCTION public.archive_finished_orders(text), public.order_day_totals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.archive_finished_orders(text), public.order_day_totals() TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
