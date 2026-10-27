SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.get_order_detail (
  order_id uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
declare
 v_now timestamptz := statement_timestamp();
 v_data jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('data',null,'error',jsonb_build_object('code','UNAUTHENTICATED','message','Inicia sesión.'),'server_now',statement_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','ACCOUNT_UNCONFIRMED','message','Confirma tu cuenta.'),'server_now',statement_timestamp()); end if;
 if $1 is null then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Identifica el pedido.'),'server_now',statement_timestamp()); end if;
 select jsonb_build_object(
  'id',o.id,'customer_id',o.customer_id,'status',o.status,'confirmed_at',o.confirmed_at,
  'customer_name_snapshot',o.customer_name_snapshot,'delivery_address_snapshot',o.delivery_address_snapshot,
  'total_cents',o.total_cents,'version',o.version,'created_at',o.created_at,'updated_at',o.updated_at,
  'editable_until',o.confirmed_at + interval '10 minutes',
  'can_modify',o.customer_id = auth.uid() and o.status = 'recibido' and v_now < o.confirmed_at + interval '10 minutes',
  'can_cancel',o.customer_id = auth.uid() and o.status = 'recibido' and v_now < o.confirmed_at + interval '10 minutes',
  'items',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',oi.id,'product_id',oi.product_id,'product_name_snapshot',oi.product_name_snapshot,
   'category_name_snapshot',oi.category_name_snapshot,'unit_price_cents',oi.unit_price_cents,
   'quantity',oi.quantity,'subtotal_cents',oi.unit_price_cents * oi.quantity
  ) order by oi.product_id),'[]'::jsonb) from public.order_items oi where oi.order_id = o.id),
  'events',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',ev.id,'event_type',ev.event_type,'from_status',ev.from_status,'to_status',ev.to_status,
   'order_version',ev.order_version,'occurred_at',ev.occurred_at
  ) order by ev.order_version),'[]'::jsonb) from public.order_events ev where ev.order_id = o.id)
 ) into v_data from public.orders o where o.id = $1;
 if not found then return jsonb_build_object('data',null,'error',jsonb_build_object('code','NOT_FOUND','message','Pedido no encontrado.'),'server_now',statement_timestamp()); end if;
 return jsonb_build_object('data',v_data,'error',null,'server_now',v_now);
end;
$function$;

REVOKE ALL ON FUNCTION "public"."get_order_detail"(uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.list_my_orders (
  cursor  jsonb   DEFAULT NULL::jsonb,
  "limit" integer DEFAULT 20
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
declare
 v_now timestamptz := statement_timestamp();
 v_cursor_at timestamptz;
 v_cursor_id uuid;
 v_data jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('data',null,'error',jsonb_build_object('code','UNAUTHENTICATED','message','Inicia sesión.'),'server_now',statement_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','ACCOUNT_UNCONFIRMED','message','Confirma tu cuenta.'),'server_now',statement_timestamp()); end if;
 
if $2 is null or $2 not between 1 and 100 then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','El límite debe estar entre 1 y 100.'),'server_now',statement_timestamp()); end if;
if $1 is not null then
 if jsonb_typeof($1) is distinct from 'object' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cursor inválido.'),'server_now',statement_timestamp()); end if;
 if ($1 - 'confirmed_at' - 'id') <> '{}'::jsonb
  or jsonb_typeof($1 -> 'confirmed_at') is distinct from 'string'
  or jsonb_typeof($1 -> 'id') is distinct from 'string' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cursor inválido.'),'server_now',statement_timestamp()); end if;
 if ($1 ->> 'confirmed_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
  or ($1 ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cursor inválido.'),'server_now',statement_timestamp()); end if;
 begin
  v_cursor_at := ($1 ->> 'confirmed_at')::timestamptz;
  v_cursor_id := ($1 ->> 'id')::uuid;
 exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cursor inválido.'),'server_now',statement_timestamp());
 end;
end if;

 with page as materialized (
  select o.id,o.status,o.confirmed_at,o.total_cents,o.version
  from public.orders o
  where o.customer_id = auth.uid()
   and (v_cursor_at is null or (o.confirmed_at,o.id) < (v_cursor_at,v_cursor_id))
  order by o.confirmed_at desc,o.id desc limit ($2 + 1)
 ), visible as materialized (
  select * from page order by confirmed_at desc,id desc limit $2
 )
 select jsonb_build_object(
  'orders',(select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.id,'status',v.status,'confirmed_at',v.confirmed_at,'total_cents',v.total_cents,'version',v.version,
    'editable_until',v.confirmed_at + interval '10 minutes',
    'can_modify',v.status = 'recibido' and v_now < v.confirmed_at + interval '10 minutes',
    'can_cancel',v.status = 'recibido' and v_now < v.confirmed_at + interval '10 minutes'
   ) order by v.confirmed_at desc,v.id desc),'[]'::jsonb) from visible v),
  'next_cursor',case when (select count(*) from page) > $2 then
   (select jsonb_build_object('confirmed_at',v.confirmed_at,'id',v.id)
    from visible v order by v.confirmed_at asc,v.id asc limit 1)
   else null end
 ) into v_data;
 return jsonb_build_object('data',v_data,'error',null,'server_now',v_now);
end;
$function$;

REVOKE ALL ON FUNCTION "public"."list_my_orders"(jsonb, integer) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.list_restaurant_orders (
  status  text    DEFAULT NULL::text,
  cursor  jsonb   DEFAULT NULL::jsonb,
  "limit" integer DEFAULT 20
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
declare
 v_now timestamptz := statement_timestamp();
 v_cursor_at timestamptz;
 v_cursor_id uuid;
 v_data jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('data',null,'error',jsonb_build_object('code','UNAUTHENTICATED','message','Inicia sesión.'),'server_now',statement_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','ACCOUNT_UNCONFIRMED','message','Confirma tu cuenta.'),'server_now',statement_timestamp()); end if;
 if not private.has_staff_access() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','FORBIDDEN','message','La consulta requiere un rol del restaurante.'),'server_now',statement_timestamp()); end if;
 if $1 is not null and $1 not in ('recibido','en_preparacion','entregado','cancelado') then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Estado de pedido inválido.'),'server_now',statement_timestamp());
 end if;
 
if $3 is null or $3 not between 1 and 100 then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','El límite debe estar entre 1 y 100.'),'server_now',statement_timestamp()); end if;
if $2 is not null then
 if jsonb_typeof($2) is distinct from 'object' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cursor inválido.'),'server_now',statement_timestamp()); end if;
 if ($2 - 'confirmed_at' - 'id') <> '{}'::jsonb
  or jsonb_typeof($2 -> 'confirmed_at') is distinct from 'string'
  or jsonb_typeof($2 -> 'id') is distinct from 'string' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cursor inválido.'),'server_now',statement_timestamp()); end if;
 if ($2 ->> 'confirmed_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
  or ($2 ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cursor inválido.'),'server_now',statement_timestamp()); end if;
 begin
  v_cursor_at := ($2 ->> 'confirmed_at')::timestamptz;
  v_cursor_id := ($2 ->> 'id')::uuid;
 exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cursor inválido.'),'server_now',statement_timestamp());
 end;
end if;

 with page as materialized (
  select o.id,o.customer_id,o.status,o.confirmed_at,o.customer_name_snapshot,
   o.delivery_address_snapshot,o.total_cents,o.version
  from public.orders o
  where ($1 is null or o.status = $1)
   and (v_cursor_at is null or (o.confirmed_at,o.id) < (v_cursor_at,v_cursor_id))
  order by o.confirmed_at desc,o.id desc limit ($3 + 1)
 ), visible as materialized (
  select * from page order by confirmed_at desc,id desc limit $3
 )
 select jsonb_build_object(
  'orders',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',v.id,'customer_id',v.customer_id,'status',v.status,'confirmed_at',v.confirmed_at,
   'customer_name_snapshot',v.customer_name_snapshot,'delivery_address_snapshot',v.delivery_address_snapshot,
   'total_cents',v.total_cents,'version',v.version,'editable_until',v.confirmed_at + interval '10 minutes'
  ) order by v.confirmed_at desc,v.id desc),'[]'::jsonb) from visible v),
  'next_cursor',case when (select count(*) from page) > $3 then
   (select jsonb_build_object('confirmed_at',v.confirmed_at,'id',v.id)
    from visible v order by v.confirmed_at asc,v.id asc limit 1)
   else null end
 ) into v_data;
 return jsonb_build_object('data',v_data,'error',null,'server_now',v_now);
end;
$function$;

REVOKE ALL ON FUNCTION "public"."list_restaurant_orders"(text, jsonb, integer) FROM PUBLIC, "anon", "service_role";

CREATE POLICY "order_events_read_accessible" ON "public"."order_events"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE (o.id = order_events.order_id))));

CREATE POLICY "order_items_read_accessible" ON "public"."order_items"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE (o.id = order_items.order_id))));

CREATE POLICY "orders_read_own_confirmed" ON "public"."orders"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT private.is_confirmed() AS is_confirmed) AND (customer_id = ( SELECT auth.uid() AS uid))));

CREATE POLICY "orders_read_staff_confirmed" ON "public"."orders"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT private.has_staff_access() AS has_staff_access));

GRANT EXECUTE ON FUNCTION "public"."get_order_detail"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."get_order_detail"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_order_detail"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."list_my_orders"(jsonb, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."list_my_orders"(jsonb, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."list_my_orders"(jsonb, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."list_restaurant_orders"(text, jsonb, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."list_restaurant_orders"(text, jsonb, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."list_restaurant_orders"(text, jsonb, integer) TO "postgres";

REVOKE ALL ON TABLE "public"."order_events" FROM "authenticated";

GRANT SELECT ON TABLE "public"."order_events" TO "authenticated";

REVOKE ALL ON TABLE "public"."order_items" FROM "authenticated";

GRANT SELECT ON TABLE "public"."order_items" TO "authenticated";

REVOKE ALL ("confirmed_at") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("confirmed_at") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("created_at") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("created_at") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("customer_id") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("customer_id") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("customer_name_snapshot") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("customer_name_snapshot") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("delivery_address_snapshot") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("delivery_address_snapshot") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("id") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("id") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("status") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("status") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("total_cents") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("total_cents") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("updated_at") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("updated_at") ON TABLE "public"."orders" TO "authenticated";

REVOKE ALL ("version") ON TABLE "public"."orders" FROM "authenticated";

GRANT SELECT ("version") ON TABLE "public"."orders" TO "authenticated";

