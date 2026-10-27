SET local check_function_bodies = off;

CREATE TABLE "private"."auth_rate_limits" (
  "bucket_key"   text                     NOT NULL,
  "window_start" timestamp with time zone NOT NULL,
  "attempts"     integer                  NOT NULL DEFAULT 0,
  "expires_at"   timestamp with time zone NOT NULL,
  CONSTRAINT "auth_rate_limits_bucket_key_check" CHECK ((bucket_key ~ '^(user|ip):[0-9a-f]{64}$'::text)),
  CONSTRAINT "auth_rate_limits_check1" CHECK ((expires_at > window_start)),
  CONSTRAINT "auth_rate_limits_check" CHECK (((attempts >= 0) AND (attempts <=
CASE
    WHEN (bucket_key ~~ 'user:%'::text) THEN 5
    ELSE 20
END))),
  CONSTRAINT "auth_rate_limits_pkey" PRIMARY KEY (bucket_key)
);

ALTER TABLE "private"."auth_rate_limits"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.consume_login_attempt (
  username_hash text,
  ip_hash       text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
 v_user text;
 v_ip text;
 v_now timestamptz := clock_timestamp();
 v_allowed boolean;
 v_retry integer;
begin
 if $1 is null or $2 is null or $1 !~ '^[0-9a-f]{64}$' or $2 !~ '^[0-9a-f]{64}$' then
  return jsonb_build_object('data',null,'error',jsonb_build_object('code','VALIDATION_ERROR','message','Se requieren identificadores de límite válidos.'),'server_now',v_now);
 end if;
 v_user := 'user:' || $1;
 v_ip := 'ip:' || $2;
 -- Insertar y bloquear siempre por clave para serializar ambos contadores.
 insert into private.auth_rate_limits(bucket_key,window_start,attempts,expires_at)
 select k,v_now,0,v_now+interval '15 minutes' from unnest(array[v_user,v_ip]) as keys(k) order by k
 on conflict(bucket_key) do nothing;
 perform b.bucket_key from private.auth_rate_limits b
 where b.bucket_key in (v_user,v_ip) order by b.bucket_key for update;
 v_now := clock_timestamp();
 update private.auth_rate_limits set window_start=v_now,attempts=0,expires_at=v_now+interval '15 minutes'
 where bucket_key in (v_user,v_ip) and expires_at<=v_now;
 select bool_and(b.attempts < case when b.bucket_key like 'user:%' then 5 else 20 end),
 coalesce(ceil(extract(epoch from (max(case
  when b.attempts >= case when b.bucket_key like 'user:%' then 5 else 20 end then b.expires_at end)-v_now)))::integer,0)
 into v_allowed,v_retry from private.auth_rate_limits b where b.bucket_key in (v_user,v_ip);
 -- También contar peticiones rechazadas, saturando cada contador en su límite.
 update private.auth_rate_limits set attempts=least(attempts+1,case when bucket_key like 'user:%' then 5 else 20 end)
 where bucket_key in (v_user,v_ip);
 return jsonb_build_object('data',jsonb_build_object('allowed',v_allowed,'retry_after_seconds',greatest(v_retry,0)),
  'error',null,'server_now',v_now);
end;
$function$;

CREATE OR REPLACE FUNCTION public.consume_login_attempt (
  username_hash text,
  ip_hash       text
)
  RETURNS jsonb
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$ select private.consume_login_attempt($1,$2); $function$;

REVOKE ALL ON FUNCTION "public"."consume_login_attempt"(text, text) FROM PUBLIC, "anon", "authenticated";

CREATE INDEX auth_rate_limits_expires_at_idx ON private.auth_rate_limits USING btree (expires_at);

REVOKE ALL ON FUNCTION "private"."consume_login_attempt"(text, text) FROM PUBLIC;

REVOKE ALL ON FUNCTION "public"."consume_login_attempt"(text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."consume_login_attempt"(text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."consume_login_attempt"(text, text) TO "service_role";

