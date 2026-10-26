SET local check_function_bodies = off;

CREATE SCHEMA "private";

CREATE TABLE "private"."user_roles" (
  "user_id"    uuid                     NOT NULL,
  "role"       text                     NOT NULL,
  "granted_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "user_roles_pkey" PRIMARY KEY (user_id, ROLE),
  CONSTRAINT "user_roles_role_check" CHECK ((role = ANY (ARRAY['customer'::text, 'owner'::text, 'operator'::text])))
);

ALTER TABLE "private"."user_roles"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."profiles" (
  "id"               uuid                     NOT NULL,
  "username"         text                     NOT NULL,
  "full_name"        text                     NOT NULL,
  "delivery_address" text                     NOT NULL,
  "created_at"       timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "profiles_delivery_address_check"
    CHECK (((delivery_address = btrim(delivery_address)) AND ((char_length(delivery_address) >= 1) AND (char_length(delivery_address) <= 300)))),
  CONSTRAINT "profiles_full_name_check" CHECK (((full_name = btrim(full_name)) AND ((char_length(full_name) >= 1) AND (char_length(full_name) <= 100)))),
  CONSTRAINT "profiles_pkey" PRIMARY KEY (id),
  CONSTRAINT "profiles_username_check" CHECK (((username = lower(btrim(username))) AND (username ~ '^[a-z0-9_]{3,30}$'::text))),
  CONSTRAINT "profiles_username_key" UNIQUE (username)
);

ALTER TABLE "public"."profiles"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."profiles" FROM "anon", "service_role";

CREATE OR REPLACE FUNCTION private.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  metadata jsonb := new.raw_user_meta_data;
begin
  if jsonb_typeof(metadata -> 'username') is distinct from 'string'
     or jsonb_typeof(metadata -> 'full_name') is distinct from 'string'
     or jsonb_typeof(metadata -> 'delivery_address') is distinct from 'string'
     or new.is_anonymous is distinct from false then
    raise exception using errcode = '22023', message = 'INVALID_SIGNUP_METADATA';
  end if;
  insert into public.profiles (id, username, full_name, delivery_address)
  values (
    new.id, lower(btrim(metadata ->> 'username')),
    btrim(metadata ->> 'full_name'), btrim(metadata ->> 'delivery_address')
  );
  insert into private.user_roles (user_id, role) values (new.id, 'customer');
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.has_owner_access()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select private.is_confirmed() and exists (
    select 1 from private.user_roles r
    where r.user_id = (select auth.uid()) and r.role = 'owner'
  );
$function$;

CREATE OR REPLACE FUNCTION private.has_staff_access()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select private.is_confirmed() and exists (
    select 1 from private.user_roles r
    where r.user_id = (select auth.uid()) and r.role in ('owner', 'operator')
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_confirmed()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
      and u.is_anonymous = false
  );
$function$;

CREATE OR REPLACE FUNCTION public.my_roles()
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if auth.uid() is null then
    return jsonb_build_object(
      'data', null,
      'error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', 'Inicia sesión.'),
      'server_now', clock_timestamp()
    );
  end if;
  if not private.is_confirmed() then
    return jsonb_build_object(
      'data', null,
      'error', jsonb_build_object('code', 'ACCOUNT_UNCONFIRMED', 'message', 'Cuenta confirmada requerida.'),
      'server_now', clock_timestamp()
    );
  end if;
  return jsonb_build_object(
    'data', jsonb_build_object('roles', (
      select coalesce(jsonb_agg(r.role order by r.role), '[]'::jsonb)
      from private.user_roles r where r.user_id = (select auth.uid())
    )),
    'error', null, 'server_now', clock_timestamp()
  );
end;
$function$;

REVOKE ALL ON FUNCTION "public"."my_roles"() FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
  RETURNS event_trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog'
  AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE RESTRICT;

ALTER TABLE "private"."user_roles"
  ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;

CREATE TRIGGER sabor_on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_new_user();

CREATE POLICY "profiles_read_own_confirmed" ON "public"."profiles"
  FOR SELECT
  TO "authenticated"
  USING (((id = ( SELECT auth.uid() AS uid)) AND ( SELECT private.is_confirmed() AS is_confirmed)));

CREATE EVENT TRIGGER "ensure_rls"
  ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  EXECUTE FUNCTION "public"."rls_auto_enable"();

REVOKE ALL ON FUNCTION "private"."handle_new_user"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "private"."has_owner_access"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."has_owner_access"() TO "authenticated";

REVOKE ALL ON FUNCTION "private"."has_staff_access"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."has_staff_access"() TO "authenticated";

REVOKE ALL ON FUNCTION "private"."is_confirmed"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."is_confirmed"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."my_roles"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_roles"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."my_roles"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO "service_role";

GRANT USAGE ON SCHEMA "private" TO "authenticated";

REVOKE ALL ON TABLE "public"."profiles" FROM "authenticated";

GRANT SELECT ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ON TABLE "public"."profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "postgres";

