"""Run with Python Playwright and Chromium. All requests are intercepted."""
import json
import os
from pathlib import Path
import re
import subprocess
import unittest

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HOST = "https://app.kmlminiloaders.com.au"
PAGES = "https://kmlminiloaders.github.io/kml-hire-app/"
KEY = "kmlHireManager_v1"
DRY_JOB = dict(id="dry-job", customer="Synthetic Hire", date="2026-12-05",
               type="dry", days=3, total=1030, attachment=180, paid=True,
               attachmentSelection=[dict(name="Power head", rate=60)])
WET_JOB = dict(id="wet-job", customer="Synthetic Wet Hire", date="2026-12-05",
               type="wet", hours=3, total=490, travel=40, paid=False, quoteId="wet-quote")
SIGNED = dict(status="out", customer=DRY_JOB["customer"], out="2026-12-05T09:15",
              due="2026-12-08T09:15", start="120", allowance=6, held=500,
              checksOut=[0], inspections={"out": [{"condition": "OK", "notes": "Signed check"}]})


class ReliabilityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(
            executable_path=os.environ.get("KML_CHROMIUM_PATH"),
            args=["--host-resolver-rules=MAP * ~NOTFOUND"],
        )
        cls.private_html = subprocess.check_output([
            "node", "--input-type=module", "-e", """
import { openWorker, privateOrigin } from './tests/support/worker.mjs';
const app = await openWorker();
const response = await app.request(privateOrigin + '/');
if (!response.ok) throw Error('Private app returned ' + response.status);
process.stdout.write(await response.text());
app.close();
"""], cwd=ROOT, text=True)
        cls.pages_html = (ROOT / "index.html").read_text()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def open_app(self, jobs, *, handovers=None, quotes=None, public=False):
        self.ledger = dict(jobs=jobs, expenses=[], deletedJobQuoteIds=[])
        self.revision = 1
        self.ledger_writes = []
        self.return_writes = []
        self.quote_deletes = []
        self.protected_ids = set()
        self.return_error = False
        self.dialogs = []
        state = {**self.ledger, "handover": handovers or {}, "quotes": quotes or [],
                 "ledgerBaseline": json.dumps(self.ledger, separators=(",", ":")),
                 "ledgerRevision": self.revision}
        if public:
            state["settings"] = {"apiUrl": "https://api.kml.invalid", "apiKey": "synthetic"}
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844},
                                       has_touch=True, is_mobile=True, service_workers="block")
        self.addCleanup(ctx.close)
        ctx.add_init_script(script=(
            f"if (!localStorage.getItem('{KEY}')) "
            f"localStorage.setItem('{KEY}', {json.dumps(json.dumps(state))});"
        ))
        ctx.route("**/*", self.handle_request)
        self.page = ctx.new_page()
        self.page.set_default_timeout(4000)
        self.errors = []
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.on("dialog", self.accept_dialog)
        self.page.goto(PAGES if public else HOST + "/")
        if not public:
            self.page.wait_for_function("ledgerReady && !ledgerBusy")

    def accept_dialog(self, dialog):
        self.dialogs.append(dialog.message)
        dialog.accept()

    def handle_request(self, route):
        url, method = route.request.url, route.request.method
        if url in {HOST + "/", PAGES}:
            route.fulfill(content_type="text/html", body=self.private_html if url.startswith(HOST) else self.pages_html)
        elif url in {PAGES + module for module in ("customer-documents.js", "branding.js", "brand-assets.js")}:
            route.fulfill(content_type="application/javascript", body=(ROOT / url.removeprefix(PAGES)).read_text())
        elif match := re.fullmatch(r"(?:" + re.escape(PAGES) + "|" + re.escape(HOST + "/") + r")(brand/[a-f0-9]{12}/[a-z0-9.-]+)", url):
            route.fulfill(path=ROOT / match[1])
        elif url == HOST + "/api/ledger":
            if method == "POST":
                data = route.request.post_data_json
                self.ledger_writes.append(data)
                before = {job["id"] for job in self.ledger["jobs"]}
                after = {job["id"] for job in data["record"]["jobs"]}
                if self.protected_ids.intersection(before - after):
                    route.fulfill(status=409, json={"error": "A job with a signed collection cannot be deleted."})
                    return
                if data["revision"] != self.revision:
                    route.fulfill(status=409, json={"error": "Cloud records changed."})
                    return
                self.ledger = data["record"]
                self.revision += 1
            route.fulfill(json={"record": self.ledger, "revision": self.revision})
        elif url.startswith(HOST + "/api/deposit-check?job="):
            route.fulfill(json={"issued": getattr(self, "invoice_issued", False)})
        elif url == HOST + "/api/hire-agreement":
            route.fulfill(json={"text": "Synthetic agreement", "version": "test"})
        elif url.startswith(HOST + "/api/hire-drafts/"):
            route.fulfill(status=503, json={"error": "Synthetic draft connection interruption"})
        elif url == HOST + "/api/hire-returns/dry-job" and method == "POST":
            data = route.request.post_data_json["record"]
            self.return_writes.append(data)
            if self.return_error:
                route.fulfill(status=503, json={"error": "Synthetic connection interruption"})
            else:
                route.fulfill(json={"record": {**data, "notesBack": "Confirmed cloud return"}})
        elif method == "DELETE" and "/api/quotes/" in url:
            self.quote_deletes.append(url.rsplit("/", 1)[-1])
            route.fulfill(json={"ok": True}, headers={"Access-Control-Allow-Origin": "*"})
        elif method == "OPTIONS" and url.startswith("https://api.kml.invalid/"):
            route.fulfill(status=204, headers={"Access-Control-Allow-Origin": "*",
                          "Access-Control-Allow-Methods": "GET,DELETE,OPTIONS",
                          "Access-Control-Allow-Headers": "content-type,x-kml-key"})
        elif url.endswith("/api/quotes"):
            route.fulfill(json={"quotes": []}, headers={"Access-Control-Allow-Origin": "*"})
        else:
            route.abort()

    def test_quote_chime_once_per_new_acceptance(self):
        self.open_app([])
        page = self.page
        page.evaluate("""() => {
          window.tones=[];
          window.AudioContext=class {
            state='running';
            currentTime=0;
            async resume(){}
            async close(){}
            createOscillator(){return {frequency:{},connect:g=>g,start(t){tones.push(t)},stop(){}}}
            createGain(){return {connect(){},gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}}}}
          };
          window.remote=[{id:'old',status:'accepted',customer:'Dummy',total:300,hire_type:'dry',days:1},
                         {id:'new',status:'sent',customer:'Example',total:300,hire_type:'dry',days:1}];
          const original=apiCall;
          apiCall=(path,...args)=>path==='/api/quotes'?Promise.resolve({quotes:remote}):original(path,...args);
        }""")
        page.locator('[data-view=quotes]').click()
        page.locator('#quoteSound').click()
        page.evaluate('refreshQuotes(true)')
        self.assertEqual(page.evaluate('tones.length'), 2)
        page.evaluate("remote[1].status='accepted'")
        page.evaluate('refreshQuotes(true)')
        page.evaluate('refreshQuotes(true)')
        self.assertEqual(page.evaluate('tones.length'), 4)
        page.locator('#quoteSound').click()
        page.evaluate("notifyAccepted('third','sent','accepted')")
        self.assertEqual(page.evaluate('tones.length'), 4)
        self.assertEqual(self.errors, [])

    def test_dry_deposit_excludes_bond(self):
        self.open_app([])
        p=self.page
        p.locator('[data-view=newjob]').click()
        self.assertFalse(p.locator('#jobDeposit').is_visible())
        p.locator('#hireType').select_option('dry')
        p.locator('#customer').fill('Synthetic')
        p.locator('#jobDeposit').fill('301')
        self.assertFalse(p.locator('#jobDeposit').evaluate('e=>e.validity.valid'))
        p.locator('#jobDeposit').fill('100.25')
        p.locator('#jobBond').fill('500')
        p.get_by_role('button',name='Save job').click()
        self.assertEqual(p.evaluate('[sums().income,sums().outstanding,db.jobs[0].paid]'),[100.25,199.75,False])
        p.evaluate("show('dryhire');document.getElementById('dhJob').value=db.jobs[0].id;openHire(true)")
        self.assertEqual(p.locator('#dhBond').input_value(),'500')
        self.assertEqual(p.locator('#dhHeld').input_value(),'0')
        self.assertEqual(p.evaluate("db.jobs[0].paid=true;[sums().income,sums().outstanding]"),[300,0])
        self.assertEqual(self.errors, [])

    def test_deposit_on_accepted_dry_job_preserves_agreed_price(self):
        self.open_app([dict(DRY_JOB, paid=False, total=915, quoteId="dry-quote")])
        page = self.page
        page.evaluate("editJob('dry-job')")
        page.locator('#jobDeposit').fill('50')
        page.get_by_role('button',name='Save job').click()
        page.wait_for_function('db.jobs[0].depositCents===5000')
        self.assertEqual(page.evaluate('[db.jobs[0].total,sums().income,sums().outstanding]'),[915,50,865])
        page.evaluate("editJob('dry-job')")
        self.assertTrue(page.locator('#jobDeposit').evaluate('e=>e.readOnly'))
        self.assertEqual(self.errors, [])

    def open_return(self):
        self.page.locator("[data-view=dryhire]").click()
        self.page.locator("#dhJob").select_option(DRY_JOB["id"])

    def stored(self):
        self.assertEqual(self.errors, [])
        return self.page.evaluate("key => JSON.parse(localStorage.getItem(key))", KEY)

    def test_recorded_excess_rate_stays_locked_and_missing_rates_stay_blank(self):
        for status, saved_rate, displayed in [("out", None, ""), ("returned", 68, "68"), ("out", 0, "0")]:
            with self.subTest(status=status, rate=saved_rate):
                handover = {**SIGNED, "status": status, "excessRate": saved_rate}
                self.open_app([DRY_JOB], handovers={DRY_JOB["id"]: handover})
                self.open_return()
                self.page.get_by_role("button", name="1. Booking").click()
                rate = self.page.locator("#dhExcessRate")
                self.assertTrue(rate.is_disabled())
                self.assertEqual(rate.input_value(), displayed)
                self.assertEqual(self.stored()["handover"][DRY_JOB["id"]], handover)

    def test_return_draft_reloads_and_survives_failed_submission(self):
        self.open_app([DRY_JOB], handovers={DRY_JOB["id"]: SIGNED})
        self.open_return()
        fields = {"#dhBack": "2026-12-08T09:30", "#dhEnd": "140",
                  "#dhRefund": "450", "#dhRetained": "50", "#dhNotesBack": "Synthetic return notes"}
        for selector, value in fields.items():
            self.page.locator(selector).fill(value)
        self.page.locator('input[name="inspect-back-0"][value="Issue"]').check()
        for box in self.page.locator("#dhChecksBack input").all():
            box.check()
        self.assertEqual(self.stored()["handover"][DRY_JOB["id"]], SIGNED)

        self.page.reload()
        self.open_return()
        for selector, value in fields.items():
            self.assertEqual(self.page.locator(selector).input_value(), value)
        self.assertTrue(self.page.locator('input[name="inspect-back-0"][value="Issue"]').is_checked())
        self.assertEqual(self.page.locator("#dhChecksBack input:checked").count(), 6)
        self.assertIn("Return draft restored", self.page.locator("#dhDraftStatus").inner_text())

        self.return_error = True
        with self.page.expect_event("dialog"):
            self.page.get_by_role("button", name="Record return").click()
        self.assertIn("Synthetic connection interruption", self.dialogs[-1])
        self.assertIn(DRY_JOB["id"], self.stored()["returnDrafts"])
        self.assertEqual(self.stored()["handover"][DRY_JOB["id"]]["status"], "out")
        self.return_error = False
        self.page.get_by_role("button", name="Record return").click()
        self.page.wait_for_function("db.handover['dry-job'].status === 'returned'")
        self.assertEqual(len(self.return_writes), 2)
        self.assertNotIn(DRY_JOB["id"], self.stored()["returnDrafts"])
        self.assertEqual(self.stored()["handover"][DRY_JOB["id"]]["notesBack"], "Confirmed cloud return")

    def test_accepted_wet_job_preserves_price_on_both_app_versions(self):
        for public in [False, True]:
            with self.subTest(public=public):
                self.open_app([WET_JOB], public=public)
                self.page.locator("[data-view=jobs]").click()
                self.page.get_by_role("button", name="Edit", exact=True).click()
                self.assertTrue(self.page.locator("#hireType").is_disabled())
                self.assertEqual(self.page.locator("#jobTotal").inner_text(), "$490.00")
                self.page.locator("#hours").fill("5")
                self.page.locator("#notes").fill("Revised internal estimate")
                self.page.locator("#jobForm button[type=submit]").click()
                saved = self.stored()["jobs"][0]
                self.assertEqual((saved["total"], saved["travel"], saved["hours"]), (490, 40, 5))
                self.assertEqual(saved["date"], WET_JOB["date"])

    def test_pages_wet_hire_quote_print_and_invoice_use_fixed_price(self):
        quote = {"id": "legacy-quote", "quoteNumber": "LOCAL-001", "hireType": "wet", "customer": "Synthetic",
                 "total": 490, "status": "draft", "items": [{"description": "Wet hire – 3 hours", "amount": 450},
                 {"description": "Travel / delivery", "amount": 40}], "notes": "Internal margin 25%"}
        self.open_app([WET_JOB], quotes=[quote], public=True)
        quote_items = self.page.evaluate("quotePayload().items")
        self.assertIn("fixed price", quote_items[0]["description"])
        self.assertNotIn("hours", quote_items[0]["description"])

        self.page.evaluate("window.open = () => ({document:{write:html=>window.printedQuote=html, close:()=>{}}})")
        self.page.locator("[data-view=quotes]").click()
        self.page.get_by_role("button", name="Print", exact=True).click()
        self.page.wait_for_function("typeof window.printedQuote === 'string'")
        printed = self.page.evaluate("window.printedQuote")
        self.assertIn("$490.00", printed)
        self.assertIn("$40.00", printed)
        self.assertNotIn("3 hours", printed)
        self.assertNotIn("25%", printed)

        self.page.locator("[data-view=jobs]").click()
        self.page.get_by_role("button", name="Invoice", exact=True).click()
        self.assertIn("fixed price", self.page.locator("#invDescription").input_value())

    def test_existing_attachments_and_manual_charge_stay_on_job_edit(self):
        self.open_app([{**DRY_JOB, "attachment": 220, "total": 1070}])
        self.page.locator("[data-view=jobs]").click()
        self.page.get_by_role("button", name="Edit", exact=True).click()
        self.assertTrue(self.page.get_by_label("Power head", exact=False).filter(visible=True).is_checked())
        self.assertEqual(self.page.locator("#attachment").input_value(), "220")
        self.page.locator("#notes").fill("Updated collection notes")
        self.page.locator("#jobForm button[type=submit]").click()
        saved = self.stored()["jobs"][0]
        self.assertEqual(saved["attachmentSelection"], DRY_JOB["attachmentSelection"])
        self.assertEqual((saved["attachment"], saved["total"]), (220, 1070))

    def test_quote_deletion_keeps_hire_job_with_or_without_local_handover(self):
        job = {**DRY_JOB, "quoteId": "dry-quote"}
        quote = dict(id="quote", apiId="dry-quote", quoteNumber="TEST-01",
                     customer=job["customer"], status="accepted", items=[], total=job["total"])
        for local, public in [(True, False), (False, False), (True, True)]:
            with self.subTest(local_handover=local, public=public):
                self.open_app([job], handovers={job["id"]: SIGNED} if local else {}, quotes=[quote], public=public)
                self.protected_ids.add(job["id"])
                self.page.locator("[data-view=quotes]").click()
                self.page.get_by_role("button", name="Delete", exact=True).click()
                self.page.wait_for_function("!deletingQuotes.size && db.quotes.length === 0")
                self.assertEqual(self.quote_deletes, ["dry-quote"])
                self.assertEqual(len(self.ledger_writes), 0 if local else 1)
                self.assertEqual(self.stored()["jobs"], [job])
                self.assertEqual(self.page.evaluate("sums().income"), job["total"])
                if not local:
                    self.assertIn("signed collection cannot be deleted", self.dialogs[-1])

    def test_job_without_handover_can_still_be_deleted(self):
        self.open_app([WET_JOB])
        self.page.locator("[data-view=jobs]").click()
        self.page.get_by_role("button", name="Delete", exact=True).click()
        self.page.wait_for_function("db.jobs.length === 0")
        self.assertEqual(self.ledger["jobs"], [])
        self.assertEqual(self.stored()["deletedJobQuoteIds"], [WET_JOB["quoteId"]])


if __name__ == "__main__":
    unittest.main(verbosity=2)
