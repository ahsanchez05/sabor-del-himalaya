SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.build_order_edit_quote (
  order_id         uuid,
  normalized_items jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
 v_order public.orders%rowtype;
 v_now timestamptz;
 v_lines jsonb;
 v_total bigint;
 v_fingerprint text;
begin
 select o.* into v_order from public.orders o where o.id=$1 and o.customer_id=auth.uid() for share;
 if not found then return jsonb_build_object('data',null,'error',jsonb_build_object('code','NOT_FOUND','message','Pedido no encontrado.'),'server_now',clock_timestamp()); end if;
 v_now := clock_timestamp();
 if v_order.status <> 'recibido' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','INVALID_STATE','message','El pedido ya no se puede modificar.'),'server_now',v_now); end if;
if v_now >= v_order.confirmed_at + interval '10 minutes' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','EDIT_WINDOW_EXPIRED','message','Ha terminado el plazo de diez minutos.'),'server_now',v_now); end if;
 -- Mismo orden global: pedido, luego productos solicitados por UUID.
 perform p.id from public.products p
 join jsonb_to_recordset($2) as i(product_id uuid,quantity integer) on i.product_id=p.id
 order by p.id for share of p;
 v_now := clock_timestamp();
 if v_order.status <> 'recibido' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','INVALID_STATE','message','El pedido ya no se puede modificar.'),'server_now',v_now); end if;
if v_now >= v_order.confirmed_at + interval '10 minutes' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','EDIT_WINDOW_EXPIRED','message','Ha terminado el plazo de diez minutos.'),'server_now',v_now); end if;
 if exists (
  select 1 from jsonb_to_recordset($2) as i(product_id uuid,quantity integer)
  left join public.products p on p.id=i.product_id
  left join public.order_items oi on oi.order_id=$1 and oi.product_id=i.product_id
  where p.id is null or (not p.is_active and (oi.id is null or i.quantity>oi.quantity))
 ) then return jsonb_build_object('data',null,'error',jsonb_build_object('code','PRODUCT_UNAVAILABLE','message','Un producto retirado no se puede añadir ni aumentar.'),'server_now',clock_timestamp()); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'product_id',i.product_id,
  'product_name_snapshot',case when oi.id is not null then oi.product_name_snapshot else p.name end,
  'category_name_snapshot',case when oi.id is not null then oi.category_name_snapshot else c.name end,
  'unit_price_cents',case when oi.id is not null then oi.unit_price_cents else p.price_cents end,
  'product_version',case when oi.id is null then p.version else null end,
  'quantity',i.quantity,
  'subtotal_cents',(case when oi.id is not null then oi.unit_price_cents else p.price_cents end)*i.quantity
 ) order by i.product_id),'[]'::jsonb) into v_lines
 from jsonb_to_recordset($2) as i(product_id uuid,quantity integer)
 join public.products p on p.id=i.product_id
 join public.categories c on c.id=p.category_id
 left join public.order_items oi on oi.order_id=$1 and oi.product_id=i.product_id;
 select sum((e.value->>'subtotal_cents')::bigint) into v_total from jsonb_array_elements(v_lines) e;
 if v_total is null or v_total not between 1 and 999999999 then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','El importe total supera los límites del pedido.'),'server_now',clock_timestamp()); end if;
 v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
  'operation','modify_order','order_id',v_order.id,'expected_version',v_order.version,
  'items',$2,'lines',v_lines
 )::text,'UTF8')),'hex');
 return jsonb_build_object('data',jsonb_build_object(
  'order_id',v_order.id,'expected_version',v_order.version,'lines',v_lines,'total_cents',v_total,
  'customer_name_snapshot',v_order.customer_name_snapshot,'delivery_address_snapshot',v_order.delivery_address_snapshot,
  'editable_until',v_order.confirmed_at+interval '10 minutes','quote_fingerprint',v_fingerprint
 ),'error',null,'server_now',clock_timestamp());
end;
$function$;

CREATE OR REPLACE FUNCTION public.modify_order (
  order_id          uuid,
  expected_version  integer,
  items             jsonb,
  quote_fingerprint text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 v_order public.orders%rowtype;
 v_normalized jsonb;
 v_quote jsonb;
 v_now timestamptz;
begin
 if auth.uid() is null then return jsonb_build_object('data',null,'error',jsonb_build_object('code','UNAUTHENTICATED','message','Inicia sesión.'),'server_now',clock_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','ACCOUNT_UNCONFIRMED','message','Confirma tu cuenta.'),'server_now',clock_timestamp()); end if;
if not exists (select 1 from private.user_roles r where r.user_id=auth.uid() and r.role='customer') then return jsonb_build_object('data',null,'error',jsonb_build_object('code','FORBIDDEN','message','La operación requiere un perfil de cliente.'),'server_now',clock_timestamp()); end if;
 if $1 is null or $2 is null or $2<1 or $4 is null or $4 !~ '^[0-9a-f]{64}$' then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Pedido, versión y presupuesto válidos requeridos.'),'server_now',clock_timestamp());
 end if;
 v_normalized := private.normalize_order_items($3);
 if v_normalized->'error' <> 'null'::jsonb then return v_normalized || jsonb_build_object('server_now',clock_timestamp()); end if;
 select o.* into v_order from public.orders o where o.id=$1 and o.customer_id=auth.uid() for update;
 if not found then return jsonb_build_object('data',null,'error',jsonb_build_object('code','NOT_FOUND','message','Pedido no encontrado.'),'server_now',clock_timestamp()); end if;
 v_now := clock_timestamp();
 if v_order.version <> $2 then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VERSION_CONFLICT','message','El pedido cambió. Recarga y revisa el cambio.'),'server_now',v_now); end if;
 if v_order.status <> 'recibido' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','INVALID_STATE','message','El pedido ya no se puede modificar.'),'server_now',v_now); end if;
if v_now >= v_order.confirmed_at + interval '10 minutes' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','EDIT_WINDOW_EXPIRED','message','Ha terminado el plazo de diez minutos.'),'server_now',v_now); end if;
 v_quote := private.build_order_edit_quote($1,v_normalized->'data');
 if v_quote->'error' <> 'null'::jsonb then return v_quote; end if;
 if v_quote #>> '{data,quote_fingerprint}' <> $4 then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','QUOTE_CHANGED','message','El presupuesto ha cambiado. Revisa el nuevo importe.','quote',v_quote->'data'),'server_now',clock_timestamp());
 end if;
 -- Revalidar después de cualquier espera en catálogo, inmediatamente antes de escribir.
 v_now := clock_timestamp();
 if v_order.status <> 'recibido' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','INVALID_STATE','message','El pedido ya no se puede modificar.'),'server_now',v_now); end if;
if v_now >= v_order.confirmed_at + interval '10 minutes' then return jsonb_build_object('data',null,'error',jsonb_build_object('code','EDIT_WINDOW_EXPIRED','message','Ha terminado el plazo de diez minutos.'),'server_now',v_now); end if;
 update public.orders set total_cents=(v_quote #>> '{data,total_cents}')::bigint,version=version+1,updated_at=v_now where id=v_order.id;
 delete from public.order_items where order_items.order_id=v_order.id;
 insert into public.order_items(order_id,product_id,product_name_snapshot,category_name_snapshot,unit_price_cents,quantity)
 select v_order.id,l.product_id,l.product_name_snapshot,l.category_name_snapshot,l.unit_price_cents,l.quantity
 from jsonb_to_recordset(v_quote #> '{data,lines}') as l(product_id uuid,product_name_snapshot text,category_name_snapshot text,unit_price_cents bigint,quantity integer);
 insert into public.order_events(order_id,actor_id,event_type,from_status,to_status,order_version,occurred_at)
 values(v_order.id,auth.uid(),'modified','recibido','recibido',v_order.version+1,v_now);
 return private.confirmed_order_response(v_order.id);
 -- Cualquier error SQL posterior a una escritura revierte la llamada completa.
end;
$function$;

REVOKE ALL ON FUNCTION "public"."modify_order"(uuid, integer, jsonb, text) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.quote_order_edit (
  order_id uuid,
  items    jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare v_normalized jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('data',null,'error',jsonb_build_object('code','UNAUTHENTICATED','message','Inicia sesión.'),'server_now',clock_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','ACCOUNT_UNCONFIRMED','message','Confirma tu cuenta.'),'server_now',clock_timestamp()); end if;
if not exists (select 1 from private.user_roles r where r.user_id=auth.uid() and r.role='customer') then return jsonb_build_object('data',null,'error',jsonb_build_object('code','FORBIDDEN','message','La operación requiere un perfil de cliente.'),'server_now',clock_timestamp()); end if;
 if $1 is null then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Identifica el pedido.'),'server_now',clock_timestamp()); end if;
 v_normalized := private.normalize_order_items($2);
 if v_normalized->'error' <> 'null'::jsonb then return v_normalized || jsonb_build_object('server_now',clock_timestamp()); end if;
 return private.build_order_edit_quote($1,v_normalized->'data');
end;
$function$;

REVOKE ALL ON FUNCTION "public"."quote_order_edit"(uuid, jsonb) FROM PUBLIC, "anon", "service_role";

REVOKE ALL ON FUNCTION "private"."build_order_edit_quote"(uuid, jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."modify_order"(uuid, integer, jsonb, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."modify_order"(uuid, integer, jsonb, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."modify_order"(uuid, integer, jsonb, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."quote_order_edit"(uuid, jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."quote_order_edit"(uuid, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."quote_order_edit"(uuid, jsonb) TO "postgres";

