UPDATE public.ccshau_menu_items AS item
SET label_en = 'ERP Login',
    label_hi = 'ईआरपी लॉगिन',
    href = 'https://hauiums.in/',
    page_id = NULL,
    open_in_new_tab = true
FROM public.ccshau_menus AS menu
WHERE item.menu_id = menu.id
  AND menu.location = 'quick_links'
  AND item.parent_id IS NULL
  AND lower(trim(item.label_en)) = 'e-governance';
