-- I3 / US-13 / CU-22: lectura pública limitada al menú del día; sin compra.
-- Una única sentencia y snapshot para cabecera, ocho opciones y bebidas activas.
CREATE FUNCTION public.get_today_menu()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH today AS (
    SELECT (statement_timestamp() AT TIME ZONE 'Europe/Madrid')::date AS business_date
  )
  SELECT jsonb_build_object('data', jsonb_build_object(
    'business_date', t.business_date,
    'menu', (
      SELECT jsonb_build_object('id', m.id, 'business_date', m.business_date,
        'version', m.version, 'options', (
          SELECT jsonb_object_agg(g.course, g.products) FROM (
            SELECT o.course, jsonb_agg(jsonb_build_object(
              'id', p.id, 'category_id', p.category_id, 'name', p.name,
              'description', p.description, 'image_path', p.image_path
            ) ORDER BY o.position) AS products
            FROM public.daily_menu_options o JOIN public.products p ON p.id = o.product_id
            WHERE o.menu_id = m.id GROUP BY o.course
          ) g
        )) FROM public.daily_menus m WHERE m.business_date = t.business_date
    ),
    'drinks', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'category_id', p.category_id, 'name', p.name,
        'description', p.description, 'image_path', p.image_path,
        'price_cents', p.price_cents, 'is_active', p.is_active, 'version', p.version
      ) ORDER BY p.name,p.id),'[]'::jsonb)
      FROM public.products p JOIN public.categories c ON c.id = p.category_id
      WHERE c.slug = 'bebidas' AND p.is_active
    )
  ), 'error', NULL, 'server_now', statement_timestamp()) FROM today t;
$$;
REVOKE ALL ON FUNCTION public.get_today_menu() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_today_menu() TO anon, authenticated;
-- Sin GRANT ni nuevas políticas sobre products, daily_menus o daily_menu_options.
