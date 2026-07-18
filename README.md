# Дальневосточный Сувенир

Интернет-магазин и B2B-платформа: публичный каталог, корзина и заказы, кабинеты магазинов, менеджеров, производства и администратора.

## Состав проекта

- `frontend/` — Nuxt 3, Vue 3, Pinia, Tailwind CSS, PWA;
- `backend/` — NestJS, TypeORM, PostgreSQL, JWT, S3-совместимое хранилище;
- `deploy/` — production Compose, Nginx, SSL, резервное копирование;
- `docs/` — архитектура, безопасность и инструкции эксплуатации.

Redis сейчас не используется и не требуется.

## Требования

- Node.js 24 LTS;
- npm 10+;
- PostgreSQL 16;
- Docker Engine и Compose plugin — для production-развёртывания.

## Локальный запуск

Установите зависимости:

```bash
cd backend
npm ci

cd ../frontend
npm ci
```

Создайте корневой `.env`:

```bash
cp .env.example .env
```

Перед запуском задайте как минимум корректные `POSTGRES_*` и `JWT_SECRET`. Для локальной пустой базы допустимо `TYPEORM_SYNCHRONIZE=true`; в production эта настройка должна быть `false`.

Запуск в двух терминалах:

```bash
cd backend
npm run start:dev
```

```bash
cd frontend
npm run dev
```

- магазин: `http://localhost:3000`;
- API: `http://localhost:4000`;
- проверка API: `http://localhost:4000/health/ready`.

В Windows можно использовать `start-local-dev.bat`.

## Проверки

Из корня проекта:

```bash
npm run build
npm run lint
npm run format:check
```

Автоматические тесты пока не настроены.

## Production

Примеры переменных находятся в `deploy/env`. Базовая команда запуска:

```bash
cd deploy
docker compose -f docker-compose.prod.yml up -d --build
```

Перед первым запуском обязательно:

1. заменить все `CHANGE_ME_*`;
2. указать домен в конфигурации Nginx и frontend env;
3. выпустить SSL-сертификат по инструкции;
4. решить и проверить миграцию схемы PostgreSQL;
5. оставить demo-seed и очистку старых складов выключенными;
6. настроить и проверить восстановление резервной копии.

Подробности: [карта документации](docs/README.md), [production runbook](docs/PRODUCTION_RUNBOOK.md) и [security guide](docs/SECURITY.md).
