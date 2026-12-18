# Ziad Younes Tool: project handoff (continue in a new Claude session)

Written at the end of the previous session. Upload this file together with `GL_Sample_Tracer.html` (the current tool) to the new session and say: "Continue the Ziad Younes Tool project from this handoff."

## 1. What the project is
- **User:** an audit professional who vouches (traces) audit samples through a client's General Ledger (GL) to the bank. They want to share the tool with their team and use it for clients.
- **Tool name and branding:** "Ziad Younes Tool", signature stamp **"Auditing Smarter. Faster. Simpler."** Futuristic dark glass design. Footer: "All Respect for Ziad Younes".
- **What it does:** the user uploads the GL, the samples, and a trial balance (and optionally bank/credit card statement PDFs). For each sample the tool finds the route from revenue/expense through AR/AP and Undeposited Funds to the bank, and produces an Excel workpaper with one tab per sample, plus bank-statement screenshots.
- **Everything runs in the browser.** No file is uploaded anywhere. No AI service is used at runtime.

## 2. Files
| File | Purpose |
|---|---|
| `GL_Sample_Tracer.html` | The whole tool (single HTML file, about 70 KB). Open it in Chrome or Edge. Needs internet only to load libraries from cdnjs. |
| `Ziad_Younes_Tool_App.zip` (delivered separately in the chat) | Offline installable app (PWA) with the libraries bundled. Upload the folder to GitHub Pages / Netlify to install on phones. OCR engine still needs internet. |
| Hosted page | https://claude.ai/artifact/So762Q4H38o8JEyRXFbLz1 (private to the user until they share it; PDF/OCR features may not work there because of the page's security rules). |
| `tests/` | Node test scripts (see section 9). |
| `Trial_Balance_filled.xlsx` | Example trial balance for the Hot Harry's GL (column A leadsheet, column B GL account names). |

Libraries (cdnjs, pinned): SheetJS xlsx 0.18.5, PDF.js 3.11.174, ExcelJS 4.4.0, Tesseract.js 5.1.1.

## 3. Inputs
1. **General Ledger (.xlsx):** needs Type, Date, Account, Amount; recommended Num, Name, Split; optional Memo. Many alternative header names are recognised (Transaction Type, Txn Date, Number, Customer, Vendor, GL Account, Offset Account, Transaction Amount, Description...).
2. **Samples (.xlsx):** needs Num and Name; recommended Sample #; Acc, Date and Amount are needed for directly booked samples (no invoice or bill). Several lines can share one Sample #.
3. **Trial balance (.xlsx):** column A leadsheet, column B (and following columns) GL account names. Roles come from the leadsheet wording: cash/bank = bank; card = credit card; receivable = AR; undeposited = Undeposited Funds; accounts payable/trade payable/creditors = AP. Names are tied to the GL automatically (exact normalised name, same name without account number, "Parent:Sub" sub-account, same last 4 digits for bank/card, or one name contained in the other). Names that cannot be tied are reported and ignored; an error appears if no bank account can be tied. **There is no manual account-mapping panel (the user removed it).**
4. **Bank/card statements (PDF, optional, multiple):** text PDFs (PDF.js) and scanned PDFs (Tesseract OCR after straightening the page). Each box has a small × to remove a wrong file.
5. Selector **"Samples are": Revenue or Expense.** "Advanced mapping" holds the GL type names (Invoice, Payment, Bill, Bill Pmt -Check).

## 4. The 8 tracing routes (each sample uses the first that fits)
Revenue: 1) Invoice > AR > Undeposited Funds > Bank; 2) Invoice > AR > Bank; 3) Direct revenue > Undeposited Funds > Bank; 4) Direct revenue > Bank.
Expense: 5) Bill > AP > Bill payment > Bank; 6) Direct expense > Bank; 7) Direct expense > Credit card; 8) Bill > AP > other payment entry (check/card) > Bank.
The results table, route panel and Summary sheet show the route used per sample.

## 5. Matching engine (inside the `/*CORE*/ ... /*END*/` block)
- Document numbers and names are normalised (case, spaces, punctuation). No fuzzy name matching. Amounts are whole cents. **Amounts must match exactly.**
- **Allocation engine** (`allocate`): per customer/vendor, in three passes: (1) one payment equals one open document, or one payment equals the sum of several documents; (2) several payments add up exactly to one document; (3) leftover payments are allocated oldest-first and flagged as inferred. A payment is never allocated twice. Payments larger than the open balance are left unallocated (may be prior-period).
- **Deposit search** (`depFor`): **no day limits.** It collects every deposit/combination of Undeposited Funds payments (up to 5 other payments, 25-payment pool) and picks the smallest date spread plus gap. A near tie raises "Multiple Possible Matches". A deposit dated before the payment, or an amount-combination match more than 21 days after the payment, is flagged "Needs Review" (never blocked).
- **Direct routes** (`dirS`): checks that the offsetting rows of the same transaction (type, date, name, number) sum to zero; flags duplicate transaction numbers and several possible offsetting entries.
- **Statuses:** Matched, Partially Matched, Multiple Possible Matches, Needs Review, Unmatched. Each result has confidence (High/Medium/Low/None with a score), matching criteria used, explanation, missing tracing step, unmatched amount and GL row references. Weak or approximate matches are never confirmed automatically.
- Removed on the user's request: amount tolerance, statement date tolerance, deposit search window.

## 6. Statement evidence and Excel output
- `parseStatement` reads transaction lines (dates, descriptions, amounts, Debit/Credit columns). `findLine` matches by account (last 4 digits), amount, direction and the nearest date. `shot` renders the page and draws a **yellow bar across the whole row**, with 2 rows above and below. `attachEvidence` adds the result to each sample.
- **`toXlsx(book, res)`** builds the final Excel with ExcelJS in one pass: Summary sheet (20 columns plus statement date/amount/evidence columns), one tab per sample ("MATCHING RESULT" block, 1) document, 2/3) bank side, 4) allocation and tracing history, then "4) Bank statement evidence": title, file/page/date/status line, description line, and the picture about 620 px wide).
- If no screenshot is possible, the tab says why. The message under the Run button states how many tabs got a screenshot and warns if no PDFs were uploaded or if the PDFs changed after the run.

## 7. State at the end of this session
**Done and tested**
- All 8 routes, allocation (partial, many-to-one, one-to-many), duplicates, validation report, header aliases, trial-balance tie, × remove buttons, route panel, statuses.
- Synthetic test suite: 28 of 28 pass. Real GL: 8 revenue samples trace as follows: samples 1-5 Matched (High); samples 6, 7, 8 "Multiple Possible Matches" (other payments of the same amount exist, so the chosen payment cannot be proven without a payment reference).
- Page-level test in a simulated browser: with a Chase text PDF attached, the downloaded Excel has one picture in each sample tab.
- OCR on the scanned Pittsfield Co-op statement (account 0798) works; January totals tie to the statement summary to the cent.

**Last fix (this session): Excel "repair" prompt.** The user's Excel reported "Repaired Part: /xl/worksheets/sheetN.xml part with XML error". Cause: the old code re-opened a SheetJS-written file with ExcelJS, which wrote `<sheetFormatPr customHeight="1"/>` without the required `defaultRowHeight`. Fix: the workbook is now built in one pass (`toXlsx`), with sanitised control characters and valid unique sheet names. XML parts were checked as well-formed in testing. **Not yet confirmed in real Excel: ask the user to open a fresh output and confirm there is no repair prompt.** During this fix the OCR helper functions (`makeOcr`, `estSkew`, `straighten`) were accidentally removed and then restored; the page test passes again.

## 8. Open items and next steps
1. **Confirm the new Excel output opens without a repair prompt in the user's Excel** (highest priority).
2. **Statements for the right account:** the 8 samples' deposits are in **Pittsfield Coop Retail -1549** (for example 518.00 on 31-Jan, 483.00 on 16-May). The only scanned statement received is for account 0798 (the weekly ACH account). Ask for the 1549 statements (Jan, Mar, May, Jul, Aug) and run the full trace to check the screenshots in each tab.
3. **Sample 6 (invoice 530, 280.00):** by oldest-first logic it traces to the 17-Jan payment (531 deposit dated 15-Jan, two days before the payment). The user's own example used the 16-May payment (483 deposit). Consider adding a manual choice of payment for a sample.
4. Statement screenshots are attached only for the first payment of a sample with several payments.
5. Not built: tracing the credit-card settlement from the bank; QuickBooks connection; extra routes.
6. **Deployment:** the user was setting up GitHub Pages (needs a public repository with `index.html` at the top level, then Settings > Pages > Deploy from branch). I offered to do it with a fine-grained token limited to one repository; the user has not provided one. The Intuit Accountant Suite plugin install card was shown; the user has not confirmed installing it. It is not connected to the tool.
7. Highlight style: the user's own edited file used a full-row yellow bar (implemented). Their first picture highlighted only the amount; ask if they prefer that.

## 9. Testing notes
Packages used in the sandbox: `xlsx`, `exceljs`, `pdfjs-dist@3.11.174`, `canvas`, `tesseract.js@5`, `@tesseract.js-data/eng`, `jsdom`. Test scripts in `tests/` (they read the user's private files from `/mnt/user-data/uploads/`, which are NOT in this bundle):
- `tcore.js`: 28 synthetic scenarios covering all 8 routes, partial payments, duplicates, ambiguity.
- `treal.js`: runs the real GL, samples and trial balance through validation and tracing.
- `ttie.js`, `tval.js`: trial-balance tie and file-validation cases.
- `tui.js`, `tfull.js`: page tests in jsdom (the second one attaches a PDF and inspects the downloaded workbook).
Test scripts extract code from the HTML by the markers `/*CORE*/`, `/*END*/`, `/*EV*/`, `/*EVEND*/`. Edit the HTML with small, exact replacements and re-run the tests after each change. Always check that the OCR helper block (after `toXlsx`) survives edits.

## 10. User preferences and working style
- Wants fewer manual options and automatic detection (removed: account mapping panel, tolerance and window settings).
- Wants audit-ready explanations: never fabricate a match, show GL row references, flag ambiguity.
- Prefers plain explanations and complete files they can use directly; writes in English with minor typos.
- Client data is sensitive: keep processing local in the browser.

## 11. Starter prompt for the new session
> I'm continuing the Ziad Younes Tool project (audit vouching tool). I attached the handoff file and the current `GL_Sample_Tracer.html`. Please read the handoff first. My next step is: [your request].
