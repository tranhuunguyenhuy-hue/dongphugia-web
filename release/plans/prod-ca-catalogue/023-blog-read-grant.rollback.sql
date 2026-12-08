DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$REVOKE SELECT ("id", "title", "slug", "excerpt", "content", "category_id", "thumbnail_url", "cover_image_url", "reading_time", "status", "published_at", "author_name") ON dpg_app."blog_posts" FROM "dpg_public_catalogue";
REVOKE SELECT ("id", "name", "slug", "is_active") ON dpg_app."blog_categories" FROM "dpg_public_catalogue";
$b$;
END $tm$;
