-- 部署前請先在 Supabase Vault 建立名稱為 life-tree-dispatch-secret 的秘密，
-- 其值必須與 Edge Function 的 DISPATCH_SECRET 相同。
-- 本腳本可在 Supabase SQL Editor 執行；如排程已存在，先取消舊排程再重跑。
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault with schema vault;

select cron.schedule(
  'life-tree-dispatch-reminders',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://caytntujwpcwopbrszxn.supabase.co/functions/v1/dispatch-reminders',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'life-tree-dispatch-secret'),
        'Content-Type', 'application/json'
      ),
      body := '{}'::jsonb
    );
  $job$
)
where not exists (select 1 from cron.job where jobname = 'life-tree-dispatch-reminders');
