# ClaryNaturals

ClaryNaturals is an early-stage storefront project. The current application code is an Express API with PostgreSQL-backed authentication.

## Server setup

Requirements: Node.js and PostgreSQL.

1. Create a PostgreSQL database named `clarynaturals` (or choose another name and update `DATABASE_URL`).
2. Apply the initial schema from the repository root:

   ```sh
   psql "$DATABASE_URL" -f server/db/schema.sql
   ```

   PowerShell equivalent after setting `DATABASE_URL` in your environment:

   ```powershell
   psql $env:DATABASE_URL -f server/db/schema.sql
   ```

3. Copy `server/.env.example` to `server/.env` and set `DATABASE_URL` and `JWT_SECRET` to local values. Keep `.env` private; it is ignored by Git.
4. Install dependencies and start the API:

   ```sh
   cd server
   npm install
   npm run dev
   ```

The API listens on port `4000` by default. `GET /health` returns a basic health response. Set `CLIENT_ORIGIN` to the client app's origin when one is available.

## Current scope

The API currently includes registration, login, logout, and current-user routes under `/api/auth`. The client app, product catalog routes, seed data, and automated tests have not been added yet.
