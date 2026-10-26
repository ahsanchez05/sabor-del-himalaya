SET local check_function_bodies = off;

CREATE TABLE "public"."order_events" (
  "id"            uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "order_id"      uuid                     NOT NULL,
  "actor_id"      uuid                     NOT NULL,
  "event_type"    text                     NOT NULL,
  "from_status"   text,
  "to_status"     text                     NOT NULL,
  "order_version" integer                  NOT NULL,
  "occurred_at"   timestamp with time zone NOT NULL,
  CONSTRAINT "order_events_check"
    CHECK
    ((((event_type = 'confirmed'::text) AND (from_status IS NULL) AND (to_status = 'recibido'::text) AND (order_version = 1)) OR ((event_type <> 'confirmed'::text) AND (from_status
    IS NOT NULL)))),
  CONSTRAINT "order_events_event_type_check" CHECK ((event_type = ANY (ARRAY['confirmed'::text, 'modified'::text, 'cancelled'::text, 'status_changed'::text]))),
  CONSTRAINT "order_events_from_status_check" CHECK ((from_status = ANY (ARRAY['recibido'::text, 'en_preparacion'::text, 'entregado'::text, 'cancelado'::text]))),
  CONSTRAINT "order_events_order_id_order_version_key" UNIQUE (order_id, order_version),
  CONSTRAINT "order_events_order_version_check" CHECK ((order_version > 0)),
  CONSTRAINT "order_events_pkey" PRIMARY KEY (id),
  CONSTRAINT "order_events_to_status_check" CHECK ((to_status = ANY (ARRAY['recibido'::text, 'en_preparacion'::text, 'entregado'::text, 'cancelado'::text])))
);

ALTER TABLE "public"."order_events"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."order_events" FROM "anon", "authenticated", "service_role";

CREATE TABLE "public"."order_items" (
  "id"                     uuid    NOT NULL DEFAULT gen_random_uuid(),
  "order_id"               uuid    NOT NULL,
  "product_id"             uuid    NOT NULL,
  "product_name_snapshot"  text    NOT NULL,
  "category_name_snapshot" text    NOT NULL,
  "unit_price_cents"       bigint  NOT NULL,
  "quantity"               integer NOT NULL,
  CONSTRAINT "order_items_category_name_snapshot_check" CHECK (((char_length(category_name_snapshot) >= 1) AND (char_length(category_name_snapshot) <= 80))),
  CONSTRAINT "order_items_order_id_product_id_key" UNIQUE (order_id, product_id),
  CONSTRAINT "order_items_pkey" PRIMARY KEY (id),
  CONSTRAINT "order_items_product_name_snapshot_check" CHECK (((char_length(product_name_snapshot) >= 1) AND (char_length(product_name_snapshot) <= 120))),
  CONSTRAINT "order_items_quantity_check" CHECK (((quantity >= 1) AND (quantity <= 99))),
  CONSTRAINT "order_items_unit_price_cents_check" CHECK (((unit_price_cents >= 1) AND (unit_price_cents <= 1000000)))
);

ALTER TABLE "public"."order_items"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."order_items" FROM "anon", "authenticated", "service_role";

CREATE TABLE "public"."orders" (
  "id"                        uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "customer_id"               uuid                     NOT NULL,
  "status"                    text                     NOT NULL DEFAULT 'recibido'::text,
  "confirmed_at"              timestamp with time zone NOT NULL,
  "customer_name_snapshot"    text                     NOT NULL,
  "delivery_address_snapshot" text                     NOT NULL,
  "total_cents"               bigint                   NOT NULL,
  "version"                   integer                  NOT NULL DEFAULT 1,
  "idempotency_key"           uuid                     NOT NULL,
  "confirmation_request_hash" text                     NOT NULL,
  "created_at"                timestamp with time zone NOT NULL,
  "updated_at"                timestamp with time zone NOT NULL,
  CONSTRAINT "orders_confirmation_request_hash_check" CHECK ((confirmation_request_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "orders_customer_id_idempotency_key_key" UNIQUE (customer_id, idempotency_key),
  CONSTRAINT "orders_customer_name_snapshot_check"
    CHECK (((customer_name_snapshot = btrim(customer_name_snapshot)) AND ((char_length(customer_name_snapshot) >= 1) AND (char_length(customer_name_snapshot) <= 100)))),
  CONSTRAINT "orders_delivery_address_snapshot_check"
    CHECK
    (((delivery_address_snapshot = btrim(delivery_address_snapshot)) AND ((char_length(delivery_address_snapshot) >= 1) AND (char_length(delivery_address_snapshot) <= 300)))),
  CONSTRAINT "orders_pkey" PRIMARY KEY (id),
  CONSTRAINT "orders_status_check" CHECK ((status = ANY (ARRAY['recibido'::text, 'en_preparacion'::text, 'entregado'::text, 'cancelado'::text]))),
  CONSTRAINT "orders_total_cents_check" CHECK (((total_cents >= 1) AND (total_cents <= 999999999))),
  CONSTRAINT "orders_version_check" CHECK ((version > 0))
);

ALTER TABLE "public"."orders"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."orders" FROM "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION private.build_order_quote (
  normalized_items jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
 v_profile public.profiles%rowtype;
 v_lines jsonb;
 v_total bigint;
 v_fingerprint text;
begin
 -- Orden global de bloqueo: productos por UUID, luego perfil propio.
 perform p.id from public.products p
 join jsonb_to_recordset($1) as i(product_id uuid, quantity integer) on i.product_id = p.id
 order by p.id for share of p;
 select pf.* into v_profile from public.profiles pf where pf.id = auth.uid() for share;
 if not found then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'FORBIDDEN', 'message', 'No existe un perfil de cliente válido.'), 'server_now', clock_timestamp()); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'product_id',p.id, 'product_name_snapshot',p.name, 'category_name_snapshot',c.name,
  'unit_price_cents',p.price_cents, 'product_version',p.version,
  'quantity',i.quantity, 'subtotal_cents',p.price_cents * i.quantity
 ) order by p.id), '[]'::jsonb)
 into v_lines
 from jsonb_to_recordset($1) as i(product_id uuid, quantity integer)
 join public.products p on p.id = i.product_id
 join public.categories c on c.id = p.category_id
 where p.is_active;
 if jsonb_array_length(v_lines) <> jsonb_array_length($1) then
  return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'PRODUCT_UNAVAILABLE', 'message', 'Algún producto ya no está disponible. Revisa la selección.'), 'server_now', clock_timestamp());
 end if;
 select sum((e.value ->> 'subtotal_cents')::bigint) into v_total from jsonb_array_elements(v_lines) e;
 if v_total is null or v_total not between 1 and 999999999 then
  return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'VALIDATION_ERROR', 'message', 'El importe total supera los límites del pedido.'), 'server_now', clock_timestamp());
 end if;
 v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
  'customer_id',auth.uid(), 'items',$1, 'lines',v_lines,
  'customer_name_snapshot',v_profile.full_name,
  'delivery_address_snapshot',v_profile.delivery_address
 )::text, 'UTF8')), 'hex');
 return jsonb_build_object('data',jsonb_build_object(
  'lines',v_lines, 'total_cents',v_total,
  'customer_name_snapshot',v_profile.full_name,
  'delivery_address_snapshot',v_profile.delivery_address,
  'quote_fingerprint',v_fingerprint
 ),'error',null,'server_now',clock_timestamp());
end;
$function$;

CREATE OR REPLACE FUNCTION private.confirmed_order_response (
  order_id uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
 v_now timestamptz := clock_timestamp();
 v_data jsonb;
begin
 -- Solo se usa desde confirm_order bajo bloqueo y para la identidad propietaria.
 select jsonb_build_object(
  'id',o.id, 'customer_id',o.customer_id, 'status',o.status,
  'confirmed_at',o.confirmed_at, 'customer_name_snapshot',o.customer_name_snapshot,
  'delivery_address_snapshot',o.delivery_address_snapshot, 'total_cents',o.total_cents,
  'version',o.version, 'created_at',o.created_at, 'updated_at',o.updated_at,
  'editable_until',o.confirmed_at + interval '10 minutes',
  'can_modify',o.status = 'recibido' and v_now < o.confirmed_at + interval '10 minutes',
  'can_cancel',o.status = 'recibido' and v_now < o.confirmed_at + interval '10 minutes',
  'items', (select coalesce(jsonb_agg(jsonb_build_object(
    'id',oi.id,'product_id',oi.product_id,'product_name_snapshot',oi.product_name_snapshot,
    'category_name_snapshot',oi.category_name_snapshot,'unit_price_cents',oi.unit_price_cents,
    'quantity',oi.quantity,'subtotal_cents',oi.unit_price_cents * oi.quantity
   ) order by oi.product_id),'[]'::jsonb) from public.order_items oi where oi.order_id = o.id),
  'events', (select coalesce(jsonb_agg(jsonb_build_object(
    'id',ev.id,'event_type',ev.event_type,'from_status',ev.from_status,'to_status',ev.to_status,
    'order_version',ev.order_version,'occurred_at',ev.occurred_at
   ) order by ev.order_version),'[]'::jsonb) from public.order_events ev where ev.order_id = o.id)
 ) into v_data from public.orders o where o.id = $1 and o.customer_id = auth.uid();
 if not found then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'NOT_FOUND', 'message', 'Pedido no encontrado.'), 'server_now', clock_timestamp()); end if;
 return jsonb_build_object('data',v_data,'error',null,'server_now',v_now);
end;
$function$;

CREATE OR REPLACE FUNCTION private.normalize_order_items (
  items jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path TO ''
  AS $function$
declare
 v_item jsonb;
 v_quantity numeric;
 v_grouped jsonb;
 v_count integer;
 v_max numeric;
begin
 if jsonb_typeof($1) is distinct from 'array' then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','items debe ser una lista.'));
 end if;
 if jsonb_array_length($1) = 0 then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','EMPTY_ORDER','message','El pedido necesita al menos un producto.'));
 end if;
 -- Mas de 9900 entradas positivas nunca caben en 100 productos de 99 unidades.
 if jsonb_array_length($1) > 9900 then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','La selección supera los límites.'));
 end if;
 for v_item in select value from jsonb_array_elements($1) loop
  if jsonb_typeof(v_item) is distinct from 'object' then
   return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cada línea debe ser un objeto.'));
  end if;
  if (v_item - 'product_id' - 'quantity') <> '{}'::jsonb
   or jsonb_typeof(v_item -> 'product_id') is distinct from 'string'
   or jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
   return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Solo se admiten product_id y quantity válidos.'));
  end if;
  if (v_item ->> 'product_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Identificador de producto inválido.'));
  end if;
  v_quantity := (v_item ->> 'quantity')::numeric;
  if v_quantity <> trunc(v_quantity) or v_quantity not between 1 and 99 then
   return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Cantidad entera entre 1 y 99 requerida.'));
  end if;
 end loop;
 select jsonb_agg(jsonb_build_object('product_id',g.id,'quantity',g.qty::integer) order by g.id), count(*), max(g.qty)
 into v_grouped, v_count, v_max
 from (select (e.value ->> 'product_id')::uuid as id,
   sum((e.value ->> 'quantity')::numeric) as qty
   from jsonb_array_elements($1) e group by (e.value ->> 'product_id')::uuid) g;
 if v_count > 100 or v_max > 99 then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Máximo 100 productos y 99 unidades por producto.'));
 end if;
 return jsonb_build_object('data',v_grouped,'error',null);
end;
$function$;

CREATE OR REPLACE FUNCTION private.protect_order_confirmation()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
 if row(new.id, new.customer_id, new.confirmed_at, new.customer_name_snapshot, new.delivery_address_snapshot,
        new.idempotency_key, new.confirmation_request_hash, new.created_at)
 is distinct from
    row(old.id, old.customer_id, old.confirmed_at, old.customer_name_snapshot, old.delivery_address_snapshot,
        old.idempotency_key, old.confirmation_request_hash, old.created_at) then
  raise exception using errcode = '23514', message = 'IMMUTABLE_ORDER_CONFIRMATION';
 end if;
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_order (
  items             jsonb,
  quote_fingerprint text,
  idempotency_key   uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 v_normalized jsonb;
 v_items jsonb;
 v_hash text;
 v_existing public.orders%rowtype;
 v_quote jsonb;
 v_order_id uuid;
 v_now timestamptz;
begin
 if auth.uid() is null then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', 'Inicia sesión.'), 'server_now', clock_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'ACCOUNT_UNCONFIRMED', 'message', 'Confirma tu cuenta.'), 'server_now', clock_timestamp()); end if;
if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'customer') then
 return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'FORBIDDEN', 'message', 'La operación requiere un perfil de cliente.'), 'server_now', clock_timestamp()); end if;
 v_normalized := private.normalize_order_items($1);
 if v_normalized -> 'error' <> 'null'::jsonb then
  return v_normalized || jsonb_build_object('server_now',clock_timestamp());
 end if;
 if $2 is null or $2 !~ '^[0-9a-f]{64}$' or $3 is null then
  return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'VALIDATION_ERROR', 'message', 'Presupuesto y clave de confirmación válidos requeridos.'), 'server_now', clock_timestamp());
 end if;
 v_items := v_normalized -> 'data';
 v_hash := encode(sha256(convert_to(jsonb_build_object(
  'operation','confirm_order','items',v_items,'quote_fingerprint',$2
 )::text,'UTF8')),'hex');
 -- Una colision de hash solo serializa mas peticiones; no mezcla identidades.
 perform pg_advisory_xact_lock(hashtextextended('sabor.confirm:' || auth.uid()::text || ':' || $3::text, 0));
 select o.* into v_existing from public.orders o
 where o.customer_id = auth.uid() and o.idempotency_key = $3 for update;
 if found then
  if v_existing.confirmation_request_hash <> v_hash then
   return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'IDEMPOTENCY_CONFLICT', 'message', 'Esta clave ya se utilizó con otra petición.'), 'server_now', clock_timestamp());
  end if;
  -- Reintento anterior a cualquier consulta del catalogo actual.
  return private.confirmed_order_response(v_existing.id);
 end if;
 v_quote := private.build_order_quote(v_items);
 if v_quote -> 'error' <> 'null'::jsonb then return v_quote; end if;
 if v_quote #>> '{data,quote_fingerprint}' <> $2 then
  return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'QUOTE_CHANGED', 'message', 'El presupuesto ha cambiado. Revisa el nuevo importe.', 'quote', v_quote -> 'data'), 'server_now', clock_timestamp());
 end if;
 v_now := clock_timestamp();
 insert into public.orders (customer_id,status,confirmed_at,customer_name_snapshot,
  delivery_address_snapshot,total_cents,version,idempotency_key,confirmation_request_hash,created_at,updated_at)
 values (auth.uid(),'recibido',v_now,v_quote #>> '{data,customer_name_snapshot}',
  v_quote #>> '{data,delivery_address_snapshot}',(v_quote #>> '{data,total_cents}')::bigint,
  1,$3,v_hash,v_now,v_now) returning id into v_order_id;
 insert into public.order_items (order_id,product_id,product_name_snapshot,category_name_snapshot,unit_price_cents,quantity)
 select v_order_id,l.product_id,l.product_name_snapshot,l.category_name_snapshot,l.unit_price_cents,l.quantity
 from jsonb_to_recordset(v_quote #> '{data,lines}') as l(
  product_id uuid, product_name_snapshot text, category_name_snapshot text, unit_price_cents bigint, quantity integer);
 insert into public.order_events(order_id,actor_id,event_type,from_status,to_status,order_version,occurred_at)
 values (v_order_id,auth.uid(),'confirmed',null,'recibido',1,v_now);
 return private.confirmed_order_response(v_order_id);
 -- Sin capturar errores SQL tras las escrituras: cualquier fallo revierte todo.
end;
$function$;

REVOKE ALL ON FUNCTION "public"."confirm_order"(jsonb, text, uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.quote_order (
  items jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 v_normalized jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', 'Inicia sesión.'), 'server_now', clock_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'ACCOUNT_UNCONFIRMED', 'message', 'Confirma tu cuenta.'), 'server_now', clock_timestamp()); end if;
if not exists (select 1 from private.user_roles r where r.user_id = auth.uid() and r.role = 'customer') then
 return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'FORBIDDEN', 'message', 'La operación requiere un perfil de cliente.'), 'server_now', clock_timestamp()); end if;
 v_normalized := private.normalize_order_items($1);
 if v_normalized -> 'error' <> 'null'::jsonb then
  return v_normalized || jsonb_build_object('server_now',clock_timestamp());
 end if;
 return private.build_order_quote(v_normalized -> 'data');
end;
$function$;

REVOKE ALL ON FUNCTION "public"."quote_order"(jsonb) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."order_events"
  ADD CONSTRAINT "order_events_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE "public"."order_items"
  ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE RESTRICT;

ALTER TABLE "public"."orders"
  ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY (customer_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE "public"."order_events"
  ADD CONSTRAINT "order_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT;

ALTER TABLE "public"."order_items"
  ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT;

CREATE INDEX order_events_actor_idx ON public.order_events USING btree (actor_id);

CREATE INDEX order_items_product_idx ON public.order_items USING btree (product_id);

CREATE INDEX orders_customer_confirmed_idx ON public.orders USING btree (customer_id, confirmed_at DESC, id DESC);

CREATE INDEX orders_status_confirmed_idx ON public.orders USING btree (status, confirmed_at, id);

CREATE TRIGGER orders_protect_confirmation
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION private.protect_order_confirmation();

REVOKE ALL ON FUNCTION "private"."build_order_quote"(jsonb) FROM PUBLIC;

REVOKE ALL ON FUNCTION "private"."confirmed_order_response"(uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION "private"."normalize_order_items"(jsonb) FROM PUBLIC;

REVOKE ALL ON FUNCTION "private"."protect_order_confirmation"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."confirm_order"(jsonb, text, uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."confirm_order"(jsonb, text, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."confirm_order"(jsonb, text, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."quote_order"(jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."quote_order"(jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."quote_order"(jsonb) TO "postgres";

REVOKE ALL ON TABLE "public"."order_events" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."order_events" TO "postgres";

REVOKE ALL ON TABLE "public"."order_items" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."order_items" TO "postgres";

REVOKE ALL ON TABLE "public"."orders" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."orders" TO "postgres";

