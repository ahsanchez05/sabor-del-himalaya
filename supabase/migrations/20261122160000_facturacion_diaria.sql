-- I6 / US-20 / CU-24 / P14: agregado owner, sin modificar pedidos ni contratos C1.
CREATE FUNCTION public.get_daily_revenue()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_error text;
  v_now timestamptz := statement_timestamp();
  v_date date := (v_now AT TIME ZONE 'Europe/Madrid')::date;
  v_start timestamptz := v_date::timestamp AT TIME ZONE 'Europe/Madrid';
  v_end timestamptz := (v_date + 1)::timestamp AT TIME ZONE 'Europe/Madrid';
  v_data jsonb;
BEGIN
  v_error := CASE WHEN auth.uid() IS NULL THEN 'UNAUTHENTICATED'
    WHEN NOT private.is_confirmed() THEN 'ACCOUNT_UNCONFIRMED'
    WHEN NOT private.has_owner_access() THEN 'FORBIDDEN' END;
  IF v_error IS NOT NULL THEN
    RETURN jsonb_build_object('data', NULL, 'error', jsonb_build_object(
      'code', v_error, 'message', 'La consulta requiere owner confirmado.'), 'server_now', v_now);
  END IF;
  -- Una fila por pedido, un único snapshot y límites locales consecutivos (días de 23/25 h incluidos).
  SELECT jsonb_build_object(
    'business_date', v_date, 'timezone', 'Europe/Madrid', 'starts_at', v_start, 'ends_at', v_end,
    'total_cents', coalesce(sum(o.total_cents), 0), 'order_count', count(*),
    'average_cents', coalesce(round(avg(o.total_cents)), 0),
    'delivered_count', count(*) FILTER (WHERE o.status = 'entregado'))
  INTO v_data FROM public.orders o
  WHERE o.confirmed_at >= v_start AND o.confirmed_at < v_end
    AND o.status IN ('recibido', 'en_preparacion', 'entregado');
  RETURN jsonb_build_object('data', v_data, 'error', NULL, 'server_now', v_now);
END;
$$;
REVOKE ALL ON FUNCTION public.get_daily_revenue() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_daily_revenue() TO authenticated;
-- Sin nuevos permisos de tabla, escrituras, índices ni recursos remotos.
