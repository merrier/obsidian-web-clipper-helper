"""Obsidian Web Clipper Helper feedback endpoint (Python standard library)."""
import hashlib
import json
import os
from pathlib import Path
import re
import smtplib
import sqlite3
import ssl
import time
from contextlib import closing
from email.message import EmailMessage
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from uuid import UUID

EMAIL = re.compile(r"[^\s@<>(),;:\\\"\[\]]+@(?:[\w-]+\.)+[\w-]+", re.ASCII)
PHONE = re.compile(r"[+]?[0-9() .-]{5,30}")
APP = "Obsidian Web Clipper Helper"


def submit(payload, config, db_path, send, source):
    if not isinstance(payload, dict):
        return 400, "invalid"
    key, body, contact = (payload.get(k, "") for k in ("id", "body", "contact"))
    if not all(isinstance(v, str) for v in (key, body, contact)):
        return 400, "invalid"
    try:
        if str(UUID(key)) != key:
            return 400, "invalid"
    except ValueError:
        return 400, "invalid"
    contact = contact.strip()
    if "\r" in contact or "\n" in contact:
        return 400, "invalid"
    if not body.strip() or len(body) > 5000 or len(contact) > 254:
        return 400, "invalid"
    reply = bool(EMAIL.fullmatch(contact))
    if contact and not (reply or (PHONE.fullmatch(contact) and
                                 5 <= sum(c.isdigit() for c in contact) <= 15)):
        return 400, "invalid"
    diagnostics = payload.get("diagnostics", {})
    if not isinstance(diagnostics, dict):
        return 400, "invalid"
    diagnostic_lines = []
    for field, label, limit in (("version", "Extension version", 64), ("userAgent", "User-Agent", 1024),
                                ("language", "UI language", 64), ("enhancement", "Site enhancement", 128)):
        value = diagnostics.get(field, "")
        if not isinstance(value, str) or len(value) > limit or (value and not value.isprintable()):
            return 400, "invalid"
        if value:
            diagnostic_lines.append(f"{label}: {value}")
    for k in ("FEEDBACK_TO_EMAIL", "FEEDBACK_FROM_EMAIL"):
        if not EMAIL.fullmatch(config.get(k, "")):
            return 503, "configuration"

    digest = hashlib.sha256(json.dumps([body, contact] + diagnostic_lines).encode()).hexdigest()
    with closing(sqlite3.connect(db_path, timeout=10)) as db:
        db.execute("CREATE TABLE IF NOT EXISTS feedback "
                   "(id TEXT PRIMARY KEY, digest TEXT, status TEXT, source TEXT, created INTEGER)")
        db.execute("BEGIN IMMEDIATE")
        existing = db.execute("SELECT digest,status FROM feedback WHERE id=?", (key,)).fetchone()
        if existing:
            if digest != existing[0]:
                return 409, "conflict"
            if existing[1] == "sent":
                return 200, "sent"
            if existing[1] == "pending":
                return 202, "pending"
        now = int(time.time())
        count = db.execute("SELECT count(*) FROM feedback WHERE source=? AND created>?",
                           (source, now - 600)).fetchone()[0]
        if not existing and count >= 5:
            return 429, "rate"
        db.execute("INSERT OR REPLACE INTO feedback VALUES (?,?,?,?,?)",
                   (key, digest, "pending", source, now))
        db.commit()

        msg = EmailMessage()
        msg["Subject"] = f"{APP} feedback #{key}"
        msg["From"], msg["To"] = config["FEEDBACK_FROM_EMAIL"], config["FEEDBACK_TO_EMAIL"]
        if reply:
            msg["Reply-To"] = contact
        parts = [body]
        if contact:
            parts.append("Contact: " + contact)
        if diagnostic_lines:
            parts.append("Diagnostics\n" + "\n".join(diagnostic_lines))
        msg.set_content("\n\n".join(parts))
        try:
            send(msg)
        except smtplib.SMTPResponseException:
            status = "failed"
        except smtplib.SMTPRecipientsRefused:
            status = "failed"
        except (OSError, smtplib.SMTPException):
            # A disconnect after DATA can hide acceptance. Keep the reservation.
            return 202, "pending"
        else:
            status = "sent"
        db.execute("UPDATE feedback SET status=? WHERE id=?", (status, key))
        db.commit()
        return (200, "sent") if status == "sent" else (502, "failed")


def smtp_send(msg):
    try:
        smtp = smtplib.SMTP_SSL(os.environ["SMTP_HOST"], int(os.getenv("SMTP_PORT", "465")),
                                context=ssl.create_default_context(), timeout=15)
    except OSError as error:
        raise smtplib.SMTPConnectError(421, b"Cannot reach mail service") from error
    try:
        try:
            smtp.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        except (OSError, smtplib.SMTPException) as error:
            raise smtplib.SMTPConnectError(421, b"Mail login failed") from error
        smtp.send_message(msg)
    finally:
        smtp.close()


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, code):
        self.send_response(status)
        if self.headers.get("Origin") in self.server.origins:
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"status": code}).encode())

    def allowed(self):
        return self.path == "/feedback" and self.headers.get("Origin") in self.server.origins

    def do_OPTIONS(self):
        self.respond(200, "ok") if self.allowed() else self.respond(403, "forbidden")

    def do_POST(self):
        if not self.allowed():
            return self.respond(403, "forbidden")
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 32768:
                return self.respond(413, "invalid")
            payload = json.loads(self.rfile.read(size))
        except (ValueError, UnicodeError):
            return self.respond(400, "invalid")
        try:
            source = self.client_address[0]
            if source == "127.0.0.1" and self.server.config.get("FEEDBACK_TRUST_LOCAL_PROXY") == "1":
                source = self.headers.get("X-Real-IP") or source
            result = submit(payload, self.server.config, self.server.db_path,
                            self.server.send_mail, source)
        except (sqlite3.Error, KeyError):
            result = 503, "configuration"
        self.respond(*result)


def make_server(config, send=smtp_send, port=0):
    server = ThreadingHTTPServer((config.get("BIND_HOST", "127.0.0.1"), port), Handler)
    server.config = config
    server.db_path = config.get("FEEDBACK_DB", "feedback.sqlite3")
    server.origins = set(config.get("FEEDBACK_ORIGINS", "").split(","))
    server.send_mail = send
    return server


if __name__ == "__main__":
    defaults = json.loads(Path(__file__).with_name("feedback-config.json").read_text())
    config = {**defaults, **os.environ}
    for name in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "FEEDBACK_FROM_EMAIL", "FEEDBACK_TO_EMAIL"):
        if not config.get(name):
            raise SystemExit(f"Missing server configuration: {name}")
    make_server(config, port=int(config.get("PORT", "8080"))).serve_forever()
