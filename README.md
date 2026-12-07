# MileStone

MileStone is a thesis-planning web app for graduate students. It provides account access, calendar planning, milestone and task tracking, thesis progress views, a personal workspace, and a searchable catalog of campus resources.

## Implemented Features

- **Accounts:** Users can sign up and log in. Signup always creates a student account; the server sets the role. The browser only clears its signed-in state and redirects after the server confirms logout.
- **Schedule Planner:** Create, edit, and delete calendar events in Month and Week views.
- **Thesis Milestones and Tasks:** Set a final deadline, manage dated milestones and their tasks, and update task completion.
- **Progress:** View overall thesis progress, milestone status, and task deadlines.
- **Dashboard Quick Tasks:** Review milestone tasks and mark them complete from the Dashboard.
- **Workspace:** Organize notes, folders, and file uploads; download files and manage folder contents.
- **Resource Support:** Browse and search the Resource Support and All Resources pages. Their catalog is bundled with the frontend; there is no server-side resource API.

## Tech Stack

- Node.js 18.18 or newer
- Express 4
- Prisma 6
- MySQL on TiDB Cloud
- Multer for file uploads
- Plain HTML, CSS, and JavaScript for the frontend

## Local Setup

1. Clone the repository and enter its folder:
   ```sh
   git clone <repository-url>
   cd MileStone
   ```
2. Install dependencies:
   ```sh
   npm install
   ```
3. Copy `.env.example` to `.env`. For example:
   ```powershell
   Copy-Item .env.example .env
   ```
   On macOS or Linux, use `cp .env.example .env`.
4. Ask the team for the `DATABASE_URL` privately and set it in `.env`. Do not put database credentials in source files or messages that are not private.
5. Generate the Prisma Client:
   ```sh
   npx prisma generate
   ```
6. Start the server:
   ```sh
   npm start
   ```
   The server defaults to port 3000. Check the database connection with `GET /api/health`; a healthy response includes `{"status":"ok","userCount":N}`.

## Database Migrations

Apply committed migrations with:

```sh
npx prisma migrate deploy
```

Use `migrate deploy`, not `migrate dev`: the shared TiDB setup does not support the temporary shadow-database workflow used by `migrate dev`. Because the development database is shared, one person should apply pending migrations after telling the team. Do not independently apply schema changes to the shared database.

## Available Scripts

- `npm start` — start the Express server.
- `npm run dev` — start the server with Node.js watch mode.
- `npm run lint` — run ESLint across the repository.
- `npm run postinstall` — generate the Prisma Client; npm runs this lifecycle script after installation.
- `npm run db:migrate` — apply committed migrations with `prisma migrate deploy`.
- `npm run db:seed` — add development demo data.
- `npm test` — run the Node.js test suite.

## Testing and Lint

Run the test suite and linter with:

```sh
npm test
npm run lint
```

Database-backed API tests use uniquely named throwaway users in the shared database and clean them up afterward. Ensure the shared development database is configured and available before running them. Workspace upload tests transfer large files and can take longer or time out on a slow connection.

## Security

- `.env` is ignored by Git. Never commit credentials or share them outside a private channel.
- Passwords are stored as bcrypt hashes.
- Workspace uploads are stored in database rows. Files are limited to 5 MiB each and 50 MiB per user; downloads are served as attachments only to the file's owner.
- Logout removes the browser's signed-in state only after the server confirms the logout request.

## Known Limitations

- Workspace upload data is stored in the database, with a 5 MiB per-file limit and 50 MiB per-user quota.
- Workspace upload tests send large payloads and may time out on a slow connection.
- `npm audit` reports four high-severity advisories in the Prisma 6 CLI dependency tree. Addressing them requires upgrading to Prisma 7.
- Resource pages use a bundled frontend catalog rather than a server-side resource API.

## Documentation

- [Database setup](docs/database-setup.md)
- [UML diagrams](docs/uml/)
- [AI design review](docs/ai-design-review.md)

## AI Usage Disclosure

GitHub Copilot Agent Mode was used to propose and generate parts of MileStone, including database and backend work. The team reviewed the generated work and verified the database design and implementation; see the [AI design review](docs/ai-design-review.md) for details.
