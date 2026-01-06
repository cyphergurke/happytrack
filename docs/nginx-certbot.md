# Nginx + Let's Encrypt (Certbot) für happytrack.cypherweb.dev

Kurzanleitung (auf dem Server ausführen):

1) DNS: Stelle sicher, dass `happytrack.cypherweb.dev` auf die Server-IP zeigt.

2) Kopiere die Nginx-Vorlage und aktiviere sie:

```bash
# im Projektordner
sudo cp nginx/happytrack.cypherweb.dev.conf /etc/nginx/sites-available/happytrack.cypherweb.dev
sudo ln -s /etc/nginx/sites-available/happytrack.cypherweb.dev /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

3) Falls nötig: Firewall-Regel

```bash
sudo ufw allow 'Nginx Full'
```

4) Certbot (beispiel mit dem mitgelieferten Skript):

```bash
# mach ausführbar falls nötig
chmod +x scripts/deploy-nginx-certbot.sh
# erstelle das Zertifikat (setze Email-Adresse):
sudo ./scripts/deploy-nginx-certbot.sh happytrack.cypherweb.dev you@beispiel.de
```

Das Skript installiert (sofern Paketmanager unterstützt) `nginx` und `certbot` und führt `certbot --nginx` aus, um das Zertifikat zu beziehen und HTTPS-Redirects zu konfigurieren.

5) Überprüfen und Testen:

```bash
# HTTPS prüfen
curl -vI https://happytrack.cypherweb.dev
# Erneuerungstestrun
sudo certbot renew --dry-run
```

Hinweise:
- Stelle sicher, dass deine Next.js-Anwendung auf `127.0.0.1:3000` läuft (oder passe die `proxy_pass`-Zieladresse in der Nginx-Vorlage an).
- Certbot legt in der Regel automatisch einen systemd-timer/cron für die Erneuerung an.
- Wenn `certbot --nginx` nicht verfügbar oder fehlschlägt, verwendet das Skript `--webroot` als Fallback (root: `/var/www/letsencrypt`).

PM2 (wenn du bereits PM2 nutzt) 🔧:
- Ich habe `ecosystem.config.js` in das Repo eingefügt; es startet `npm start` in Produktionsumgebung (`PORT=3000`).
- Das Setup-Skript versucht, `pm2` zu erkennen und die App mit `pm2 startOrReload ecosystem.config.js --env production` (oder `pm2 start`) neu zu laden. Dafür wird der ursprüngliche Benutzer (`SUDO_USER`) verwendet, falls du das Skript mit `sudo` ausführst.
- Wenn `ecosystem.config.js` fehlt, wird als Fallback `pm2 start npm --name happytrack -- start` im Projektverzeichnis verwendet.

Wenn du möchtest, kann ich auch eine systemd-Service-Unit für die Next.js-App hinzufügen oder die Konfiguration auf dein Deployment-Skript anpassen. ✅

Docker / Docker Compose

Wenn du die App lieber in Containern betreibst, habe ich ein Compose-Setup hinzugefügt (`docker-compose.yml`) mit den Diensten: `app` (Next.js), `nginx` (reverse proxy) und `certbot` (Let's Encrypt).

WICHTIG — System nginx vorhanden? (Option A)

Wenn auf dem Host bereits systemd-nginx läuft (häufig der Fall), dann startet das Setup‑Script automatisch nur den `app`-Container und bindet ihn an `127.0.0.1:3437:3000` (um Portkonflikte zu vermeiden). Kopiere anschließend das System‑nginx‑VHost aus `nginx/system/happytrack.cypherweb.dev.conf` nach `/etc/nginx/sites-available/` und lade nginx neu. Beispiel:

```bash
# Startet nur den App-Container (script erkennt system nginx automatisch):
chmod +x scripts/setup-docker.sh
sudo ./scripts/setup-docker.sh happytrack.cypherweb.dev you@beispiel.de --install-cron

# Dann auf dem Host (als root):
sudo cp nginx/system/happytrack.cypherweb.dev.conf /etc/nginx/sites-available/happytrack.cypherweb.dev
sudo ln -s /etc/nginx/sites-available/happytrack.cypherweb.dev /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# Danach: Zertifikat mit Certbot auf dem Host
sudo certbot --nginx -d happytrack.cypherweb.dev -m you@beispiel.de --agree-tos --no-eff-email
```

Wenn system nginx nicht vorhanden, läuft das ursprüngliche Docker‑Flow weiter (Docker‑nginx + certbot‑container). Das Setup‑Script versucht standardmäßig den Docker‑Flow, weicht aber automatisch aus, wenn es eine vorhandene systemd‑nginx Instanz erkennt.

Kurz: führe auf dem Server aus:

```bash
# mach das setup script ausführbar
chmod +x scripts/setup-docker.sh
# starte setup (Script entscheidet ob es nur den app Container oder den ganzen Stack startet)
sudo ./scripts/setup-docker.sh happytrack.cypherweb.dev you@beispiel.de --install-cron
```

Das Script baut das App-Image, startet die passenden Container und kümmert sich (je nach Situation) um die Zertifikatserstellung. Für Erneuerungen kannst du entweder den installierten Cron nutzen (optional) oder einen systemd-timer anlegen.

