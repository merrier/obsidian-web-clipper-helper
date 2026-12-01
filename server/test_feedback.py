import smtplib
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from feedback import submit


class FeedbackDeliveryTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = str(Path(temp.name) / "feedback.sqlite3")
        self.config = {"FEEDBACK_FROM_EMAIL": "verified@example.com",
                       "FEEDBACK_TO_EMAIL": "owner@example.com"}
        self.payload = {"id": str(uuid4()), "body": "line 1\nline 2", "contact": "",
                        "to": "untrusted@example.com"}
        self.messages = []

    def post(self, send=None):
        return submit(self.payload, self.config, self.db, send or self.messages.append, "local")

    def test_accept_once_and_ignore_client_destination(self):
        self.assertEqual(self.post(), (200, "sent"))
        self.assertEqual(self.post(), (200, "sent"))
        self.assertEqual(len(self.messages), 1)
        self.assertEqual(self.messages[0]["To"], "owner@example.com")
        self.payload["body"] = "different"
        self.assertEqual(self.post(), (409, "conflict"))

    def test_mail_includes_public_diagnostics_and_user_reply_address(self):
        self.payload.update(contact="reader@example.com", diagnostics={
            "version": "1.1.0", "userAgent": "TestBrowser/1", "language": "zh-CN",
            "enhancement": "wechat / enabled / active", "pageUrl": "private-page"})
        self.assertEqual(self.post(), (200, "sent"))
        mail = self.messages[0]
        self.assertEqual(mail["Reply-To"], "reader@example.com")
        self.assertEqual(mail["To"], "owner@example.com")
        content = mail.get_content()
        for line in ("Extension version: 1.1.0", "User-Agent: TestBrowser/1",
                     "UI language: zh-CN", "Site enhancement: wechat / enabled / active"):
            self.assertIn(line, content)
        self.assertNotIn("private-page", content)

    def test_unknown_delivery_is_not_retried(self):
        def unknown(_):
            raise smtplib.SMTPServerDisconnected()
        self.assertEqual(self.post(unknown), (202, "pending"))
        self.assertEqual(self.post(), (202, "pending"))
        self.assertFalse(self.messages)

    def test_config_and_contact_validation(self):
        self.config["FEEDBACK_TO_EMAIL"] = ""
        self.assertEqual(self.post(), (503, "configuration"))
        self.payload["contact"] = "unusable"
        self.assertEqual(self.post(), (400, "invalid"))
        self.assertFalse(self.messages)
