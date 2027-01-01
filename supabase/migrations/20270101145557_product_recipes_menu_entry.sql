-- Product Recipes: its menu entry, for the web only. Who sees it follows the module's own permission.
insert into public.app_modules(module_key, target_key, label, description, section_key, sort_order, is_active, is_assignable, show_in_navigation, min_nav_mode)
values ('product-recipes', 'module:product-recipes', 'Product Recipes', 'The disclosed ingredient list of every product, and the list of ingredients behind it.', 'product-reference-master', 15, true, true, true, 'view');
insert into public.app_module_clients(module_key, client_key, route_path, launch_mode, nav_enabled)
values ('product-recipes', 'pwa', 'public/shared/product-recipes.html', 'direct', true);
