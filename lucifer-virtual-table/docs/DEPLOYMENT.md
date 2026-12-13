# Развёртывание Lucifer Virtual Table

Подготовлен вариант для одного Linux-сервера: Caddy с HTTPS → Next.js → отдельная PostgreSQL 18. Наружу доступны только 80/443. Приложение и PostgreSQL не публикуют свои порты. Команды ниже выполняются в папке проекта на сервере с установленными Docker Engine и Compose v2.

Локальные проверки выполняются на standalone-сборке с PostgreSQL. Workflow `VTT release checks` запускает проверку Linux-контейнеров, HTTPS на `localhost` и восстановление логической копии в отдельную базу. Перед открытием сервера проверьте сертификат своего домена, доставку писем и общую партию с разных сетей.

## Подготовка

1. Направьте DNS A-запись домена на сервер. AAAA добавляйте только при работающем IPv6. Откройте TCP 80/443 и UDP 443. Защитите SSH отдельно.
2. Перенесите исходники проекта. Не копируйте `node_modules`, `.next`, `var`, `.env.local`, `work`, `outputs` и локальные секреты. Образы собираются на сервере.
3. Задайте домен, почту для сертификата и адрес отправителя писем игрокам:

```bash
cp .env.production.example .env.production
nano .env.production
```

```dotenv
DOMAIN=table.example.com
ACME_EMAIL=admin@example.com
SMTP_FROM=table@example.com
```

4. Создайте отдельные пароли администратора PostgreSQL и роли приложения. Подготовьте SMTP-адрес своего почтового провайдера:

```bash
umask 077
mkdir -p secrets
chmod 700 secrets
openssl rand -hex 32 > secrets/postgres-admin.txt
openssl rand -hex 32 > secrets/app-db.txt
touch secrets/smtp-url.txt
nano secrets/smtp-url.txt
chmod 444 secrets/postgres-admin.txt secrets/app-db.txt secrets/smtp-url.txt
```

В `smtp-url.txt` нужна одна строка с `smtps://` для TLS на порту 465 или `smtp://` для STARTTLS, обычно на порту 587. Если нужны логин и пароль, укажите их в URL и закодируйте специальные символы. При HTTPS приложение требует TLS для SMTP. Адрес `SMTP_FROM` должен быть разрешён почтовым провайдером.

Каталог `secrets/` с правами `700` защищает файлы на хосте. Режим `444` позволяет непривилегированным пользователям контейнеров прочитать только подключённые секреты. Каталог исключён из Docker build context и Git. Роль приложения `lvt_app` работает без SUPERUSER, CREATEDB и CREATEROLE.

## Запуск

```bash
docker compose --env-file .env.production -f compose.production.yaml config --quiet
docker compose --env-file .env.production -f compose.production.yaml up -d --build
docker compose --env-file .env.production -f compose.production.yaml ps
docker compose --env-file .env.production -f compose.production.yaml logs --tail=100 app caddy
curl --fail https://table.example.com/api/health
```

Caddy получает и продлевает TLS-сертификат. Secure cookie включена; внешний origin задан через `PUBLIC_APP_URL`. Caddy перезаписывает адрес клиента перед приложением. Конфигурация рассчитана на прямой доступ к Caddy: при добавлении CDN настройки доверенных прокси нужно пересмотреть.

SSE-поток комнаты не буферизуется прокси. Для игры в разных браузерах войдите в аккаунты, сохраните общую кампанию и используйте приглашение. Независимые демо по корневому адресу не синхронизируются.

В серверном Compose включено подтверждение почты. Проверьте регистрацию, доставку письма, подтверждение адреса и ссылку для восстановления пароля. Ссылки одноразовые. Смена пароля через восстановление завершает все сессии. При переносе старой базы пользователи подтверждают адрес при следующем входе, сохраняя свои аккаунты и кампании. Обычный запуск Windows допускает вход без SMTP.

## Обновление

Сначала сделайте резервную копию. Затем перенесите новые исходники и повторите `up -d --build`. Миграции применяются приложением перед запуском под блокировкой PostgreSQL. Не редактируйте уже применённые SQL-миграции. Скрипт создания роли PostgreSQL выполняется только при первом создании пустого volume: изменение файла пароля не меняет пароль существующей роли.

## Резервная копия

В БД находятся кампании, аккаунты, история, сессии и загруженные карты. Встроенные модели/текстуры входят в исходники. Для логической копии:

```bash
mkdir -p backups
docker compose --env-file .env.production -f compose.production.yaml exec -T db pg_dump -U postgres -Fc lucifer_vtt > backups/lucifer-vtt.dump
```

Храните копии отдельно от сервера с ограниченным доступом. Файл содержит личные данные и сессии. Восстанавливайте копию в пустую базу с владельцем `lvt_app`:

```bash
docker compose --env-file .env.production -f compose.production.yaml exec -T db createdb -U postgres -O lvt_app lucifer_vtt_restore
docker compose --env-file .env.production -f compose.production.yaml exec -T db pg_restore -U postgres --no-owner --role=lvt_app --exit-on-error --single-transaction -d lucifer_vtt_restore < backups/lucifer-vtt.dump
```

Подключите отдельный тестовый экземпляр к `lucifer_vtt_restore` и проверьте кампании и загруженные карты перед переключением рабочего сервера. Для отката версии приложения нужна совместимость с уже применённой схемой.

Для переноса локальной базы Windows используйте клиентские утилиты PostgreSQL 18 или новее. Создайте `pg_dump` базы `lucifer_vtt` на 127.0.0.1:55432 и восстановите копию в отдельную серверную БД указанным выше способом. Формат `pg_dump` обеспечивает перенос между ОС. Пароли и данные исходного кластера находятся в локальных игнорируемых файлах.

Документация используемых компонентов: [Compose production](https://docs.docker.com/compose/how-tos/production/), [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/), [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).
