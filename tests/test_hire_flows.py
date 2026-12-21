"""Browser tests for the private app and customer quote site, backed by an in-memory Worker."""
import base64
import json
import os
from pathlib import Path
import subprocess
import unittest
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
APP = "https://app.kmlminiloaders.com.au"
QUOTES = "https://quotes.kmlminiloaders.com.au"
CUSTOMER = "Synthetic Hire Customer"
EMAIL = "hirer@example.invalid"


class HireFlows(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.addClassCleanup(cls.playwright.stop)
        cls.browser = cls.playwright.chromium.launch(
            executable_path=os.environ.get("KML_CHROMIUM_PATH"),
            args=["--host-resolver-rules=MAP * ~NOTFOUND"],
        )
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        command = ["node", "tests/support/worker_bridge.mjs"]
        if self._testMethodName.startswith("test_cashier"):
            command.extend(["--scoped-staff", "--cashier"])
            if self._testMethodName.endswith("locked"):
                command.append("--locked")
        if self._testMethodName.startswith(("test_quote_first", "test_cashier_quote_")):
            command.append("--quote-first")
        if self._testMethodName in ("test_collection_lab", "test_owner_rehearsal", "test_booking_and_finance_staff_have_separate_workspaces", "test_business_settings_sync_after_explicit_publication"):
            command.append("--scoped-staff")
        if self._testMethodName == "test_business_settings_sync_after_explicit_publication":
            command.append("--shared-settings")
        if self._testMethodName == "test_dry_hire_collection_and_return_after_forced_session_expiry":
            command.append("--excess-review")
        if self._testMethodName == "test_invoice_retry_and_cash_receipt_have_real_pdf_attachments":
            command.append("--billing-corrections")
        self.worker = subprocess.Popen(
            command,
            cwd=ROOT, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        )
        self.addCleanup(self.close_worker)
        self.assertEqual(json.loads(self.worker.stdout.readline()), {"ready": True})
        self.dialogs = []
        self.errors = []
        self.blocked_urls = []
        self.addCleanup(self.assert_isolated)

    def close_worker(self):
        self.worker.stdin.close()
        try:
            self.worker.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.worker.kill()
            self.worker.wait()
        self.worker.stdout.close()

    def command(self, operation, **params):
        self.worker.stdin.write(json.dumps({"operation": operation, **params}) + "\n")
        self.worker.stdin.flush()
        line = self.worker.stdout.readline()
        if not line:
            raise AssertionError("The isolated Worker stopped responding")
        response = json.loads(line)
        if "error" in response:
            raise AssertionError(response["error"])
        return response["result"]

    def assert_isolated(self):
        self.assertEqual(self.errors, [])
        self.assertEqual(self.blocked_urls, [])
        self.assertEqual(self.command("unexpected"), [])

    def new_page(self, *, width=390, session="valid"):
        context = self.browser.new_context(
            viewport={"width": width, "height": 844},
            is_mobile=width < 1024, has_touch=width < 1024,
            timezone_id="Australia/Perth", service_workers="block",
        )
        self.addCleanup(context.close)
        access = {"session": session}

        def dispatch(route):
            request = route.request
            parts = urlsplit(request.url)
            if f"{parts.scheme}://{parts.netloc}" not in (APP, QUOTES):
                self.blocked_urls.append(request.url)
                route.abort()
                return
            if access.get("offline"):
                route.abort("internetdisconnected")
                return
            options = {
                "method": request.method,
                "headers": request.all_headers(),
                "session": access["session"],
            }
            if options["headers"].get("content-type") == "image/jpeg":
                options["bodyBase64"] = base64.b64encode(request.post_data_buffer).decode()
            else:
                options["body"] = request.post_data
            result = self.command("request", url=request.url, options=options)
            body = base64.b64decode(result["body"]) if result["isPhoto"] else result["body"]
            route.fulfill(status=result["status"], headers=result["headers"], body=body)

        context.route("**/*", dispatch)
        page = context.new_page()
        page.set_default_timeout(8000)
        page.on("pageerror", lambda error: self.errors.append(str(error)))
        page.on("dialog", self.accept_dialog)
        return page, access

    def accept_dialog(self, dialog):
        self.dialogs.append(dialog.message)
        if dialog.type == "prompt":
            value = "Cash" if "Payment method" in dialog.message else dialog.default_value
            dialog.accept(value)
        else:
            dialog.accept()

    def open_staff_app(self, **options):
        page, access = self.new_page(**options)
        response = page.goto(APP + "/")
        self.assertEqual(response.status, 200)
        self.wait_for_sync(page)
        return page, access

    def wait_for_sync(self, page):
        expect(page.locator("#ledgerBanner")).to_contain_text("Cloud synced", timeout=9000)

    @staticmethod
    def go(page, view):
        page.locator(f"button[data-view={view}]").click()

    @staticmethod
    def fill(page, **fields):
        for field, value in fields.items():
            page.locator("#" + field).fill(value)

    def create_job(self, page, *, dry=False, days="1", attachment_values=(), email="", save_customer=False):
        self.go(page, "newjob")
        page.locator("#hireType").select_option("dry" if dry else "wet")
        self.fill(page, customer=CUSTOMER)
        if email:
            self.fill(page, jobEmail=email)
        if save_customer:
            page.get_by_role("button", name="Save details to Customers").click()
            expect(page.locator("#jobCustomerLinkStatus")).to_contain_text(CUSTOMER)
        if dry:
            page.locator("#days").select_option(days)
            for value in attachment_values:
                page.locator(f'input[name="jAttachmentPick"][value="{value}"]').check()
        page.get_by_role("button", name="Save job").click()
        expect(page.locator("#jobsTable")).to_contain_text(CUSTOMER)
        self.wait_for_sync(page)
        return self.json_api("/api/ledger")["record"]["jobs"][0]["id"]

    def json_api(self, path):
        result = self.command("request", url=APP + path, options={})
        self.assertEqual(result["status"], 200)
        return json.loads(result["body"])

    def choose_handover(self, page, job_id):
        self.go(page, "dryhire")
        page.locator("#dhJob").select_option(job_id)

    @staticmethod
    def choose_dummy_photo(page, group):
        png = page.evaluate("""() => {
            const canvas = document.createElement('canvas');
            canvas.width = 32;
            canvas.height = 24;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = 'teal';
            ctx.fillRect(0, 0, 32, 24);
            return canvas.toDataURL().split(',')[1];
        }""")
        group.locator("input").set_input_files({
            "name": "synthetic-photo.png", "mimeType": "image/png", "buffer": base64.b64decode(png),
        })

    def test_private_photos_sync_between_phone_and_tablet_after_session_expiry(self):
        phone, access = self.open_staff_app(width=320)
        job_id = self.create_job(phone, dry=True)
        self.choose_handover(phone, job_id)
        before = phone.locator("#hirePrivatePhotos details").filter(has_text="Before hire")
        before.locator("summary").click()
        self.choose_dummy_photo(phone, before)
        access["session"] = "expired"
        before.get_by_role("button", name="Save photo").click()
        expect(before.get_by_role("status")).to_contain_text("Reconnect in a new tab")
        access["session"] = "valid"
        before.get_by_role("button", name="Save photo").click()
        expect(before.get_by_role("status")).to_contain_text("Photo saved to the cloud")
        self.assertEqual(phone.evaluate("document.documentElement.scrollWidth"), 320)

        tablet, _ = self.open_staff_app(width=768)
        self.choose_handover(tablet, job_id)
        before = tablet.locator("#hirePrivatePhotos details").filter(has_text="Before hire")
        before.locator("summary").click()
        link = before.get_by_role("link", name="View photo", exact=False)
        expect(link).to_have_count(1)
        self.assertTrue(link.get_attribute("href").startswith(f"/api/photos/before/{job_id}/"))
        with tablet.context.expect_page() as preview:
            link.click()
        expect(preview.value.locator("img")).to_be_visible()
        self.assertEqual(preview.value.locator("img").evaluate("image => image.naturalWidth"), 32)

        after = tablet.locator("#hirePrivatePhotos details").filter(has_text="After hire")
        after.locator("summary").click()
        self.choose_dummy_photo(tablet, after)
        after.get_by_role("button", name="Save photo").click()
        expect(after.get_by_role("status")).to_contain_text("Photo saved to the cloud")
        self.assertEqual(tablet.evaluate("document.documentElement.scrollWidth"), 768)
        self.assertEqual(len(self.json_api(f"/api/photos/after/{job_id}")["photos"]), 1)
        self.assertEqual(self.command("outbox"), [])

    def test_private_customer_photo_controls_only_appear_for_assigned_staff(self):
        owner, _ = self.open_staff_app(width=768, session="owner")
        self.create_job(owner, dry=True, save_customer=True)
        self.go(owner, "customers")
        owner.locator("#customerRegisterResults").get_by_role("button", name=CUSTOMER, exact=False).click()
        photos = owner.locator("#customerPrivatePhotos")
        licence = photos.locator("details").filter(has_text="Driver licence")
        licence.locator("summary").click()
        self.choose_dummy_photo(owner, licence)
        licence.get_by_role("button", name="Save photo").click()
        expect(licence.get_by_role("status")).to_contain_text("Photo saved to the cloud")
        expect(photos.get_by_text("Vehicle registration")).to_be_visible()

        staff, _ = self.open_staff_app()
        self.go(staff, "customers")
        staff.locator("#customerRegisterResults").get_by_role("button", name=CUSTOMER, exact=False).click()
        expect(staff.locator("#customerHistory")).to_be_visible()
        expect(staff.locator("#customerPrivatePhotos")).to_be_hidden()
        self.assertEqual(self.command("outbox"), [])

    def assert_customer_downloads(self, page, documents):
        self.go(page, "customers")
        page.locator("#customerRegisterResults").get_by_role("button", name=CUSTOMER, exact=False).click()
        for button, filename in documents:
            with page.expect_download() as info:
                page.locator("#customerJobHistory").get_by_role("button", name=button, exact=True).click()
            self.assertEqual(info.value.suggested_filename, filename)
            self.assertTrue(Path(info.value.path()).read_bytes().startswith(b"%PDF"))

    def test_access_denies_an_expired_session_and_login_survives_refresh(self):
        page, access = self.new_page(session="expired")
        self.assertEqual(page.goto(APP + "/").status, 401)
        access["session"] = "valid"
        self.assertEqual(page.reload().status, 200)
        self.wait_for_sync(page)
        self.assertEqual(page.reload().status, 200)
        self.wait_for_sync(page)

    def test_collection_lab(self):
        for scenario in ("partial", "full", ""):
            with self.subTest(scenario=scenario):
                self.exercise_lab(scenario)

    def exercise_lab(self, scenario):
        url = APP + "/collection-test/" + (scenario + "/" if scenario else "")
        page, _ = self.new_page()
        for session in ("none", "expired", "other"):
            self.assertEqual(self.command("request", url=url, options={"session": session})["status"], 403)
        for path in ("ledger", "invoices", "receipts", "signed-handovers/TEST-ONLY-67/send",
                     "hire-drafts/another", "quotes"):
            self.assertEqual(self.command("request", url=url+"api/"+path, options={
                "method": "POST", "headers": {"Origin": APP}, "body": "{}"})["status"], 403)
        page.goto(url, timeout=20000)
        expect(page.locator("#testBanner")).to_contain_text("TEST ONLY")
        expect(page.locator("#dhSigner")).to_be_visible(timeout=20000)
        for field in ("dhTermsAgree", "dhConfirmed", "dhAgree"):
            page.locator("#"+field).check()
        expect(page.locator("#dhMissing")).to_contain_text("All checks complete")
        pad = page.locator("#dhPad")
        pad.scroll_into_view_if_needed()
        rect = pad.bounding_box()
        page.mouse.move(rect["x"]+20, rect["y"]+25)
        page.mouse.down()
        page.mouse.move(rect["x"]+95, rect["y"]+60, steps=6)
        page.mouse.up()
        page.get_by_role("button", name="Save progress", exact=True).click()
        expect(page.locator("#dhEvidence")).to_contain_text("saved securely")
        context = page.context
        page.close()
        page = context.new_page()
        page.on("dialog", self.accept_dialog)
        page.goto(url, timeout=20000)
        expect(page.locator("#dhSignStatus")).to_contain_text("Signature restored")
        for field in ("dhTermsAgree", "dhConfirmed", "dhAgree"):
            expect(page.locator("#"+field)).to_be_checked()
        page.get_by_role("button", name="Record collection").click()
        expect(page.locator("#releaseStatus")).to_contain_text("Collection recorded successfully")
        owner, _ = self.new_page(session="owner")
        owner.goto(url, timeout=20000)
        expect(owner.locator("#dhSummary")).to_contain_text("out")
        owner.get_by_role("button", name="2. Collection").click()
        with owner.expect_download(timeout=8000) as download:
            owner.get_by_role("button", name="Download signed collection PDF").click()
        data = download.value.path().read_bytes()
        document = self.command("pdf-text", pdf=base64.b64encode(data).decode())
        self.assertIn("TEST ONLY - NO LEGAL EFFECT", document)
        self.assertIn("Synthetic hirer", document)
        self.assertIn("\x95 The hire period", document)  # Helvetica WinAnsi bullet
        partial = scenario == "partial"
        retained = 200 if partial else 0
        refund = (500 if scenario else 0) - retained
        notes = "Cleaning $25, fuel $25, damage $50, excess $100" if partial else "Clean and full"
        page.get_by_role("button", name="3. Return").click()
        self.fill(page, dhBack="2026-12-20T08:00", dhEnd="108" if partial else "106",
                  dhRefund=str(refund), dhRetained=str(retained), dhNotesBack=notes)
        conditions = page.locator('input[name^="inspect-back-"][value="OK"]')
        expect(conditions).to_have_count(8)
        for item in conditions.all():
            item.check()
        if partial:
            page.locator('input[name="inspect-back-0"][value="Issue"]').check()
            page.locator("#dhStage3 .inspectionNote").first.fill("Synthetic scratch")
        for item in page.locator("#dhChecksBack input").all():
            item.check()
        expect(page.locator("#dhCloudStatus")).to_have_text("Draft saved to cloud.")
        page.get_by_role("button", name="Record return").click()
        expect(page.locator("#dhSummary")).to_contain_text("returned")
        owner.reload()
        for device in (owner, page):
            expect(device.locator("#dhSummary")).to_contain_text("returned")
            device.get_by_role("button", name="3. Return").click()
            with device.expect_download(timeout=8000) as download:
                device.get_by_role("button", name="Download return inspection PDF").click()
            data = download.value.path().read_bytes()
            report = self.command("pdf-text", pdf=base64.b64encode(data).decode())
            self.assertEqual(report.count("Completed - "), 6)
            self.assertIn(": Issue - Synthetic scratch" if partial else ": OK", report)
            for field in ("TEST ONLY - NO LEGAL EFFECT", notes, "Trailer inspected",
                          "Hours used: " + ("8" if partial else "6"),
                          "Excess hours: " + ("2" if partial else "0"),
                          "Proposed excess charge: $" + ("100" if partial else "0") + ".00",
                          f"Bond refunded: ${refund}.00", f"Bond retained: ${retained}.00",
                          "Balance still held: $0.00"):
                self.assertIn(field, report)
        self.assertEqual(self.json_api("/api/ledger")["record"]["jobs"], [])
        self.assertEqual(self.command("outbox"), [])
        self.assert_isolated()
        owner.context.close()
        context.close()

    def test_owner_rehearsal(self):
        page, access = self.open_staff_app(session="owner")
        page.get_by_role("link", name="Signature rehearsal · TEST ONLY").click()
        expect(page.locator("#dhSigner")).to_have_value("KML TEST ONLY")
        for name in ("dhConfirmed", "dhTermsAgree", "dhAgree"):
            page.locator("#"+name).check()
        canvas = page.locator("#dhPad")
        canvas.scroll_into_view_if_needed()
        b = canvas.bounding_box()
        page.mouse.move(b["x"]+25,b["y"]+25)
        page.mouse.down()
        page.mouse.move(b["x"]+83,b["y"]+80, steps=6)
        page.mouse.up()
        page.locator("#save").click(timeout=3500)
        expect(page.locator("#dhEvidence")).to_contain_text("saved securely")
        ink = canvas.evaluate("c=>c.toDataURL()")
        context=page.context
        page.close()
        page=context.new_page()
        page.goto(APP+"/")
        page.get_by_role("link", name="Signature rehearsal · TEST ONLY").click()
        expect(page.locator("#dhSignStatus")).to_contain_text("Signature restored")
        self.assertEqual(page.evaluate("evidence.original"),ink)
        for name in ("dhConfirmed", "dhTermsAgree", "dhAgree"):
            expect(page.locator("#"+name)).to_be_checked()
        self.assertEqual(page.locator("#recordCollection").count(),0)
        page.on("dialog",self.accept_dialog)
        page.locator("#clear").click()
        expect(page.locator("#dhEvidence")).to_contain_text("Signatory progress saved")
        page.reload()
        expect(page.locator("#dhConfirmed")).to_be_enabled()
        expect(page.locator("#dhSignStatus")).to_have_text("Not signed")
        self.assertEqual(self.command("outbox"),[])

    def test_booking_and_finance_staff_have_separate_workspaces(self):
        booking, shared_device = self.open_staff_app()
        expect(booking.locator('button[data-view="invoices"]')).to_be_hidden()
        expect(booking.locator('button[data-view="expenses"]')).to_be_hidden()
        job = self.create_job(booking, dry=True, email=EMAIL)
        expect(booking.locator("#jobsTable").get_by_role("button", name="Mark paid")).to_have_count(0)
        self.choose_handover(booking, job)
        self.fill(booking, dhOut="2026-12-05T09:15")
        expect(booking.locator("#dhCloudStatus")).to_contain_text("Checklist synced.")

        finance, _ = self.open_staff_app(width=768, session="other")
        expect(finance.locator('button[data-view="newjob"]')).to_be_hidden()
        expect(finance.locator('button[data-view="customers"]')).to_be_hidden()
        self.go(finance, "settings")
        self.fill(finance, invABN="00000000000", invAccountName="Synthetic account", invBSB="000000",
                  invAccount="00000000")
        finance.get_by_role("button", name="Save invoice details").click()
        self.go(finance, "jobs")
        expect(finance.locator("#jobsTable").get_by_role("button", name="Edit", exact=True)).to_have_count(0)
        finance.get_by_role("button", name="Invoice", exact=True).click()
        finance.locator("#invSend").click()
        invoice = finance.locator("#invoiceTable tr").filter(has_text="INV-0001")
        expect(invoice).to_contain_text("Sent")
        [email] = self.command("outbox")
        self.assertEqual(email["to"], [EMAIL])
        self.assertIn("Pickup:", email["text"])
        self.assertIn("Return due:", email["text"])

        shared_device["session"] = "other"
        self.assertEqual(booking.reload().status, 200)
        self.wait_for_sync(booking)
        expect(booking.locator('button[data-view="dryhire"]')).to_be_hidden()
        expect(booking.locator('button[data-view="invoices"]')).to_be_visible()
        settings_key = booking.evaluate("KEY")
        self.assertIn("_finance_", settings_key)
        self.assertEqual(booking.evaluate("db.handover"), None)
        shared_device["session"] = "valid"
        self.assertEqual(booking.reload().status, 200)
        self.wait_for_sync(booking)
        expect(booking.locator('button[data-view="invoices"]')).to_be_hidden()
        self.choose_handover(booking, job)
        expect(booking.locator("#dhOut")).to_have_value("2026-12-05T09:15")

    def set_required_bond(self, page, amount):
        self.go(page, "settings")
        self.fill(page, setDryBond=amount)
        page.get_by_role("button", name="Save rates & settings").click()

    def test_quote_first_revision_and_alert(self):
        page, _ = self.open_staff_app(width=390)
        create = page.get_by_role("button", name="＋ New Quote", exact=True)
        for width in (320, 390, 820, 1280):
            page.set_viewport_size({"width": width, "height": 844})
            for view in ("dashboard", "jobs"):
                self.go(page, view)
                expect(create).to_have_count(1)
                expect(create).to_be_in_viewport(ratio=1)
        page.set_viewport_size({"width": 390, "height": 844})
        create.click()
        expect(page.locator("#quoteForm")).to_be_visible()
        page.evaluate("""() => {
            window.tones = 0;
            const start = OscillatorNode.prototype.start;
            OscillatorNode.prototype.start = function(...args){ window.tones++; return start.apply(this,args) };
        }""")
        page.locator("#soundControl").click()
        expect(page.locator("#soundControl")).to_have_text("Mute acceptance sound")
        page.locator("#qType").select_option("dry")
        self.fill(page, qDate="2030-01-15", qCustomer=CUSTOMER, qEmail=EMAIL, qDescription="Synthetic hire")
        page.locator('input[name="qAttachmentPick"][value="0"]').check()
        page.locator('input[name="qAttachmentPick"][value="3"]').check()
        expect(page.locator("#qTotal")).to_have_text("$445.00")
        page.get_by_role("button", name="Save quote").click()
        page.get_by_role("button", name="Send quote").click()
        page.get_by_role("button", name="Resend quote").click()
        expect(page.get_by_role("button", name="Edit quote")).to_be_visible()
        page.get_by_role("button", name="Edit quote").click()
        page.locator("dialog").get_by_label("1 day dry hire ($)", exact=True).fill("280")
        page.get_by_label("Refundable bond ($)", exact=True).last.fill("125")
        page.get_by_role("button", name="Save revision").click()
        expect(page.locator("#quotesTable")).to_contain_text("Replaced")
        page.get_by_role("button", name="Send quote").click()
        expect(page.locator("#quotesTable")).to_contain_text("Sent")
        messages = self.command("outbox")
        self.assertEqual(len(messages), 3)
        links = [next(x for x in m["text"].split() if x.startswith(QUOTES + "/q/")) for m in messages]
        self.assertEqual(links[0], links[1])
        self.assertNotEqual(links[0], links[2])
        customer, _ = self.new_page(session="none")
        customer.goto(links[0])
        expect(customer.locator("#accept")).to_have_count(0)
        customer.goto(links[2])
        disclosure = customer.locator("#quoteTerms")
        expect(disclosure.locator("p")).to_be_hidden()
        disclosure.locator("summary").click()
        expect(disclosure.locator("p")).to_be_visible()
        disclosure.locator("summary").click()
        for choice in customer.locator("fieldset label").all():
            self.assertGreaterEqual(choice.bounding_box()["height"], 48)
        expect(customer.locator("body")).to_contain_text("$125.00")
        customer.locator('input[name="name"]').fill(CUSTOMER)
        customer.locator('input[name="agree"]').check()
        self.assertFalse(customer.locator("#accept").evaluate("e=>e.checkValidity()"))
        customer.locator('[name="experience"][value="yes"]').check()
        customer.locator('input[name="agree"]').uncheck()
        self.assertFalse(customer.locator("#accept").evaluate("e=>e.checkValidity()"))
        customer.locator('input[name="agree"]').check()
        customer.get_by_role("button", name="Accept quote").click()
        expect(customer.locator("body")).to_contain_text("QUOTE ACCEPTED")
        mail=self.command("outbox")[-1]
        for version in ("text", "html"):
            for detail in ("$125.00", "15 Jan 2030", "AWST", "full practical induction"):
                self.assertIn(detail, mail[version])
        page.evaluate("refreshQuotes(true)")
        page.evaluate("refreshQuotes(true)")
        self.assertEqual(page.evaluate("window.tones"), 4)  # two preview notes and one two-note alert
        expect(page.locator("#quotesTable")).to_contain_text("Operator experience: yes")
        for width in (320,390):
            page.set_viewport_size({"width":width,"height":844})
            self.assertTrue(page.locator("#quotesTable").evaluate("el=>el.scrollWidth<=el.clientWidth+1"))
        expect(page.locator("#quotesTable")).to_contain_text("15 Jan 2030")
        self.wait_for_sync(page)
        [job] = self.json_api("/api/ledger")["record"]["jobs"]
        self.assertEqual(job["bondDueCents"], 12500)
        self.assertEqual((job["customer"], job["email"], job["total"], job["attachment"]), (CUSTOMER, EMAIL, 425, 145))
        self.assertEqual([x["name"] for x in job["attachmentSelection"]], ["Trencher", "150 mm auger"])
        self.go(page, "jobs")
        self.assertTrue(page.locator("#jobsTable").evaluate("el=>el.scrollWidth<=el.clientWidth+1"))
        expect(page.locator("#jobsTable")).to_contain_text("15 Jan 2030")
        page.locator("#jobsTable").get_by_role("button", name="Edit", exact=True).click()
        expect(page.locator("#jobTotal")).to_have_text("$425.00")
        self.fill(page, notes="Synthetic notes")
        page.locator("#jobForm").get_by_role("button", name="Save job").click()
        expect(page.locator("#jobsTable")).to_be_visible()
        self.wait_for_sync(page)
        [edited] = self.json_api("/api/ledger")["record"]["jobs"]
        self.assertEqual((edited["notes"], edited["total"], edited["bondDueCents"]), ("Synthetic notes", 425, 12500))
        self.choose_handover(page, job["id"])
        expect(page.locator("#experienceInfo")).to_contain_text("yes")

    def test_required_bond_job_defaults(self):
        page, _ = self.open_staff_app()
        self.go(page, "settings")
        expect(page.locator("#setDryBond")).to_have_value("500.00")
        self.set_required_bond(page, "650.50")
        page.reload()
        self.wait_for_sync(page)
        for amount, cents in [(None, 65050), ("0", 0), ("175.25", 17525)]:
            self.go(page, "newjob")
            expect(page.locator("#jobBond")).to_be_hidden()
            page.locator("#hireType").select_option("dry")
            expect(page.locator("#jobBond")).to_have_value("650.50")
            self.fill(page, customer=CUSTOMER)
            if amount is not None:
                self.fill(page, jobBond=amount)
            page.get_by_role("button", name="Save job").click()
            self.wait_for_sync(page)
            job = self.json_api("/api/ledger")["record"]["jobs"][0]
            self.assertEqual((job["bondDueCents"], job["total"], job["paid"]), (cents, 300, False))
            self.choose_handover(page, job["id"])
            expect(page.locator("#dhBond")).to_have_value(str(cents / 100).removesuffix(".0"))
            expect(page.locator("#dhHeld")).to_have_value("0")
        self.set_required_bond(page, "0")
        self.go(page, "newjob")
        page.locator("#hireType").select_option("dry")
        expect(page.locator("#jobBond")).to_have_value("0.00")
        page.evaluate("editJob(db.jobs[0].id)")
        expect(page.locator("#jobBond")).to_have_value("175.25")
        self.assertEqual(page.evaluate("[sums().outstanding,sums().income]"), [900, 0])

    def test_required_bond_quote_default(self):
        self.check_quote_bond("610.00", override=False)

    def test_required_bond_quote_override(self):
        self.check_quote_bond("275.25")

    def test_required_bond_quote_waiver(self):
        self.check_quote_bond("0.00")

    def check_quote_bond(self, amount, override=True):
        page, _ = self.open_staff_app(width=820)
        self.set_required_bond(page, "610")
        self.go(page, "quotes")
        expect(page.locator("#quoteBond")).to_be_hidden()
        page.locator("#qType").select_option("dry")
        expect(page.locator("#quoteBond")).to_have_value("610.00")
        self.fill(page, qCustomer=CUSTOMER, qEmail=EMAIL, qDescription="Synthetic Dry Hire")
        if override:
            self.fill(page, quoteBond=amount)
        expect(page.locator("#qTotal")).to_have_text("$300.00")
        page.get_by_role("button", name="Save quote").click()
        row = page.locator("#quotesTable tr").filter(has_text=CUSTOMER)
        expect(row).to_contain_text("Draft")
        self.set_required_bond(page, "750")
        self.go(page, "quotes")
        expect(row).to_contain_text("Refundable bond $" + amount)
        page.get_by_role("button", name="Send quote").click()
        expect(row).to_contain_text("Sent")
        [mail] = self.command("outbox")
        for body in [mail["html"], mail["text"]]:
            self.assertIn("$" + amount, body)
            self.assertIn("$300.00", body)
        link = next(part for part in mail["text"].split() if part.startswith(QUOTES + "/q/"))
        customer, _ = self.new_page(session="none")
        customer.goto(link)
        expect(customer.locator("body")).to_contain_text("Refundable security bond required: $" + amount)
        expect(customer.locator(".total")).to_have_text("Total: $300.00")
        customer.locator('input[name="name"]').fill(CUSTOMER)
        customer.locator('input[value="no"][name="experience"]').check()
        customer.locator('input[name="agree"]').check()
        customer.get_by_role("button", name="Accept quote").click()
        expect(customer.locator("body")).to_contain_text("QUOTE ACCEPTED")
        page.get_by_role("button", name="Refresh", exact=False).click()
        expect(row).to_contain_text("Accepted")
        self.wait_for_sync(page)
        [job] = self.json_api("/api/ledger")["record"]["jobs"]
        self.assertEqual(job["bondDueCents"], round(float(amount)*100))
        self.assertEqual(page.evaluate("[sums().outstanding,sums().income]"), [300, 0])
        self.choose_handover(page, job["id"])
        expect(page.locator("#dhBond")).to_have_value(amount.removesuffix(".00"))
        expect(page.locator("#dhHeld")).to_have_value("0")
        page.evaluate("editJob(db.jobs[0].id)")
        self.assertTrue(page.locator("#jobBond").evaluate("el=>el.readOnly"))
        expect(page.locator("#jobBond")).to_have_value(amount)

    def test_quote_email_without_mobile_and_customer_acceptance(self):
        page, _ = self.open_staff_app()
        self.go(page, "settings")
        expect(page.locator("#setTravelRate")).to_have_value("1.5")
        self.fill(page, setTravelRate="2")
        page.get_by_role("button", name="Save rates & settings").click()
        self.go(page, "quotes")
        self.fill(page, qHours="3", qKm="40")
        expect(page.locator("#qTotal")).to_have_text("$470.00")
        self.go(page, "settings")
        self.fill(page, setTravelRate="1.5")
        page.get_by_role("button", name="Save rates & settings").click()
        self.go(page, "quotes")
        self.fill(page, qCustomer=CUSTOMER, qEmail=EMAIL, qDescription="Synthetic site levelling", qKm="41")
        self.fill(page, qKm="40")
        expect(page.locator("#qTotal")).to_have_text("$450.00")
        page.get_by_role("button", name="Save quote").click()
        row = page.locator("#quotesTable tr").filter(has_text=CUSTOMER)
        expect(row).to_contain_text("Draft")
        page.get_by_role("button", name="Send quote").click()
        try:
            expect(row).to_contain_text("Sent", timeout=4500)
        except AssertionError as error:
            raise AssertionError(f"Email-only quote did not send. App messages: {self.dialogs}") from error

        [quote_mail] = self.command("outbox")
        self.assertEqual(quote_mail["to"], [EMAIL])
        self.assertNotIn("130.00", quote_mail["text"])
        self.assertIn('/kml-artwork.jpg"', quote_mail["html"])
        link = next(part for part in quote_mail["text"].split() if part.startswith(QUOTES + "/q/"))
        customer, _ = self.new_page(session="none")
        customer.goto(link)
        expect(customer.get_by_role("img", name="Kendenup Mini Loaders")).to_have_js_property("naturalWidth", 1024)
        expect(customer.locator("body")).to_contain_text("$450.00")
        expect(customer.locator("body")).not_to_contain_text("130.00")
        customer.locator('input[name="name"]').fill(CUSTOMER)
        customer.locator('input[name="agree"]').check()
        customer.get_by_role("button", name="Accept quote").click()
        expect(customer.locator("body")).to_contain_text("QUOTE ACCEPTED")
        page.get_by_role("button", name="Refresh", exact=False).click()
        expect(row).to_contain_text("Accepted")
        self.wait_for_sync(page)
        jobs = self.json_api("/api/ledger")["record"]["jobs"]
        self.assertEqual([(job["customer"], job["total"]) for job in jobs], [(CUSTOMER, 450)])
        self.assertEqual([mail["to"] for mail in self.command("outbox")],
                         [[EMAIL], ["owner@example.invalid"], [EMAIL]])
        self.assertIn("$450.00", self.command("outbox")[-1]["text"])

        tablet, _ = self.open_staff_app(width=820)
        self.go(tablet, "settings")
        self.fill(tablet, invABN="00000000000", invAccountName="Synthetic account", invBSB="000000",
                  invAccount="00000000")
        tablet.get_by_role("button", name="Save invoice details").click()
        self.go(tablet, "jobs")
        tablet.get_by_role("button", name="Invoice", exact=True).click()
        expect(tablet.locator("#invTotal")).to_have_value("450")
        expect(tablet.locator("#invEmail")).to_have_value(EMAIL)
        expect(tablet.locator("#invJobDate")).to_have_value("")
        expect(tablet.locator("#invJobDateHint")).to_be_visible()
        self.fill(tablet, invJobDate="2026-12-08")
        tablet.locator("#invSend").click()
        row = tablet.locator("#invoiceTable tr").filter(has_text="INV-0001")
        expect(row).to_contain_text("Sent")
        self.go(tablet, "jobs")
        tablet.get_by_role("button", name="Mark paid").click()
        expect(tablet.get_by_role("button", name="Paid", exact=True)).to_be_visible()
        self.wait_for_sync(tablet)
        self.go(tablet, "invoices")
        row.get_by_role("button", name="Send receipt").click()
        expect(row.get_by_role("button", name="Resend receipt")).to_be_visible()
        receipt = self.json_api("/api/receipts")["receipts"][0]["payload"]
        self.assertEqual(receipt["method"], "Cash")
        year, month, day = receipt["date"].split("-")
        for mail, number in zip(self.command("outbox")[3:], ("INV-0001", "RCT-0001"), strict=True):
            self.assertEqual(mail["to"], [EMAIL])
            self.assertIn("$450.00", mail["text"])
            [attachment] = mail["attachments"]
            self.assertEqual(attachment["filename"], number + ".pdf")
            document = self.command("pdf-text", pdf=attachment["content"])
            for detail in (number, CUSTOMER, EMAIL, "$450.00", "Job date: 08/12/2026", "Wet hire - agreed scope of works (fixed price)"):
                self.assertIn(detail, document)
            self.assertNotRegex(document, r"\$130\.00|\b3 hours\b|internal margin")
            if number.startswith("RCT"):
                self.assertIn("Payment method: Cash", document)
                self.assertIn("Outstanding balance: $0.00", document)
                self.assertIn("Invoice reference: INV-0001", document)
                self.assertIn(f"Paid: {day}/{month}/{year}", document)
        self.assertEqual(tablet.evaluate("document.documentElement.scrollWidth"), 820)

    def test_business_settings_sync_after_explicit_publication(self):
        owner, _ = self.open_staff_app(session="owner")
        self.go(owner, "settings")
        status = owner.locator("#sharedSettingsStatus")
        expect(status).to_contain_text("before publishing")
        self.fill(owner, setTravelRate="2")
        owner.get_by_role("button", name="Save rates & settings").click()
        expect(status).to_contain_text("revision 1")

        booking, _ = self.open_staff_app(width=768)
        self.go(booking, "settings")
        expect(booking.locator("#sharedSettingsStatus")).to_contain_text("revision 1")
        expect(booking.locator("#setTravelRate")).to_have_value("2")
        expect(booking.get_by_role("button", name="Save rates & settings")).to_be_disabled()
        self.go(booking, "quotes")
        self.fill(booking, qHours="3", qKm="40")
        expect(booking.locator("#qTotal")).to_have_text("$470.00")

        self.fill(owner, setTravelRate="1.5")
        owner.get_by_role("button", name="Save rates & settings").click()
        expect(status).to_contain_text("revision 2")
        expect(booking.locator("#qTotal")).to_have_text("$470.00")
        self.go(booking, "settings")
        booking.get_by_role("button", name="Load shared settings").click()
        expect(booking.locator("#setTravelRate")).to_have_value("1.5")
        self.assertEqual(self.command("outbox"), [])

    def test_saved_customer_autofills_on_another_device_and_keeps_linked_history(self):
        phone, _ = self.open_staff_app()
        self.go(phone, "customers")
        phone.get_by_role("button", name="New customer").click()
        self.fill(phone, registerName=CUSTOMER, registerPhone="0400 123 456", registerEmail=EMAIL,
                  registerAddress="Synthetic customer address", registerNotes="Internal contact note")
        phone.get_by_role("button", name="Save customer", exact=True).click()
        expect(phone.locator("#customerProfileStatus")).to_have_text("Customer saved.")
        profile, = self.json_api("/api/customers")["customers"]

        desktop, _ = self.open_staff_app(width=1280)
        self.go(desktop, "newjob")
        self.fill(desktop, location="Separate synthetic job site")
        desktop.locator("#jobCustomerPicker summary").click()
        self.fill(desktop, jobCustomerSearch="+61 400 123 456")
        desktop.locator("#jobCustomerMatches").get_by_role("button", name=CUSTOMER, exact=False).click()
        expect(desktop.locator("#customer")).to_have_value(CUSTOMER)
        expect(desktop.locator("#phone")).to_have_value("0400 123 456")
        expect(desktop.locator("#jobEmail")).to_have_value(EMAIL)
        expect(desktop.locator("#jobCustomerAddress")).to_have_value("Synthetic customer address")
        expect(desktop.locator("#location")).to_have_value("Separate synthetic job site")
        desktop.get_by_role("button", name="Save job").click()
        self.wait_for_sync(desktop)
        original, = self.json_api("/api/ledger")["record"]["jobs"]
        self.assertEqual(original["customerId"], profile["id"])
        self.assertEqual(original["customerAddress"], "Synthetic customer address")

        self.go(desktop, "quotes")
        self.fill(desktop, qLocation="Separate synthetic quote site", qDescription="Synthetic repeat hire")
        desktop.locator("#quoteCustomerPicker summary").click()
        self.fill(desktop, quoteCustomerSearch="Synthetic")
        desktop.locator("#quoteCustomerMatches").get_by_role("button", name=CUSTOMER, exact=False).click()
        expect(desktop.locator("#qEmail")).to_have_value(EMAIL)
        expect(desktop.locator("#quoteCustomerAddress")).to_have_value("Synthetic customer address")
        expect(desktop.locator("#qLocation")).to_have_value("Separate synthetic quote site")
        desktop.get_by_role("button", name="Save quote").click()
        expect(desktop.locator("#quotesTable")).to_contain_text(CUSTOMER)
        saved, = self.json_api("/api/quotes")["quotes"]
        self.assertEqual(saved["customer_id"], profile["id"])
        self.assertEqual(saved["customer_address"], "Synthetic customer address")

        phone.locator("#customerRegisterResults").get_by_role("button", name=CUSTOMER, exact=False).click()
        self.assertEqual(phone.evaluate("document.documentElement.scrollWidth"), 390)
        expect(phone.locator("#customerJobHistory")).to_contain_text("Unpaid")
        expect(phone.locator("#customerQuoteHistory")).to_contain_text(saved["quote_number"])
        phone.context.add_init_script("window.print = () => {}")
        with phone.context.expect_page() as quote_print:
            phone.locator("#customerQuoteHistory").get_by_role("link", name="Print quote").click()
        expect(quote_print.value.locator("body")).to_contain_text(saved["quote_number"])
        expect(quote_print.value.get_by_role("img", name="Kendenup Mini Loaders")).to_be_visible()
        expect(quote_print.value.locator("body")).not_to_contain_text("Synthetic customer address")
        quote_print.value.close()
        self.fill(phone, registerAddress="Updated synthetic address")
        phone.get_by_role("button", name="Save customer", exact=True).click()
        expect(phone.locator("#customerProfileStatus")).to_have_text("Customer saved.")
        self.assertEqual(self.json_api("/api/ledger")["record"]["jobs"], [original])

        self.go(desktop, "newjob")
        self.fill(desktop, customer="Second Synthetic Customer", phone="0400 555 555")
        desktop.get_by_role("button", name="Save details to Customers").click()
        expect(desktop.locator("#jobCustomerLinkStatus")).to_have_text("Linked to Second Synthetic Customer")
        self.assertEqual(len(self.json_api("/api/customers")["customers"]), 2)
        self.assertEqual(self.command("outbox"), [])

        shared = self.command("request", url=APP + f"/api/quotes/{saved['id']}/share", options={
            "method": "POST", "headers": {"Origin": APP}, "body": "{}",
        })
        self.assertEqual(shared["status"], 200)
        customer, _ = self.new_page(session="none")
        customer.goto(json.loads(shared["body"])["acceptUrl"])
        expect(customer.locator("body")).not_to_contain_text("Synthetic customer address")
        customer.locator('input[name="name"]').fill(CUSTOMER)
        customer.locator('input[name="agree"]').check()
        customer.get_by_role("button", name="Accept quote").click()
        expect(customer.locator("body")).to_contain_text("QUOTE ACCEPTED")
        self.go(desktop, "jobs")
        expect(desktop.locator("#jobsTable tbody tr")).to_have_count(2)
        self.wait_for_sync(desktop)
        converted = next(job for job in self.json_api("/api/ledger")["record"]["jobs"] if job.get("quoteId") == saved["id"])
        self.assertEqual(converted["customerId"], profile["id"])
        self.assertEqual(converted["customerAddress"], "Synthetic customer address")
        self.assertEqual(converted["location"], "Separate synthetic quote site")

    def test_paid_jobs_and_expenses_update_dashboard_and_sync_between_devices(self):
        first, _ = self.open_staff_app()
        self.create_job(first)
        self.go(first, "expenses")
        self.fill(first, expenseDescription="Synthetic fuel", expenseAmount="80", expenseBusinessUse="50")
        first.get_by_role("button", name="Save expense").click()
        self.wait_for_sync(first)
        self.go(first, "jobs")
        first.get_by_role("button", name="Mark paid").click()
        expect(first.get_by_role("button", name="Paid", exact=True)).to_be_visible()
        self.wait_for_sync(first)

        second, _ = self.open_staff_app(width=768)
        expect(second.locator("#dashboard .notice")).to_contain_text("Jobs, expenses and handover drafts sync")
        expect(second.locator("#mIncome")).to_have_text("$260.00")
        expect(second.locator("#mOutstanding")).to_have_text("$0.00")
        expect(second.locator("#tExpenses")).to_have_text("$40.00")
        self.go(second, "expenses")
        second.locator("#expensesTable").get_by_role("button", name="Delete").click()
        self.wait_for_sync(second)
        self.go(second, "jobs")
        second.locator("#jobsTable").get_by_role("button", name="Delete").click()
        self.wait_for_sync(second)
        first.reload()
        self.wait_for_sync(first)
        expect(first.locator("#mIncome")).to_have_text("$0.00")
        expect(first.locator("#mExpenses")).to_have_text("$0.00")
        expect(first.locator("#mJobs")).to_have_text("0")

    def test_standard_excess_rate_and_booking_override(self):
        page, _ = self.open_staff_app()
        self.go(page, "settings")
        self.fill(page, setDry1="420", setExcessRate="")
        page.get_by_role("button", name="Save rates & settings").click()
        job_id = self.create_job(page, dry=True)
        self.choose_handover(page, job_id)
        rate = page.locator("#dhExcessRate")
        expect(rate).to_have_value("50")
        expect(rate).to_have_attribute("inputmode", "decimal")
        rate.tap()
        expect(rate).to_be_focused()
        rate.fill("")
        page.reload()
        self.wait_for_sync(page)
        self.choose_handover(page, job_id)
        expect(rate).to_have_value("50")
        rate.fill("62.5")
        page.reload()
        self.wait_for_sync(page)
        self.choose_handover(page, job_id)
        expect(rate).to_have_value("62.5")

    def test_collection_draft_syncs_across_devices_and_preserves_conflicting_edits(self):
        phone, access = self.open_staff_app()
        job_id = self.create_job(phone, dry=True)
        self.choose_handover(phone, job_id)
        self.fill(phone, dhOut="2026-12-05T09:15", dhStart="120", dhExcessRate="62.5")
        expect(phone.locator("#dhCloudStatus")).to_contain_text("Checklist synced.")

        tablet, _ = self.open_staff_app(width=820)
        self.choose_handover(tablet, job_id)
        expect(tablet.locator("#dhStart")).to_have_value("120")
        expect(tablet.locator("#dhExcessRate")).to_have_value("62.5")

        access["offline"] = True
        phone.context.set_offline(True)
        self.fill(phone, dhStart="122")
        expect(phone.locator("#dhCloudStatus")).to_contain_text("Draft sync paused")
        self.fill(phone, dhStart="123")
        context = phone.context
        phone.close()
        self.fill(tablet, dhStart="125")
        expect(tablet.locator("#dhCloudStatus")).to_contain_text("Checklist synced.")

        access["offline"] = False
        context.set_offline(False)
        phone = context.new_page()
        phone.on("dialog", self.accept_dialog)
        phone.on("pageerror", lambda error: self.errors.append(str(error)))
        self.assertEqual(phone.goto(APP + "/").status, 200)
        self.wait_for_sync(phone)
        self.choose_handover(phone, job_id)
        expect(phone.locator("#dhCloudStatus")).to_contain_text("Another device saved")
        expect(phone.locator("#dhStart")).to_have_value("123")
        self.assertEqual(self.json_api(f"/api/hire-drafts/{job_id}")["record"]["start"], "125")
        phone.get_by_role("button", name="Use this device’s draft").click()
        expect(phone.locator("#dhCloudStatus")).to_contain_text("Checklist synced.")
        expect(tablet.locator("#dhStart")).to_have_value("123")

    def test_cashier_signing_locked(self):
        page, _ = self.open_staff_app()
        job = self.create_job(page, dry=True, email=EMAIL)
        self.choose_handover(page, job)
        expect(page.locator("#releaseStatus")).to_contain_text("locked")
        expect(page.locator("#recordCollection")).to_be_disabled()
        expect(page.locator("#dhSigner")).to_be_disabled()

    def test_cashier_quote_signing_locked(self):
        page, _, job_id = self.create_paid_quoted_job()
        page.reload()
        self.wait_for_sync(page)
        page.evaluate("refreshQuotes(true)")
        self.wait_for_sync(page)
        [job] = self.json_api("/api/ledger")["record"]["jobs"]
        self.assertEqual((job["id"], job["quoteId"], job["bondDueCents"], job["paid"]),
                         (job_id, job_id, 50000, True))
        self.assertEqual(job["attachment"], 0)
        self.assertEqual(job["attachmentSelection"][0]["name"], "Trencher")
        self.choose_handover(page, job_id)
        expect(page.locator("#dryAccess")).to_contain_text("booking")
        expect(page.locator("#dryAccess")).to_contain_text("Can record payment")
        expect(page.locator("#dhHeld")).to_have_value("0")
        expect(page.locator("#releaseStatus")).to_contain_text("locked")
        expect(page.locator("#dhSigner")).to_be_disabled()
        expect(page.locator("#recordCollection")).to_be_disabled()

    def test_cashier_quote_to_return(self):
        page, access, job_id = self.create_paid_quoted_job()
        self.complete_dry_return(page, access, job_id, cashier=True)

    def create_paid_quoted_job(self):
        page, access = self.open_staff_app()
        self.go(page, "newjob")
        page.locator("#qType").select_option("dry")
        page.locator("#qDays").select_option("3")
        self.fill(page, qCustomer=CUSTOMER, qEmail=EMAIL, qDescription="Synthetic loader")
        if self._testMethodName.endswith("locked"):
            page.locator('input[name="qAttachmentPick"][value="0"]').check()
            self.fill(page, qAttachment="0")
        page.get_by_role("button", name="Save quote").click()
        page.get_by_role("button", name="Send quote").click()
        expect(page.locator("#quotesTable")).to_contain_text("Sent")
        [mail] = self.command("outbox")
        link = next(x for x in mail["text"].split() if x.startswith(QUOTES + "/q/"))
        customer, _ = self.new_page(session="none")
        customer.goto(link)
        customer.locator('input[name="name"]').fill(CUSTOMER)
        customer.locator('[name="experience"][value="no"]').check()
        customer.locator('input[name="agree"]').check()
        customer.get_by_role("button", name="Accept quote").click()
        expect(customer.locator("body")).to_contain_text("QUOTE ACCEPTED")
        page.evaluate("refreshQuotes(true)")
        self.go(page, "jobs")
        self.wait_for_sync(page)
        [job] = self.json_api("/api/ledger")["record"]["jobs"]
        page.get_by_role("button", name="Mark paid").click()
        expect(page.locator("#jobsTable")).to_contain_text("Paid")
        expect(page.locator('button[data-view="invoices"]')).to_be_hidden()
        return page, access, job["id"]

    def test_dry_hire_collection_and_return_after_forced_session_expiry(self):
        page, access = self.open_staff_app()
        job_id = self.create_job(page, dry=True, days="3", attachment_values=("0", "3"), email=EMAIL, save_customer=True)
        expect(page.locator("#jobsTable")).to_contain_text("$1,285.00")
        page.get_by_role("button", name="Mark paid").click()
        expect(page.get_by_role("button", name="Paid", exact=True)).to_be_visible()
        self.wait_for_sync(page)
        self.complete_dry_return(page, access, job_id)

    def complete_dry_return(self, page, access, job_id, cashier=False):
        self.choose_handover(page, job_id)
        self.fill(page, dhOut="2026-12-05T09:15", dhHeld="500", dhStart="120")
        expect(page.locator("#dhExcessRate")).to_have_value("50")
        expect(page.locator("#dhDue")).to_have_value("2026-12-08T09:15")
        self.fill(page, dhDue="2026-12-08T10:15")
        page.get_by_role("button", name="Continue to collection").click()
        expect(page.locator("#dhSigner")).to_have_value(CUSTOMER)
        expect(page.locator("#dhMissing")).to_contain_text("Instructor name")
        self.fill(page, dhTrainer="Synthetic trainer", dhSigner="Synthetic hirer",
                  dhNotesOut="Synthetic collection notes")
        page.locator("#dhTrainer").fill("")
        expect(page.locator("#dhTrainer")).to_have_attribute("aria-invalid", "true")
        page.locator("#dhTrainer").fill("Synthetic trainer")
        expect(page.locator("#dhTrainer")).to_have_attribute("aria-invalid", "false")
        expect(page.locator("#dhSafety input")).to_have_count(34)
        for item in page.locator("#dhSafety input, #dhChecksOut input").all():
            item.check()
        expect(page.locator("#dhMissing")).to_contain_text("Demonstrate: 4-in-1 bucket")
        for supplied in page.locator(".dhSupplied:checked").all():
            supplied.locator("xpath=../..").locator(".dhDemonstrated").check()
        page.locator("#dhTermsAgree").check()
        page.locator("#dhAgree").check()
        page.locator("#dhConfirmed").check()
        expect(page.locator("#dhMissing")).to_contain_text("All checks complete")
        canvas = page.locator("#dhPad")
        canvas.scroll_into_view_if_needed()
        bounds = canvas.bounding_box()
        page.mouse.move(bounds["x"] + 20, bounds["y"] + 20)
        page.mouse.down()
        page.mouse.move(bounds["x"] + 65, bounds["y"] + 40, steps=5)
        page.mouse.up()
        expect(page.locator("#dhSignStatus")).to_contain_text("Signature captured")
        if cashier:
            ink = page.locator("#dhPad").evaluate("c=>c.toDataURL()")
            page.evaluate("""() => {
                const store = Storage.prototype.setItem;
                Storage.prototype.setItem = function(k,v){
                    if(k===KEY) throw Error('simulated quota');
                    return store.call(this,k,v);
                };
                window.restoreWrite = () => { Storage.prototype.setItem = store; };
            }""")
            page.get_by_role("button", name="Save progress", exact=True).click()
            expect(page.locator("#dhEvidence")).to_contain_text("SAVE FAILED")
            page.evaluate("restoreWrite()")
            access["offline"] = True
            page.get_by_role("button", name="Save progress", exact=True).click()
            expect(page.locator("#dhEvidence")).to_contain_text("saved securely")
            self.assertIn("Collection NOT recorded", self.dialogs[-1])
            self.assertFalse(page.evaluate("JSON.stringify(localStorage).includes('Synthetic hirer')"))
            self.assertFalse(page.evaluate("JSON.stringify(localStorage).includes('data:image/png')"))
            access["offline"] = False
            access["session"] = "expired"
            page.get_by_role("button", name="Record collection").click()
            page.wait_for_function("!collectionBusy")
            expect(page.locator("#dhConnection")).to_contain_text("Reconnect")
            access["session"] = "valid"
            context = page.context
            page.close()
            access["offline"] = False
            page = context.new_page()
            page.set_default_timeout(8000)
            page.on("pageerror", lambda error: self.errors.append(str(error)))
            page.on("dialog", self.accept_dialog)
            page.goto(APP + "/")
            self.wait_for_sync(page)
            self.choose_handover(page, job_id)
            page.get_by_role("button", name="Continue to collection").click()
            expect(page.locator("#dhSignStatus")).to_contain_text("Signature restored")
            # A tablet updates the cloud copy while the signing phone is closed.
            expect(page.locator("#dhCloudStatus")).to_contain_text("Checklist synced.")
            page.close()
            tablet, _ = self.open_staff_app(session="owner", width=820)
            self.choose_handover(tablet, job_id)
            expect(tablet.locator("#dhStart")).to_have_value("120")
            self.fill(tablet, dhStart="125")
            expect(tablet.locator("#dhCloudStatus")).to_contain_text("Checklist synced.")
            tablet.close()
            page = context.new_page()
            page.on("dialog", self.accept_dialog)
            page.on("pageerror", lambda error: self.errors.append(str(error)))
            page.goto(APP + "/")
            self.wait_for_sync(page)
            page.evaluate("""() => {
                const original = apiCall;
                const delay = new Promise(resolve => {window.unlock = resolve});
                apiCall = async (path, opts) => {
                    if(path.endsWith('/signing/key')) await delay;
                    return original(path, opts);
                };
            }""")
            self.choose_handover(page, job_id)
            expect(page.locator("#dhCloudStatus")).to_contain_text("Another device saved")
            page.get_by_role("button", name="Use cloud draft").click()
            expect(page.locator("#dhCloudStatus")).to_contain_text("protected")
            expect(page.locator("#dhStart")).to_have_value("120")
            self.assertEqual(self.json_api(f"/api/hire-drafts/{job_id}")["record"]["start"], "125")
            page.evaluate("unlock()")
            page.get_by_role("button", name="Continue to collection").click()
            expect(page.locator("#dhSignStatus")).to_contain_text("Signature restored")
            self.assertTrue(page.evaluate("ink=>evidence.original===ink", ink))
            page.get_by_role("button", name="Use this device’s draft").click()
            expect(page.locator("#dhCloudStatus")).to_contain_text("Checklist synced.")
            # A damaged local envelope must not be interpreted as valid evidence.
            slot, envelope = page.evaluate("[evidence.slot,evidence.raw]")
            page.evaluate("k=>localStorage.setItem(k,'broken')",slot)
            page.reload()
            self.wait_for_sync(page)
            self.choose_handover(page, job_id)
            page.get_by_role("button", name="Continue to collection").click()
            expect(page.locator("#dhMissing")).to_contain_text("Cannot unlock")
            self.assertFalse(page.evaluate("dhSigned"))
            page.evaluate("([k,v])=>localStorage.setItem(k,v)",[slot,envelope])
            page.reload()
            self.wait_for_sync(page)
            self.choose_handover(page, job_id)
            page.get_by_role("button", name="Continue to collection").click()
            expect(page.locator("#dhSignStatus")).to_contain_text("Signature restored")
            expect(page.locator("#dhSigner")).to_have_value("Synthetic hirer")
            for field in ("dhTermsAgree", "dhAgree", "dhConfirmed"):
                expect(page.locator("#"+field)).to_be_checked()
            self.fill(page, dhTrainer="Changed")
            expect(page.locator("#dhMissing")).to_contain_text("Signed details changed")
            self.fill(page, dhTrainer="Synthetic trainer")
            expect(page.locator("#dhMissing")).to_contain_text("All checks complete")
            # A plausible POST acknowledgement alone must never clear the signature.
            page.evaluate("""() => {
                const call = apiCall;
                apiCall = (path, options) => {
                    if(path.includes('/signed-handovers/') && options?.method==='POST'){
                        apiCall = call;
                        return {signedAt:new Date().toISOString(), record:{jobId:val('dhJob')}};
                    }
                    return call(path, options);
                };
            }""")
            page.get_by_role("button", name="Record collection").click()
            page.wait_for_function("!collectionBusy")
            self.assertIn("Collection NOT confirmed", self.dialogs[-1])
            self.assertTrue(page.evaluate("k=>localStorage.getItem(k)===evidence.raw && !!evidence.raw",slot))
            expect(page.locator("#releaseStatus")).not_to_contain_text("recorded successfully")
        page.get_by_role("button", name="Record collection").click()
        expect(page.locator("#dhSummary")).to_contain_text("out")
        expect(page.locator("#releaseStatus")).to_contain_text("Collection recorded successfully")
        if cashier:
            self.assertIsNone(page.evaluate("k=>localStorage.getItem(k)",slot))
            other, _ = self.open_staff_app(session="owner")
            self.choose_handover(other, job_id)
            expect(other.locator("#dhSummary")).to_contain_text("out")
            other.get_by_role("button", name="2. Collection").click()
            with other.expect_download() as download:
                other.get_by_role("button", name="Download signed collection PDF").click()
            data = download.value.path().read_bytes()
            self.assertTrue(data.startswith(b"%PDF"))
            self.assertIn("Synthetic hirer", self.command("pdf-text", pdf=base64.b64encode(data).decode()))
            other.close()
        page.get_by_role("button", name="2. Collection").click()
        with page.expect_response(lambda r: r.url.endswith(f"/signed-handovers/{job_id}/send")) as sent:
            page.get_by_role("button", name="Email signed collection PDF").click()
        self.assertEqual(sent.value.status, 200)
        collection_email = self.command("outbox")[-1]
        self.assertEqual(collection_email["to"], [EMAIL])
        [collection_pdf] = collection_email["attachments"]
        self.assertEqual(collection_pdf["filename"], f"KML-collection-{job_id}.pdf")
        self.assertGreaterEqual(self.command("pdf-pages", pdf=collection_pdf["content"]), 1)

        page.get_by_role("button", name="3. Return").click()
        self.assertEqual(page.evaluate("window.scrollY"), 0)
        expect(page.locator("#dhEnd")).to_have_attribute("aria-invalid", "true")
        expect(page.get_by_role("button", name="Download return inspection PDF")).to_be_hidden()
        self.fill(page, dhBack="2026-12-08T10:00", dhEnd="140",
                  dhRefund="450", dhRetained="50", dhNotesBack="Synthetic return inspection")
        expect(page.locator("#dhEnd")).to_have_attribute("aria-invalid", "false")
        page.locator('input[name="inspect-back-0"][value="OK"]').check()
        for item in page.locator("#dhChecksBack input").all():
            item.check()
        expect(page.locator("#dhCloudStatus")).to_have_text("Draft saved to cloud.")
        desktop, _ = self.open_staff_app(width=1280)
        self.choose_handover(desktop, job_id)
        expect(desktop.locator("#dhStage3")).to_be_visible()
        expect(desktop.locator("#dhEnd")).to_have_value("140")
        expect(desktop.locator('input[name="inspect-back-0"][value="OK"]')).to_be_checked()
        access["session"] = "expired"
        self.fill(page, dhNotesBack="Synthetic return inspection after expiry")
        with page.expect_event("dialog"):
            page.get_by_role("button", name="Record return").click()
        self.assertIn("Return not confirmed", self.dialogs[-1])
        expect(page.locator("#dhConnection")).to_contain_text("Reconnect")

        access["session"] = "valid"
        page.reload()
        self.wait_for_sync(page)
        self.choose_handover(page, job_id)
        expect(page.locator("#dhEnd")).to_have_value("140")
        expect(page.locator("#dhNotesBack")).to_have_value("Synthetic return inspection after expiry")
        expect(page.locator('input[name="inspect-back-0"][value="OK"]')).to_be_checked()
        page.get_by_role("button", name="Record return").click()
        expect(page.locator("#dhSummary")).to_contain_text("returned")
        signed = self.json_api(f"/api/signed-handovers/{job_id}")["record"]
        returned = self.json_api(f"/api/hire-returns/{job_id}")["record"]
        self.assertEqual(signed["due"], "2026-12-08T10:15")
        self.assertEqual(len(signed["safetyLabels"]), 34)
        self.assertIn("consent to signing electronically", signed["signatureNotice"])
        self.assertEqual(signed["agreementVersion"], "2026-11-27-1-pilot")
        self.assertEqual(signed["excessRate"], 50)
        self.assertEqual((signed["bond"], signed["held"]), (500, 500))
        self.assertEqual((returned["used"], returned["excess"], returned["excessCharge"]), (20, 2, 100))
        self.assertEqual((returned["refund"], returned["retained"]), (450, 50))
        if cashier:
            self.assertEqual(signed["signature"], ink)
            self.assertTrue(signed["signatoryConfirmed"])
            self.assertTrue(signed["recordedBy"])
            self.assertEqual(signed["recordedBy"], returned["returnRecordedBy"])
            self.assertEqual(signed["quoteId"], job_id)
            return
        review = page.locator("#excessReviewPanel")
        expect(review).to_contain_text("2 excess hours at $50.00/hour · $100.00 proposed.")
        review.get_by_role("button", name="Waive charge").click()
        expect(review.get_by_role("status")).to_contain_text("Enter a reason")
        review.get_by_role("button", name="Approve excess hours").click()
        expect(review.get_by_role("status")).to_contain_text("Approved for billing review")
        desktop.reload()
        self.wait_for_sync(desktop)
        self.choose_handover(desktop, job_id)
        expect(desktop.locator("#excessReviewPanel")).to_contain_text("Approved for billing review", timeout=12000)
        self.assertEqual(self.json_api(f"/api/hire-returns/{job_id}")["record"], returned)
        self.assertEqual(self.json_api("/api/invoices")["invoices"], [])
        self.assertEqual(self.command("outbox"), [collection_email])
        pdf = self.json_api(f"/api/signed-handovers/{job_id}/pdf")["pdf"]
        self.assertGreaterEqual(self.command("pdf-pages", pdf=pdf), 1)
        with page.expect_download() as saved_report:
            page.get_by_role("button", name="Download return inspection PDF").click()
        self.assertEqual(saved_report.value.suggested_filename, f"KML-return-{job_id}.pdf")
        with page.expect_response(lambda r: r.url.endswith(f"/hire-returns/{job_id}/send")) as sent_report:
            page.get_by_role("button", name="Email return inspection PDF").click()
        self.assertEqual(sent_report.value.status, 200)
        self.assertEqual(self.command("outbox")[-1]["attachments"][0]["filename"], f"KML-return-{job_id}.pdf")
        self.assert_customer_downloads(page, [
            ("Signed collection PDF", f"KML-collection-{job_id}.pdf"),
            ("Return inspection PDF", f"KML-return-{job_id}.pdf"),
        ])
        self.assertEqual(len(self.command("outbox")), 2)

    def test_invoice_retry_and_cash_receipt_have_real_pdf_attachments(self):
        page, _ = self.open_staff_app()
        job_id = self.create_job(page, dry=True, save_customer=True)
        self.choose_handover(page, job_id)
        self.fill(page, dhOut="2026-12-05T09:15")
        expect(page.locator("#dhDue")).to_have_value("2026-12-06T09:15")
        self.go(page, "settings")
        self.fill(page, invABN="00000000000", invAccountName="Synthetic account", invBSB="000000",
                  invAccount="00000000")
        page.get_by_role("button", name="Save invoice details").click()
        self.go(page, "jobs")
        page.get_by_role("button", name="Invoice", exact=True).click()
        self.fill(page, invEmail=EMAIL)

        self.command("email-status", status=502)
        with page.expect_response(lambda r: r.url.endswith("/api/invoices") and r.request.method == "POST") as failed:
            page.locator("#invSend").click()
        self.assertEqual(failed.value.status, 502)
        self.command("email-status", status=200)
        page.locator("#invSend").click()
        invoice_row = page.locator("#invoiceTable tr").filter(has_text="INV-0001")
        expect(invoice_row).to_contain_text("Sent")
        invoices = self.json_api("/api/invoices")["invoices"]
        self.assertEqual(len(invoices), 1)
        self.assertEqual(invoices[0]["payload"]["returnDue"], "2026-12-06T09:15")
        self.assertEqual(invoices[0]["payload"]["pickup"], "2026-12-05T09:15")

        self.go(page, "jobs")
        page.get_by_role("button", name="Mark paid").click()
        expect(page.get_by_role("button", name="Paid", exact=True)).to_be_visible()
        self.wait_for_sync(page)
        page.set_viewport_size({"width": 320, "height": 760})
        self.go(page, "invoices")
        expect(invoice_row.get_by_role("button", name="Send receipt")).to_be_visible()
        invoice_row.get_by_role("button", name="Send receipt").click()
        expect(invoice_row.get_by_role("button", name="Resend receipt")).to_be_visible()
        self.assertEqual(page.evaluate("document.documentElement.scrollWidth"), 320)
        for label, filename in [("Invoice PDF", "INV-0001.pdf"), ("Receipt PDF", "RCT-0001.pdf")]:
            with page.expect_download() as info:
                invoice_row.get_by_role("button", name=label, exact=True).click()
            self.assertEqual(info.value.suggested_filename, filename)
            self.assertTrue(Path(info.value.path()).read_bytes().startswith(b"%PDF"))
        self.assertEqual(self.json_api("/api/receipts")["receipts"][0]["payload"]["method"], "Cash")
        emails = self.command("outbox")
        self.assertEqual([mail["providerStatus"] for mail in emails], [502, 200, 200])
        self.assertIn("Return due:", emails[1]["text"])
        self.assertIn("Pickup:", emails[1]["text"])
        for mail, filename in zip(emails[1:], ["INV-0001.pdf", "RCT-0001.pdf"]):
            [attachment] = mail["attachments"]
            self.assertEqual(attachment["filename"], filename)
            self.assertEqual(self.command("pdf-pages", pdf=attachment["content"]), 1)
        self.assert_customer_downloads(page, [("Invoice PDF", "INV-0001.pdf"), ("Receipt PDF", "RCT-0001.pdf")])
        self.go(page, "invoices")
        panel = page.locator("#billingCorrectionPanel")
        for kind, number in [("invoice", "INV-0001"), ("receipt", "RCT-0001")]:
            invoice_row.get_by_role("button", name=f"Request {kind} correction").click()
            expect(panel.get_by_role("heading")).to_have_text(f"Correction request for {number}")
            expect(panel).to_contain_text("Payment recorded")
            panel.get_by_label("Reason for correction").fill(f"Review synthetic {kind} details.")
            panel.get_by_role("button", name="Save correction request").click()
            expect(panel.get_by_role("status")).to_contain_text("Correction request pending")
            expect(invoice_row.get_by_role("button", name=f"View {kind} correction request")).to_be_visible()
            panel.get_by_role("button", name="Close correction request").click()
        second, _ = self.open_staff_app(session="other")
        self.go(second, "invoices")
        for kind in ("invoice", "receipt"):
            second.get_by_role("button", name=f"View {kind} correction request").click()
            expect(second.locator("#billingCorrectionPanel")).to_contain_text(f"Review synthetic {kind} details.")
        self.assertEqual(page.evaluate("document.documentElement.scrollWidth"), 320)
        self.assertEqual(self.command("outbox"), emails)

    def test_cleanup_preview_projects_totals_without_removing_records(self):
        kept_one, kept_two, test_customer = "Demo Alpha", "Demo Beta", "Synthetic Test Record"
        jobs = [
            dict(id="demo-alpha", customer=kept_one, total=300, paid=True, date="2026-12-05"),
            dict(id="demo-beta", customer=kept_two, total=240, paid=False, date="2026-12-05"),
            dict(id="test-job", customer=test_customer, total=700, paid=True, date="2026-12-05"),
        ]
        expenses = [dict(id="test-expense", description="Synthetic fuel expense",
                         amount=10, businessUse=100, date="2026-12-05")]
        record = dict(jobs=jobs, expenses=expenses, deletedJobQuoteIds=[])
        options = dict(method="POST", headers={"Origin": APP},
                       body=json.dumps(dict(revision=1, record=record)))
        self.assertEqual(self.command("request", url=APP + "/api/ledger", options=options)["status"], 200)
        for job in jobs:
            invoice = dict(jobId=job["id"], customer=job["customer"], email=EMAIL,
                           abn="00000000000", date="2026-12-05", due="2026-12-12",
                           jobDate="2026-12-05", description="Synthetic hire", accountName="Synthetic account",
                           bsb="000000", account="00000000", total=job["total"], gst=False)
            options["body"] = json.dumps(invoice)
            self.assertEqual(self.command("request", url=APP + "/api/invoices", options=options)["status"], 200)
        saved = self.json_api("/api/ledger")
        invoices = self.json_api("/api/invoices")
        emails = self.command("outbox")

        page, _ = self.open_staff_app()
        self.go(page, "settings")
        page.get_by_text("Dashboard cleanup preview", exact=True).click()
        self.fill(page, cleanupCustomerOne="demo  alpha", cleanupCustomerTwo="DEMO BETA")
        expect(page.locator("#cleanupExpense")).to_have_value("10")
        page.get_by_role("button", name="Preview cleanup").click()
        expect(page.locator("#cleanupStatus")).to_contain_text("Read-only preview")
        panel = page.locator("#cleanupResults")
        expect(panel.get_by_role("row").filter(has_text="Income received")).to_have_text(
            "Income received$1,000.00$300.00")
        expect(panel.get_by_role("row").filter(has_text="Business expenses")).to_have_text(
            "Business expenses$10.00$0.00")
        expect(panel.get_by_text("Proposed for archive (3)")).to_be_visible()
        expect(panel.get_by_text("Protected customers and related records (4)")).to_be_visible()
        expect(panel.get_by_text("INV-0003", exact=False)).to_be_visible()
        expect(panel.get_by_text("Synthetic fuel expense", exact=False)).to_be_visible()
        self.assertTrue(panel.locator(".tablewrap").evaluate(
            "node => node.scrollWidth <= node.clientWidth"
        ))
        self.fill(page, cleanupCustomerTwo="Unknown customer")
        expect(panel.locator("table")).to_have_count(0)
        page.get_by_role("button", name="Preview cleanup").click()
        expect(page.locator("#cleanupStatus")).to_contain_text("No saved job or invoice matches Unknown customer")
        expect(panel.locator("table")).to_have_count(0)
        self.assertEqual(self.json_api("/api/ledger"), saved)
        self.assertEqual(self.json_api("/api/invoices"), invoices)
        self.assertEqual(self.command("outbox"), emails)

        self.fill(page, cleanupCustomerTwo="DEMO BETA")
        page.get_by_role("checkbox", name="Include test hires", exact=False).check()
        page.get_by_role("button", name="Preview cleanup").click()
        expect(panel.get_by_text("Proposed for archive (3)")).to_be_visible()
        page.get_by_role("button", name="Archive 3 records").click()
        expect(page.locator("#cleanupStatus")).to_have_text("Archived 3 records.")
        expect(page.get_by_role("button", name="Restore archived records")).to_be_visible()
        self.wait_for_sync(page)
        expect(page.locator("#mIncome")).to_have_text("$300.00")
        expect(page.locator("#mExpenses")).to_have_text("$0.00")
        self.assertEqual(len(self.json_api("/api/invoices")["invoices"]), 2)
        page.get_by_role("button", name="Restore archived records").click()
        expect(page.locator("#cleanupStatus")).to_have_text("Cleanup restored.")
        self.wait_for_sync(page)
        expect(page.locator("#mIncome")).to_have_text("$1,000.00")
        expect(page.locator("#mExpenses")).to_have_text("$10.00")
        self.assertEqual(self.json_api("/api/invoices"), invoices)
        self.assertEqual(self.command("outbox"), emails)

    def test_management_screens_fit_phone_and_tablet_with_long_customer_name(self):
        page, _ = self.open_staff_app(width=360)
        expect(page.locator(".top .brand img")).to_have_js_property("naturalWidth", 1024)
        self.go(page, "newjob")
        self.fill(page, customer="Synthetic long business name " + ("X" * 90))
        page.get_by_role("button", name="Save job").click()
        self.go(page, "dashboard")
        for width in (320, 360, 390, 768, 820, 1280):
            page.set_viewport_size({"width": width, "height": 844})
            logo = page.locator(".top .logo").bounding_box()
            badge = page.locator(".top .pill")
            expect(badge).to_be_visible()
            expect(badge).to_have_css("font-size", "10px")
            self.assertGreaterEqual(logo["width"], 84)
            self.assertLessEqual(logo["width"], 132)
            heading = page.locator(".top h1").bounding_box()
            self.assertLessEqual(logo["x"] + logo["width"], heading["x"])
            self.assertLessEqual(heading["x"] + heading["width"], badge.bounding_box()["x"])
            for view in ("dashboard", "newjob", "quotes", "jobs", "customers", "dryhire", "invoices", "expenses", "tax", "settings"):
                self.go(page, view)
                dimensions = page.evaluate(
                    "() => ({viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth})"
                )
                self.assertLessEqual(dimensions["content"], dimensions["viewport"], (width, view, dimensions))
