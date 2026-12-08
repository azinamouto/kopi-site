BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS tracking_code_hash text UNIQUE,
  ADD COLUMN IF NOT EXISTS fulfillment text NOT NULL DEFAULT 'pickup',
  ADD COLUMN IF NOT EXISTS delivery_address jsonb,
  ADD COLUMN IF NOT EXISTS contact_phone text,
  ADD COLUMN IF NOT EXISTS payment_method text;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_fulfillment_address;
ALTER TABLE public.orders ADD CONSTRAINT orders_fulfillment_address CHECK (
  (fulfillment = 'pickup' AND delivery_address IS NULL) OR
  (fulfillment = 'delivery' AND delivery_address IS NOT NULL AND jsonb_typeof(delivery_address) = 'object')
);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orders, public.order_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.orders TO service_role;
GRANT SELECT, INSERT ON public.order_items TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.orders_id_seq, public.order_items_id_seq TO service_role;

DROP POLICY IF EXISTS "Allow read orders" ON public.orders;
DROP POLICY IF EXISTS "Allow insert orders" ON public.orders;
DROP POLICY IF EXISTS "Allow update orders" ON public.orders;
DROP POLICY IF EXISTS "Allow read order items" ON public.order_items;
DROP POLICY IF EXISTS "Allow insert order items" ON public.order_items;
DROP POLICY IF EXISTS "No direct order access" ON public.orders;
DROP POLICY IF EXISTS "No direct order access" ON public.order_items;
CREATE POLICY "No direct order access" ON public.orders AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "No direct order access" ON public.order_items AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DO $$
DECLARE
  order_table text;
BEGIN
  FOR order_table IN
    SELECT tablename FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
      AND tablename IN ('orders', 'order_items')
  LOOP
    EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', order_table);
  END LOOP;
END;
$$;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow modify products" ON public.products;
DROP POLICY IF EXISTS "Staff manage products" ON public.products;
CREATE POLICY "Staff manage products" ON public.products FOR ALL TO authenticated
  USING ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role' IN ('staff', 'admin'))
  WITH CHECK ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role' IN ('staff', 'admin'));
GRANT SELECT ON public.products TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.products TO authenticated, service_role;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow read users" ON public.users;
DROP POLICY IF EXISTS "Allow insert users" ON public.users;
DROP POLICY IF EXISTS "Allow update users" ON public.users;
DROP POLICY IF EXISTS "Read own profile" ON public.users;
DROP POLICY IF EXISTS "Insert own profile" ON public.users;
DROP POLICY IF EXISTS "Update own profile" ON public.users;
CREATE POLICY "Read own profile" ON public.users FOR SELECT TO authenticated USING ((SELECT auth.uid())::text = id::text);
CREATE POLICY "Insert own profile" ON public.users FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid())::text = id::text AND role = 'CUSTOMER');
CREATE POLICY "Update own profile" ON public.users FOR UPDATE TO authenticated
  USING ((SELECT auth.uid())::text = id::text)
  WITH CHECK ((SELECT auth.uid())::text = id::text AND role = 'CUSTOMER');
GRANT SELECT, INSERT, UPDATE ON public.users TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.order_request_limits (
  bucket_key text NOT NULL,
  window_minute bigint NOT NULL,
  requests integer NOT NULL,
  PRIMARY KEY (bucket_key, window_minute)
);
CREATE INDEX IF NOT EXISTS order_request_limits_by_minute ON public.order_request_limits (window_minute);
ALTER TABLE public.order_request_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_request_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_request_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_order_request(p_bucket text, p_limit integer)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  epoch_seconds bigint := floor(extract(epoch FROM statement_timestamp()));
  current_minute bigint := epoch_seconds / 60;
BEGIN
  INSERT INTO public.order_request_limits AS limits (bucket_key, window_minute, requests)
  VALUES (p_bucket, current_minute, 1)
  ON CONFLICT (bucket_key, window_minute) DO UPDATE SET requests = limits.requests + 1
  WHERE limits.requests < p_limit;
  IF NOT FOUND THEN
    RETURN (60 - epoch_seconds % 60)::integer;
  END IF;
  IF random() < 0.01 THEN
    DELETE FROM public.order_request_limits WHERE window_minute < current_minute - 60;
  END IF;
  RETURN 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_checkout_order(p_order jsonb, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  saved public.orders%ROWTYPE;
  receipt_items jsonb;
BEGIN
  INSERT INTO public.orders (
    user_id, customer_name, customer_email, contact_phone, notes, payment_method,
    fulfillment, delivery_address, tracking_code_hash, status, total_amount
  ) VALUES (
    (SELECT id FROM public.users WHERE id::text = p_order->>'user_id'),
    p_order->>'customer_name', p_order->>'customer_email', p_order->>'contact_phone',
    p_order->>'notes', p_order->>'payment_method', p_order->>'fulfillment',
    nullif(p_order->'delivery_address', 'null'::jsonb), p_order->>'tracking_code_hash', 'PENDING',
    (SELECT sum((item->>'price')::numeric * (item->>'quantity')::integer) FROM jsonb_array_elements(p_items) AS item)
  ) RETURNING * INTO saved;

  WITH inserted AS (
    INSERT INTO public.order_items (order_id, product_id, product_name, quantity, price, subtotal)
    SELECT saved.id, item.product_id, item.product_name, item.quantity, item.price, item.price * item.quantity
    FROM jsonb_to_recordset(p_items) AS item(product_id text, product_name text, quantity integer, price numeric)
    RETURNING id, product_name, quantity, subtotal
  )
  SELECT jsonb_agg(jsonb_build_object('product_name', product_name, 'quantity', quantity, 'subtotal', subtotal) ORDER BY id)
    INTO receipt_items FROM inserted;

  RETURN jsonb_build_object('fulfillment', saved.fulfillment, 'total_amount', saved.total_amount,
                            'payment_method', saved.payment_method, 'items', receipt_items);
END;
$$;

REVOKE ALL ON FUNCTION public.consume_order_request(text, integer), public.save_checkout_order(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_order_request(text, integer), public.save_checkout_order(jsonb, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
