This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

---

## Deployment: Nginx + Let's Encrypt (Certbot) ⚙️🔒

Ich habe eine Nginx-Vorlage und ein Setup-Skript hinzugefügt: `nginx/happytrack.cypherweb.dev.conf` und `scripts/deploy-nginx-certbot.sh`.

Kurzschritte (auf dem Server ausführen):

1. Prüfe, dass die DNS-A-Record von `happytrack.cypherweb.dev` auf die Server-IP zeigt.
2. Kopiere die Nginx-Vorlage nach `/etc/nginx/sites-available/` und aktiviere sie:

```bash
sudo cp nginx/happytrack.cypherweb.dev.conf /etc/nginx/sites-available/happytrack.cypherweb.dev
sudo ln -s /etc/nginx/sites-available/happytrack.cypherweb.dev /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

3. Führe das Setup-Skript aus (setzt Email/Domain):

```bash
chmod +x scripts/deploy-nginx-certbot.sh
sudo ./scripts/deploy-nginx-certbot.sh happytrack.cypherweb.dev you@beispiel.de
```

4. Prüfen:

```bash
curl -vI https://happytrack.cypherweb.dev
sudo certbot renew --dry-run
```

Weitere Details findest du in `docs/nginx-certbot.md`.

Wenn du PM2 nutzt (wie du erwähnt hast), habe ich `ecosystem.config.js` ins Repo gelegt. Das Setup-Skript prüft auf `pm2` und wird versuchen, die App nach Deployment automatisch zu (re)starten; alternativ kannst du manuell starten mit:

```bash
# im Projektverzeichnis
pm2 startOrReload ecosystem.config.js --env production
pm2 save
```

Alternativ: Docker Compose (neu)

Wenn du alles als Container betreiben möchtest, kannst du `docker-compose.yml` und das Setup-Skript `scripts/setup-docker.sh` nutzen. Kurz:

```bash
chmod +x scripts/setup-docker.sh
sudo ./scripts/setup-docker.sh happytrack.cypherweb.dev you@beispiel.de --install-cron
```

Hinweis: Wenn systemd‑nginx bereits auf dem Host läuft, erkennt das Setup‑Skript das und startet nur den `app` Container, gebunden an `127.0.0.1:3437:3000`, damit es keine Portkonflikte gibt. Kopiere dann `nginx/system/happytrack.cypherweb.dev.conf` in `/etc/nginx/sites-available/` und hole das Zertifikat auf dem Host mit `certbot --nginx`.

Das Skript baut das Image, startet die passenden Dienste (je nach Situation) und kümmert sich um die Zertifikatserstellung.


