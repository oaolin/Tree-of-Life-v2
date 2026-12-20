import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set(["https://oaolin.github.io"]);
const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : "https://oaolin.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = corsHeaders(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST" || (origin && !allowedOrigins.has(origin))) {
    return new Response(JSON.stringify({ error: "Not allowed" }), { status: 403, headers: { ...headers, "Content-Type": "application/json" } });
  }

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!anon || !service || !token) throw new Error("Missing authenticated session");

    const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers: { ...headers, "Content-Type": "application/json" } });

    const body = await req.json();
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    if (body.action === "status") {
      const endpoint = body.endpoint;
      if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
        return new Response(JSON.stringify({ error: "Invalid endpoint" }), { status: 400, headers: { ...headers, "Content-Type": "application/json" } });
      }
      const { data, error } = await admin.from("life_push_subscriptions").select("id").eq("user_id", user.id).eq("endpoint", endpoint).maybeSingle();
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true, subscribed: !!data }), { status: 200, headers: { ...headers, "Content-Type": "application/json" } });
    } else if (body.action === "subscribe") {
      const sub = body.subscription;
      if (!sub || typeof sub.endpoint !== "string" || !sub.endpoint.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth) {
        return new Response(JSON.stringify({ error: "Invalid push subscription" }), { status: 400, headers: { ...headers, "Content-Type": "application/json" } });
      }
      const { error } = await admin.from("life_push_subscriptions").upsert({
        user_id: user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth,
        user_agent: String(body.userAgent ?? "").slice(0, 300), updated_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });
      if (error) throw error;
    } else if (body.action === "unsubscribe") {
      const endpoint = body.endpoint;
      if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
        return new Response(JSON.stringify({ error: "Invalid endpoint" }), { status: 400, headers: { ...headers, "Content-Type": "application/json" } });
      }
      const { error } = await admin.from("life_push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", endpoint);
      if (error) throw error;
    } else {
      return new Response(JSON.stringify({ error: "Unsupported action" }), { status: 400, headers: { ...headers, "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...headers, "Content-Type": "application/json" } });
  } catch (error) {
    console.error("push-api:", error);
    return new Response(JSON.stringify({ error: "Push subscription operation failed" }), { status: 500, headers: { ...headers, "Content-Type": "application/json" } });
  }
});
