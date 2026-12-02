# Put the CHC Employee Calendar online with Railway

This guide deploys the existing CHC Employee Sign-Out Calendar as a **private-login website** using Railway. It does **not** use Microsoft 365. The application uses one SQLite database shared by all signed-in employees.

## Before starting

- A Railway account at https://railway.com/
- A GitHub account at https://github.com/ (for the simplest dashboard-based deployment)
- The files in this folder
- A strong, private password. The example password `216` is intentionally provided for local testing, but is not safe for an internet-facing system. You may keep the shared username `chc`.

**Important:** Keep the GitHub repository private. Do not put your live password inside files committed to GitHub. Set it in Railway's **Variables** tab instead.

## 1 — Upload the website to a private GitHub repository

1. Log into GitHub, choose **New repository**, name it `chc-employee-calendar`, and select **Private**.
2. Create the repository.
3. Select **Add file → Upload files**. Drag/upload the *contents* of this `chc-signout` directory (not the original ZIP file). `Dockerfile`, `server.js`, `package.json`, `employees.json`, and `public/` must be in the repository's top-level directory.
4. Commit the files. Do not upload a `.env` file, the `data` directory, or any database files.

## 2 — Create the Railway service

1. Log into Railway at https://railway.com/ and open the dashboard.
2. Choose **New Project → Deploy from GitHub repo**.
3. Connect GitHub if prompted, and select your private `chc-employee-calendar` repository.
4. Railway should find the included `Dockerfile` and build the application automatically.
5. In the service's **Variables** tab, add the following:

| Variable | Value |
| --- | --- |
| `CHC_USERNAME` | `chc` |
| `CHC_PASSWORD` | A strong password you choose and keep private |
| `CHC_SECURE_COOKIES` | `true` |
| `DATA_DIR` | `/data` |
| `NODE_ENV` | `production` |

The app's internal port is `3000`, but Railway will pass the correct `PORT` variable if required. Do not hardcode an external port.

## 3 — Attach persistent storage (essential)

1. In the Railway project canvas, right-click or select **New → Volume** and attach it to the CHC application service.
2. Set the **mount path to `/data`** exactly.
3. Keep one running application replica, in one region, using this same volume.
4. Review and deploy the staged changes if prompted.

**Never skip the volume.** Without it, the SQLite database can be lost on a redeploy. This app automatically creates its database at `/data/chc-signouts.sqlite` on first launch.

## 4 — Publish an HTTPS URL

1. Open your service **Settings → Networking → Public Networking**.
2. Select **Generate Domain**.
3. Railway supplies an HTTPS address ending in `.up.railway.app`.
4. Open that URL in a private/incognito browser window. It should show the CHC login screen.
5. Log in using username `chc` and the password you set in the Railway Variables tab.

To use an address like `calendar.yourcompany.com` later, choose **Add Custom Domain** and follow Railway's instructions for the `CNAME` and `TXT` DNS records. Railway manages TLS certificates.

## 5 — Verify the shared calendar and database

1. On Computer A: log in, create a sample **Job** sign-out for one employee.
2. On Computer B or a phone: log in using the same shared account. Verify the entry appears.
3. Sign out of the site, refresh, and verify the login is required again.
4. Mark the sample entry returned (or delete it), and verify the change appears on both devices.
5. In Railway, restart/redeploy the app and verify the sign-out record is still present. This confirms the persistent volume is attached.

## 6 — Turn on backups before staff begin using it

Open the Railway application's **Backups** tab and enable **Daily** scheduled backups for the attached volume. Railway's backup feature supports SQLite data on volumes; check Railway's current pricing and retention policies. For extra safety, periodically export a CSV from the app and keep an independent copy (CSV does not replace a complete database backup).

## Security and operating notes

- Anyone with the shared username/password can edit or delete all records. This is the current design, not individual employee authentication.
- A three-digit password such as `216` is easy to guess. **Use a longer password when the site is on the public internet.** Do not send passwords in public chat or email threads.
- Use only your Railway HTTPS domain, not an unencrypted `http://` domain.
- The app stores records in SQLite on the mounted `/data` volume. If you delete the volume, you delete the shared calendar's database.
- Do not increase the instance count above one with this SQLite setup.
- Costs depend on the selected Railway plan and usage.

## Official documentation

- Quick start: https://docs.railway.com/quick-start
- Attach a volume: https://docs.railway.com/volumes
- Domains and HTTPS: https://docs.railway.com/networking/domains/working-with-domains
- Scheduled backups: https://docs.railway.com/volumes/backups
- Pricing: https://docs.railway.com/pricing/plans
