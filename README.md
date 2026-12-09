# ClaryNaturals

ClaryNaturals is an early-stage skincare and haircare storefront. The `client/` directory contains a responsive, static storefront prototype; `server/` contains an Express API with PostgreSQL-backed authentication.

## Storefront preview

Open `client/index.html` in a browser to preview the storefront. Product filters, sorting, and the shopping bag work in the browser; product data and imagery are illustrative demo content. Checkout, account sign-in, newsletter signup, and the backend product catalog are not connected yet.

## Server setup

Requirements: Node.js and PostgreSQL.

1. Create a PostgreSQL database named `clarynaturals` (or choose another name and update `DATABASE_URL`).
2. Copy `server/.env.example` to `server/.env` and set `DATABASE_URL` and `JWT_SECRET` to local values. Keep `.env` private; it is ignored by Git.
3. Install dependencies and run the versioned migrations and demo seed data:

   ```sh
   cd server
   npm install
   npm run db:migrate
   npm run db:seed
   ```

   `npm run db:migrate` applies each numbered SQL file in `server/db/migrations/` once, recording it in `schema_migrations`. Each migration runs in a transaction. To add a schema change, create the next numbered SQL file rather than editing an already-applied migration.

   `npm run db:seed` is safe to rerun. It inserts the Face Care, Hair Care, and Body Care categories plus three clearly labeled demo products. Replace demo copy, ingredients, prices, stock, and images with approved catalog data before launch.
4. Start the API:

   ```sh
   npm run dev
   ```

   Run this from `server/`, where dependencies were installed in step 3.

The API listens on port `4000` by default. `GET /health` returns a basic health response. Set `CLIENT_ORIGIN` to the client app's origin when one is available. `server/db/schema.sql` remains a reference snapshot of the initial database schema; use the migration command to set up and update databases.

## API scope

The API currently includes registration, login, logout, and current-user routes under `/api/auth`. Product catalog routes have not been added yet. The seed records are demo content, not approved product listings.
