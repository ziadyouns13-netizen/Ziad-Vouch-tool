# Ziad Younes Tool: code review and language recommendation

Date: 18 Dec 2026. File reviewed: `GL_Sample_Tracer.html` (backup of the version before this review: `GL_Sample_Tracer.before-review.html`).
Tested on the real files in `testing data/` (case 1 QuickBooks Online GL, 18,539 rows; 3 samples; trial balance; 8 bank statements) in a browser.

## 1. Issues found and FIXED in this session

| # | Severity | Issue | Effect before the fix | Fix |
|---|---|---|---|---|
| 1 | Critical | **Sign convention.** The engine assumed debit = positive and credit = negative. QuickBooks Online exports show *natural* signs: a deposit shows +815.03 in the bank **and** +815.03 in revenue. | Every "sums to zero" / "bank + AP = 0" check failed. Your 3 samples came out "Multiple Possible Matches, Low". | The tool now pairs the two sides of each transaction, works out which accounts are shown credit-positive and converts them. GLs that are already debit/credit signed are left unchanged. The validation report and each sample tab say when this happens. |
| 2 | High | **Credit cards under the "Accounts payable" leadsheet** were treated as AP accounts. | Card routes (7) were never used for this client, and card rows polluted the AP allocation. | Names such as "Credit Card", Visa, Amex and Mastercard under an AP leadsheet become credit card accounts. |
| 3 | High | **Full-path Split names.** The QBO Split column says `1121 Cash and Cash Equivalents:Bank Checking Accounts:Primary Checking (x)`, but the account column says `1121 Primary Checking (x)`. The code compared them as plain text. | The deposit → bank step and the sample "Split" check could never match on QBO files. | New account resolver (account number + last name segment). Used for Split, the sample Acc and the deposit's bank row. |
| 4 | High | **QBO type names** ("Bill Payment (Check)", "Credit Card Expense") and case-sensitive type comparison. | Expense route 5 failed with the default settings: 0 of 17 real bills matched. | Type names are compared case-insensitively, and the QBO names are recognised automatically. |
| 5 | Medium | **Postings to a parent cash account** (for example "1100 Cash and Cash Equivalents"). The TB lists only the sub-accounts. | Customer payments posted to the parent account were "not found in a bank account" (16 of 40 test invoices were Partially Matched). | Parent accounts of the tied bank accounts are also treated as bank. This is reported in the validation. |
| 6 | Medium | The hint "document exists under a different name" was **unreachable**: the main loop only called the invoice route when the name already matched. | The user got a generic "not found" message. | Wired in for invoices and bills. It is shown only when the other name really differs. |
| 7 | Medium | Samples with **no Num** (direct deposits, like your 3 samples) raised the warning "cannot be matched". | A false warning: they did match. | The warning is now raised only if the Name is empty, or if the Num is empty and Acc/Amount are missing too. |
| 8 | Low | The default AR/UF/AP names that the tool adds itself were reported as "could not be tied". | A noisy warning about "undeposited funds". | Defaults are no longer reported. |
| 9 | Low | Header detection: a prefix match (for example "Account Type") could win over the exact header ("Account"). | Wrong column picked on some exports. | Exact header names now take priority. |
| 10 | Low | Statement parser: a Credits column printed to the **left** of Debits gave a negative width. | No amounts were read on those bank layouts. | The width is now always positive, whichever column comes first. |
| 11 | Low | Run button: double-clicks started two runs, and "Working..." never appeared before the page froze. | Duplicate runs; looked hung. | Buttons are disabled while running, and the page repaints before the heavy work. |
| 12 | Cosmetic | A dead line wrote a meaningless message that was immediately overwritten. | None. | Removed. |

**Results on the real case 1 data (before → after):**
- **Your 3 samples:** Multiple Possible Matches (Low) → **Matched (High)**, each with a bank screenshot.
- **40 real invoices used as samples:** 17 → **32 Matched**; Partially Matched 16 → **0**. The 6 "Multiple Possible Matches" are real ambiguity: same-amount payments with no reference.
- **17 real bills used as samples:** 0 → **4 Matched**. Most of the 7 Unmatched are bills still open in AP; for example bill 7128 was paid by an "Expense" directly from the bank, not through AP.

**Not yet verified:**
- The tool still needs to be checked in your own Excel (handoff item 1).
- The Node test suite (`tests/` in the bundle zip) could not be run, because Node is not installed on this PC. It should be run after installing Node.

## 2. Remaining issues and enhancements (NOT yet changed)

### Correctness / audit quality
**Status (18 Dec 2026): items 1–7 are FIXED** (TypeScript engine, covered by `tests/audit-rules.test.ts` and the golden test, which now includes case 2). Item 8 remains. What was done:
- 1: a statement line is evidence only within 10 days of the GL date (60 for checks), and is reserved for one GL bank row (samples sharing a batch deposit share it).
- 2–3: deposits are assigned once; the order of preference is same memo (QuickBooks "Payment ID") → same customer → other/blank name (flagged) → combination of payments. A bank deposit equal to all Undeposited Funds deposit lines of the day (QuickBooks Payments batch) is accepted as the bank side, with a note.
- 4: a payment dated before a later document of exactly the same amount (≤ 90 days) is allocated as a prepayment, always "Needs Review".
- 5: evidence and a screenshot for every payment of a sample.
- 6: a Sample # with several documents gives one result per document ("5 (1 of 2)").
- 7: allowance / other receivables are not AR; accruals, payroll and deposit liabilities are not AP.
- Also: "Num" beats "Ref" in the samples header (Ref becomes the Sample #); "Memo/Description" is read; bill payments' bank row is narrowed to the same vendor; voided (zero) documents say so; Wells Fargo statements (amount before description) are read; Revenue/Expense is set automatically from the samples' Transaction Type.

1. **Statement evidence has no date limit.** `findLine` takes the nearest line with the same amount, even months away, and the same statement line can be used as evidence for two samples. Suggest: flag lines more than about 7 days away as "weak evidence", and never reuse a line.
2. **One deposit can be credited to two payments.** `depFor` tracks used UF payments but not used deposits, so two equal same-name payments can point at the same deposit.
3. **An exact-amount deposit under a different or blank name is dropped completely** instead of being kept as a lower-confidence candidate.
4. **Prepayments are ignored.** A payment dated before its invoice is never allocated.
5. **Evidence only for the first payment** of a sample with several payments (handoff item 4).
6. **Only the first document per Sample #** is traced, when one sample has lines for different documents.
7. **AR role is too broad.** Any leadsheet containing "receivable" (for example "Other receivable, net", which holds "Allowance for Bad Debts") becomes AR.
8. ~~Credit card settlement from the bank is not traced (handoff item 5).~~ **FIXED (18 Dec 2026, tested on case 3, case 3 client / Amex).** A card charge (route 7, or a bill paid by card) is followed to the bank payment(s) that paid the card off, by the card-balance rule (a payment clears the oldest balance first, starting from the opening balance read from the GL Balance column, or inferred when there is none). Charges cleared by a refund are "Needs Review"; charges still unpaid at the GL end are noted. The sample tab has a "Card balance paid from the bank" section, and the evidence shows the card statement line plus the bank statement line of the payment. A statement "New Balance" check was considered and rejected: this client pays the current balance, not the statement balance, so it would wrongly fail. Also added: "Total for ..." subtotal lines are ignored when tying accounts; swapped Date / Transaction Type sample columns are detected and put back; a samples account longer than the GL's ("Professional Fees - Accounting" → "Accounting") is matched when only one GL account fits; Amex statements (2-digit years, "Account Ending 1-x") are read.

### Performance
9. ~~**Combination search can explode.**~~ **FIXED (18 Dec 2026).** Reading, validation and tracing now run in a Web Worker, so the page never freezes; the combination search has a hard budget (200,000 steps), and a combination found when the budget ran out is marked ambiguous (Multiple / flagged), never presented as the only one. Was: `subsets` (up to 5 of 25 payments, for every deposit) runs on the page's main thread; a large GL with many Undeposited Funds deposits can freeze the page. Move the engine into a Web Worker and add a time/size cap.
10. The GL sheet is converted to rows 2-3 times (`scan` is called again inside `readRows`, and in validation). It takes about 0.6 s on the 18.5k-row file, which is fine for now.

### Security / privacy
11. ~~Libraries are loaded from cdnjs~~ **FIXED (18 Dec 2026): everything is inside GL_Sample_Tracer.html** (SheetJS, PDF.js and its worker, ExcelJS, Tesseract engine + English data, fonts). Nothing is requested from the internet; checked in the browser (no outside requests) and opened by double-click (file://) in Edge. Was: libraries loaded from cdnjs **without integrity (SRI) hashes**, and fonts come from Google. A compromised CDN could read client data in the page. Add `integrity=` hashes, or use the offline app build (bundled libraries) as the standard version for clients.
12. ~~OCR downloads its engine and language data at run time.~~ **FIXED (18 Dec 2026)** with item 11. Bundle them for fully offline use.

### Maintainability (the biggest long-term risk)
13. The whole engine is written as **one-letter, minified-style code** in a single 70 KB HTML file (`R`, `L`, `fl`, `cr`, `pen`...). Every change risks breaking something else; the OCR block was accidentally deleted once already.
14. Tests depend on cutting code out of the HTML by comment markers (`/*CORE*/`...), and on private files that are not in the bundle.
15. Leftover tolerance code (`tolA=0`, the `approx` flags, "within tolerance" messages) is dead: the tolerance was removed.
16. Workpaper dates are written as text (`2026-03-18`) and amounts have no number format. Use real Excel dates and `#,##0.00`.

## 3. Should the code be rewritten in a better language?

**Recommendation: do not move to a different language. Move to TypeScript (typed JavaScript), restructured into modules, and still build it into the same single HTML file / offline app.**

Why:
- **The real requirements point to the browser.** Client data must stay on the user's PC. The team must open it without installing anything, it should work on phones (PWA), and it needs PDF reading, OCR and Excel writing. The browser plus the current libraries (SheetJS, PDF.js, ExcelJS, Tesseract) already do all of this.
- **The problem is structure, not the language.** The bugs above come from cramped code with no types and no structure, not from JavaScript itself. TypeScript keeps every line of working logic (a gradual conversion, not a rewrite) and adds named types such as `GlRow`, `Sample` and `TraceResult`. The compiler then catches mistakes like comparing a full-path Split to an account name.
- **Same delivery.** A build tool (Vite plus a single-file plugin) outputs one `GL_Sample_Tracer.html`, exactly like today, plus the PWA zip.

Proposed structure:
```
src/engine/   parse.ts, accounts.ts (TB tie, resolver, polarity), allocate.ts, deposits.ts, routes.ts, status.ts
src/evidence/ statement.ts, ocr.ts, screenshot.ts
src/output/   workbook.ts
src/ui/       app.ts (+ engine running in a Web Worker)
tests/        engine tests with Vitest on synthetic data + an anonymised copy of a real GL
```

Alternatives considered:

| Option | Pros | Cons for this tool |
|---|---|---|
| **TypeScript, still in the browser (recommended)** | Keeps everything that works; no install for users; private by design; phone support; typed and testable | Needs Node.js on the developer's PC only (not on users' PCs) |
| Python (pandas, openpyxl, pdfplumber) | Very good data libraries; easy for analysts to read | Each auditor must install Python or run an .exe (often blocked by firm IT or antivirus); no phone support; a full rewrite of tested logic |
| C# / .NET desktop app | Fast; .NET is already on this PC; strong Excel libraries | Windows only, needs installation, no phones; a full rewrite |
| Web server (any language) | Central updates | Client data would leave the PC: conflicts with your privacy rule |

**Status (18 Dec 2026): step 2 is done.** The code is now TypeScript in `src/` (engine, evidence, output, ui), built into the same single `GL_Sample_Tracer.html`. The behaviour is unchanged: 38 tests reproduce the previous version exactly, and the downloaded Excel was compared cell by cell. See `README.md`. Items 13–15 of section 2 are resolved by this step.

Suggested order: (1) confirm the fixes above on your Excel and statements → (2) set up the TypeScript project and move the engine into modules with no behaviour change, keeping the current tests green → (3) Web Worker and SRI → (4) the audit-quality items in section 2.
