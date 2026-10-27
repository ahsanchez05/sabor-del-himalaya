SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.set_order_status (
  order_id         uuid,
  expected_version integer,
  next_status      text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 v_order public.orders%rowtype;
 v_now timestamptz;
 v_data jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('data',null,'error',jsonb_build_object('code','UNAUTHENTICATED','message','Inicia sesión.'),'server_now',clock_timestamp()); end if;
 if not private.is_confirmed() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','ACCOUNT_UNCONFIRMED','message','Confirma tu cuenta.'),'server_now',clock_timestamp()); end if;
 if not private.has_staff_access() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','FORBIDDEN','message','La operación requiere un rol del restaurante.'),'server_now',clock_timestamp()); end if;
 if $1 is null or $2 is null or $2<1 or $3 is null or $3 not in ('en_preparacion','entregado') then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Pedido, versión y estado de destino válidos requeridos.'),'server_now',clock_timestamp());
 end if;
 select o.* into v_order from public.orders o where o.id=$1 for update;
 if not found then return jsonb_build_object('data',null,'error',jsonb_build_object('code','NOT_FOUND','message','Pedido no encontrado.'),'server_now',clock_timestamp()); end if;
 v_now := clock_timestamp();
 if v_order.version <> $2 then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VERSION_CONFLICT','message','El pedido cambió. Recarga y revisa su estado.'),'server_now',v_now); end if;
 if v_order.status='recibido' and $3='en_preparacion' then
  if v_now < v_order.confirmed_at+interval '10 minutes' then
   return jsonb_build_object('data',null,'error',jsonb_build_object('code','PREPARATION_TOO_EARLY','message','La preparación puede comenzar cuando termine el plazo de diez minutos.'),'server_now',v_now);
  end if;
 elsif v_order.status='en_preparacion' and $3='entregado' then
  null;
 else
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','INVALID_STATE','message','La transición de estado no está permitida.'),'server_now',v_now);
 end if;
 update public.orders set status=$3,version=version+1,updated_at=v_now where id=v_order.id;
 insert into public.order_events(order_id,actor_id,event_type,from_status,to_status,order_version,occurred_at)
 values(v_order.id,auth.uid(),'status_changed',v_order.status,$3,v_order.version+1,v_now);
 select jsonb_build_object(
  'id',o.id,'customer_id',o.customer_id,'status',o.status,'confirmed_at',o.confirmed_at,
  'customer_name_snapshot',o.customer_name_snapshot,'delivery_address_snapshot',o.delivery_address_snapshot,
  'total_cents',o.total_cents,'version',o.version,'created_at',o.created_at,'updated_at',o.updated_at,
  'editable_until',o.confirmed_at+interval '10 minutes','can_modify',false,'can_cancel',false,
  'items',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',oi.id,'product_id',oi.product_id,'product_name_snapshot',oi.product_name_snapshot,
   'category_name_snapshot',oi.category_name_snapshot,'unit_price_cents',oi.unit_price_cents,
   'quantity',oi.quantity,'subtotal_cents',oi.unit_price_cents*oi.quantity
  ) order by oi.product_id),'[]'::jsonb) from public.order_items oi where oi.order_id=o.id),
  'events',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',ev.id,'event_type',ev.event_type,'from_status',ev.from_status,'to_status',ev.to_status,
   'order_version',ev.order_version,'occurred_at',ev.occurred_at
  ) order by ev.order_version),'[]'::jsonb) from public.order_events ev where ev.order_id=o.id)
 ) into v_data from public.orders o where o.id=v_order.id;
 return jsonb_build_object('data',v_data,'error',null,'server_now',clock_timestamp());
 -- Sin capturar errores SQL tras escribir: cualquier fallo revierte toda la operación.
end;
$function$;

REVOKE ALL ON FUNCTION "public"."set_order_status"(uuid, integer, text) FROM PUBLIC, "anon", "service_role";

GRANT EXECUTE ON FUNCTION "public"."set_order_status"(uuid, integer, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."set_order_status"(uuid, integer, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_order_status"(uuid, integer, text) TO "postgres";

