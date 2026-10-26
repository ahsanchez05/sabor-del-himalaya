SET local check_function_bodies = off;

CREATE TABLE "public"."categories" (
  "id"         uuid    NOT NULL DEFAULT gen_random_uuid(),
  "name"       text    NOT NULL,
  "slug"       text    NOT NULL,
  "sort_order" integer NOT NULL,
  CONSTRAINT "categories_name_check" CHECK (((name = btrim(name)) AND ((char_length(name) >= 1) AND (char_length(name) <= 80)))),
  CONSTRAINT "categories_name_key" UNIQUE (name),
  CONSTRAINT "categories_pkey" PRIMARY KEY (id),
  CONSTRAINT "categories_slug_check" CHECK ((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)),
  CONSTRAINT "categories_slug_key" UNIQUE (slug),
  CONSTRAINT "categories_sort_order_check" CHECK ((sort_order >= 0))
);

ALTER TABLE "public"."categories"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."categories" FROM "service_role";

CREATE TABLE "public"."products" (
  "id"          uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "category_id" uuid                     NOT NULL,
  "name"        text                     NOT NULL,
  "description" text                     NOT NULL,
  "price_cents" bigint                   NOT NULL,
  "is_active"   boolean                  NOT NULL DEFAULT true,
  "version"     integer                  NOT NULL DEFAULT 1,
  "created_at"  timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  "updated_at"  timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "products_description_check" CHECK (((description = btrim(description)) AND ((char_length(description) >= 1) AND (char_length(description) <= 500)))),
  CONSTRAINT "products_name_check" CHECK (((name = btrim(name)) AND ((char_length(name) >= 1) AND (char_length(name) <= 120)))),
  CONSTRAINT "products_pkey" PRIMARY KEY (id),
  CONSTRAINT "products_price_cents_check" CHECK (((price_cents >= 1) AND (price_cents <= 1000000))),
  CONSTRAINT "products_version_check" CHECK ((version > 0))
);

ALTER TABLE "public"."products"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."products" FROM "service_role";

CREATE OR REPLACE FUNCTION public.create_product (
  name        text,
  description text,
  category_id uuid,
  price_cents bigint
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 v_product public.products%rowtype;
 v_errors jsonb := '{}'::jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', 'Inicia sesión.'), 'server_now', clock_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'ACCOUNT_UNCONFIRMED', 'message', 'Confirma tu cuenta.'), 'server_now', clock_timestamp()); end if;
if not private.has_owner_access() then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'FORBIDDEN', 'message', 'No tienes permiso para gestionar la carta.'), 'server_now', clock_timestamp()); end if;
 if $1 is null or char_length(btrim($1)) not between 1 and 120 then
   v_errors := v_errors || jsonb_build_object('name', 'Introduce un nombre de 1 a 120 caracteres.');
 end if;
 if $2 is null or char_length(btrim($2)) not between 1 and 500 then
   v_errors := v_errors || jsonb_build_object('description', 'Introduce una descripción de 1 a 500 caracteres.');
 end if;
 if $3 is null then
   v_errors := v_errors || jsonb_build_object('category_id', 'Selecciona una categoría.');
 end if;
 if $4 is null or $4 not between 1 and 1000000 then
   v_errors := v_errors || jsonb_build_object('price_cents', 'Introduce un precio entre 1 y 1000000 céntimos.');
 end if;
 if v_errors <> '{}'::jsonb then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'VALIDATION_ERROR', 'message', 'Revisa los campos del producto.', 'field_errors', v_errors), 'server_now', clock_timestamp()); end if;
 perform 1 from public.categories c where c.id = $3 for key share;
 if not found then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'VALIDATION_ERROR', 'message', 'Selecciona una categoría válida.', 'field_errors', jsonb_build_object('category_id', 'La categoría no existe.')), 'server_now', clock_timestamp()); end if;
 insert into public.products (name, description, category_id, price_cents)
 values (btrim($1), btrim($2), $3, $4) returning * into v_product;
 return jsonb_build_object('data', to_jsonb(v_product), 'error', null, 'server_now', clock_timestamp());
end;
$function$;

REVOKE ALL ON FUNCTION "public"."create_product"(text, text, uuid, bigint) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.retire_product (
  product_id       uuid,
  expected_version integer
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 v_product public.products%rowtype;
begin
 if auth.uid() is null then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', 'Inicia sesión.'), 'server_now', clock_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'ACCOUNT_UNCONFIRMED', 'message', 'Confirma tu cuenta.'), 'server_now', clock_timestamp()); end if;
if not private.has_owner_access() then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'FORBIDDEN', 'message', 'No tienes permiso para gestionar la carta.'), 'server_now', clock_timestamp()); end if;
 if $1 is null or $2 is null or $2 < 1 then
   return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'VALIDATION_ERROR', 'message', 'Indica un producto y una versión positiva.'), 'server_now', clock_timestamp());
 end if;
 select p.* into v_product from public.products p where p.id = $1 for update;
 if not found then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'NOT_FOUND', 'message', 'Producto no encontrado.'), 'server_now', clock_timestamp()); end if;
 -- Repetir la retirada devuelve el estado actual incluso con la version anterior.
 if not v_product.is_active then return jsonb_build_object('data', to_jsonb(v_product), 'error', null, 'server_now', clock_timestamp()); end if;
 if v_product.version <> $2 then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'VERSION_CONFLICT', 'message', 'El producto ha cambiado. Recarga y revisa la retirada.'), 'server_now', clock_timestamp()); end if;
 update public.products p
 set is_active = false, version = p.version + 1, updated_at = clock_timestamp()
 where p.id = $1 returning p.* into v_product;
 return jsonb_build_object('data', to_jsonb(v_product), 'error', null, 'server_now', clock_timestamp());
end;
$function$;

REVOKE ALL ON FUNCTION "public"."retire_product"(uuid, integer) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.update_product (
  product_id       uuid,
  expected_version integer,
  description      text,
  price_cents      bigint
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
 v_product public.products%rowtype;
 v_errors jsonb := '{}'::jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', 'Inicia sesión.'), 'server_now', clock_timestamp()); end if;
if not private.is_confirmed() then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'ACCOUNT_UNCONFIRMED', 'message', 'Confirma tu cuenta.'), 'server_now', clock_timestamp()); end if;
if not private.has_owner_access() then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'FORBIDDEN', 'message', 'No tienes permiso para gestionar la carta.'), 'server_now', clock_timestamp()); end if;
 if $1 is null then v_errors := v_errors || jsonb_build_object('product_id', 'Identifica el producto.'); end if;
 if $2 is null or $2 < 1 then v_errors := v_errors || jsonb_build_object('expected_version', 'La versión debe ser positiva.'); end if;
 if $3 is null or char_length(btrim($3)) not between 1 and 500 then
   v_errors := v_errors || jsonb_build_object('description', 'Introduce una descripción de 1 a 500 caracteres.');
 end if;
 if $4 is null or $4 not between 1 and 1000000 then
   v_errors := v_errors || jsonb_build_object('price_cents', 'Introduce un precio entre 1 y 1000000 céntimos.');
 end if;
 if v_errors <> '{}'::jsonb then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'VALIDATION_ERROR', 'message', 'Revisa los campos del producto.', 'field_errors', v_errors), 'server_now', clock_timestamp()); end if;
 select p.* into v_product from public.products p where p.id = $1 for update;
 if not found then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'NOT_FOUND', 'message', 'Producto no encontrado.'), 'server_now', clock_timestamp()); end if;
 if v_product.version <> $2 then return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'VERSION_CONFLICT', 'message', 'El producto ha cambiado. Recarga y revisa tu modificación.'), 'server_now', clock_timestamp()); end if;
 update public.products p
 set description = btrim($3), price_cents = $4, version = p.version + 1, updated_at = clock_timestamp()
 where p.id = $1 returning p.* into v_product;
 return jsonb_build_object('data', to_jsonb(v_product), 'error', null, 'server_now', clock_timestamp());
end;
$function$;

REVOKE ALL ON FUNCTION "public"."update_product"(uuid, integer, text, bigint) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."products"
  ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE RESTRICT;

CREATE INDEX products_category_active_idx ON public.products USING btree (category_id, is_active);

CREATE POLICY "categories_read_available" ON "public"."categories"
  FOR SELECT
  TO "anon", "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.products p
  WHERE ((p.category_id = categories.id) AND p.is_active))));

CREATE POLICY "categories_read_owner" ON "public"."categories"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT private.has_owner_access() AS has_owner_access));

CREATE POLICY "products_read_active" ON "public"."products"
  FOR SELECT
  TO "anon", "authenticated"
  USING (is_active);

CREATE POLICY "products_read_owner" ON "public"."products"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT private.has_owner_access() AS has_owner_access));

GRANT EXECUTE ON FUNCTION "public"."create_product"(text, text, uuid, bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."create_product"(text, text, uuid, bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_product"(text, text, uuid, bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."retire_product"(uuid, integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."retire_product"(uuid, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."retire_product"(uuid, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_product"(uuid, integer, text, bigint) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."update_product"(uuid, integer, text, bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_product"(uuid, integer, text, bigint) TO "postgres";

REVOKE ALL ON TABLE "public"."categories" FROM "anon";

GRANT SELECT ON TABLE "public"."categories" TO "anon";

REVOKE ALL ON TABLE "public"."categories" FROM "authenticated";

GRANT SELECT ON TABLE "public"."categories" TO "authenticated";

REVOKE ALL ON TABLE "public"."categories" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."categories" TO "postgres";

REVOKE ALL ON TABLE "public"."products" FROM "anon";

GRANT SELECT ON TABLE "public"."products" TO "anon";

REVOKE ALL ON TABLE "public"."products" FROM "authenticated";

GRANT SELECT ON TABLE "public"."products" TO "authenticated";

REVOKE ALL ON TABLE "public"."products" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."products" TO "postgres";

