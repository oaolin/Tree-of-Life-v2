import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const PROJECT_ORIGIN = "https://oaolin.github.io";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const expected = Deno.env.get("DISPATCH_SECRET") ?? "";
  const received = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!expected || received.length !== expected.length || received !== expected) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")!;
    const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")!;
    const subject = Deno.env.get("VAPID_SUBJECT")!;
    if (!service || !publicKey || !privateKey || !subject) throw new Error("Push server secrets are not configured");
    webpush.setVapidDetails(subject, publicKey, privateKey);
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: jobs, error: claimError } = await db.rpc("claim_life_event_reminders", { p_limit: 50 });
    if (claimError) throw claimError;
    let delivered = 0;
    let failed = 0;
    for (const job of jobs ?? []) {
      try {
        const [{ data: event, error: eventError }, { data: subscriptions, error: subscriptionError }] = await Promise.all([
          db.from("life_events").select("id,title,starts_at,location,status").eq("id", job.event_id).eq("owner_id", job.owner_id).maybeSingle(),
          db.from("life_push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", job.owner_id),
        ]);
        if (eventError) throw eventError;
        if (subscriptionError) throw subscriptionError;
        if (!event || event.status !== "scheduled") {
          await db.rpc("finish_life_event_reminder", { p_id: job.id, p_delivered: true, p_error: "Event no longer active" });
          continue;
        }
        if (!subscriptions?.length) throw new Error("No subscribed devices for this account");

        const when = new Intl.DateTimeFormat("zh-TW", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Taipei" }).format(new Date(event.starts_at));
        const prefix = job.kind === "previous_day" ? "明天的活動" : "你設定的提醒時間到了";
        const body = [prefix + " · " + when, event.location ? "地點：" + event.location : ""].filter(Boolean).join("\n");
        const payload = JSON.stringify({
          title: "活動提醒：" + event.title,
          body,
          icon: PROJECT_ORIGIN + "/Tree-of-Life-v2/assets/icon-192.png",
          badge: PROJECT_ORIGIN + "/Tree-of-Life-v2/assets/icon-192.png",
          tag: "life-event-" + event.id + "-" + job.kind,
          data: { url: PROJECT_ORIGIN + "/Tree-of-Life-v2/" },
        });
        let ok = false;
        const results = await Promise.allSettled(subscriptions.map(async (sub) => {
          try {
            await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 86400, urgency: "high" });
            ok = true;
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) await db.from("life_push_subscriptions").delete().eq("id", sub.id);
            throw error;
          }
        }));
        const failures = results.filter((result): result is PromiseRejectedResult => result.status === "rejected").map((result) => {
          const error = result.reason as { statusCode?: number; message?: string };
          return { statusCode: error?.statusCode ?? null, message: String(error?.message ?? "Push request failed").slice(0, 160) };
        });
        if (failures.length) console.error("push provider failures (no endpoints logged)", failures);
        if (!ok) throw new Error("Push service rejected all devices (" + failures.length + " failures; " + failures.map((failure) => failure.statusCode ? "HTTP " + failure.statusCode : failure.message).join(", ") + ")");
        delivered++;
        await db.rpc("finish_life_event_reminder", { p_id: job.id, p_delivered: true, p_error: failures.length ? failures.length + " device(s) unavailable" : "" });
      } catch (error) {
        failed++;
        console.error("reminder delivery failed", job.id, error);
        await db.rpc("finish_life_event_reminder", { p_id: job.id, p_delivered: false, p_error: String(error).slice(0, 500) });
      }
    }
    return new Response(JSON.stringify({ ok: true, claimed: jobs?.length ?? 0, delivered, failed }), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (error) {
    console.error("dispatch-reminders:", error);
    return new Response(JSON.stringify({ error: "Reminder dispatch failed" }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
