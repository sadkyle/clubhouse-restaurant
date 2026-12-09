(function () {
  const c = window.WINEMENU_CONFIG;
  // One client for the winemenu schema. Menu wines are a view over Inventory products.
  window.sb = window.supabase.createClient(c.supabaseUrl, c.publishableKey, {
    db: { schema: c.schema },
    auth: { persistSession: true, autoRefreshToken: true }
  });
})();
