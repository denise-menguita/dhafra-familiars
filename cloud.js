/* The publishable key is intended for browser use. Never put a secret/service-role key here. */
const SUPABASE_URL = "https://nvydalabctncnavpjmxe.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_CpsYfXSORXTYTrk9XOlstQ_JFNMCh8K";
window.DHAFRA_CLOUD = window.supabase && SUPABASE_URL.startsWith("https://") && !SUPABASE_PUBLISHABLE_KEY.startsWith("YOUR_")
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;
