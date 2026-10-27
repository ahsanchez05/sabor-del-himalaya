SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.cancel_order (
  order_id         uuid,
  expected_version integer
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 v_order public.orders%rowtype;
 v_now timestamptz;
begin
 if auth.uid() is null then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','UNAUTHENTICATED','message','Inicia sesión.'),'server_now',clock_timestamp());
 end if;
 if not private.is_confirmed() then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','ACCOUNT_UNCONFIRMED','message','Confirma tu cuenta.'),'server_now',clock_timestamp());
 end if;
 if not exists (select 1 from private.user_roles r where r.user_id=auth.uid() and r.role='customer') then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','FORBIDDEN','message','La operación requiere un perfil de cliente.'),'server_now',clock_timestamp());
 end if;
 if $1 is null or $2 is null or $2 < 1 then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Pedido y versión válida requeridos.'),'server_now',clock_timestamp());
 end if;
 select o.* into v_order from public.orders o where o.id=$1 and o.customer_id=auth.uid() for update;
 if not found then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','NOT_FOUND','message','Pedido no encontrado.'),'server_now',clock_timestamp());
 end if;
 v_now := clock_timestamp();
 if v_order.version <> $2 then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VERSION_CONFLICT','message','El pedido cambió. Recarga y revisa su estado.'),'server_now',v_now);
 end if;
 if v_order.status <> 'recibido' then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','INVALID_STATE','message','El pedido ya no se puede cancelar.'),'server_now',v_now);
 end if;
 if v_now >= v_order.confirmed_at + interval '10 minutes' then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','EDIT_WINDOW_EXPIRED','message','Ha terminado el plazo de diez minutos.'),'server_now',v_now);
 end if;
 update public.orders set status='cancelado',version=version+1,updated_at=v_now where id=v_order.id;
 insert into public.order_events(order_id,actor_id,event_type,from_status,to_status,order_version,occurred_at)
 values(v_order.id,auth.uid(),'cancelled','recibido','cancelado',v_order.version+1,v_now);
 return private.confirmed_order_response(v_order.id);
end;
$function$;

REVOKE ALL ON FUNCTION "public"."cancel_order"(uuid, integer) FROM PUBLIC, "anon", "service_role";

GRANT EXECUTE ON FUNCTION "public"."cancel_order"(uuid, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."cancel_order"(uuid, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."cancel_order"(uuid, integer) TO "postgres";

