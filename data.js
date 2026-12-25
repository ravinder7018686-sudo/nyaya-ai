/* NyayaAI reference data. Plain globals so the site needs no build step. */
"use strict";

const LINKS_CHECKED = "25 December 2026";

const MODULES = [
  ["assistant", "✦", "Legal Assistant", "Ask questions and follow up."],
  ["research", "⌕", "Legal Research", "Structured research reports."],
  ["drafting", "✎", "Legal Drafting", "Choose a court, draft and edit."],
  ["review", "◎", "Legal Review & Case Strength", "Strengths, gaps and risks."],
  ["moot", "⚖", "Moot Court", "Arguments, memorials and practice."],
  ["judgments", "▣", "Judgment Search", "Supreme Court and High Courts."],
  ["citations", "❝", "Citation Checker", "Check a case reference."],
  ["acts", "§", "Bare Acts", "Acts, official sources and sections."],
  ["templates", "▤", "Legal Templates", "Editable starting formats."],
  ["documents", "🗂", "My Documents", "Saved on this device."],
  ["hierarchy", "🏛", "Indian Legal System", "Government and court hierarchy."],
];

const HIGH_COURTS = [
  ["himachal", "Himachal Pradesh"], ["delhi", "Delhi"], ["punjab", "Punjab and Haryana"], ["allahabad", "Allahabad"],
  ["bombay", "Bombay"], ["madras", "Madras"], ["calcutta", "Calcutta"], ["rajasthan", "Rajasthan"],
  ["andhra", "Andhra Pradesh"], ["chhattisgarh", "Chhattisgarh"], ["gauhati", "Gauhati"], ["gujarat", "Gujarat"],
  ["jk", "Jammu & Kashmir and Ladakh"], ["jharkhand", "Jharkhand"], ["karnataka", "Karnataka"], ["kerala", "Kerala"],
  ["mp", "Madhya Pradesh"], ["manipur", "Manipur"], ["meghalaya", "Meghalaya"], ["orissa", "Orissa"],
  ["patna", "Patna"], ["sikkim", "Sikkim"], ["telangana", "Telangana"], ["tripura", "Tripura"], ["uttarakhand", "Uttarakhand"],
];
// The database documentation lists no filter code for these three.
const NO_DB_FILTER = ["manipur", "telangana", "tripura"];

const OFFICIAL_SEARCH = [
  ["Supreme Court of India", "https://www.sci.gov.in/"],
  ["Digital Supreme Court Reports", "https://digiscr.sci.gov.in/"],
  ["High Court of Himachal Pradesh", "https://highcourt.hp.gov.in/"],
  ["eCourts High Court Services (case status, all High Courts)", "https://hcservices.ecourts.gov.in/"],
  ["eCourts Judgments Search (High Courts and Supreme Court)", "https://judgments.ecourts.gov.in/"],
];

const HP_DISTRICTS = ["Bilaspur", "Chamba", "Hamirpur", "Kangra", "Kinnaur", "Kullu", "Lahaul-Spiti", "Mandi", "Shimla", "Sirmaur", "Solan", "Una"];

const ALL_DOC_TYPES = ["Plaint", "Written Statement", "Replication", "Civil Suit", "Criminal Complaint", "Bail Application",
  "Anticipatory Bail Application", "Regular Bail Application", "Appeal", "Revision Petition", "Writ Petition", "Counter Affidavit",
  "Affidavit", "Application", "Reply", "Rejoinder", "Legal Notice", "Reply to Legal Notice", "Execution Petition", "Stay Application",
  "Interim Application", "Written Submissions", "Arguments", "Vakalatnama", "Memorandum of Appeal", "Petition", "Contract",
  "Agreement", "NDA", "Legal Opinion", "Other legal document"];

const FORUMS = [
  { id: "sc", name: "A. Supreme Court", courts: ["Supreme Court of India"], first: ["Petition", "Writ Petition", "Appeal", "Counter Affidavit", "Rejoinder", "Written Submissions"] },
  { id: "hc", name: "B. High Courts", courts: ["High Court of Himachal Pradesh, Shimla", ...HIGH_COURTS.filter((c) => c[0] !== "himachal").map((c) => "High Court: " + c[1])], first: ["Writ Petition", "Regular Bail Application", "Anticipatory Bail Application", "Appeal", "Revision Petition", "Counter Affidavit"] },
  { id: "district", name: "C. District Courts", courts: [...HP_DISTRICTS.map((d) => "District Court, " + d + " (H.P.)"), "District Court (other State)"], first: ["Plaint", "Civil Suit", "Written Statement", "Memorandum of Appeal", "Execution Petition", "Interim Application"] },
  { id: "sessions", name: "D. Sessions Courts", courts: [...HP_DISTRICTS.map((d) => "Sessions Court, " + d + " (H.P.)"), "Sessions Court (other State)"], first: ["Regular Bail Application", "Anticipatory Bail Application", "Revision Petition", "Appeal"] },
  { id: "civil", name: "E. Civil Courts", courts: ["Court of Civil Judge (Senior Division)", "Court of Civil Judge (Junior Division)"], first: ["Plaint", "Written Statement", "Replication", "Interim Application", "Execution Petition", "Stay Application"] },
  { id: "criminal", name: "F. Criminal Courts", courts: ["Court of Chief Judicial Magistrate", "Court of Judicial Magistrate First Class"], first: ["Criminal Complaint", "Bail Application", "Application", "Reply", "Written Submissions"] },
  { id: "family", name: "G. Family Courts", courts: ["Family Court"], first: ["Petition", "Application", "Reply", "Affidavit"] },
  { id: "consumer", name: "H. Consumer Commissions", courts: ["District Consumer Disputes Redressal Commission", "State Consumer Disputes Redressal Commission", "National Consumer Disputes Redressal Commission"], first: ["Petition", "Reply", "Rejoinder", "Appeal", "Affidavit"] },
  { id: "tribunal", name: "I. Tribunals", courts: ["National Company Law Tribunal", "National Company Law Appellate Tribunal", "Central Administrative Tribunal", "Income Tax Appellate Tribunal", "National Green Tribunal", "Debts Recovery Tribunal", "Motor Accident Claims Tribunal", "Armed Forces Tribunal", "Other Tribunal"], first: ["Application", "Petition", "Appeal", "Reply", "Rejoinder"] },
  { id: "other", name: "J. Other legal forums / private documents", courts: ["Not for filing in a court", "Arbitral Tribunal", "Lok Adalat", "Revenue Court", "Other forum"], first: ["Legal Notice", "Reply to Legal Notice", "Contract", "Agreement", "NDA", "Legal Opinion", "Vakalatnama"] },
];

/* Templates: "# " = main heading, "## " = sub-heading. Filing checks are shown outside the document. */
const T = (cat, name, checks, body) => ({ cat, name, checks, body });
const PARTIES = "[PETITIONER NAME, PARENTAGE, AGE, ADDRESS]\n...Petitioner\n\nVERSUS\n\n[RESPONDENT NAME AND ADDRESS]\n...Respondent";
const SIGN = "PLACE: [PLACE]\nDATE: [DATE]\n\n[PARTY]\nThrough Counsel: [NAME, ENROLMENT NUMBER]";
const VERIFY = "## VERIFICATION\n\nVerified at [PLACE] on [DATE] that the contents of paragraphs [NUMBERS] are true to my personal knowledge and those of paragraphs [NUMBERS] are true on legal advice and information believed to be true. Nothing material has been concealed.\n\n[SIGNATURE]";

const TEMPLATES = [
  T("Supreme Court", "Special Leave Petition (Article 136)", "Check limitation, the Supreme Court Rules format, synopsis, list of dates, certificate and certified copy of the impugned order.",
    "# IN THE SUPREME COURT OF INDIA\n\n## [CIVIL / CRIMINAL] APPELLATE JURISDICTION\n\nSpecial Leave Petition ([Civil / Criminal]) No. ______ of 20__\n\n" + PARTIES + "\n\n## PETITION UNDER ARTICLE 136 OF THE CONSTITUTION OF INDIA\n\nAgainst the judgment and order dated [DATE] of the High Court of [NAME] in [CASE NUMBER].\n\n## QUESTIONS OF LAW\n\n1. [QUESTION]\n\n## FACTS\n\n1. [FACT]\n\n## GROUNDS\n\nA. Because [GROUND].\n\n## PRAYER FOR INTERIM RELIEF\n\n[INTERIM RELIEF]\n\n## MAIN PRAYER\n\nIt is prayed that this Hon'ble Court may grant special leave to appeal against the impugned judgment and pass such other orders as it deems fit.\n\n" + SIGN),
  T("Supreme Court", "Writ Petition (Article 32)", "Article 32 is for enforcement of Fundamental Rights. Consider whether the High Court should be approached first.",
    "# IN THE SUPREME COURT OF INDIA\n\n## ORIGINAL JURISDICTION\n\nWrit Petition ([Civil / Criminal]) No. ______ of 20__\n\n" + PARTIES + "\n\n## PETITION UNDER ARTICLE 32 OF THE CONSTITUTION OF INDIA\n\n1. That the petitioner is [DESCRIPTION].\n2. That the facts giving rise to this petition are [FACTS].\n3. That the Fundamental Right affected is [ARTICLE] because [REASON].\n4. That no similar petition has been filed before this Court or any High Court [CONFIRM].\n\n## GROUNDS\n\nA. Because [GROUND].\n\n## PRAYER\n\n(a) [WRIT / DIRECTION SOUGHT];\n(b) [OTHER RELIEF].\n\n" + SIGN),
  T("High Courts", "Civil Writ Petition (H.P. High Court, Article 226)", "Check the registry case type, court fee, affidavit, alternative remedy, delay and the High Court's current filing rules.",
    "# IN THE HIGH COURT OF HIMACHAL PRADESH AT SHIMLA\n\nCWP No. ______ of 20__\n\n" + PARTIES + "\n\n## CIVIL WRIT PETITION UNDER ARTICLES 226 AND 227 OF THE CONSTITUTION OF INDIA\n\nMay it please the Court:\n\n1. That the petitioner is a resident of [ADDRESS].\n2. That the respondent is [WHY IT IS AMENABLE TO WRIT JURISDICTION].\n3. That [FACTS IN DATE ORDER].\n4. That the petitioner has no equally efficacious alternative remedy because [REASON].\n5. That the petitioner has not filed any similar petition before this or any other Court.\n\n## GROUNDS\n\nA. Because [GROUND].\n\n## PRAYER\n\n(a) Issue a writ of [NATURE] quashing [ORDER / ACTION];\n(b) Direct the respondent to [RELIEF];\n(c) Grant interim relief of [RELIEF].\n\n" + SIGN),
  T("High Courts", "Bail Application (H.P. High Court, Section 483 BNSS)", "Attach the FIR and any earlier bail orders. Disclose all earlier bail applications. Confirm the registry case type.",
    "# IN THE HIGH COURT OF HIMACHAL PRADESH AT SHIMLA\n\nCr.MP(M) No. ______ of 20__\n\n[APPLICANT NAME, PARENTAGE, ADDRESS]\n...Applicant\n\nVERSUS\n\nState of Himachal Pradesh\n...Respondent\n\n## APPLICATION UNDER SECTION 483 OF THE BHARATIYA NAGARIK SURAKSHA SANHITA, 2023 FOR REGULAR BAIL\n\nFIR No. [NUMBER] dated [DATE], Police Station [NAME], District [NAME], under Sections [SECTIONS].\n\n1. That the applicant was arrested on [DATE] and is in custody.\n2. That the allegation in the FIR is [BRIEF ALLEGATION].\n3. That the investigation status is [STATUS].\n4. That previous bail applications: [DETAILS / NONE].\n\n## GROUNDS\n\nA. Because [GROUND].\n\n## UNDERTAKING\n\nThe applicant undertakes to join the investigation and trial, not to tamper with evidence or influence witnesses, and to abide by all conditions imposed.\n\n## PRAYER\n\nIt is prayed that the applicant be released on bail on such terms as this Hon'ble Court deems fit.\n\n" + SIGN),
  T("High Courts", "Petition under Section 528 BNSS", "Check the current law on the limits of inherent powers. Attach the FIR or complaint and the impugned order.",
    "# IN THE HIGH COURT OF [NAME]\n\nCriminal Misc. Petition No. ______ of 20__\n\n" + PARTIES + "\n\n## PETITION UNDER SECTION 528 OF THE BHARATIYA NAGARIK SURAKSHA SANHITA, 2023\n\nFor quashing [FIR / COMPLAINT / ORDER DETAILS].\n\n1. That [FACTS].\n2. That [WHY CONTINUATION WOULD BE AN ABUSE OF PROCESS].\n\n## GROUNDS\n\nA. Because [GROUND].\n\n## PRAYER\n\nIt is prayed that [PROCEEDINGS] be quashed.\n\n" + SIGN),
  T("District Courts", "Memorandum of First Appeal (Civil)", "Check Section 96 and Order XLI CPC, pecuniary jurisdiction, limitation, court fee and certified copy of decree.",
    "# IN THE COURT OF THE DISTRICT JUDGE, [DISTRICT]\n\nCivil Appeal No. ______ of 20__\n\n[APPELLANT DETAILS]\n...Appellant\n\nVERSUS\n\n[RESPONDENT DETAILS]\n...Respondent\n\n## APPEAL UNDER SECTION 96 READ WITH ORDER XLI OF THE CODE OF CIVIL PROCEDURE, 1908\n\nAgainst the judgment and decree dated [DATE] of [TRIAL COURT] in Civil Suit No. [NUMBER].\n\n## GROUNDS OF APPEAL\n\n1. Because [GROUND].\n\nValuation and court fee: [DETAILS]\n\n## PRAYER\n\nIt is prayed that the appeal be allowed and the impugned judgment and decree be set aside.\n\n" + SIGN),
  T("Civil Courts", "Plaint", "Check Order VII CPC, cause of action, limitation, jurisdiction, valuation, court fee and mandatory pre-suit steps.",
    "# IN THE COURT OF CIVIL JUDGE, [PLACE]\n\nCivil Suit No. ______ of 20__\n\n[PLAINTIFF DETAILS]\n...Plaintiff\n\nVERSUS\n\n[DEFENDANT DETAILS]\n...Defendant\n\n## SUIT FOR [NATURE OF SUIT]\n\nMost respectfully showeth:\n\n1. That [FACTS].\n2. That the cause of action arose on [DATE] at [PLACE] when [EVENT].\n3. That this Court has territorial and pecuniary jurisdiction because [REASON].\n4. That the suit is within limitation because [REASON].\n5. That the suit is valued at Rs. [AMOUNT] and court fee of Rs. [AMOUNT] is affixed.\n\n## PRAYER\n\n(a) [DECREE SOUGHT];\n(b) Costs and such other relief as the Court deems fit.\n\n" + SIGN + "\n\n" + VERIFY),
  T("Civil Courts", "Written Statement", "Check the time limit under Order VIII Rule 1 CPC. Answer every allegation specifically.",
    "# IN THE COURT OF CIVIL JUDGE, [PLACE]\n\nCivil Suit No. [NUMBER]\n\n[PLAINTIFF] ...Plaintiff\n\nVERSUS\n\n[DEFENDANT] ...Defendant\n\n## WRITTEN STATEMENT ON BEHALF OF THE DEFENDANT\n\n## PRELIMINARY OBJECTIONS\n\n1. That [OBJECTION: maintainability / limitation / jurisdiction / cause of action].\n\n## REPLY ON MERITS\n\n1. That para 1 of the plaint is [ADMITTED / DENIED] because [REASON].\n\n## PRAYER\n\nIt is prayed that the suit be dismissed with costs.\n\n" + SIGN + "\n\n" + VERIFY),
  T("Civil Courts", "Temporary Injunction Application", "Plead prima facie case, balance of convenience and irreparable injury with a supporting affidavit.",
    "# IN THE COURT OF CIVIL JUDGE, [PLACE]\n\nMisc. Application No. ______ in Civil Suit No. [NUMBER]\n\n[APPLICANT] ...Applicant\n\nVERSUS\n\n[NON-APPLICANT] ...Non-Applicant\n\n## APPLICATION UNDER ORDER XXXIX RULES 1 AND 2 READ WITH SECTION 151 CPC\n\n1. That the applicant has filed the accompanying suit for [NATURE].\n2. Prima facie case: [REASONS].\n3. Balance of convenience: [REASONS].\n4. Irreparable injury: [REASONS].\n\n## PRAYER\n\nIt is prayed that the non-applicant be restrained from [ACT] until disposal of the suit.\n\n" + SIGN),
  T("Civil Courts", "Execution Petition", "Check Order XXI CPC particulars (Rule 11), limitation and the decree copy.",
    "# IN THE COURT OF [EXECUTING COURT]\n\nExecution Petition No. ______ of 20__\n\n[DECREE HOLDER] ...Decree Holder\n\nVERSUS\n\n[JUDGMENT DEBTOR] ...Judgment Debtor\n\n## APPLICATION FOR EXECUTION UNDER ORDER XXI OF THE CODE OF CIVIL PROCEDURE, 1908\n\n1. Suit number and parties: [DETAILS]\n2. Date of decree: [DATE]\n3. Appeal, if any: [DETAILS]\n4. Payment or adjustment since decree: [DETAILS]\n5. Previous execution applications: [DETAILS]\n6. Amount due with interest: Rs. [AMOUNT]\n7. Costs awarded: Rs. [AMOUNT]\n8. Mode of execution sought: [ATTACHMENT AND SALE / OTHER]\n\n" + SIGN),
  T("Criminal Courts", "Regular Bail Application (Section 480 BNSS)", "Confirm that this Court has power for the offences alleged. Disclose earlier applications.",
    "# IN THE COURT OF JUDICIAL MAGISTRATE FIRST CLASS, [PLACE]\n\nBail Application No. ______ of 20__\n\nState\n\nVERSUS\n\n[APPLICANT / ACCUSED DETAILS]\n\nFIR No. [NUMBER] dated [DATE], Police Station [NAME], Sections [SECTIONS]\n\n## APPLICATION UNDER SECTION 480 OF THE BHARATIYA NAGARIK SURAKSHA SANHITA, 2023\n\n1. That the applicant was arrested on [DATE].\n2. That [FACTS].\n3. That the applicant will not abscond, tamper with evidence or influence witnesses.\n4. That previous bail applications: [DETAILS / NONE].\n\n## PRAYER\n\nIt is prayed that the applicant be released on bail.\n\n" + SIGN),
  T("Criminal Courts", "Anticipatory Bail Application (Section 482 BNSS)", "State the real apprehension of arrest. Check statutory bars for the offences alleged.",
    "# IN THE COURT OF SESSIONS JUDGE, [DISTRICT]\n\nBail Application No. ______ of 20__\n\n[APPLICANT DETAILS]\n...Applicant\n\nVERSUS\n\nState of [STATE]\n...Respondent\n\nFIR No. [NUMBER] dated [DATE], Police Station [NAME], Sections [SECTIONS]\n\n## APPLICATION UNDER SECTION 482 OF THE BHARATIYA NAGARIK SURAKSHA SANHITA, 2023\n\n1. That the applicant apprehends arrest because [REASON].\n2. That [FACTS].\n3. That the applicant undertakes to join investigation as and when required.\n4. That previous applications: [DETAILS / NONE].\n\n## PRAYER\n\nIt is prayed that in the event of arrest the applicant be released on bail, and interim protection be granted meanwhile.\n\n" + SIGN),
  T("Criminal Courts", "Criminal Complaint (Section 223 BNSS)", "Check whether police remedy was pursued, jurisdiction, limitation and list of witnesses.",
    "# IN THE COURT OF JUDICIAL MAGISTRATE FIRST CLASS, [PLACE]\n\nComplaint No. ______ of 20__\n\n[COMPLAINANT DETAILS]\n...Complainant\n\nVERSUS\n\n[ACCUSED DETAILS]\n...Accused\n\n## COMPLAINT UNDER SECTION 223 OF THE BHARATIYA NAGARIK SURAKSHA SANHITA, 2023 FOR OFFENCES UNDER [SECTIONS]\n\n1. That [FACTS IN DATE ORDER].\n2. That the accused [SPECIFIC ACTS].\n3. That police were approached on [DATE] with result [DETAILS].\n4. That this Court has jurisdiction because [REASON].\n\n## LIST OF WITNESSES\n\n1. [NAME]\n\n## PRAYER\n\nIt is prayed that cognizance be taken and the accused be summoned and tried in accordance with law.\n\n[COMPLAINANT]"),
  T("Criminal Courts", "Criminal Revision Petition", "Check Sections 438 and 442 BNSS, limitation and the bar on revising interlocutory orders.",
    "# IN THE COURT OF SESSIONS JUDGE, [DISTRICT]\n\nCriminal Revision No. ______ of 20__\n\n[REVISIONIST] ...Revisionist\n\nVERSUS\n\n[RESPONDENT] ...Respondent\n\n## REVISION UNDER SECTION 438 OF THE BHARATIYA NAGARIK SURAKSHA SANHITA, 2023\n\nAgainst the order dated [DATE] of [COURT] in [CASE NUMBER].\n\n## FACTS\n\n1. [FACT]\n\n## GROUNDS\n\nA. Because the order is illegal / improper as [REASON].\n\n## PRAYER\n\nIt is prayed that the impugned order be set aside.\n\n" + SIGN),
  T("Family Courts", "Divorce by Mutual Consent (Section 13B HMA)", "Check the statutory separation period, both motions, jurisdiction and terms on maintenance, custody and property.",
    "# IN THE FAMILY COURT, [PLACE]\n\nPetition No. ______ of 20__\n\n[PETITIONER NO. 1 DETAILS]\n\nAND\n\n[PETITIONER NO. 2 DETAILS]\n\n## JOINT PETITION UNDER SECTION 13B OF THE HINDU MARRIAGE ACT, 1955\n\n1. That the marriage was solemnised on [DATE] at [PLACE].\n2. That children of the marriage: [DETAILS / NONE].\n3. That the parties have been living separately since [DATE] and have not been able to live together.\n4. That the parties have mutually agreed that the marriage should be dissolved.\n5. Settlement on maintenance, custody, property: [TERMS].\n6. That this petition is not presented in collusion, and consent is free.\n\n## PRAYER\n\nIt is prayed that the marriage be dissolved by a decree of divorce by mutual consent.\n\n[PETITIONER NO. 1]\n\n[PETITIONER NO. 2]\n\n" + VERIFY),
  T("Family Courts", "Maintenance Application (Section 144 BNSS)", "Attach the income and asset affidavit required by the court, and proof of relationship.",
    "# IN THE FAMILY COURT, [PLACE]\n\nPetition No. ______ of 20__\n\n[APPLICANT DETAILS]\n...Applicant\n\nVERSUS\n\n[RESPONDENT DETAILS]\n...Respondent\n\n## APPLICATION UNDER SECTION 144 OF THE BHARATIYA NAGARIK SURAKSHA SANHITA, 2023\n\n1. That the relationship of the parties is [DETAILS].\n2. That the respondent has neglected or refused to maintain the applicant since [DATE].\n3. That the applicant is unable to maintain herself/himself because [REASON].\n4. That the respondent's means are [DETAILS].\n\n## PRAYER\n\nIt is prayed that monthly maintenance of Rs. [AMOUNT], with interim maintenance, be awarded.\n\n" + SIGN),
  T("Consumer Forums", "Consumer Complaint (Section 35)", "Check consumer status, pecuniary and territorial jurisdiction, two-year limitation and fee.",
    "# BEFORE THE DISTRICT CONSUMER DISPUTES REDRESSAL COMMISSION, [DISTRICT]\n\nConsumer Complaint No. ______ of 20__\n\n[COMPLAINANT DETAILS]\n...Complainant\n\nVERSUS\n\n[OPPOSITE PARTY DETAILS]\n...Opposite Party\n\n## COMPLAINT UNDER SECTION 35 OF THE CONSUMER PROTECTION ACT, 2019\n\n1. That the complainant purchased / availed [GOODS / SERVICE] on [DATE] for Rs. [AMOUNT].\n2. That the defect / deficiency / unfair practice is [DETAILS].\n3. That the complainant raised the grievance on [DATE] and [RESPONSE].\n4. That the complaint is within limitation and this Commission has jurisdiction because [REASON].\n\n## RELIEF CLAIMED\n\n(a) [REFUND / REPLACEMENT / REMOVAL OF DEFICIENCY];\n(b) Compensation of Rs. [AMOUNT];\n(c) Litigation costs of Rs. [AMOUNT].\n\n[COMPLAINANT]\n\n" + VERIFY),
  T("Tribunals", "Original Application (general)", "Use the form, limitation period and fee prescribed by the particular Tribunal's rules.",
    "# BEFORE THE [NAME OF TRIBUNAL], [BENCH]\n\nOriginal Application No. ______ of 20__\n\n[APPLICANT] ...Applicant\n\nVERSUS\n\n[RESPONDENT] ...Respondent\n\n## APPLICATION UNDER SECTION [SECTION] OF THE [ACT]\n\n1. Particulars of the order or action challenged: [DETAILS]\n2. Jurisdiction: [REASON]\n3. Limitation: [REASON]\n4. Facts: [FACTS]\n5. Grounds: [GROUNDS]\n6. Remedies exhausted: [DETAILS]\n\n## RELIEF SOUGHT\n\n[RELIEF]\n\n" + SIGN + "\n\n" + VERIFY),
  T("Legal Notices", "Legal Notice for Recovery of Money", "Confirm dates, amount, contractual notice clause and mode of service.",
    "# LEGAL NOTICE\n\nDate: [DATE]\nBy Registered Post A.D. / Speed Post\n\nTo,\n[NOTICEE NAME AND ADDRESS]\n\nSubject: Demand for payment of Rs. [AMOUNT]\n\nSir/Madam,\n\nUnder instructions from my client [NAME AND ADDRESS], I serve you this notice:\n\n1. That [TRANSACTION AND DATE].\n2. That a sum of Rs. [AMOUNT] became due on [DATE].\n3. That despite requests on [DATES] you have not paid.\n\nYou are called upon to pay Rs. [AMOUNT] within [NUMBER] days of receipt of this notice, failing which my client will take appropriate legal proceedings at your risk and cost.\n\n[ADVOCATE NAME, ADDRESS, CONTACT]"),
  T("Legal Notices", "Cheque Dishonour Notice (Section 138 NI Act)", "Send within 30 days of receiving the bank's dishonour information. The drawer has 15 days from receipt to pay. A complaint has its own one-month limitation after that.",
    "# STATUTORY DEMAND NOTICE UNDER SECTION 138 OF THE NEGOTIABLE INSTRUMENTS ACT, 1881\n\nDate: [DATE]\n\nTo,\n[DRAWER NAME AND ADDRESS]\n\nUnder instructions from my client [PAYEE], I state:\n\n1. That towards discharge of [LEGALLY ENFORCEABLE DEBT OR LIABILITY] you issued cheque No. [NUMBER] dated [DATE] for Rs. [AMOUNT] drawn on [BANK AND BRANCH].\n2. That the cheque was presented on [DATE] and returned unpaid with the remark \"[REASON]\" by memo dated [DATE], received on [DATE].\n\nYou are hereby called upon to pay the cheque amount of Rs. [AMOUNT] within fifteen days of receipt of this notice, failing which proceedings under Section 138 of the Act will be initiated.\n\n[ADVOCATE NAME, ADDRESS, CONTACT]"),
  T("Legal Notices", "Reply to Legal Notice", "Reply within the time stated or prescribed. Avoid unintended admissions.",
    "# REPLY TO LEGAL NOTICE\n\nDate: [DATE]\n\nTo,\n[SENDER / ADVOCATE]\n\nSubject: Reply to your notice dated [DATE] on behalf of [CLIENT]\n\nUnder instructions from my client, I reply without prejudice:\n\n1. The contents of your notice are denied except those expressly admitted.\n2. With reference to para 1: [RESPONSE].\n3. The correct facts are: [FACTS].\n\nYou are requested to advise your client to withdraw the notice. Any proceedings will be contested at your client's risk as to costs.\n\n[ADVOCATE NAME, ADDRESS]"),
  T("Affidavits", "General Affidavit", "Use the correct stamp paper and have it attested by an authorised officer.",
    "# BEFORE [COURT / AUTHORITY]\n\n## AFFIDAVIT\n\nI, [NAME], son/daughter/wife of [NAME], aged [AGE] years, resident of [ADDRESS], do hereby solemnly affirm and state:\n\n1. That I am [RELATION TO THE MATTER] and am acquainted with the facts.\n2. That [FACT].\n\nDEPONENT\n\n## VERIFICATION\n\nVerified at [PLACE] on [DATE] that the contents of the above affidavit are true to my knowledge and belief, that no part of it is false and nothing material has been concealed.\n\nDEPONENT"),
  T("Courts (general)", "Vakalatnama", "Check the form prescribed by the particular court, welfare stamp and client signature.",
    "# VAKALATNAMA\n\n## IN THE [COURT]\n\nCase No. [NUMBER]\n\n[PARTY] v. [PARTY]\n\nI/We, [CLIENT NAME AND ADDRESS], appoint [ADVOCATE NAME, ENROLMENT NUMBER] to appear, plead and act in the above matter, to file and receive documents, to apply for copies and to take all necessary steps.\n\nAny settlement, compromise or withdrawal requires my/our specific written consent.\n\nDate: [DATE]\nPlace: [PLACE]\n\n[CLIENT SIGNATURE]\n\nAccepted:\n[ADVOCATE SIGNATURE]"),
  T("Agreements", "Non-Disclosure Agreement", "Define confidential information narrowly enough to enforce; check stamp duty.",
    "# NON-DISCLOSURE AGREEMENT\n\nThis Agreement is made on [DATE] at [PLACE] between [PARTY A] and [PARTY B].\n\n## 1. Definition\n\n\"Confidential Information\" means [DEFINITION].\n\n## 2. Obligations\n\nThe receiving party shall use it only for [PURPOSE] and shall not disclose it except to persons who need to know and are bound by similar duties.\n\n## 3. Exclusions\n\nInformation that is public without breach, already known, independently developed, or lawfully received from a third party.\n\n## 4. Term\n\n[DURATION].\n\n## 5. Return or destruction\n\nOn demand, all material shall be returned or destroyed.\n\n## 6. Governing law and disputes\n\nIndian law. [ARBITRATION / COURTS AT PLACE].\n\n[SIGNATURES AND WITNESSES]"),
  T("Contracts", "Service Contract", "Check scope, payment, taxes, liability cap, stamp duty and dispute clause.",
    "# SERVICE CONTRACT\n\nThis Contract is made on [DATE] between [CLIENT] and [SERVICE PROVIDER].\n\n## 1. Services\n\n[SCOPE AND DELIVERABLES]\n\n## 2. Fees and payment\n\nRs. [AMOUNT], payable [SCHEDULE], plus applicable taxes.\n\n## 3. Term and termination\n\n[TERM]. Either party may terminate on [NOTICE PERIOD] written notice.\n\n## 4. Intellectual property\n\n[OWNERSHIP]\n\n## 5. Confidentiality and data\n\n[OBLIGATIONS]\n\n## 6. Liability and indemnity\n\n[LIMITS]\n\n## 7. Disputes and governing law\n\nIndian law. [ARBITRATION / COURTS AT PLACE].\n\n[SIGNATURES AND WITNESSES]"),
  T("Agreements", "Rent Agreement", "Check the State rent law, stamp duty and whether registration is compulsory for the term.",
    "# RENT AGREEMENT\n\nThis Agreement is made on [DATE] at [PLACE] between [LANDLORD] and [TENANT].\n\n1. Premises: [FULL DESCRIPTION].\n2. Term: [MONTHS] from [DATE].\n3. Rent: Rs. [AMOUNT] per month, payable by [DAY].\n4. Security deposit: Rs. [AMOUNT], refundable on [TERMS].\n5. Use: [RESIDENTIAL / COMMERCIAL] only; no sub-letting without written consent.\n6. Maintenance and utilities: [ALLOCATION].\n7. Termination: [NOTICE PERIOD].\n\n[SIGNATURES AND TWO WITNESSES]"),
  T("Company documents", "Board Resolution (certified copy)", "Check the Companies Act, 2013, secretarial standards, articles, quorum and whether shareholder approval is needed.",
    "# CERTIFIED TRUE COPY OF THE RESOLUTION PASSED BY THE BOARD OF DIRECTORS OF [COMPANY NAME]\n\nCIN: [NUMBER]\nMeeting held on [DATE] at [TIME] at [PLACE]\n\n\"RESOLVED THAT [DECISION].\n\nRESOLVED FURTHER THAT [NAME, DESIGNATION] be and is hereby authorised to sign documents and do all acts necessary to give effect to this resolution.\"\n\nCertified to be true.\n\nFor [COMPANY NAME]\n\n[DIRECTOR / COMPANY SECRETARY]\n[DIN / MEMBERSHIP NUMBER]"),
  T("Other services", "RTI Application (Section 6)", "Address the correct Public Information Officer and pay the prescribed fee.",
    "# APPLICATION UNDER SECTION 6 OF THE RIGHT TO INFORMATION ACT, 2005\n\nDate: [DATE]\n\nTo,\nThe Public Information Officer,\n[DEPARTMENT AND ADDRESS]\n\nPlease supply the following information:\n\n1. [SPECIFIC INFORMATION AND PERIOD]\n\nFee of Rs. [AMOUNT] is paid by [MODE]. I am a citizen of India.\n\n[APPLICANT NAME, ADDRESS, CONTACT, SIGNATURE]"),
  T("Other services", "Moot Memorial Skeleton", "Follow the competition's rules on length, fonts and cover colour.",
    "# [MOOT COURT COMPETITION]\n\n# IN THE [COURT]\n\n[CASE TITLE]\n\n## MEMORIAL ON BEHALF OF THE [PARTY]\n\n## TABLE OF CONTENTS\n\n## LIST OF ABBREVIATIONS\n\n## INDEX OF AUTHORITIES\n\n## STATEMENT OF JURISDICTION\n\n## STATEMENT OF FACTS\n\n## ISSUES RAISED\n\n## SUMMARY OF ARGUMENTS\n\n## ARGUMENTS ADVANCED\n\n## PRAYER"),
];

/* [name, category, direct official link or ""] */
const INDIA_CODE = "https://www.indiacode.nic.in/";
const ACTS = [
  ["Constitution of India", "Constitution", "https://lddashboard.legislative.gov.in/constitution-of-india"],
  ["Bharatiya Nyaya Sanhita, 2023", "Criminal", "https://www.indiacode.nic.in/handle/123456789/20062"],
  ["Bharatiya Nagarik Suraksha Sanhita, 2023", "Criminal", ""],
  ["Bharatiya Sakshya Adhiniyam, 2023", "Criminal", ""],
  ["Code of Civil Procedure, 1908", "Civil", "https://www.indiacode.nic.in/handle/123456789/2191"],
  ["Indian Contract Act, 1872", "Civil", "https://www.indiacode.nic.in/handle/123456789/2187"],
  ["Specific Relief Act, 1963", "Civil", ""],
  ["Limitation Act, 1963", "Civil", "https://www.indiacode.nic.in/handle/123456789/1565"],
  ["Transfer of Property Act, 1882", "Civil", ""],
  ["Registration Act, 1908", "Civil", ""],
  ["Indian Easements Act, 1882", "Civil", ""],
  ["Companies Act, 2013", "Other Central", ""],
  ["Consumer Protection Act, 2019", "Other Central", ""],
  ["Arbitration and Conciliation Act, 1996", "Other Central", ""],
  ["Hindu Marriage Act, 1955", "Other Central", ""],
  ["Hindu Succession Act, 1956", "Other Central", ""],
  ["Special Marriage Act, 1954", "Other Central", ""],
  ["Negotiable Instruments Act, 1881", "Other Central", ""],
  ["Information Technology Act, 2000", "Other Central", ""],
  ["Right to Information Act, 2005", "Other Central", ""],
  ["Motor Vehicles Act, 1988", "Other Central", ""],
  ["Environment (Protection) Act, 1986", "Other Central", ""],
  ["Himachal Pradesh Tenancy and Land Reforms Act, 1972", "Himachal Pradesh", ""],
  ["Himachal Pradesh Urban Rent Control Act, 1987", "Himachal Pradesh", ""],
  ["Himachal Pradesh Courts Act, 1976", "Himachal Pradesh", ""],
  ["Himachal Pradesh Panchayati Raj Act, 1994", "Himachal Pradesh", ""],
  ["Punjab Land Revenue Act, 1887", "Punjab", ""],
  ["Punjab Courts Act, 1918", "Punjab", ""],
  ["East Punjab Urban Rent Restriction Act, 1949", "Punjab", ""],
  ["Haryana Urban (Control of Rent and Eviction) Act, 1973", "Haryana", ""],
  ["Delhi Rent Control Act, 1958", "Delhi", ""],
  ["Delhi Police Act, 1978", "Delhi", ""],
];

const HIERARCHY = [
  ["Union Government", [
    ["President", "Head of the Union. Executive power vests in the President (Articles 52–53), exercised on the advice of the Council of Ministers (Article 74)."],
    ["Vice-President", "Ex officio Chairman of the Council of States (Article 64)."],
    ["Prime Minister and Council of Ministers", "Lead the Union executive; collectively responsible to the House of the People (Article 75)."],
  ]],
  ["State Government", [
    ["Governor", "Head of the State executive (Articles 153–154), generally acting on ministerial advice (Article 163)."],
    ["Chief Minister and Council of Ministers", "Run the State executive; collectively responsible to the Legislative Assembly (Article 164)."],
    ["Local government", "Panchayats (Part IX) and Municipalities (Part IXA)."],
  ]],
  ["Legislature", [
    ["Parliament", "President, Council of States (Rajya Sabha) and House of the People (Lok Sabha) (Article 79). Makes law on Union and Concurrent List subjects."],
    ["State Legislature", "Governor and Legislative Assembly, plus a Legislative Council in some States. Makes law on State and Concurrent List subjects."],
    ["Division of powers", "Article 246 and the Seventh Schedule: Union, State and Concurrent Lists."],
  ]],
  ["Executive", [
    ["Political executive", "Ministers who decide policy and answer to the legislature."],
    ["Permanent executive", "Civil services, police and administrative officers who implement law and policy."],
  ]],
  ["Judiciary", [
    ["Integrated system", "Supreme Court at the top, then High Courts, then district and subordinate courts."],
    ["Independence", "Article 50 directs separation of judiciary from executive in the public services of the State."],
    ["Binding precedent", "Law declared by the Supreme Court binds all courts in India (Article 141)."],
  ]],
  ["Supreme Court", [
    ["Composition", "Chief Justice of India and other judges; sanctioned strength 38 including the Chief Justice, after the 2026 amendment."],
    ["Jurisdiction", "Original (Article 131), writ (Article 32), appellate (Articles 132–136), advisory (Article 143), review (Article 137)."],
  ]],
  ["High Courts", [
    ["Number", "25 High Courts, some serving more than one State or Union Territory."],
    ["Powers", "Writ jurisdiction (Article 226), superintendence over courts and tribunals in their territory (Article 227), appeals and revisions."],
    ["Head", "Chief Justice of the High Court."],
  ]],
  ["District Judiciary", [
    ["Principal District and Sessions Judge", "Heads the district judiciary: District Judge on the civil side, Sessions Judge on the criminal side."],
    ["Additional District and Sessions Judges", "Exercise civil and sessions jurisdiction as assigned."],
    ["Control", "High Court controls district and subordinate courts (Article 235)."],
  ]],
  ["Subordinate Courts", [
    ["Civil side", "Civil Judge (Senior Division) and Civil Judge (Junior Division); names vary by State."],
    ["Criminal side", "Chief Judicial Magistrate and Judicial Magistrates of the first and second class (BNSS, 2023)."],
    ["Executive Magistrates", "Administrative officers with limited magisterial functions, separate from the judiciary."],
    ["Special forums", "Family Courts (Family Courts Act, 1984), Gram Nyayalayas (2008 Act), Lok Adalats (Legal Services Authorities Act, 1987)."],
  ]],
  ["Tribunals", [
    ["Basis", "Articles 323A and 323B and special statutes."],
    ["Examples", "CAT (service), ITAT (income tax), NCLT and NCLAT (company and insolvency), NGT (environment), DRT (debt recovery), AFT (armed forces), TDSAT (telecom), SAT (securities)."],
    ["Review", "Tribunal decisions remain subject to constitutional judicial review."],
  ]],
  ["Constitutional Authorities", [
    ["Election Commission of India", "Superintends elections to Parliament, State Legislatures and the offices of President and Vice-President (Article 324)."],
    ["Comptroller and Auditor General", "Audits Union and State accounts (Articles 148–151)."],
    ["Public Service Commissions", "Union and State recruitment and advice (Articles 315–323)."],
    ["Finance Commission", "Recommends distribution of revenue (Article 280)."],
    ["GST Council", "Recommends on goods and services tax (Article 279A)."],
    ["National Commissions", "Scheduled Castes (Article 338), Scheduled Tribes (338A), Backward Classes (338B)."],
    ["State Election Commissions", "Conduct Panchayat and Municipal elections (Articles 243K and 243ZA)."],
  ]],
  ["Important legal offices", [
    ["Attorney General for India", "Chief legal adviser to the Union Government (Article 76)."],
    ["Solicitor General and Additional Solicitors General", "Statutory-rule offices that assist the Attorney General and appear for the Union."],
    ["Advocate General", "Chief law officer of a State (Article 165)."],
    ["Public Prosecutor", "Conducts prosecutions for the State (Section 18 BNSS)."],
    ["Bar Council of India and State Bar Councils", "Regulate the legal profession under the Advocates Act, 1961."],
    ["Legal Services Authorities", "Provide legal aid (NALSA, SLSAs, DLSAs)."],
  ]],
];

const POLICIES = `
<h3>Intended users</h3><p>Law students, advocates and practising lawyers.</p>
<h3>Not legal advice</h3><p>AI output can be wrong, incomplete or outdated. It does not replace independent research and professional judgment. Check statutes, amendments, rules and judgments against official sources.</p>
<h3>Your responsibility</h3><p>You are responsible for anything you file, send or rely on. Do not submit privileged, confidential or identifying client information to the AI features.</p>
<h3>Sources</h3><p>Judgment database results, when connected, come from Indian Kanoon, a secondary source. Act links lead to government websites that NyayaAI does not control.</p>
<h3>Acceptable use</h3><p>Do not use NyayaAI to fabricate evidence or authorities, mislead a court or harass any person.</p>`;
