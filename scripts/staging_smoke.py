#!/usr/bin/env python3
"""Create disposable fixtures and exercise the local isolated staging stack.
Usage: python3 scripts/staging_smoke.py /absolute/path/to/isolated.env [--project library-phase71-RUN]
Never use this fixture provisioner against development or production infrastructure.
"""
import argparse
import json
import re
import secrets
import subprocess
import time
import urllib.parse
import urllib.request
import urllib.error
from pathlib import Path

args = argparse.ArgumentParser(description=__doc__)
args.add_argument("env_file")
args.add_argument("--project", default="library-phase71", help="isolated staging Compose project")
options = args.parse_args()
compose = ["docker", "compose", "--env-file", options.env_file, "-p", options.project, "-f", "compose.staging.yaml"]
address = subprocess.check_output(compose + ["port", "frontend", "80"], text=True, timeout=10).strip()
if not re.fullmatch(r"127\.0\.0\.1:[0-9]+", address):
    raise RuntimeError("Expected the staging frontend on a loopback port")
base = "http://" + address

def call(method, path, data=None, token=None, expected=200):
    headers = {"Content-Type": "application/json"}
    if token: headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(base + path, data=None if data is None else json.dumps(data).encode(), headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            status, body = response.status, response.read()
    except urllib.error.HTTPError as error:
        status, body = error.code, error.read()
    assert status == expected, (method, path, status, expected)
    return json.loads(body) if body and body[:1] in (b"{", b"[") else body

def sql(statement):
    return subprocess.run(compose + ["exec", "-T", "db", "psql", "-U", "library_user", "-d", "library_db", "-v", "ON_ERROR_STOP=1", "-At"], input=statement, text=True, capture_output=True, check=True, timeout=20).stdout.strip()

def mailbox(path):
    output = subprocess.check_output(compose + [
        "exec", "-T", "mailpit", "wget", "-qO-", "http://127.0.0.1:8025/api/v1/" + path
    ], timeout=5)
    return json.loads(output)

def verification_token(email):
    search = "search?" + urllib.parse.urlencode({"query": "to:" + email})
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        for message in mailbox(search)["messages"]:
            if (message["Subject"] == "Verify your Athenaeum email"
                    and any(recipient["Address"] == email for recipient in message["To"])):
                body = mailbox("message/" + message["ID"])["Text"]
                for line in body.splitlines():
                    link = re.fullmatch(re.escape(base) + r"/#verify=([A-Za-z0-9_-]{43})", line.strip())
                    if link:
                        return link.group(1)
                raise RuntimeError("Verification email lacks a valid link to the staging frontend")
        time.sleep(0.5)
    raise TimeoutError("Staging verification email did not arrive")

smtp_host = subprocess.check_output(compose + ["exec", "-T", "api", "printenv", "SPRING_MAIL_HOST"],
                                    text=True, timeout=10).strip()
if smtp_host != "mailpit":
    raise RuntimeError("The staging API must deliver mail to its Mailpit container")
assert call("GET", "/actuator/health")["status"] == "UP"
call("GET", "/actuator/env", expected=404)
call("GET", "/api/members", expected=401)
run = secrets.token_hex(6)
password = secrets.token_urlsafe(24)
staff_email = "staff-" + run + "@staging.example"
member_email = "reader-" + run + "@staging.example"
for email in (staff_email, member_email):
    call("POST", "/api/auth/register", {"email": email}, expected=202)
    call("POST", "/api/auth/login", {"email": email, "password": password}, expected=401)
    verified = call("POST", "/api/auth/verify", {
        "token": verification_token(email), "fullName": "Staging Reader", "password": password
    })
    assert verified["status"] == "ACTIVE", "Expected a newly verified account"
# Deliberate fixture-only role provisioning, confined to the named isolated stack.
sql("UPDATE app_users SET role='LIBRARIAN', token_version=md5(random()::text) WHERE email='" + staff_email + "';")
staff = call("POST", "/api/auth/login", {"email": staff_email, "password": password})["accessToken"]
member = call("POST", "/api/auth/login", {"email": member_email, "password": password})["accessToken"]
call("GET", "/api/members", token=member, expected=403)
member_id = call("GET", "/api/me/bookshelf", token=member)["memberId"]
book_data = {"title": "Staging Circulation " + run, "author": "QA", "publicationYear": 2026, "initialCopies": 2, "category": "Verification"}
book = call("POST", "/api/books", book_data, staff, 201)
book_data["title"] += " Revised"
call("PUT", "/api/books/" + str(book["id"]), book_data, staff)
assert any(b["id"] == book["id"] for b in call("GET", "/api/books?category=Verification"))
loan = call("POST", "/api/loans", {"bookId": book["id"], "memberId": member_id}, staff, 201)
call("POST", "/api/me/loans/" + str(loan["id"]) + "/renew", token=member)
sql("UPDATE loans SET borrowed_on=current_date-20, due_on=current_date-6 WHERE id=" + str(loan["id"]) + ";")
call("POST", "/api/me/loans/" + str(loan["id"]) + "/renew", token=member, expected=409)
returned = call("POST", "/api/loans/" + str(loan["id"]) + "/return", token=staff)
assert float(returned["fineAmount"]) == 3.0
paid = call("POST", "/api/loans/" + str(loan["id"]) + "/fine/pay", {"note": "Staging verification"}, staff)
assert paid["fineStatus"] == "PAID"
loan2 = call("POST", "/api/loans", {"bookId": book["id"], "memberId": member_id}, staff, 201)
sql("UPDATE loans SET borrowed_on=current_date-20, due_on=current_date-6 WHERE id=" + str(loan2["id"]) + ";")
call("POST", "/api/loans/" + str(loan2["id"]) + "/return", token=staff)
waived = call("POST", "/api/loans/" + str(loan2["id"]) + "/fine/waive", {"note": "Staging waiver verification"}, staff)
assert waived["fineStatus"] == "WAIVED"
assert call("GET", "/api/books/" + str(book["id"]))["availableCopies"] == 2
fixtures = {"staffEmail": staff_email, "memberEmail": member_email, "password": password, "bookId": book["id"], "memberId": member_id}
p = Path("/tmp") / (options.project + "-browser-fixtures.json")
p.touch(mode=0o600, exist_ok=True)
p.chmod(0o600)
p.write_text(json.dumps(fixtures))
print("PASS: production-profile health, proxy, registration/login, RBAC, book create/edit/filter, checkout/return, member renewal, overdue rejection, fine payment/waiver, multi-copy inventory")
