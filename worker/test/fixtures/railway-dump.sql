--
-- PostgreSQL database dump
--

\restrict OsUbJmECgoCgcQVTNWOJyuBFwG8hFeRSyZ30anXayZt0eJZR7gXgpn6LiL0l8Xr

-- Dumped from database version 16.13 (Homebrew)
-- Dumped by pg_dump version 16.13 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: book_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.book_suggestions (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    content_id uuid NOT NULL,
    status text NOT NULL,
    source text NOT NULL,
    synopsis text,
    reason text,
    based_on text[],
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL
);


--
-- Name: contents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contents (
    id uuid NOT NULL,
    source text NOT NULL,
    external_id text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    original_title text,
    poster_url text,
    backdrop_url text,
    overview text,
    genres text[],
    release_date date,
    metadata jsonb,
    cached_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: recommendation_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recommendation_log (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    content_id uuid NOT NULL,
    recommended_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: user_contents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_contents (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    content_id uuid NOT NULL,
    status text NOT NULL,
    is_favorite boolean DEFAULT false NOT NULL,
    rating smallint,
    current_season integer,
    current_episode integer,
    added_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    finished_at timestamp(6) with time zone,
    notes text,
    current_page integer,
    total_pages integer
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    refresh_token_hash text
);


--
-- Data for Name: book_suggestions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.book_suggestions (id, user_id, content_id, status, source, synopsis, reason, based_on, created_at, expires_at) FROM stdin;
cccccccc-0000-4000-8000-000000000001	11111111-1111-4111-8111-111111111111	aaaaaaaa-0000-4000-8000-000000000005	dismissed	ai	Sinopsis	Porque sí	{Dark,"Game of Thrones"}	2026-11-30 10:00:00-06	2026-12-01 10:00:00-06
cccccccc-0000-4000-8000-000000000002	22222222-2222-4222-8222-222222222222	aaaaaaaa-0000-4000-8000-000000000005	saved	genre	\N	\N	\N	2026-12-07 02:08:42.305035-06	2026-12-07 02:08:42.305035-06
\.


--
-- Data for Name: contents; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.contents (id, source, external_id, type, title, original_title, poster_url, backdrop_url, overview, genres, release_date, metadata, cached_at) FROM stdin;
aaaaaaaa-0000-4000-8000-000000000001	tmdb	1399	series	Game of Thrones	\N	https://image.tmdb.org/t/p/w500/a.jpg	\N	Línea 1\nLínea 2\tcon tab y \\ barra	{Drama,"Ciencia ficción y fantasía"}	2011-04-17	{"status": "Ended", "voteAverage": 8.4}	2026-11-01 12:30:15.123456-06
aaaaaaaa-0000-4000-8000-000000000002	tmdb	1399	movie	Otra 1399	\N	\N	\N	\N	{}	\N	\N	2026-12-07 02:08:42.302089-06
aaaaaaaa-0000-4000-8000-000000000003	anilist	1535	anime	Death Note	デスノート	\N	\N	It's "quoted"	{Mystery,"Psychological, Dark","Say \\"hi\\""}	2006-10-04	{"episodes": 37}	2026-12-07 02:08:42.302089-06
aaaaaaaa-0000-4000-8000-000000000004	openlibrary	OL1W	book	Dune	\N	https://covers.openlibrary.org/b/id/42-L.jpg	\N	\N	\N	1965-01-01	{"pages": 600, "authors": ["Frank Herbert"]}	2026-12-07 02:08:42.302089-06
aaaaaaaa-0000-4000-8000-000000000005	openlibrary	OL2W	book	Sugerido	\N	\N	\N	\N	{Suspenso}	\N	{"authors": []}	2026-12-07 02:08:42.302089-06
\.


--
-- Data for Name: recommendation_log; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.recommendation_log (id, user_id, content_id, recommended_at) FROM stdin;
dddddddd-0000-4000-8000-000000000001	11111111-1111-4111-8111-111111111111	aaaaaaaa-0000-4000-8000-000000000003	2026-12-01 09:00:00-06
dddddddd-0000-4000-8000-000000000002	22222222-2222-4222-8222-222222222222	aaaaaaaa-0000-4000-8000-000000000001	2026-12-07 02:08:42.306394-06
\.


--
-- Data for Name: user_contents; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.user_contents (id, user_id, content_id, status, is_favorite, rating, current_season, current_episode, added_at, updated_at, finished_at, notes, current_page, total_pages) FROM stdin;
bbbbbbbb-0000-4000-8000-000000000001	11111111-1111-4111-8111-111111111111	aaaaaaaa-0000-4000-8000-000000000001	viendo	t	5	3	7	2026-09-01 08:00:00-06	2026-11-20 21:15:00.5-06	\N	notas con 'comillas' y\nsalto	\N	\N
bbbbbbbb-0000-4000-8000-000000000002	11111111-1111-4111-8111-111111111111	aaaaaaaa-0000-4000-8000-000000000004	terminado	f	\N	\N	\N	2026-09-02 08:00:00-06	2026-10-01 08:00:00-06	2026-10-01 08:00:00-06	\N	600	600
bbbbbbbb-0000-4000-8000-000000000003	22222222-2222-4222-8222-222222222222	aaaaaaaa-0000-4000-8000-000000000003	pendiente	f	\N	\N	\N	2026-12-07 02:08:42.303327-06	2026-12-07 02:08:42.303327-06	\N	de otra persona	\N	\N
\.


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.users (id, email, password_hash, created_at, refresh_token_hash) FROM stdin;
11111111-1111-4111-8111-111111111111	yo@example.com	x	2026-08-11 10:00:00-06	\N
22222222-2222-4222-8222-222222222222	otra@example.com	y	2026-08-12 10:00:00-06	\N
\.


--
-- Name: book_suggestions book_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_suggestions
    ADD CONSTRAINT book_suggestions_pkey PRIMARY KEY (id);


--
-- Name: contents contents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contents
    ADD CONSTRAINT contents_pkey PRIMARY KEY (id);


--
-- Name: recommendation_log recommendation_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recommendation_log
    ADD CONSTRAINT recommendation_log_pkey PRIMARY KEY (id);


--
-- Name: user_contents user_contents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_contents
    ADD CONSTRAINT user_contents_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: book_suggestions_user_id_content_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX book_suggestions_user_id_content_id_key ON public.book_suggestions USING btree (user_id, content_id);


--
-- Name: contents_source_type_external_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contents_source_type_external_id_key ON public.contents USING btree (source, type, external_id);


--
-- Name: idx_book_suggestions_user_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_book_suggestions_user_status ON public.book_suggestions USING btree (user_id, status);


--
-- Name: idx_recommendation_log_user_recommended; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_recommendation_log_user_recommended ON public.recommendation_log USING btree (user_id, recommended_at);


--
-- Name: idx_user_contents_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_contents_status ON public.user_contents USING btree (user_id, status);


--
-- Name: idx_user_contents_updated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_contents_updated ON public.user_contents USING btree (user_id, updated_at DESC);


--
-- Name: idx_user_contents_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_contents_user ON public.user_contents USING btree (user_id);


--
-- Name: recommendation_log_user_id_content_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX recommendation_log_user_id_content_id_key ON public.recommendation_log USING btree (user_id, content_id);


--
-- Name: user_contents_user_id_content_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_contents_user_id_content_id_key ON public.user_contents USING btree (user_id, content_id);


--
-- Name: users_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_key ON public.users USING btree (email);


--
-- Name: book_suggestions book_suggestions_content_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_suggestions
    ADD CONSTRAINT book_suggestions_content_id_fkey FOREIGN KEY (content_id) REFERENCES public.contents(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: book_suggestions book_suggestions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_suggestions
    ADD CONSTRAINT book_suggestions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: recommendation_log recommendation_log_content_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recommendation_log
    ADD CONSTRAINT recommendation_log_content_id_fkey FOREIGN KEY (content_id) REFERENCES public.contents(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: recommendation_log recommendation_log_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recommendation_log
    ADD CONSTRAINT recommendation_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: user_contents user_contents_content_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_contents
    ADD CONSTRAINT user_contents_content_id_fkey FOREIGN KEY (content_id) REFERENCES public.contents(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: user_contents user_contents_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_contents
    ADD CONSTRAINT user_contents_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict OsUbJmECgoCgcQVTNWOJyuBFwG8hFeRSyZ30anXayZt0eJZR7gXgpn6LiL0l8Xr

