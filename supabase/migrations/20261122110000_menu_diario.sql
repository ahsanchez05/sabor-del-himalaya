-- I1 / US-07 / CU-19: configuración owner completa y atómica; contratos C1 intactos.
CREATE TABLE public.daily_menus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_date date NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.daily_menu_options (
  menu_id uuid NOT NULL REFERENCES public.daily_menus(id) ON DELETE RESTRICT,
  course text NOT NULL CHECK (course IN ('starter', 'main', 'dessert')),
  position integer NOT NULL CHECK (position >= 1 AND position <= CASE WHEN course = 'dessert' THEN 2 ELSE 3 END),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  PRIMARY KEY (menu_id, course, position),
  UNIQUE (menu_id, course, product_id)
);
CREATE INDEX daily_menu_options_product_idx ON public.daily_menu_options(product_id);
ALTER TABLE public.daily_menus ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_menu_options ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_menus, public.daily_menu_options FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.menu_error(code text, fields jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT jsonb_build_object('data', NULL, 'error', jsonb_build_object(
    'code', $1, 'message', CASE $1
      WHEN 'FORBIDDEN' THEN 'La operación requiere owner confirmado.'
      WHEN 'UNAUTHENTICATED' THEN 'Inicia sesión.'
      WHEN 'ACCOUNT_UNCONFIRMED' THEN 'Confirma tu cuenta.'
      WHEN 'VERSION_CONFLICT' THEN 'Carga y revisa la configuración actual.'
      WHEN 'BUSINESS_DAY_CHANGED' THEN 'Carga la configuración del día actual.'
      ELSE 'Revisa las opciones del menú.' END, 'field_errors', $2), 'server_now', clock_timestamp());
$$;
CREATE FUNCTION private.menu_owner_error()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN 'UNAUTHENTICATED'
    WHEN NOT private.is_confirmed() THEN 'ACCOUNT_UNCONFIRMED'
    WHEN NOT private.has_owner_access() THEN 'FORBIDDEN' END;
$$;
-- Política centralizada por slug estable; ninguna etiqueta traducida en el navegador.
CREATE FUNCTION private.menu_course(category_id uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN c.slug IN ('entrantes','ensaladas') THEN 'starter'
    WHEN c.slug IN ('tandoori','principales') THEN 'main'
    WHEN c.slug = 'postres' THEN 'dessert' END
  FROM public.categories c WHERE c.id = $1;
$$;
CREATE FUNCTION private.owner_menu_data(business_date date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('business_date', $1, 'menu', (
    SELECT jsonb_build_object('id', m.id, 'business_date', m.business_date,
      'version', m.version, 'options', (
        SELECT jsonb_object_agg(g.course, g.products) FROM (
          SELECT o.course, jsonb_agg(jsonb_build_object(
            'id', p.id, 'category_id', p.category_id, 'name', p.name,
            'description', p.description, 'image_path', p.image_path,
            'is_active', p.is_active) ORDER BY o.position) AS products
          FROM public.daily_menu_options o JOIN public.products p ON p.id = o.product_id
          WHERE o.menu_id = m.id GROUP BY o.course
        ) g
      )) FROM public.daily_menus m WHERE m.business_date = $1
  ));
$$;
CREATE FUNCTION public.get_owner_today_menu()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_error text := private.menu_owner_error();
BEGIN
  IF v_error IS NOT NULL THEN RETURN private.menu_error(v_error); END IF;
  RETURN jsonb_build_object('data', private.owner_menu_data((clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date),
    'error', NULL, 'server_now', clock_timestamp());
END;
$$;
CREATE FUNCTION public.list_menu_candidates(course text, source text, cursor jsonb DEFAULT NULL, "limit" integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_error text := private.menu_owner_error(); v_rows jsonb; v_next jsonb;
BEGIN
  IF v_error IS NOT NULL THEN RETURN private.menu_error(v_error); END IF;
  IF $1 IS NULL OR $1 NOT IN ('starter','main','dessert') OR $2 IS DISTINCT FROM 'active'
    OR $4 IS NULL OR $4 NOT BETWEEN 1 AND 100 THEN RETURN private.menu_error('VALIDATION_ERROR'); END IF;
  IF $3 IS NOT NULL THEN
    IF jsonb_typeof($3) IS DISTINCT FROM 'object' THEN RETURN private.menu_error('VALIDATION_ERROR'); END IF;
    IF ($3 - 'name' - 'id') <> '{}'::jsonb OR jsonb_typeof($3->'name') IS DISTINCT FROM 'string'
      OR jsonb_typeof($3->'id') IS DISTINCT FROM 'string'
      OR ($3->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN RETURN private.menu_error('VALIDATION_ERROR'); END IF;
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.name,p.id),'[]'::jsonb) INTO v_rows FROM (
    SELECT p.id,p.category_id,p.name,p.description,p.price_cents,p.is_active,p.version,p.image_path
    FROM public.products p WHERE p.is_active AND private.menu_course(p.category_id) = $1
      AND ($3 IS NULL OR (p.name,p.id) > ($3->>'name',($3->>'id')::uuid))
    ORDER BY p.name,p.id LIMIT ($4 + 1)
  ) p;
  IF jsonb_array_length(v_rows) > $4 THEN
    v_rows := v_rows - $4;
    v_next := jsonb_build_object('name',v_rows->($4-1)->>'name','id',v_rows->($4-1)->>'id');
  END IF;
  RETURN jsonb_build_object('data',jsonb_build_object('products',v_rows,'next_cursor',v_next),
    'error',NULL,'server_now',clock_timestamp());
END;
$$;
CREATE FUNCTION public.save_daily_menu(expected_version integer, options jsonb, expected_business_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_error text := private.menu_owner_error();
  v_date date := (clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date;
  v_menu public.daily_menus%rowtype;
  v_course text; v_ids jsonb; v_id jsonb; v_fields jsonb := '{}'::jsonb;
BEGIN
  IF v_error IS NOT NULL THEN RETURN private.menu_error(v_error); END IF;
  IF $1 IS NULL OR $1 < 0 OR $3 IS NULL OR jsonb_typeof($2) IS DISTINCT FROM 'object'
    THEN RETURN private.menu_error('VALIDATION_ERROR'); END IF;
  IF $3 <> v_date THEN RETURN private.menu_error('BUSINESS_DAY_CHANGED'); END IF;
  IF ($2 - 'starter' - 'main' - 'dessert') <> '{}'::jsonb THEN RETURN private.menu_error('VALIDATION_ERROR'); END IF;
  FOREACH v_course IN ARRAY ARRAY['starter','main','dessert'] LOOP
    v_ids := $2->v_course;
    IF jsonb_typeof(v_ids) IS DISTINCT FROM 'array' THEN
      v_fields := v_fields || jsonb_build_object(v_course,'Selecciona todas las opciones del grupo.');
      CONTINUE;
    END IF;
    IF jsonb_array_length(v_ids) <> (CASE WHEN v_course = 'dessert' THEN 2 ELSE 3 END)
      OR (SELECT count(DISTINCT lower(value #>> '{}')) FROM jsonb_array_elements(v_ids)) <> jsonb_array_length(v_ids) THEN
      v_fields := v_fields || jsonb_build_object(v_course,'Selecciona el número exacto de platos sin repetir.');
    END IF;
    FOR v_id IN SELECT value FROM jsonb_array_elements(v_ids) LOOP
      IF jsonb_typeof(v_id) IS DISTINCT FROM 'string'
        OR (v_id #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN v_fields := v_fields || jsonb_build_object(v_course,'Referencia de plato inválida.'); END IF;
    END LOOP;
  END LOOP;
  IF v_fields <> '{}'::jsonb THEN RETURN private.menu_error('VALIDATION_ERROR',v_fields); END IF;
  -- Cubre primera creación y actualizaciones. Cabecera antes que productos, siempre ordenados.
  PERFORM pg_advisory_xact_lock(hashtextextended('sabor.menu:' || v_date::text,0));
  SELECT * INTO v_menu FROM public.daily_menus m WHERE m.business_date = v_date FOR UPDATE;
  IF coalesce(v_menu.version,0) <> $1 THEN RETURN private.menu_error('VERSION_CONFLICT'); END IF;
  PERFORM p.id FROM public.products p WHERE p.id IN (
    SELECT i.id::uuid FROM jsonb_each($2) g CROSS JOIN LATERAL jsonb_array_elements_text(g.value) i(id)
  ) ORDER BY p.id FOR SHARE;
  FOREACH v_course IN ARRAY ARRAY['starter','main','dessert'] LOOP
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements_text($2->v_course) i(id)
      LEFT JOIN public.products p ON p.id = i.id::uuid
      WHERE p.id IS NULL OR NOT p.is_active OR private.menu_course(p.category_id) IS DISTINCT FROM v_course
    ) THEN v_fields := v_fields || jsonb_build_object(v_course,'Algún plato no está en carta o no pertenece a este grupo.'); END IF;
  END LOOP;
  IF v_fields <> '{}'::jsonb THEN RETURN private.menu_error('PRODUCT_UNAVAILABLE',v_fields); END IF;
  IF (clock_timestamp() AT TIME ZONE 'Europe/Madrid')::date <> v_date THEN RETURN private.menu_error('BUSINESS_DAY_CHANGED'); END IF;
  IF v_menu.id IS NULL THEN
    INSERT INTO public.daily_menus(business_date) VALUES(v_date) RETURNING * INTO v_menu;
  ELSE
    UPDATE public.daily_menus SET version = version + 1, updated_at = clock_timestamp()
      WHERE id = v_menu.id RETURNING * INTO v_menu;
    DELETE FROM public.daily_menu_options WHERE menu_id = v_menu.id;
  END IF;
  INSERT INTO public.daily_menu_options(menu_id,course,position,product_id)
    SELECT v_menu.id,g.key,i.position::integer,i.id::uuid FROM jsonb_each($2) g
    CROSS JOIN LATERAL jsonb_array_elements_text(g.value) WITH ORDINALITY i(id,position);
  RETURN jsonb_build_object('data',private.owner_menu_data(v_date),'error',NULL,'server_now',clock_timestamp());
END;
$$;
REVOKE ALL ON FUNCTION private.menu_error(text,jsonb), private.menu_owner_error(), private.menu_course(uuid), private.owner_menu_data(date) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_owner_today_menu(), public.list_menu_candidates(text,text,jsonb,integer), public.save_daily_menu(integer,jsonb,date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_owner_today_menu(), public.list_menu_candidates(text,text,jsonb,integer), public.save_daily_menu(integer,jsonb,date) TO authenticated;
