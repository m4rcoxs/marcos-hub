-- Programa los check-ins diarios desde Supabase (SQL Editor).
--
-- Cada 10 minutos Supabase llama a la app; la app decide, en tu hora local,
-- si toca enviar el check-in de la mañana o el de la noche (y solo lo envía
-- una vez al día). Por eso no hay que tocar nada con el cambio de hora.
--
-- Antes de ejecutarlo, sustituye:
--   TU-APP.vercel.app  → el dominio de tu proyecto en Vercel
--   TU_CRON_SECRET     → el mismo valor que la variable CRON_SECRET en Vercel

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'hub-checkins',
  '*/10 * * * *',
  $$
  select net.http_post(
    url     := 'https://TU-APP.vercel.app/api/cron/tick',
    headers := '{"Authorization": "Bearer TU_CRON_SECRET"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- Para comprobarlo:   select * from cron.job;
-- Para quitarlo:      select cron.unschedule('hub-checkins');
