import "server-only";
import { createClient } from "@supabase/supabase-js";

// Service key stays on the server; pages only ever receive the rows they render.
export const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!, {
  auth: { persistSession: false },
});
