SET local check_function_bodies = off;

ALTER TABLE "public"."products"
  ADD COLUMN "image_path" text;

CREATE OR REPLACE FUNCTION private.valid_product_image (
  _path    text,
  _current text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
select _path is null or ( _path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp)$' and (_path = _current or split_part(_path, '/', 1) = (select auth.uid())::text) and exists(select 1 from storage.objects o where o.bucket_id = 'product-images' and o.name = _path));
$function$;

CREATE OR REPLACE FUNCTION public.create_product_with_image (
  name        text,
  description text,
  category_id uuid,
  price_cents bigint,
  image_path  text   DEFAULT NULL::text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare result jsonb; item public.products%rowtype;
begin
 if not private.has_owner_access() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','FORBIDDEN'),'server_now',clock_timestamp()); end if;
 if not private.valid_product_image($5,null) then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','field_errors',jsonb_build_object('image_path','Foto no disponible.')),'server_now',clock_timestamp()); end if;
 result := public.create_product($1,$2,$3,$4);
 if result->'error' <> 'null'::jsonb then return result; end if;
 update public.products p set image_path = $5 where p.id = (result->'data'->>'id')::uuid returning p.* into item;
 return jsonb_build_object('data',to_jsonb(item),'error',null,'server_now',clock_timestamp());
end;
$function$;

REVOKE ALL ON FUNCTION "public"."create_product_with_image"(text, text, uuid, bigint, text) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.update_product_with_image (
  product_id       uuid,
  expected_version integer,
  description      text,
  price_cents      bigint,
  image_path       text    DEFAULT NULL::text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare result jsonb; item public.products%rowtype;
begin
 if not private.has_owner_access() then return jsonb_build_object('data',null,'error',jsonb_build_object('code','FORBIDDEN'),'server_now',clock_timestamp()); end if;
 select p.* into item from public.products p where p.id=$1 for update;
 if not found then return jsonb_build_object('data',null,'error',jsonb_build_object('code','NOT_FOUND'),'server_now',clock_timestamp()); end if;
 if not private.valid_product_image($5,item.image_path) then return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','field_errors',jsonb_build_object('image_path','Foto no disponible.')),'server_now',clock_timestamp()); end if;
 result := public.update_product($1,$2,$3,$4);
 if result->'error' <> 'null'::jsonb then return result; end if;
 update public.products p set image_path = $5 where p.id = $1 returning p.* into item;
 return jsonb_build_object('data',to_jsonb(item),'error',null,'server_now',clock_timestamp());
end;
$function$;

REVOKE ALL ON FUNCTION "public"."update_product_with_image"(uuid, integer, text, bigint, text) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."products"
  ADD CONSTRAINT "products_image_path_check" CHECK (((image_path IS NULL) OR (image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp)$'::text)));

CREATE POLICY "product_images_owner_insert" ON "storage"."objects"
  FOR INSERT
  TO "authenticated"
  WITH
    CHECK
    (((bucket_id = 'product-images'::text) AND ( SELECT private.has_owner_access() AS has_owner_access) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)
    AND (name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp)$'::text)));

CREATE POLICY "product_images_owner_select" ON "storage"."objects"
  FOR SELECT
  TO "authenticated"
  USING (((bucket_id = 'product-images'::text) AND ( SELECT private.has_owner_access() AS has_owner_access)));

REVOKE ALL ON FUNCTION "private"."valid_product_image"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."create_product_with_image"(text, text, uuid, bigint, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."create_product_with_image"(text, text, uuid, bigint, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_product_with_image"(text, text, uuid, bigint, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_product_with_image"(uuid, integer, text, bigint, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."update_product_with_image"(uuid, integer, text, bigint, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_product_with_image"(uuid, integer, text, bigint, text) TO "postgres";

