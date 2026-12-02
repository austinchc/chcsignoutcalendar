# CHC Employee Sign-Out Calendar

A password-protected internal website for Construction Hardware Co. **No Microsoft 365 connection or account is needed.** Employees who know the shared sign-in can open the same calendar from any browser, create entries, edit or delete entries, and mark employees returned.

## Login

The supplied initial credentials are:

- **Username:** `chc`
- **Password:** `216`

The username/password are checked **on the server**, not embedded into the public website's HTML or JavaScript. For an internet-facing deployment, **change `216` to a strong password** using `CHC_PASSWORD` before publishing; this three-digit password is trivially guessable. Because there is only one shared login, all authenticated users have the same edit/delete permissions. HTTPS is essential.

## Features

- Shared daily, weekly, and monthly calendar with automatic updates every 30 seconds while open.
- Search/filter by employee and category.
- **Five categories:** Job, WFH, Personal, Vacation, Other.
- **29 employees** preloaded from `employees.json`.
- Date ranges (Vacation/WFH can span multiple days); all-day and timed entries.
- Optional job site / location and notes.
- Mark returned / undo, edit, delete.
- CSV download for the currently selected month.
- Shared SQLite database stored on the server (not in browser local storage).

## Run locally

Requires **Node.js 22.16+** (Node.js 24 recommended). No npm packages to install.

```bash
cd chc-signout
npm start
```

Open `http://localhost:3000`. The first launch automatically creates `data/chc-signouts.sqlite`.

Change the login with environment variables before launching:

```bash
CHC_USERNAME=chc CHC_PASSWORD='your-new-long-password' npm start
```

On Windows PowerShell:

```powershell
$env:CHC_USERNAME="chc"
$env:CHC_PASSWORD="your-new-long-password"
node server.js
```

## Host as a website

**This is a server-backed web application.** It must be hosted on a service supporting a running Node.js process and **persistent disk storage**. Uploading only `index.html` to a static-site host (e.g., GitHub Pages) will not provide secure login or shared records.

Option A — Deploy with Docker on a VPS or a Node/Docker hosting platform:

1. Upload this entire project or push it to a private Git repository.
2. Build the included `Dockerfile` (Node 24 is provided).
3. Set environment variables `CHC_USERNAME=chc`, `CHC_PASSWORD=<strong private password>`, `CHC_SECURE_COOKIES=true`, and `DATA_DIR=/data`. (Production mode also enables Secure cookies by default unless explicitly disabled.)
4. Attach a **persistent storage volume** mounted at `/data`. Do not rely on the container's temporary filesystem; otherwise sign-outs disappear after a redeploy.
5. Expose container port `3000` through the host's HTTPS domain or reverse proxy (e.g. `calendar.yourcompany.com`).
6. Run **one application instance** against this SQLite database. Configure regular backup of `/data/chc-signouts.sqlite` (and WAL files, if present; prefer SQLite's backup API).

Option B — Local Docker Compose for testing:

```bash
docker compose up --build -d
```

Then visit `http://localhost:3000`. Compose includes a named persistent volume. It defaults to non-secure cookies for local HTTP. For a production deployment behind HTTPS set `CHC_SECURE_COOKIES=true`.

For a hosted domain, configure TLS/HTTPS at your reverse proxy or hosting provider. The included Node server provides HTTP internally and expects the host to handle HTTPS. If you set `CHC_SECURE_COOKIES=true` without accessing the website via HTTPS, browser login may appear to fail because the secure cookie will not be sent.

**Important:** SQLite storage is local to the server or mounted volume, so avoid serverless/static hosting and environments that automatically lose local files. Back up before major changes.

## Customize employees

Edit `employees.json`, then restart the server. Existing calendar entries keep their original employee names; existing entries for removed employees remain in history, but they will not be available to select for a new entry.

## Data handling & limitations

- One shared account, not per-employee identities. No per-person audit log or permission separation.
- All signed-in users can edit, delete, and export any record.
- Sign-outs and sessions are stored in the same SQLite file. Browser session duration is 12 hours.
- Date and time display assumes **America/Los_Angeles (Pacific Time)**.
- Marking an entry "returned" sets its status but does not remove it from historical calendar days.
- For more granular authorization, audit records, or SSO, further engineering would be needed.
