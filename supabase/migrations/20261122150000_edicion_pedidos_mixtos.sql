-- I5 / US-17 y continuidad US-16/18/19. Edición atómica, identidad estable y plazo C1.
CREATE FUNCTION private.normalize_order_edit_items_v2(items jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v jsonb; one jsonb; all_items jsonb:='[]'::jsonb; associations jsonb:='[]'::jsonb;
  result jsonb:='[]'::jsonb; n jsonb; ids jsonb; lid text;
BEGIN
  IF jsonb_typeof($1) IS DISTINCT FROM 'array' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  IF jsonb_array_length($1)>9900 THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  FOR v IN SELECT value FROM jsonb_array_elements($1) LOOP
    IF jsonb_typeof(v) IS DISTINCT FROM 'object' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
    IF v ? 'line_id' THEN
      IF jsonb_typeof(v->'line_id') IS DISTINCT FROM 'string' OR (v->>'line_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
      lid:=(v->>'line_id')::uuid::text;
    ELSE lid:=NULL; END IF;
    one:=private.normalize_order_items_v2(jsonb_build_array(v-'line_id'));
    IF one->'error'<>'null'::jsonb THEN RETURN one; END IF;
    one:=one#>'{data,0}';
    all_items:=all_items||jsonb_build_array(one);
    associations:=associations||jsonb_build_array(jsonb_build_object('identity',one-'quantity','line_id',lid));
  END LOOP;
  n:=private.normalize_order_items_v2(all_items);
  IF n->'error'<>'null'::jsonb THEN RETURN n; END IF;
  FOR v IN SELECT value FROM jsonb_array_elements(n->'data') LOOP
    SELECT coalesce(jsonb_agg(DISTINCT a.value->>'line_id'),'[]'::jsonb) INTO ids
      FROM jsonb_array_elements(associations) a WHERE a.value->'identity'=v-'quantity' AND a.value->>'line_id' IS NOT NULL;
    IF jsonb_array_length(ids)>1 THEN RETURN private.mixed_error('LINE_ID_CONFLICT'); END IF;
    IF jsonb_array_length(ids)=1 THEN v:=v||jsonb_build_object('line_id',ids->>0); END IF;
    result:=result||jsonb_build_array(v);
  END LOOP;
  IF (SELECT count(*) FROM jsonb_array_elements(result) a WHERE a.value ? 'line_id') <>
     (SELECT count(DISTINCT a.value->>'line_id') FROM jsonb_array_elements(result) a WHERE a.value ? 'line_id')
    THEN RETURN private.mixed_error('LINE_ID_CONFLICT'); END IF;
  RETURN jsonb_build_object('data',result,'error',NULL,'server_now',clock_timestamp());
END;
$$;
CREATE FUNCTION private.build_order_edit_quote_v2(order_id uuid,items jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE o public.orders%rowtype; retained public.order_items%rowtype; v jsonb; item jsonb; resolved jsonb:='[]'::jsonb;
  validations jsonb:='[]'::jsonb; validation_quote jsonb; validation_lines jsonb:='[]'::jsonb;
  historical jsonb; lines jsonb:='[]'::jsonb; line jsonb; pr public.products%rowtype; requires_today boolean;
  total bigint; fp text; now_at timestamptz;
BEGIN
  SELECT * INTO o FROM public.orders ord WHERE ord.id=$1 AND ord.customer_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RETURN private.mixed_error('NOT_FOUND'); END IF;
  now_at:=clock_timestamp();
  IF o.status<>'recibido' THEN RETURN private.mixed_error('INVALID_STATE'); END IF;
  IF now_at>=o.confirmed_at+interval '10 minutes' THEN RETURN private.mixed_error('EDIT_WINDOW_EXPIRED'); END IF;
  -- Orden global: pedido, todos los menús por UUID, todos los productos por UUID, perfil si hace falta.
  PERFORM m.id FROM public.daily_menus m WHERE m.id IN (
    SELECT (value->>'menu_id')::uuid FROM jsonb_array_elements($2) WHERE value->>'kind'='menu'
  ) ORDER BY m.id FOR SHARE;
  PERFORM p.id FROM public.products p WHERE p.id IN (
    SELECT (value->>'product_id')::uuid FROM jsonb_array_elements($2) WHERE value->>'kind'='product'
    UNION SELECT s.value::uuid FROM jsonb_array_elements($2) i CROSS JOIN LATERAL jsonb_each_text(i.value->'selection') s WHERE i.value->>'kind'='menu'
  ) ORDER BY p.id FOR SHARE;
  historical:=private.order_lines(o.id);
  FOR v IN SELECT value FROM jsonb_array_elements($2) LOOP
    SELECT * INTO retained FROM public.order_items oi WHERE oi.order_id=o.id AND (
      (v->>'kind'='product' AND oi.kind='product' AND oi.product_id=(v->>'product_id')::uuid)
      OR (v->>'kind'='menu' AND oi.kind='menu' AND oi.menu_id=(v->>'menu_id')::uuid AND oi.menu_version=(v->>'menu_version')::integer AND oi.menu_selection=v->'selection')
    );
    IF v ? 'line_id' AND (retained.id IS NULL OR retained.id<>(v->>'line_id')::uuid) THEN RETURN private.mixed_error('LINE_ID_CONFLICT'); END IF;
    -- La identidad real se resuelve también si el cliente omite line_id: no puede reiniciar snapshots/precios.
    item:=v||jsonb_build_object('line_id',retained.id);
    resolved:=resolved||jsonb_build_array(item);
    IF v->>'kind'='menu' THEN
      IF retained.id IS NULL OR (v->>'quantity')::integer>retained.quantity THEN validations:=validations||jsonb_build_array(v-'line_id'); END IF;
    ELSE
      SELECT * INTO pr FROM public.products p WHERE p.id=(v->>'product_id')::uuid;
      IF NOT FOUND OR (NOT pr.is_active AND (retained.id IS NULL OR (v->>'quantity')::integer>retained.quantity)) THEN RETURN private.mixed_error('PRODUCT_UNAVAILABLE'); END IF;
      IF retained.id IS NULL THEN validations:=validations||jsonb_build_array(v-'line_id'); END IF;
    END IF;
  END LOOP;
  IF jsonb_array_length(validations)>0 THEN
    validation_quote:=private.build_order_quote_v2(validations);
    IF validation_quote->'error'<>'null'::jsonb THEN RETURN validation_quote; END IF;
    validation_lines:=validation_quote#>'{data,lines}';
  END IF;
  FOR v IN SELECT value FROM jsonb_array_elements(resolved) LOOP
    requires_today:=false;
    IF v->>'line_id' IS NOT NULL THEN
      SELECT h.value INTO line FROM jsonb_array_elements(historical) h WHERE h.value->>'id'=v->>'line_id';
      requires_today:=v->>'kind'='menu' AND (v->>'quantity')::integer>(line->>'quantity')::integer;
      line:=(line-'id')||jsonb_build_object('line_id',v->>'line_id','quantity',(v->>'quantity')::integer,
        'subtotal_cents',(line->>'unit_price_cents')::bigint*(v->>'quantity')::integer,'product_version',NULL);
    ELSE
      SELECT x.value INTO line FROM jsonb_array_elements(validation_lines) x WHERE (
        (v->>'kind'='product' AND x.value->>'kind'='product' AND x.value->>'product_id'=v->>'product_id')
        OR (v->>'kind'='menu' AND x.value->>'kind'='menu' AND x.value->>'menu_id'=v->>'menu_id' AND x.value->'menu_version'=v->'menu_version' AND x.value->'selection'=v->'selection')
      );
      IF line IS NULL THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
      line:=line||jsonb_build_object('line_id',NULL);
      requires_today:=v->>'kind'='menu';
    END IF;
    line:=line||jsonb_build_object('requires_today',requires_today);
    lines:=lines||jsonb_build_array(line);
  END LOOP;
  now_at:=clock_timestamp();
  IF now_at>=o.confirmed_at+interval '10 minutes' THEN RETURN private.mixed_error('EDIT_WINDOW_EXPIRED'); END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(lines) x WHERE (x.value->>'requires_today')::boolean AND (x.value->>'menu_business_date')::date<>(now_at AT TIME ZONE 'Europe/Madrid')::date)
    THEN RETURN private.mixed_error('BUSINESS_DAY_CHANGED'); END IF;
  SELECT sum((value->>'subtotal_cents')::bigint) INTO total FROM jsonb_array_elements(lines);
  IF total IS NULL OR total NOT BETWEEN 1 AND 999999999 THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  fp:=encode(sha256(convert_to(jsonb_build_object('operation','modify_order_v2','order_id',o.id,'expected_version',o.version,
    'items',resolved,'lines',lines,'validations',validation_lines,'customer_name_snapshot',o.customer_name_snapshot,'delivery_address_snapshot',o.delivery_address_snapshot)::text,'UTF8')),'hex');
  RETURN jsonb_build_object('data',jsonb_build_object('order_id',o.id,'expected_version',o.version,'editable_until',o.confirmed_at+interval '10 minutes',
    'lines',lines,'total_cents',total,'quote_fingerprint',fp,'customer_name_snapshot',o.customer_name_snapshot,'delivery_address_snapshot',o.delivery_address_snapshot),'error',NULL,'server_now',now_at);
END;
$$;
CREATE FUNCTION public.quote_order_edit_v2(order_id uuid,items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE err text:=private.customer_error(); n jsonb;
BEGIN
  IF err IS NOT NULL THEN RETURN private.mixed_error(err); END IF;
  IF $1 IS NULL THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  n:=private.normalize_order_edit_items_v2($2);
  IF n->'error'<>'null'::jsonb THEN RETURN n; END IF;
  RETURN private.build_order_edit_quote_v2($1,n->'data');
END;
$$;
CREATE FUNCTION public.modify_order_v2(order_id uuid,expected_version integer,items jsonb,quote_fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE err text:=private.customer_error(); n jsonb; q jsonb; o public.orders%rowtype; now_at timestamptz; v jsonb; c jsonb; lid uuid;
BEGIN
  IF err IS NOT NULL THEN RETURN private.mixed_error(err); END IF;
  IF $1 IS NULL OR $2 IS NULL OR $2<1 OR $4 IS NULL OR $4 !~ '^[a-f0-9]{64}$' THEN RETURN private.mixed_error('VALIDATION_ERROR'); END IF;
  n:=private.normalize_order_edit_items_v2($3);
  IF n->'error'<>'null'::jsonb THEN RETURN n; END IF;
  SELECT * INTO o FROM public.orders ord WHERE ord.id=$1 AND ord.customer_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RETURN private.mixed_error('NOT_FOUND'); END IF;
  now_at:=clock_timestamp();
  IF o.version<>$2 THEN RETURN private.mixed_error('VERSION_CONFLICT'); END IF;
  IF o.status<>'recibido' THEN RETURN private.mixed_error('INVALID_STATE'); END IF;
  IF now_at>=o.confirmed_at+interval '10 minutes' THEN RETURN private.mixed_error('EDIT_WINDOW_EXPIRED'); END IF;
  q:=private.build_order_edit_quote_v2($1,n->'data');
  IF q->'error'<>'null'::jsonb THEN RETURN q; END IF;
  IF q#>>'{data,quote_fingerprint}'<>$4 THEN RETURN jsonb_build_object('data',NULL,'error',jsonb_build_object('code','QUOTE_CHANGED','message','Revisa el presupuesto actual.','quote',q->'data'),'server_now',clock_timestamp()); END IF;
  now_at:=clock_timestamp();
  IF now_at>=o.confirmed_at+interval '10 minutes' THEN RETURN private.mixed_error('EDIT_WINDOW_EXPIRED'); END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(q#>'{data,lines}') x WHERE (x.value->>'requires_today')::boolean AND (x.value->>'menu_business_date')::date<>(now_at AT TIME ZONE 'Europe/Madrid')::date)
    THEN RETURN private.mixed_error('BUSINESS_DAY_CHANGED'); END IF;
  DELETE FROM public.order_items oi WHERE oi.order_id=o.id AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(q#>'{data,lines}') x WHERE x.value->>'line_id'=oi.id::text
  );
  FOR v IN SELECT value FROM jsonb_array_elements(q#>'{data,lines}') LOOP
    IF v->>'line_id' IS NOT NULL THEN
      UPDATE public.order_items SET quantity=(v->>'quantity')::integer WHERE id=(v->>'line_id')::uuid AND public.order_items.order_id=o.id;
    ELSE
      INSERT INTO public.order_items(order_id,kind,product_id,menu_id,menu_business_date,menu_version,menu_selection,product_name_snapshot,category_name_snapshot,unit_price_cents,quantity)
        VALUES(o.id,v->>'kind',(v->>'product_id')::uuid,(v->>'menu_id')::uuid,(v->>'menu_business_date')::date,(v->>'menu_version')::integer,v->'selection',v->>'product_name_snapshot',v->>'category_name_snapshot',(v->>'unit_price_cents')::bigint,(v->>'quantity')::integer) RETURNING id INTO lid;
      IF v->>'kind'='menu' THEN
        FOR c IN SELECT value FROM jsonb_array_elements(v->'components') LOOP
          INSERT INTO public.order_menu_components(order_item_id,course,product_id,name_snapshot,category_name_snapshot,product_version)
            VALUES(lid,c->>'course',(c->>'product_id')::uuid,c->>'name_snapshot',c->>'category_name_snapshot',(c->>'product_version')::integer);
        END LOOP;
      END IF;
    END IF;
  END LOOP;
  UPDATE public.orders SET total_cents=(q#>>'{data,total_cents}')::bigint,version=version+1,updated_at=now_at WHERE id=o.id;
  INSERT INTO public.order_events(order_id,actor_id,event_type,from_status,to_status,order_version,occurred_at) VALUES(o.id,auth.uid(),'modified','recibido','recibido',o.version+1,now_at);
  RETURN private.confirmed_order_response(o.id);
  -- Todo fallo SQL posterior a escrituras revierte cabecera, líneas, componentes y evento.
END;
$$;
REVOKE ALL ON FUNCTION private.normalize_order_edit_items_v2(jsonb),private.build_order_edit_quote_v2(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.quote_order_edit_v2(uuid,jsonb),public.modify_order_v2(uuid,integer,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.quote_order_edit_v2(uuid,jsonb),public.modify_order_v2(uuid,integer,jsonb,text) TO authenticated;

-- C1: misma firma y presupuesto, conservando IDs de productos retenidos.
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
 delete from public.order_items oi where oi.order_id=v_order.id and not exists (
   select 1 from jsonb_to_recordset(v_quote #> '{data,lines}') as l(product_id uuid) where l.product_id=oi.product_id
 );
 insert into public.order_items(order_id,product_id,product_name_snapshot,category_name_snapshot,unit_price_cents,quantity)
 select v_order.id,l.product_id,l.product_name_snapshot,l.category_name_snapshot,l.unit_price_cents,l.quantity
 from jsonb_to_recordset(v_quote #> '{data,lines}') as l(product_id uuid,product_name_snapshot text,category_name_snapshot text,unit_price_cents bigint,quantity integer)
 on conflict on constraint order_items_order_id_product_id_key do update set quantity=excluded.quantity;
 insert into public.order_events(order_id,actor_id,event_type,from_status,to_status,order_version,occurred_at)
 values(v_order.id,auth.uid(),'modified','recibido','recibido',v_order.version+1,v_now);
 return private.confirmed_order_response(v_order.id);
 -- Cualquier error SQL posterior a una escritura revierte la llamada completa.
end;
$function$;
