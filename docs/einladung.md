# Einladung: E-Mail-Vorlage

Vorlage für die Einladungsmail an ein Familienmitglied. Nur Platzhalter; die ausgefüllten Mails
gehören nicht ins Repo (persönliche Daten, Passwörter). Vor dem Versand ersetzen:

- `{VORNAME}`: Vorname, wie die Person angesprochen wird
- `{LINK}`: die Adresse des Familienbuchs nach dem Deployment (nicht localhost)
- `{BENUTZERNAME}`: Login aus `user-list`
- `{PASSWORT}`: Startpasswort, das der Admin selbst setzt (siehe `docs/operations.md`, Accounts)
- `{ABSENDER}`: wer einlädt

Der Server ist nur über Tailscale erreichbar: Vor dieser Mail bekommt die Person die
Tailscale-Freigabe des Servers (siehe `docs/operations.md`, Hosting).

---

**Betreff:** Unser Familienbuch – dein Zugang

Hallo {VORNAME},

unser Stammbaum hat jetzt ein eigenes Zuhause: ein privates Familienbuch, in das nur wir als
Familie hineinkommen.

**So kommst du hinein**

Das Familienbuch ist nicht öffentlich im Internet, sondern nur über die App „Tailscale“
erreichbar. Deshalb einmalig vorab:

1. Installiere „Tailscale“ auf jedem Gerät, mit dem du hineinwillst (Handy, Tablet, Computer;
   kostenlos im App Store, bei Google Play oder auf tailscale.com/download).
2. Du bekommst von Tailscale eine eigene Mail mit einer Einladung. Nimm sie an und melde dich
   dabei mit deinem Google-, Microsoft- oder Apple-Konto an. Danach läuft die App einfach im
   Hintergrund; sie muss eingeschaltet sein, wenn du das Familienbuch öffnest.

Dann:

3. Öffne {LINK}
4. Melde dich an mit
   Benutzername: {BENUTZERNAME}
   Passwort: {PASSWORT}
5. Bitte ändere das Passwort gleich nach dem ersten Anmelden: oben rechts „Meine Seiten“ →
   „Mein Konto“.

**Was du dort findest**

- **Start:** die Familie auf einen Blick, mit den nächsten Geburtstagen und Gedenktagen.
- **Stammbaum:** beginnt bei dir. Klick eine Person an und du siehst, wie ihr verwandt seid.
  Oben kannst du zwischen „Baum“ und „Lupe“ wechseln.
- **Personen:** alle auf einer Seite, einfach losschreiben, die Liste sucht mit. Dazu die Bilder.
- **Gedenktage:** Geburtstage, Hochzeitstage und Todestage der nächsten Monate.
- **Familie in Zahlen:** wann wir geboren wurden, wie alt wir wurden, Namen, Berufe, Orte.

**Du weißt etwas, das fehlt oder nicht stimmt?**

Gern! Öffne die Person, klick auf „In webtrees öffnen“ und trag es dort ein. Im Familienbuch steht
nur, was mindestens einmal belegt ist, nichts ist erfunden. Deshalb sind Änderungen Vorschläge:
Ein Administrator prüft sie regelmäßig und arbeitet sie mit Quelle ein; deine Angabe zählt dabei
selbst als Quelle. Bis dahin steht bei der Person „Deine Änderung wird geprüft“. Fotos und Dokumente kannst du dort ebenfalls hochladen.

Bei Fragen melde dich einfach bei mir.

Liebe Grüße
{ABSENDER}
