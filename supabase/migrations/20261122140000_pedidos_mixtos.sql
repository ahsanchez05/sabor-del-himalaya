-- I4 / US-14/15/16/18/19. Contratos C1 conservados; sin edición mixta (I5).
ALTER TABLE public.order_items
  ADD COLUMN kind text NOT NULL DEFAULT 'product' CHECK (kind IN ('product','menu')),
  ALTER COLUMN product_id DROP NOT NULL,
  ADD COLUMN menu_id uuid REFERENCES public.daily_menus(id) ON DELETE RESTRICT,
  ADD COLUMN menu_business_date date,
  ADD COLUMN menu_version integer,
  ADD COLUMN menu_selection jsonb,
  ADD CONSTRAINT order_items_discriminator_check CHECK (
    (kind='product' AND product_id IS NOT NULL AND menu_id IS NULL AND menu_business_date IS NULL AND menu_version IS NULL AND menu_selection IS NULL)
    OR (kind='menu' AND product_id IS NULL AND menu_id IS NOT NULL AND menu_business_date IS NOT NULL
      AND menu_version IS NOT NULL AND menu_version > 0 AND menu_selection IS NOT NULL
      AND jsonb_typeof(menu_selection)='object' AND unit_price_cents=1500)
  );
-- UNIQUE(order_id,product_id) C1 sigue protegiendo productos; NULL permite menús distintos.
CREATE UNIQUE INDEX order_items_menu_identity_idx ON public.order_items(order_id,menu_id,menu_version,menu_selection) WHERE kind='menu';
CREATE TABLE public.order_menu_components (
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  course text NOT NULL CHECK (course IN ('starter','main','dessert','drink')),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  name_snapshot text NOT NULL CHECK (char_length(name_snapshot) BETWEEN 1 AND 120),
  category_name_snapshot text NOT NULL CHECK (char_length(category_name_snapshot) BETWEEN 1 AND 80),
  product_version integer NOT NULL CHECK (product_version > 0),
  PRIMARY KEY(order_item_id,course)
);
CREATE INDEX order_menu_components_product_idx ON public.order_menu_components(product_id);
ALTER TABLE public.order_menu_components ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_menu_components FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.order_menu_components TO authenticated;
CREATE POLICY order_menu_components_read_accessible ON public.order_menu_components FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.order_items oi WHERE oi.id=order_item_id));
CREATE FUNCTION private.check_menu_components() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v_ids uuid[]; v_id uuid; v_line public.order_items%rowtype; v_selection jsonb;
BEGIN
  IF TG_TABLE_NAME='order_items' THEN v_ids:=ARRAY[NEW.id];
  ELSE
    IF TG_OP='INSERT' THEN v_ids:=ARRAY[NEW.order_item_id];
    ELSIF TG_OP='DELETE' THEN v_ids:=ARRAY[OLD.order_item_id];
    ELSE v_ids:=ARRAY[OLD.order_item_id,NEW.order_item_id]; END IF;
  END IF;
  FOREACH v_id IN ARRAY v_ids LOOP
    SELECT * INTO v_line FROM public.order_items WHERE id=v_id;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT jsonb_object_agg(c.course,c.product_id::text) INTO v_selection FROM public.order_menu_components c WHERE c.order_item_id=v_id;
    IF (v_line.kind='product' AND v_selection IS NOT NULL)
      OR (v_line.kind='menu' AND (v_selection IS NULL OR (SELECT count(*) FROM public.order_menu_components WHERE order_item_id=v_id)<>4 OR v_selection IS DISTINCT FROM v_line.menu_selection))
      THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_MENU_COMPONENTS'; END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER order_items_menu_complete AFTER INSERT OR UPDATE ON public.order_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.check_menu_components();
CREATE CONSTRAINT TRIGGER order_components_menu_complete AFTER INSERT OR UPDATE OR DELETE ON public.order_menu_components DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.check_menu_components();
REVOKE ALL ON FUNCTION private.check_menu_components() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.order_lines(order_id uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',oi.id,'kind',oi.kind,'product_id',oi.product_id,'product_name_snapshot',oi.product_name_snapshot,
    'category_name_snapshot',oi.category_name_snapshot,'unit_price_cents',oi.unit_price_cents,
    'quantity',oi.quantity,'subtotal_cents',oi.unit_price_cents*oi.quantity
  ) || CASE WHEN oi.kind='menu' THEN jsonb_build_object(
    'menu_id',oi.menu_id,'menu_business_date',oi.menu_business_date,'menu_version',oi.menu_version,'selection',oi.menu_selection,
    'components',(SELECT jsonb_agg(jsonb_build_object('course',c.course,'product_id',c.product_id,
      'name_snapshot',c.name_snapshot,'category_name_snapshot',c.category_name_snapshot,'product_version',c.product_version)
      ORDER BY CASE c.course WHEN 'starter' THEN 1 WHEN 'main' THEN 2 WHEN 'dessert' THEN 3 ELSE 4 END)
      FROM public.order_menu_components c WHERE c.order_item_id=oi.id)
  ) ELSE '{}'::jsonb END ORDER BY oi.product_id NULLS LAST,oi.id),'[]'::jsonb)
  FROM public.order_items oi WHERE oi.order_id=$1;
$$;
-- Helper invoker: conserva RLS al invocarlo desde get_order_detail, que también es invoker.
REVOKE ALL ON FUNCTION private.order_lines(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.order_lines(uuid) TO authenticated;

CREATE FUNCTION private.mixed_error(code text) RETURNS jsonb LANGUAGE sql VOLATILE SET search_path='' AS $$
  SELECT jsonb_build_object('data',NULL,'error',jsonb_build_object('code',$1,'message','Revisa la selección y el estado del pedido.'),'server_now',clock_timestamp());
$$;
CREATE FUNCTION private.customer_error() RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN 'UNAUTHENTICATED'
    WHEN NOT private.is_confirmed() THEN 'ACCOUNT_UNCONFIRMED'
    WHEN NOT EXISTS (SELECT 1 FROM private.user_roles WHERE user_id=auth.uid() AND role='customer') THEN 'FORBIDDEN' END;
$$;
CREATE FUNCTION private.normalize_order_items_v2(items jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v jsonb; s jsonb; n jsonb:='[]'::jsonb; g jsonb; q numeric; c text; k text; v_count integer; v_max numeric;
BEGIN
  IF jsonb_typeof($1) IS DISTINCT FROM 'array' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  IF jsonb_array_length($1)=0 THEN RETURN private.mixed_error('EMPTY_ORDER'); END IF;
  IF jsonb_array_length($1)>9900 THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  FOR v IN SELECT value FROM jsonb_array_elements($1) LOOP
    IF jsonb_typeof(v) IS DISTINCT FROM 'object' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
    IF jsonb_typeof(v->'quantity') IS DISTINCT FROM 'number' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
    q:=(v->>'quantity')::numeric;
    IF q<>trunc(q) OR q NOT BETWEEN 1 AND 99 THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
    k:=v->>'kind';
    IF k='product' THEN
      IF (v-'kind'-'product_id'-'quantity')<>'{}'::jsonb OR jsonb_typeof(v->'product_id') IS DISTINCT FROM 'string'
        OR (v->>'product_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
      n:=n||jsonb_build_array(jsonb_build_object('kind','product','product_id',(v->>'product_id')::uuid,'quantity',q::integer));
    ELSIF k='menu' THEN
      IF (v-'kind'-'menu_id'-'menu_version'-'selection'-'quantity')<>'{}'::jsonb
        OR jsonb_typeof(v->'menu_id') IS DISTINCT FROM 'string'
        OR (v->>'menu_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        OR jsonb_typeof(v->'menu_version') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v->'selection') IS DISTINCT FROM 'object' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
      q:=(v->>'menu_version')::numeric;
      IF q<>trunc(q) OR q NOT BETWEEN 1 AND 2147483647 THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
      s:=v->'selection';
      IF (s-'starter'-'main'-'dessert'-'drink')<>'{}'::jsonb THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
      FOREACH c IN ARRAY ARRAY['starter','main','dessert','drink'] LOOP
        IF jsonb_typeof(s->c) IS DISTINCT FROM 'string'
          OR (s->>c) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
        s:=jsonb_set(s,ARRAY[c],to_jsonb((s->>c)::uuid::text));
      END LOOP;
      n:=n||jsonb_build_array(jsonb_build_object('kind','menu','menu_id',(v->>'menu_id')::uuid,'menu_version',q::integer,'selection',s,'quantity',(v->>'quantity')::numeric::integer));
    ELSE RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  END LOOP;
  SELECT jsonb_agg(x.identity||jsonb_build_object('quantity',x.qty::integer) ORDER BY x.identity::text),count(*),max(x.qty)
    INTO g,v_count,v_max FROM (SELECT value-'quantity' AS identity,sum((value->>'quantity')::numeric) AS qty FROM jsonb_array_elements(n) GROUP BY value-'quantity') x;
  IF v_count>100 OR v_max>99 THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  RETURN jsonb_build_object('data',g,'error',NULL,'server_now',clock_timestamp());
END;
$$;

CREATE FUNCTION private.build_order_quote_v2(items jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v jsonb; c text; p record; m public.daily_menus%rowtype; pf public.profiles%rowtype;
  lines jsonb:='[]'::jsonb; components jsonb; line jsonb; total bigint; fp text; day date;
BEGIN
  -- Mismo orden para todos los menús y productos; la versión queda protegida hasta COMMIT.
  PERFORM dm.id FROM public.daily_menus dm WHERE dm.id IN (
    SELECT (value->>'menu_id')::uuid FROM jsonb_array_elements($1) WHERE value->>'kind'='menu'
  ) ORDER BY dm.id FOR SHARE;
  PERFORM pr.id FROM public.products pr WHERE pr.id IN (
    SELECT (value->>'product_id')::uuid FROM jsonb_array_elements($1) WHERE value->>'kind'='product'
    UNION SELECT s.value::uuid FROM jsonb_array_elements($1) i CROSS JOIN LATERAL jsonb_each_text(i.value->'selection') s WHERE i.value->>'kind'='menu'
  ) ORDER BY pr.id FOR SHARE;
  day:=(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date;
  FOR v IN SELECT value FROM jsonb_array_elements($1) LOOP
    IF v->>'kind'='product' THEN
      SELECT pr.*,cat.name AS category_name INTO p FROM public.products pr JOIN public.categories cat ON cat.id=pr.category_id WHERE pr.id=(v->>'product_id')::uuid;
      IF NOT FOUND OR NOT p.is_active THEN RETURN private.mixed_error('PRODUCT_UNAVAILABLE'); END IF;
      line:=jsonb_build_object('kind','product','product_id',p.id,'product_name_snapshot',p.name,'category_name_snapshot',p.category_name,
        'unit_price_cents',p.price_cents,'product_version',p.version,'quantity',(v->>'quantity')::numeric::integer,'subtotal_cents',p.price_cents*(v->>'quantity')::integer);
    ELSE
      SELECT * INTO m FROM public.daily_menus WHERE id=(v->>'menu_id')::uuid;
      IF NOT FOUND THEN RETURN private.mixed_error('MENU_CHANGED'); END IF;
      IF m.business_date<>day THEN RETURN private.mixed_error('BUSINESS_DAY_CHANGED'); END IF;
      IF m.version<>(v->>'menu_version')::integer THEN RETURN private.mixed_error('MENU_CHANGED'); END IF;
      components:='[]'::jsonb;
      FOREACH c IN ARRAY ARRAY['starter','main','dessert','drink'] LOOP
        SELECT pr.*,cat.name AS category_name,cat.slug INTO p FROM public.products pr JOIN public.categories cat ON cat.id=pr.category_id WHERE pr.id=(v->'selection'->>c)::uuid;
        IF NOT FOUND THEN RETURN private.mixed_error('MENU_CHANGED'); END IF;
        IF c='drink' THEN
          IF NOT p.is_active OR p.slug<>'bebidas' THEN RETURN private.mixed_error('DRINK_UNAVAILABLE'); END IF;
        ELSE
          IF private.menu_course(p.category_id) IS DISTINCT FROM c OR NOT EXISTS (
            SELECT 1 FROM public.daily_menu_options o WHERE o.menu_id=m.id AND o.course=c AND o.product_id=p.id
          ) THEN RETURN private.mixed_error('MENU_CHANGED'); END IF;
        END IF;
        components:=components||jsonb_build_array(jsonb_build_object('course',c,'product_id',p.id,'name_snapshot',p.name,'category_name_snapshot',p.category_name,'product_version',p.version));
      END LOOP;
      line:=jsonb_build_object('kind','menu','product_id',NULL,'menu_id',m.id,'menu_business_date',m.business_date,'menu_version',m.version,
        'selection',v->'selection','components',components,'product_name_snapshot','Menú del día','category_name_snapshot','Menú',
        'unit_price_cents',1500,'quantity',(v->>'quantity')::numeric::integer,'subtotal_cents',1500*(v->>'quantity')::integer);
    END IF;
    lines:=lines||jsonb_build_array(line);
  END LOOP;
  SELECT * INTO pf FROM public.profiles WHERE id=auth.uid() FOR SHARE;
  IF NOT FOUND THEN RETURN private.mixed_error('FORBIDDEN'); END IF;
  SELECT sum((value->>'subtotal_cents')::bigint) INTO total FROM jsonb_array_elements(lines);
  IF total IS NULL OR total NOT BETWEEN 1 AND 999999999 THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  -- Revalidar día también tras una posible espera en el perfil.
  day:=(clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(lines) x WHERE x.value->>'kind'='menu' AND (x.value->>'menu_business_date')::date<>day) THEN RETURN private.mixed_error('BUSINESS_DAY_CHANGED'); END IF;
  fp:=encode(sha256(convert_to(jsonb_build_object('contract',2,'customer_id',auth.uid(),'items',$1,'lines',lines,
    'customer_name_snapshot',pf.full_name,'delivery_address_snapshot',pf.delivery_address)::text,'UTF8')),'hex');
  RETURN jsonb_build_object('data',jsonb_build_object('lines',lines,'total_cents',total,'quote_fingerprint',fp,
    'customer_name_snapshot',pf.full_name,'delivery_address_snapshot',pf.delivery_address),'error',NULL,'server_now',clock_timestamp());
END;
$$;
CREATE FUNCTION public.quote_order_v2(items jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE err text:=private.customer_error(); n jsonb;
BEGIN
  IF err IS NOT NULL THEN RETURN private.mixed_error(err); END IF;
  n:=private.normalize_order_items_v2($1);
  IF n->'error'<>'null'::jsonb THEN RETURN n; END IF;
  RETURN private.build_order_quote_v2(n->'data');
END;
$$;
CREATE FUNCTION public.confirm_order_v2(items jsonb,quote_fingerprint text,idempotency_key uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE err text:=private.customer_error(); n jsonb; q jsonb; h text; existing public.orders%rowtype; oid uuid; lid uuid; v jsonb; c jsonb; now_at timestamptz;
BEGIN
  IF err IS NOT NULL THEN RETURN private.mixed_error(err); END IF;
  n:=private.normalize_order_items_v2($1);
  IF n->'error'<>'null'::jsonb THEN RETURN n; END IF;
  IF $2 IS NULL OR $2 !~ '^[a-f0-9]{64}$' OR $3 IS NULL THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  h:=encode(sha256(convert_to(jsonb_build_object('operation','confirm_order_v2','items',n->'data','quote_fingerprint',$2)::text,'UTF8')),'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended('sabor.confirm:'||auth.uid()::text||':'||$3::text,0));
  SELECT * INTO existing FROM public.orders WHERE customer_id=auth.uid() AND public.orders.idempotency_key=$3 FOR UPDATE;
  IF FOUND THEN
    IF existing.confirmation_request_hash<>h THEN RETURN private.mixed_error('IDEMPOTENCY_CONFLICT'); END IF;
    RETURN private.confirmed_order_response(existing.id);
  END IF;
  q:=private.build_order_quote_v2(n->'data');
  IF q->'error'<>'null'::jsonb THEN RETURN q; END IF;
  IF q#>>'{data,quote_fingerprint}'<>$2 THEN
    RETURN jsonb_build_object('data',NULL,'error',jsonb_build_object('code','QUOTE_CHANGED','message','Revisa el nuevo presupuesto.','quote',q->'data'),'server_now',clock_timestamp());
  END IF;
  now_at:=clock_timestamp();
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(q#>'{data,lines}') x WHERE x.value->>'kind'='menu' AND (x.value->>'menu_business_date')::date<>(now_at AT TIME ZONE 'Europe/Madrid')::date)
    THEN RETURN private.mixed_error('BUSINESS_DAY_CHANGED'); END IF;
  INSERT INTO public.orders(customer_id,status,confirmed_at,customer_name_snapshot,delivery_address_snapshot,total_cents,version,idempotency_key,confirmation_request_hash,created_at,updated_at)
    VALUES(auth.uid(),'recibido',now_at,q#>>'{data,customer_name_snapshot}',q#>>'{data,delivery_address_snapshot}',(q#>>'{data,total_cents}')::bigint,1,$3,h,now_at,now_at) RETURNING id INTO oid;
  FOR v IN SELECT value FROM jsonb_array_elements(q#>'{data,lines}') LOOP
    INSERT INTO public.order_items(order_id,kind,product_id,menu_id,menu_business_date,menu_version,menu_selection,product_name_snapshot,category_name_snapshot,unit_price_cents,quantity)
      VALUES(oid,v->>'kind',(v->>'product_id')::uuid,(v->>'menu_id')::uuid,(v->>'menu_business_date')::date,(v->>'menu_version')::integer,v->'selection',v->>'product_name_snapshot',v->>'category_name_snapshot',(v->>'unit_price_cents')::bigint,(v->>'quantity')::integer) RETURNING id INTO lid;
    IF v->>'kind'='menu' THEN
      FOR c IN SELECT value FROM jsonb_array_elements(v->'components') LOOP
        INSERT INTO public.order_menu_components(order_item_id,course,product_id,name_snapshot,category_name_snapshot,product_version)
          VALUES(lid,c->>'course',(c->>'product_id')::uuid,c->>'name_snapshot',c->>'category_name_snapshot',(c->>'product_version')::integer);
      END LOOP;
    END IF;
  END LOOP;
  INSERT INTO public.order_events(order_id,actor_id,event_type,from_status,to_status,order_version,occurred_at) VALUES(oid,auth.uid(),'confirmed',NULL,'recibido',1,now_at);
  RETURN private.confirmed_order_response(oid);
  -- No capturar fallos SQL después de escribir: rollback completo, incluidos componentes.
END;
$$;
REVOKE ALL ON FUNCTION private.mixed_error(text),private.customer_error(),private.normalize_order_items_v2(jsonb),private.build_order_quote_v2(jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.quote_order_v2(jsonb),public.confirm_order_v2(jsonb,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.quote_order_v2(jsonb),public.confirm_order_v2(jsonb,text,uuid) TO authenticated;

-- Detalle común discriminado, incluyendo las respuestas de cancelación/estado.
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
  'items',private.order_lines(o.id),
  'events', (select coalesce(jsonb_agg(jsonb_build_object(
    'id',ev.id,'event_type',ev.event_type,'from_status',ev.from_status,'to_status',ev.to_status,
    'order_version',ev.order_version,'occurred_at',ev.occurred_at
   ) order by ev.order_version),'[]'::jsonb) from public.order_events ev where ev.order_id = o.id)
 ) into v_data from public.orders o where o.id = $1 and o.customer_id = auth.uid();
 if not found then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'NOT_FOUND', 'message', 'Pedido no encontrado.'), 'server_now', clock_timestamp()); end if;
 return jsonb_build_object('data',v_data,'error',null,'server_now',v_now);
end;
$function$;

-- Detalle común discriminado, incluyendo las respuestas de cancelación/estado.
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
  'items',private.order_lines(o.id),
  'events',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',ev.id,'event_type',ev.event_type,'from_status',ev.from_status,'to_status',ev.to_status,
   'order_version',ev.order_version,'occurred_at',ev.occurred_at
  ) order by ev.order_version),'[]'::jsonb) from public.order_events ev where ev.order_id = o.id)
 ) into v_data from public.orders o where o.id = $1;
 if not found then return jsonb_build_object('data',null,'error',jsonb_build_object('code','NOT_FOUND','message','Pedido no encontrado.'),'server_now',statement_timestamp()); end if;
 return jsonb_build_object('data',v_data,'error',null,'server_now',v_now);
end;
$function$;

-- Detalle común discriminado, incluyendo las respuestas de cancelación/estado.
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
  'items',private.order_lines(o.id),
  'events',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',ev.id,'event_type',ev.event_type,'from_status',ev.from_status,'to_status',ev.to_status,
   'order_version',ev.order_version,'occurred_at',ev.occurred_at
  ) order by ev.order_version),'[]'::jsonb) from public.order_events ev where ev.order_id=o.id)
 ) into v_data from public.orders o where o.id=v_order.id;
 return jsonb_build_object('data',v_data,'error',null,'server_now',clock_timestamp());
 -- Sin capturar errores SQL tras escribir: cualquier fallo revierte toda la operación.
end;
$function$;

-- I4 no implementa I5: impedir que el editor C1 elimine líneas menu.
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
 if exists (select 1 from public.order_items oi where oi.order_id=$1 and oi.kind='menu') then return private.mixed_error('MIXED_ORDER_REQUIRES_V2'); end if;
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
