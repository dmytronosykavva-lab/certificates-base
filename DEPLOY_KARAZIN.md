# Інструкція розгортання «Реєстру виданих документів про освіту» на сервері ХНУ імені В. Н. Каразіна

Цей посібник описує розгортання повної платформи (Frontend + Node.js API + SQLite `node:sqlite`) у Docker на Linux-сервері університету під доменом `certs.karazin.ua`.

---

## 1. Мінімальні вимоги до сервера
* **ОС:** Ubuntu 22.04 / 24.04 LTS або Debian 12+
* **ПЗ:** Docker Engine 24+, Docker Compose v2 (`docker compose`), Nginx, Certbot
* **Порти:** зовні відкриті лише `80` та `443` (Nginx); Node.js API слухає виключно на `127.0.0.1:3001`

---

## 2. Клонування та підготовка `.env`
```bash
git clone https://github.com/dmytronosykavva-lab/certificates-base.git /opt/certificates-base
cd /opt/certificates-base

cp .env.example .env
```

Згенеруйте криптостійкий ключ сесій (`SESSION_SECRET` — не менше 64 hex-символів):
```bash
openssl rand -hex 32
```

Відредагуйте `.env`:
```env
PORT=3001
NODE_ENV=production
SESSION_SECRET=<вставте_згенерований_ключ_openssl>
CORS_ORIGIN=https://certs.karazin.ua
DB_PATH=/app/server/data/registry.db
UPLOADS_DIR=/app/server/uploads
TRUST_PROXY=true

ADMIN_USERNAME=admin
ADMIN_PASSWORD=
ADMIN_FULL_NAME=Адміністратор реєстру ХНУ
```

Створіть теки персистентного збереження бази даних та забезпечте права для користувача контейнера (`uid 1000`, `node`):
```bash
mkdir -p ./data/sqlite ./data/uploads
chown -R 1000:1000 ./data
```

---

## 3. Збірка, запуск контейнера та початкова міграція
```bash
docker compose up -d --build
```

Виконайте ідемпотентну міграцію наявних 167 структурованих записів і 82 Excel-реєстрів у SQLite:
```bash
docker compose exec app node server/dist/scripts/migrate-existing.js
```

Створіть першого суперадміністратора (якщо `ADMIN_PASSWORD` у `.env` порожній, у консоль буде виведено одноразовий згенерований пароль):
```bash
docker compose exec app node server/dist/scripts/seed-admin.js
```

Перевірте працездатність локально на сервері:
```bash
curl -s http://127.0.0.1:3001/api/health
```

---

## 4. Конфігурація Nginx + HTTPS (`certs.karazin.ua`)
Створіть `/etc/nginx/sites-available/certs.karazin.ua`:

```nginx
server {
    listen 80;
    server_name certs.karazin.ua;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name certs.karazin.ua;

    # Сертифікати Let's Encrypt (або корпоративні сертифікати ХНУ)
    ssl_certificate     /etc/letsencrypt/live/certs.karazin.ua/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/certs.karazin.ua/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;

    client_max_body_size 20m;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_read_timeout 60s;
        proxy_send_timeout 60s;
    }
}
```

Увімкніть сайт та випустіть сертифікат:
```bash
ln -s /etc/nginx/sites-available/certs.karazin.ua /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d certs.karazin.ua
```

> Примітка: у production-режимі Express самостійно віддає статичні файли `dist/` і забезпечує SPA fallback для прямих переходів на `/admin` або `/?cert=...`.

---

## 5. Резервне копіювання та оновлення
* **Онлайн-бекап через адмінку:** суперадміністратор може у будь-який момент завантажити консистентну копію SQLite через `GET /api/admin/backup?format=sqlite` (використовується нативний онлайн-механізм `node:sqlite` `backup()`).
* **Плановий cron-бекап на сервері:** щоденно копіюйте `/opt/certificates-base/data/sqlite` за допомогою `sqlite3` або REST-бекапу на зовнішнє сховище.
* **Оновлення коду:**
  ```bash
  cd /opt/certificates-base
  git pull origin main
  docker compose up -d --build
  ```
