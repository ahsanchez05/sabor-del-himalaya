SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.resolve_login_user_id (
  username text
)
  RETURNS uuid
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
 select p.id from public.profiles p
 where $1 ~ '^[a-z0-9_]{3,30}$' and p.username=$1;
$function$;

REVOKE ALL ON FUNCTION "public"."resolve_login_user_id"(text) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."resolve_login_user_id"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."resolve_login_user_id"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."resolve_login_user_id"(text) TO "service_role";

