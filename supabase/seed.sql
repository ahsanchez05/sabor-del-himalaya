SET session_replication_role = replica;

--
-- PostgreSQL database dump
--

-- \restrict 5lbVEDGIRa9YptetW4WbslO6EDOorEvgNldmlrLRQlbarSueL8Jnf8G8ZJrW2UM

-- Dumped from database version 17.11
-- Dumped by pg_dump version 17.11

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: categories; Type: TABLE DATA; Schema: public; Owner: postgres
--

INSERT INTO "public"."categories" ("id", "name", "slug", "sort_order") VALUES
	('65ea935f-ff9c-4e71-9519-fde17ecff587', 'Entrantes', 'entrantes', 10),
	('07f78522-05c1-4224-8397-7edc65daf3dc', 'Ensaladas', 'ensaladas', 20),
	('3be41524-cbc6-46e3-9827-e2907a96d2f0', 'Tandoori', 'tandoori', 30),
	('d42369b5-48e9-41c2-ae50-e248056d681f', 'Principales', 'principales', 40),
	('cd1d96d0-782a-4bc8-887e-54db59d97a2b', 'Postres', 'postres', 50),
	('9217897b-91e3-4b23-a4f0-751fc7a54697', 'Bebidas', 'bebidas', 60);


--
-- PostgreSQL database dump complete
--

-- \unrestrict 5lbVEDGIRa9YptetW4WbslO6EDOorEvgNldmlrLRQlbarSueL8Jnf8G8ZJrW2UM

RESET ALL;
