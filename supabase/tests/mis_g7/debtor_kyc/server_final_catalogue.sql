ALTER TABLE public.permission_targets ADD COLUMN sort_order integer NOT NULL DEFAULT 0;
CREATE TABLE public.app_nav_sections (key text PRIMARY KEY);
INSERT INTO public.app_nav_sections VALUES ('admin');
CREATE TABLE public.app_modules (
  module_key text PRIMARY KEY,
  target_key text NOT NULL UNIQUE REFERENCES public.permission_targets(key),
  label text NOT NULL,
  description text,
  section_key text REFERENCES public.app_nav_sections(key),
  sort_order integer NOT NULL DEFAULT 0,
  icon_key text,
  is_active boolean NOT NULL DEFAULT true,
  is_assignable boolean NOT NULL DEFAULT true,
  show_in_navigation boolean NOT NULL DEFAULT true,
  min_nav_mode text NOT NULL CHECK (min_nav_mode IN ('view','edit','read')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.app_module_clients (
  module_key text NOT NULL REFERENCES public.app_modules(module_key),
  client_key text NOT NULL CHECK (client_key IN ('electron','pwa')),
  route_path text NOT NULL,
  nav_enabled boolean NOT NULL DEFAULT true,
  launch_mode text NOT NULL CHECK (launch_mode IN ('direct','router')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (module_key,client_key)
);
