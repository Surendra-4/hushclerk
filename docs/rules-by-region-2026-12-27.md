# What the US, EU/UK, India and China ask of the site

Research done 27 December 2026. This is research, not legal advice. It reports what sources say, marks where a conclusion is my own reading, and marks what a lawyer or accountant should confirm before the site sells.

## How to read this file

- **[S]** = the source says this, and I opened the source (page or PDF) today.
- **[S2]** = a secondary source (law firm, vendor, news) says this; I did not open the primary text.
- **[M]** = statutory wording as I know it. I could not open the official text today (EUR-Lex, legislation.gov.uk, leginfo and some government sites refused the fetch tool). The link is the official location. Treat as unverified until someone opens it.
- **[R]** = my reading of how the rule applies to this site. Not settled by any source I found.
- **[L]** = a lawyer (or, for tax, a chartered accountant) should confirm before the first sale.

Site facts assumed throughout: static site, five office-file tools that run in the browser, no uploads, no backend, no accounts, no forms, no cookies; local storage holds tool settings, an optional licence key and a two-letter country code; hosted on Vercel (US); Vercel Web Analytics counts page views without cookies and is not loaded when the browser sends Do Not Track or Global Privacy Control; no third-party requests; run by one individual in India; not selling yet.

---

## 0. Two host facts that cut across every region

These are not law, but they change what the pages can truthfully say and what must happen before a sale.

1. **Vercel's Hobby plan is for personal or non-commercial use only.** Vercel Terms of Service, section 4: "You shall only use the Services under a Hobby plan for your personal or non-commercial use." [S] https://vercel.com/legal/terms (page metadata: updated 19 October 2026). The current fair-use page no longer defines "commercial" [S] https://vercel.com/docs/limits/fair-use-guidelines (updated 15 December 2026). Community posts quote an earlier definition that included "any method of requesting or processing payment from visitors of the site" and advertising the sale of a product or service [S2] https://community.vercel.com/t/hobby-plan-eligibility-non-profit-association-collecting-membership-fees/51027. **[R]** The site must be on a paid plan before the first sale; whether a page that already shows prices for a coming paid plan counts as commercial is unclear, and Vercel support is the one to ask.

2. **Vercel's Data Processing Addendum covers Pro and Enterprise customers only.** DPA section 1: it "applies to Vercel's Processing of Personal Data as a Processor under the Agreement" "for Customers who are on Enterprise and Pro plans"; section 4.1 repeats this; the Hobby plan is not mentioned anywhere in it [S] https://vercel.com/legal/dpa (updated 17 March 2026, effective 31 March 2026). **[R]** On Hobby the site has no written processor contract with Vercel, so the privacy page must not say that Vercel acts "as our processor under a data processing agreement". Under GDPR Article 28(3) a processor must be bound by a contract [M] https://gdpr-info.eu/art-28-gdpr/. Moving to Pro fixes this, because the DPA "forms part of the Agreement" automatically [S].

What Vercel says it does with visitor data:

- Vercel's Privacy Notice (effective 1 June 2026): "We collect information about traffic to and from Customers' websites, such as End User IP address," plus "location information derived from IP address, and system configuration information"; "We act as a data processor on behalf of our Customers for the personal information contained in Customer Data"; "Vercel complies with the EU-U.S. Data Privacy Framework"; transfers also rely on "standard contractual clauses or other appropriate legal mechanisms". No end-user retention period is given [S] https://vercel.com/legal/privacy-policy.
- Web Analytics (docs updated 29 October 2026): "end users are identified by a hash created from the incoming request"; "The lifespan of a visitor session is not stored permanently, it is automatically discarded after 24 hours"; no third-party cookies. Stored with each data point: event timestamp, URL, dynamic path, referrer, filtered query params, **geolocation (country, region, city)**, device OS and version, browser and version, device type, script version [S] https://vercel.com/docs/analytics/privacy-policy.
- On Hobby, Web Analytics keeps "1 month of data"; runtime logs are kept 1 hour [S] https://vercel.com/docs/plans/hobby (updated 12 November 2026). **[R]** The retention of Vercel's own edge request logs is not published; do not state a number for it.

**[R]** Consequence for the privacy page: it should say that Vercel adds approximate location (down to city) and browser, operating system and device type to each page view, and that Vercel recognises a visitor for one day with a hash made from the request. "No identifier is stored on your device" is true. "No identifier at all" or "fully anonymous" is not safely true.

---

## 1. European Union / EEA (UK noted where it differs)

### 1.1 Does the GDPR reach the site at all?

- GDPR Article 3(2) reaches a controller outside the EU only when processing relates to (a) offering goods or services to people in the Union, paid or free, or (b) monitoring their behaviour in the Union [M] https://gdpr-info.eu/art-3-gdpr/.
- Recital 23, quoted in the EDPB's Guidelines 3/2018 (version 2.1, after consultation), p. 17: "the mere accessibility of the controller's ... website in the Union, of an email address or of other contact details, or the use of a language generally used in the third country where the controller is established, is insufficient"; factors that may show intention include "the use of a language or a currency generally used in one or more Member States with the possibility of ordering goods and services in that other language, or the mentioning of customers or users who are in the Union" [S] https://edpb.europa.eu/sites/default/files/files/file1/edpb_guidelines_3_2018_territorial_scope_after_public_consultation_en_1.pdf.
- The EDPB's own factor list (pp. 17–18) adds: naming the EU or a Member State; paying a search engine to reach EU consumers or running "marketing and advertisement campaigns directed at an EU country audience"; "the mention of an international clientele composed of customers domiciled in various EU Member States"; "the use of a language or a currency other than that generally used in the trader's country, especially a language or currency of one or more EU Member states"; offering delivery in the EU. Several factors "if taken alone may not amount to a clear indication" [S, same PDF].
- Monitoring (pp. 19–20): "The EDPB does not consider that any online collection or analysis of personal data of individuals in the EU would automatically count as 'monitoring'"; the test looks at "the controller's purpose for processing the data and, in particular, any subsequent behavioural analysis or profiling techniques". Examples that do count include behavioural advertising and "online tracking through the use of cookies or other tracking techniques such as fingerprinting" [S, same PDF].

**[R] Today:** an English site run from India, priced in rupees and US dollars, with no EU-directed marketing, no euro prices, no EU-language pages and nothing sold, is arguably "merely accessible" in the EU, and cookieless page counting with a hash that resets daily is arguably not "monitoring". So the GDPR arguably does not apply today. This is a judgment call, not a safe harbour. US-dollar pricing is "a currency other than that generally used in the trader's country", which is one of the EDPB factors, though not an EU currency.

**[R] What tips it:** euro prices, pages in an EU language, naming EU countries or customers, ads aimed at EU audiences, or a checkout that knowingly sells to EU consumers and charges EU VAT. The owner's aim is EU traction, so plan as if the GDPR will apply from the first sale. **[L]**

### 1.2 What the privacy page must say if the GDPR applies (Article 13)

[M] https://gdpr-info.eu/art-13-gdpr/ — at the time data is obtained, give: the controller's identity and contact details (and the EU representative's, if there is one); the purposes and the legal basis; the legitimate interest relied on, where Article 6(1)(f) is the basis; recipients or categories of recipients; any transfer outside the EU and the safeguard used; the storage period or the criteria for it; the rights to access, rectification, erasure, restriction, objection and portability; the right to complain to a supervisory authority; whether providing the data is a statutory or contractual requirement; and whether there is automated decision-making. Where the controller cannot identify the person, Article 11 limits what it has to do with rights requests [M] https://gdpr-info.eu/art-11-gdpr/.

**[R] Mapped to this site:**

| Item | What is true of the site |
|---|---|
| Controller | The owner, an individual in India, with the contact email. |
| Personal data | IP address and browser details received by the host with every request; the country the host derives from the IP; per page view: page path, referrer, time, approximate location, browser, OS, device type, and a one-day hash computed by Vercel. Emails people choose to send. Nothing from the files. |
| Purposes | Deliver the pages; choose the price currency; count page views. |
| Legal basis | Legitimate interests, Article 6(1)(f) [M] https://gdpr-info.eu/art-6-gdpr/ — a position the page may state; nothing here needs GDPR consent on my reading. ePrivacy consent is a separate question, see 1.3. |
| Recipient | Vercel Inc. (US) as host. On Hobby, do not call it a contracted processor (section 0). |
| Transfers | To the US and wherever Vercel operates. Vercel states it is certified under the EU–US Data Privacy Framework [S]. The General Court upheld the framework on 3 September 2025 (T-553/23, Latombe v Commission); an appeal, C-703/25 P, was lodged 31 October 2025 and I found no ruling on it [S2] https://www.hunton.com/privacy-and-cybersecurity-law-blog/eus-general-court-confirms-adequacy-of-eu-u-s-data-privacy-framework and https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law-blog/20251201-european-court-of-justice-to-review-challenge-to-eu-us-data-privacy-framework. |
| Retention | The site keeps no logs of its own. Vercel: page-view data one month on Hobby [S]; its request-log retention is not published. |
| Rights and complaints | The standard list, plus the honest note that with no account, name or email the site usually cannot pick one visitor out of the host's records. |

### 1.3 The ePrivacy rule on storing or reading things on a device (Article 5(3))

The rule: storing information, or gaining access to information already stored, on a user's device needs consent, unless it is for the sole purpose of carrying out a transmission, or is "strictly necessary" to provide a service "explicitly requested" by the user. It applies whether or not the information is personal data [M] Directive 2002/58/EC as amended by 2009/136/EC, https://eur-lex.europa.eu/eli/dir/2002/58/oj.

**EDPB Guidelines 2/2023 on the technical scope of Article 5(3)** (version 2.0, adopted 7 October 2024) [S] https://www.edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf:

- Para 33: "JavaScript code, where the accessing entity instructs the browser of the user to send asynchronous requests with the targeted information. Such access clearly falls within the scope of Article 5(3)".
- Para 37: no minimum time or amount of information for something to count as stored.
- Para 43: relying on protocol mechanisms such as HTTP headers or the user agent "to collect information ... can lead to the application of Article 5(3)".
- Para 44: a browser using "cookies, local storage, WebSQL, or even information provided by the users themselves" strictly inside the device is not "gaining access" "as long as the information does not leave the device".
- Paras 51 and 53: tracking logic distributed as JavaScript, and locally produced information "sent back over the network to a server", count as gaining access.
- Para 55: access to an IP address triggers Article 5(3) only "where this information originates from the terminal equipment"; "Unless the entity can ensure that the IP address does not originate from the terminal equipment of a user or subscriber, it has to take all the steps pursuant to the Article 5(3)".
- Paras 40 and 56: the guidelines "do not analyse the application of the exemptions"; applicability "does not systematically mean that consent needs to be collected".

**The exemptions, from the Article 29 Working Party's Opinion 04/2012 (WP194)**, still the main EU-level text on them [S] https://ec.europa.eu/justice/article-29/documentation/opinion-recommendation/files/2012/wp194_en.pdf:

- Section 3.6, preference cookies: exempt when "only set if the user has explicitly requested the service to remember a certain piece of information, for example, by clicking on a button or ticking a box"; without more, only for a session, but "additional information in a prominent location ... would constitute sufficient information for valid consent to remember the user's preference for a longer duration".
- Section 4.3, first-party analytics: "not strictly necessary to provide a functionality explicitly requested by the user", so "these cookies do not fall under the exemption"; but "not likely to create a privacy risk when they are strictly limited to first party aggregated statistical purposes" with clear information and "a user friendly mechanism to opt-out"; the opinion suggests the legislator "might appropriately add a third exemption criterion".

**[R] Applied to the site's local storage:**

- *Tool settings and a licence key the visitor typed in.* The visitor asked for these to be remembered; they never leave the device. This sits inside "strictly necessary for a service explicitly requested". No consent needed. Because they persist beyond a session, WP194 points to telling the visitor at the point of use; the privacy-page list and the remove button do that, and a short "saved in this browser" note beside the control would close the gap.
- *The two-letter country code.* It is written automatically; the visitor did not ask for it. It serves price display, which the visitor wants, but it is not "explicitly requested" in the WP194 sense. Low risk, not clearly exempt. Lower-risk designs: keep the code in memory or session storage only, or let the visitor pick the currency, which makes the stored value a user choice. **[L]**

**[R] Applied to the cookieless page-view counter:** on the EDPB's reading (para 33) a script that tells the browser to send the page address and referrer is within Article 5(3) even with no cookie. Then consent is needed unless an exemption applies, and at EU level audience measurement is not exempt today (WP194). The answer therefore depends on national law and regulators:

- **France.** The CNIL exempts audience measurement from consent if users are informed, can object, the purpose is limited to audience measurement, data is not cross-checked with other processing, the tracker is limited to a single publisher, the last byte of the IP address is truncated, and tracker lifetime is at most 13 months; "we therefore switch from an opt-in to an opt-out regime"; "most large audience measurement offerings do not qualify" [S] https://www.cnil.fr/en/sheet-ndeg16-use-analytics-your-websites-and-applications (page dated 11 June 2020). The CNIL lists tools that can be configured for the exemption and says tools whose provider reuses data for itself fall outside it [S2] https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience. I did not find Vercel Web Analytics on that list (not checked exhaustively).
- **Germany.** Secondary sources say German law (TDDDG) recognises no analytics exemption [S2] search summary of vendor pages such as https://matomo.org/faq/general/eprivacy-directive-national-implementations-and-website-analytic and https://cookiechimp.com/blog/do-analytics-cookies-require-consent. Not verified against the regulator.
- **Italy, Spain, Netherlands and others.** Sources disagree on whether an exemption exists [S2, same]. Not verified.

**[R] Bottom line on the counter:** defensible in France-type regimes if the page explains it and offers an easy opt-out; exposed in strict regimes even though it is cookieless and aggregate. Honouring Do Not Track and Global Privacy Control helps, but most browsers do not send them. Two ways to remove the question: (a) add an opt-out switch every visitor can use, which is what the CNIL, WP194 and the UK rule all ask for; (b) do not load the counter for visitors the host places in the EEA, which the site can already detect. **[L]**

**What changed in 2025–2026: the Digital Omnibus. Nothing is in force.**

- The Commission proposed it on 19 November 2025 (COM(2025) 837); it would have moved cookie rules for personal data into a new GDPR Article 88a with a consent exemption for a provider's own aggregated audience measurement [S2] https://cookiecrumbs.eu/blog/digital-omnibus-cookies.html (5 October 2026).
- On 21 October 2026 the Council agreed its negotiating mandate (document 14756/26). It kept the current definition of personal data, dropped Articles 88a and 88b, kept cookie rules in Article 5(3) of the ePrivacy Directive, and listed consent-free purposes including a service the user explicitly requested and "anonymous, aggregated audience measurement by the provider or a third party on its behalf, provided the data is not reused, shared, or combined"; one-click refusal; a four-month wait before asking again; 24 months to apply after adoption [S] https://iapp.org/news/a/eu-member-states-finalize-digital-omnibus-negotiating-stance (22 October 2026) and https://arktis.so/learning-hub/eu-digital-omnibus-cookies (30 October 2026).
- The Parliament (joint ITRE/LIBE committees, procedure 2025/0360(COD)) has not adopted a position; trilogues have not started; adoption is expected in 2027 at the earliest [S, same two sources] and https://www.europarl.europa.eu/legislative-train/spotlight-JD26/file-digital-package.
- I did not open the Council document or press release itself; the points above come from IAPP and trade summaries that agree with each other.

### 1.4 Showing prices by IP-derived country

**[R]** Under the GDPR an IP address is personal data in the hands of a host that can link it to a subscriber, so the privacy page should describe this use (Article 13). The basis is legitimate interests; I found no source requiring GDPR consent to pick a currency from a country. Under ePrivacy, the EDPB's para 55 means access to the IP address can fall within Article 5(3); the IP is sent in any case to carry out the transmission, and the site uses only a two-letter country result. The stored copy of the country code is the weaker point (1.3). In the UK the new "appearance" exception covers adapting how a service appears or functions, with information and an opt-out (1.6). **[L]**

### 1.5 EU representative (Article 27)

- Article 27(1): "Where Article 3(2) applies, the controller or the processor shall designate in writing a representative in the Union." Article 27(2)(a): not required for "processing which is occasional, does not include, on a large scale, processing of special categories of data" and "is unlikely to result in a risk to the rights and freedoms of natural persons" [S] https://gdpr-info.eu/art-27-gdpr/.
- EDPB Guidelines 3/2018, p. 25: processing "can only be considered as 'occasional' if it is not carried out regularly, and occurs outside the regular course of business or activity of the controller" [S, PDF above].
- The Dutch authority fined Locatefamily.com €525,000 for having no EU representative; very different facts (a site publishing people's addresses) [S2] search summary of a BCLP note, https://www.bclplaw.com/print/v2/content/1200391/who-sir-me-sir-appointing-gdpr-representatives-in-the-uk-and-the-eu.pdf.

**[R]** Size is not the test. If Article 3(2) applies, continuous hosting and page counting are regular, so the "occasional" exception is a poor fit and a representative would be required. If Article 3(2) does not apply (1.1), no representative is needed. So the whole question turns on 1.1. Decide it when the site starts selling to EU consumers; representative services are sold for a yearly fee. **[L]**

### 1.6 UK, briefly

- UK GDPR keeps the same territorial test and its own Article 27 (a UK representative) [S2] https://www.legislation.gov.uk/eur/2016/679/article/27.
- The Data (Use and Access) Act 2025 changed the UK cookie rules (PECR). Most remaining data protection provisions came into force 5 February 2026 [S2] https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2026/02/statement-on-the-commencement-of-the-data-use-and-access-act-duaa and https://www.gov.uk/government/publications/data-use-and-access-act-2025-factsheets/data-use-and-access-act-factsheet-pec-regulations.
- The ICO's final guidance on storage and access technologies was published 29 April 2026. Two new exceptions to consent: **statistical purposes** — only where the sole purpose is collecting statistics about how the service is used in order to improve it; the organisation must explain the purpose and offer a "simple and free" way to object; data may go to a third party only to help make improvements, and a third-party analytics provider is acceptable "if it acts as a processor"; and **appearance** — adapting how the service appears or functions to the user's preferences, with the same information and objection conditions [S] https://www.hunton.com/privacy-and-cybersecurity-law-blog/uk-ico-publishes-guidance-on-storage-and-access-technologies (5 May 2026). The ICO pages themselves refused my fetch; guidance PDF: https://ico.org.uk/media2/5bnodjmy/final-guidance-on-the-use-of-storage-and-access-technologies-29-april-2026.pdf.

**[R]** In the UK the page counter fits the statistical exception only if the page explains it and every visitor has a simple opt-out, and the "acts as a processor" condition is one more reason to be on a Vercel plan the DPA covers.

### 1.7 When the site sells digital licences to EU consumers

**Who the seller is.** With a merchant of record, the merchant is normally the trader that contracts with the buyer, and its checkout carries most of the duties below. **[R]** The site's own pages still must not contradict the merchant's terms, and the owner remains the one who can fix a faulty product. **[L]** Read the chosen merchant's seller and buyer terms.

**Pre-contract information** — Consumer Rights Directive 2011/83/EU, Article 6(1), as amended by 2019/2161 and 2023/2673 [M] https://eur-lex.europa.eu/eli/dir/2011/83/2022-05-28/eng: main characteristics; trader's identity, geographic address, telephone and email; total price including taxes; payment and performance arrangements; complaint handling; the right of withdrawal, its conditions, time limit and procedure, and the model withdrawal form, or the fact that there is no right of withdrawal or how it is lost; a reminder of the legal guarantee of conformity; duration of the contract; functionality, compatibility and interoperability of digital content; and, point (ea), that a price was personalised by automated decision-making, where that is so. Article 8(2): the order button must be labelled "order with obligation to pay" or an equally clear wording, otherwise the consumer is not bound [M].

**[R] on point (ea):** the site shows rupees to India and dollars elsewhere, so every EU visitor sees the same price. I read that as regional pricing, not a personalised price, but say plainly on the pricing page that prices differ by country. **[L]**

**Right of withdrawal.** For online purchases "you can cancel the contract within 14 days without providing any justification"; the right does not apply to "online digital content, such as a song or movie, that you started downloading or streaming" once the buyer expressly agreed to lose it [S] Your Europe, checked 28 April 2026, https://europa.eu/youreurope/citizens/consumers/shopping/returns/index_en.htm. The legal text is Article 16(m): digital content not on a tangible medium, performance begun, with the consumer's prior express consent, the consumer's acknowledgment that the right is thereby lost, and the trader's confirmation on a durable medium [M]. If the consumer is not told about the right, the period is extended by 12 months [S2] https://commission.europa.eu/law/law-topic/consumer-protection-law/consumer-contract-law/consumer-rights-directive_en.

**[R] A trap specific to this product.** A time-limited licence to a web tool could be classed as a "digital service", not "digital content". Recital 30 of Directive (EU) 2019/2161 says that in case of doubt the withdrawal rules for services apply [M] https://eur-lex.europa.eu/eli/dir/2019/2161/oj. Under those rules the buyer keeps the 14-day right until the service is fully performed, and pays only a proportionate amount if they asked for it to start at once. For a one-month or one-year licence that means the "you lose your right when you start" waiver may not hold. The simple way out is a refund policy that gives every buyer 14 days to cancel for a refund. **[L]** This is the first question to put to a lawyer.

**Withdrawal button.** From 19 June 2026 (Directive (EU) 2023/2673, new Article 11a) an online seller must offer a function labelled "withdraw from contract here" or equivalent, "continuously available throughout the entire withdrawal period", then a "confirm withdrawal" step, then an acknowledgment "on a durable medium". It covers contracts for which a statutory withdrawal right exists and does not change the Article 16 exceptions [S] Hogan Lovells, 4 May 2026, https://www.hlc.com/en/publications/eu-consumer-protection-law-update-new-mandatory-withdrawal-button-what-online-traders-need-to-know. Some Member States applied it later (Estonia 1 September 2026) [S2]. **[R]** If the merchant of record is the trader, the function is the merchant's to provide; check that it does.

**Conformity of digital content** — Directive (EU) 2019/770 [M] https://eur-lex.europa.eu/eli/dir/2019/770/oj. "You always have the right to a minimum 2-year guarantee if the digital content or service turns out to be faulty"; if the supplier cannot fix it within a reasonable time, free of charge, the consumer can ask for a price reduction or terminate; suppliers "must provide the necessary updates for the whole contract period" [S] Your Europe, checked 16 December 2026, https://europa.eu/youreurope/citizens/consumers/shopping/guarantees-returns/index_en.htm. These rights cannot be contracted away to the consumer's detriment (Article 22) [M]. **[R]** An "as is, no warranty" clause does not work against a paying EU consumer. The free tools, supplied for no price and no personal data, are outside this directive.

**VAT.** A non-EU business selling digital services to EU consumers owes VAT in the customer's country and can use the "non-Union scheme" of the One Stop Shop, registering in one Member State; the scheme is optional as a method, the VAT is not [S2] https://www.revenue.ie/en/vat/vat-ecommerce/non-union-scheme/index.aspx. Under Article 9a of Implementing Regulation 282/2011 a platform through which electronic services are supplied is presumed to be the supplier unless the real provider is explicitly named as supplier and that is reflected in the contracts and on the receipt; the Court of Justice upheld the rule (Fenix International, C-695/20) [S2] https://www.legislation.gov.uk/eur/2011/282/article/9a and https://insightplus.bakermckenzie.com/bm/tax/european-union-the-court-of-justice-issues-judgment-on-validity-of-deemed-reseller-rules-for-online-platforms-facilitating-electronic-supplied-services. "Merchant of record" is not a VAT category; who owes VAT follows the contracts and how they are performed [S2] https://thepaypers.com/payments/expert-views/mor-and-marketplaces-who-really-owes-vat-when-selling-into-europe. **[L]** Confirm that the merchant's contract makes it the seller or reseller that accounts for VAT. I could not confirm from a primary source that non-EU sellers have no registration threshold.

**UK, one paragraph.** The Consumer Contracts Regulations 2013 give the same 14-day right; regulation 37: the trader must not begin supplying digital content in the cancellation period unless "the consumer has given express consent" and "has acknowledged that the right to cancel ... will be lost" [S2] https://www.legislation.gov.uk/uksi/2013/3134/regulation/37. Under the Consumer Rights Act 2015 digital content must be of satisfactory quality, fit for purpose and as described, with repair or replacement first and then a price reduction, refunded within 14 days [S] https://www.businesscompanion.info/en/quick-guides/digital/digital-content (reviewed June 2026). Section 47: a term "is not binding on the consumer to the extent that it would exclude or restrict the trader's liability" under sections 34–36 [S2] https://www.legislation.gov.uk/ukpga/2015/15/section/47. Section 65 bars excluding liability for death or personal injury from negligence; section 74 applies the unfair-terms part despite a foreign choice of law where the contract has a close connection with the UK [M] https://www.legislation.gov.uk/ukpga/2015/15/section/65 and https://www.legislation.gov.uk/ukpga/2015/15/section/74. UK VAT on digital services to consumers is separate from EU VAT; not researched.

### 1.8 Accessibility: European Accessibility Act

- Directive (EU) 2019/882 has applied since 28 June 2025 and covers e-commerce services [M] https://eur-lex.europa.eu/eli/dir/2019/882/oj.
- Article 4(5): microenterprises providing services are exempt. Ireland's regulator: a microenterprise "employs fewer than 10 persons and has an annual turnover not exceeding €2 million" or a balance sheet total not exceeding €2 million; the requirements "do not apply to microenterprises providing services" [S] https://www.ccpc.ie/business/enforcement/accessibility/european-accessibility-act-guidelines-for-microenterprises/.
- Businesses outside the EU can be covered when they provide covered services to EU consumers [S2] search summary of a compliance guide I could not identify; for a law-firm overview see https://www.gtlaw.com/en/insights/2025/7/european-accessibility-act-compliance-what-businesses-in-the-eu-market-need-to-know (not opened).

**[R]** A one-person business selling a service online falls under the microenterprise exception. The exception is for services only, and Member States may add to it, so this is national-law dependent. I found nothing on how a non-EU trader's headcount is assessed.

---

## 2. United States

### 2.1 Privacy

**Federal.** No general federal privacy statute reached this site in anything I found. The working rule is the FTC Act's ban on deceptive practices: if a company makes privacy promises, "the FTC Act requires you to live up to those claims", and companies should "reread your privacy policy to make sure you're honoring the promises you've pledged" [S] https://www.ftc.gov/business-guidance/privacy-security. **[R]** For this site the main US duty is that every sentence on the privacy page is true.

**COPPA.** "The Rule applies to operators of commercial websites and online services" directed to children under 13, and to general-audience services "with actual knowledge that they are collecting, using, or disclosing personal information from children under 13". "The Rule does not require operators of general audience sites to investigate the ages of visitors". A site "may be deemed directed to children even if its Terms of Service prohibits children"; the test looks at subject matter, visual content and similar factors. An IP address is a persistent identifier [S] https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions. The amended rule was published 22 April 2025, effective 23 June 2025, compliance by 22 April 2026 [S2] https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule. **[R]** Office-file tools for working adults are not child-directed; an "18 or over" line is consistent but is not what decides it. No age screen is required.

**State privacy-policy laws.**

- California (CalOPPA, Business and Professions Code sections 22575–22579): an operator of a commercial website that collects "personally identifiable information" from California residents must post a privacy policy and say how it responds to Do Not Track signals [M] https://leginfo.legislature.ca.gov/faces/codes_displayText.xhtml?lawCode=BPC&division=8.&chapter=22. The definition covers "individually identifiable information about an individual consumer collected online by the operator from that individual and maintained by the operator in an accessible form"; "operator" means one who owns a site that "collects and maintains personally identifiable information from a consumer residing in California" [S2] https://law.justia.com/codes/california/code-bpc/division-8/chapter-22/section-22577/. I could not open the full list of identifiers.
- Delaware (6 Del. C. § 1205C) and Nevada (NRS 603A.340) have similar notice laws for commercial sites that collect such information [S2] https://delcode.delaware.gov/title6/c012C/ and https://www.hunton.com/privacy-and-cybersecurity-law-blog/nevada-enacts-website-privacy-notice-law.

**[R]** The site itself collects and keeps no names, emails or similar identifiers, so these laws arguably do not bite; and the site already does what they ask (a posted policy, with its Do Not Track response stated). Add an effective date and a line on how changes are announced.

**State comprehensive privacy laws.** About twenty are in force. All have size tests:

- California: for-profit businesses that do business there and have gross annual revenue over $25 million (secondary sources give the inflation-adjusted figure as $26,625,000), or buy, sell or share the personal information of 100,000 or more residents or households, or get 50% or more of revenue from selling it. Covered businesses "must honor" the Global Privacy Control as an opt-out of sale or sharing [S] https://oag.ca.gov/privacy/ccpa; the adjusted figure is from a search summary of vendor trackers such as https://www.clym.io/blog/us-privacy-law-comparison-map [S2].
- New on 1 January 2026: Indiana and Kentucky (100,000 consumers, or 25,000 plus half of revenue from selling data) and Rhode Island (35,000 residents, or 10,000 plus 20% of revenue from selling). Connecticut drops to 35,000 from 1 July 2026 and applies regardless of size to anyone processing sensitive data. Universal opt-out signals must be honoured by covered controllers in Colorado, Connecticut and Oregon (Oregon from 1 January 2026). Rhode Island's separate privacy-notice duty applies to commercial websites "regardless of whether they meet the statutory thresholds" [S] Baker Donelson, 28 January 2026, https://www.bakerdonelson.com/privacy-laws-ring-in-the-new-year-state-requirements-expand-across-the-us-in-2026.
- Texas and Nebraska use a small-business exemption in place of a number; Tennessee's count is 175,000; Delaware's drops to 10,000 on 1 January 2027; sources disagree on Montana and on which states require Global Privacy Control [S2] search summary of vendor trackers.

**[R]** Today the site is outside all of them: no revenue, no sale of data, nothing near the counts. Two things to watch: if page counting is treated as "processing personal data" of each visitor, a popular free site could one day pass a 35,000 or 10,000-resident threshold in a small state; and Rhode Island's notice duty should be read before selling. The site's treatment of Global Privacy Control (the counter is not loaded) goes beyond what these laws require, and since the site sells and shares nothing, the signal has nothing else to switch off.

**Website-tracking lawsuits.** California SB 690 was signed 30 September 2026 and operates from 1 January 2027: private pen-register claims over website conduct end (only the Attorney General may bring them), applying to pending claims in actions begun on or after 1 January 2025; private claims under wiretapping section 631 and recording section 632 remain, as do other states' wiretap laws [S] https://www.insideprivacy.com/state-privacy/california-governor-signs-sb-690-eliminating-private-website-based-cipa-pen-register-claims-and-calling-for-broader-cipa-reform/ (5 October 2026) and https://www.goodwinlaw.com/en/insights/publications/2026/09/alerts-technology-cldr-california-curbs-cipa-pen-register-suits. **[R]** With no third-party scripts and a first-party counter, the site is an unlikely target.

### 2.2 Selling a one-time digital licence, no renewal

- **Subscription rules do not apply.** The federal law on online renewals (ROSCA) is about "negative option" billing. The FTC's click-to-cancel amendments were vacated by the Eighth Circuit on 8 July 2025; the FTC removed the text on 12 February 2026 (91 FR 6507) and opened a new rulemaking in March 2026 (91 FR 12318); no new proposed rule as of mid-December 2026 [S2] https://www.jonesday.com/en/insights/2026/05/ftc-revives-clicktocancel-rule-new-risks-for-subscription-businesses. **[R]** A single payment with no renewal is outside all of this. Keep it that way: no stored card, no auto-renew.
- **Clear terms before paying.** The FTC Act standard: price, what is being bought, how long it lasts and the refund terms, stated clearly before payment. FTC ".com Disclosures" guidance (March 2013) is the reference; I confirmed the page exists but did not read the PDF body [S2] https://www.ftc.gov/business-guidance/resources/com-disclosures-how-make-effective-disclosures-digital-advertising. I found no federal rule that requires refunds for a one-time digital purchase.
- **Refund-policy display.** California Civil Code 1723: retailers that will not give a full refund, credit or exchange within seven days "must clearly display their policy"; otherwise the buyer may return the item within 30 days [S2] https://www.oag.ca.gov/consumers/general/refund_policies. It was written for goods in shops; whether it reaches an online digital licence was not settled by anything I found. **[R]** Show the refund policy on the pricing page and at checkout, whatever it is.
- **California "buy" wording (AB 2426, Business and Professions Code 17500.6, in force 1 January 2025).** For digital goods, which include "applications", a seller may not use "buy", "purchase" or similar words unless it either obtains the buyer's acknowledgment that they are getting a licence, with the restrictions listed, or gives a clear and conspicuous statement that it is a licence with a link to the terms. Exempt: subscription-based services for the length of the subscription, free goods, and goods that cannot be revoked. Penalties run through the false-advertising law, up to $2,500 per violation [S] https://www.mofo.com/resources/insights/250318-a-new-california-digital-content-law-establishes. **[R]** A fixed-term paid licence is probably within the law and probably not within the subscription exemption. Do not write "Buy"; write "Get 7 days of access", and state beside the button that it is a time-limited licence. **[L]**
- **Sales tax.** State marketplace-facilitator laws move collection to the platform that makes the sale; all 45 sales-tax states plus DC have them. If a seller only sells through such a platform and has confirmed the platform collects, the seller does not collect; some states still want a return. But "merchant of record" is a card-network term and is not the same as the tax concept [S2] https://stripe.com/resources/more/marketplace-facilitators and https://stripe.com/guides/a-guide-to-the-marketplace-economy-what-marketplace-sellers-and-operators-need-to-know-about-tax-compliance. **[L]** Get the merchant's written statement that it is the seller for sales-tax purposes in every state.

### 2.3 Accessibility (ADA), one paragraph

The Justice Department "has consistently taken the position that the ADA's requirements apply to all the goods, services, privileges, or activities offered by public accommodations, including those offered on the web", but "does not have a regulation setting out detailed standards" for businesses, which "have flexibility in how they comply" [S] guidance of 18 March 2022, https://www.ada.gov/resources/web-guidance/. Courts are split on whether a website with no physical location is covered: the Ninth Circuit and others require a link to a physical place; courts in the First and Seventh Circuits have held any website can be covered; the Eleventh Circuit's 2021 ruling against coverage was vacated [S2] https://lawreview.vermontlaw.edu/which-courts-opinion-is-best-in-evaluating-whether-a-website-is-a-place-of-public-accommodation/. The only federal web regulation (Title II, state and local government, WCAG 2.1 AA) had its dates pushed to 26 April 2027 and 26 April 2028 by an interim final rule effective 20 April 2026 [S2] https://www.ada.gov/assets/pdfs/2026-ifr.pdf. **[R]** For an online-only foreign site the legal exposure is low and uncertain; WCAG 2.1 AA is the benchmark everyone uses. I found no 2026 lawsuit count.

---

## 3. India

### 3.1 Digital Personal Data Protection Act 2023 and the DPDP Rules 2025

**Reach.** Section 3: the Act applies to "the processing of digital personal data within the territory of India", and outside India "if such processing is in connection with any activity related to offering of goods or services to Data Principals within the territory of India"; it does not apply to "personal data processed by an individual for any personal or domestic purpose" or to data the person made public [S] Act text, https://prsindia.org/files/bills_acts/acts_parliament/2023/Digital_Personal_Data_Protection_Act,_2023.pdf. **[R]** A site run commercially by an individual in India is within the Act; the personal-purpose exclusion does not cover it.

**What is in force and when.**

- The Rules and the commencement notifications were published in the Gazette in mid-November 2025. Dates differ by one day between sources: Shardul Amarchand Mangaldas says 14 November 2025, 14 November 2026 and 14 May 2027 [S] https://www.amsshardul.com/wp-content/uploads/2025/11/Regulatory-Alert-Enforcement-of-DPDP-Act-and-Notification-of-DPDP-Rules.pdf; other sources say the Gazette date is 13 November 2025 and the last stage is 13 May 2027 [S2] https://www.taxmann.com/post/blog/spdi-rules-vs-dpdp-act; the Press Information Bureau backgrounder says the Rules were notified on 14 November 2025 [S2] https://pib.gov.in/PressReleasePage.aspx?PRID=2190655.
- Stage 1, in force since November 2025: commencement provisions and the Data Protection Board.
- Stage 2, in force since November 2026: registration of consent managers.
- Stage 3, **13 or 14 May 2027**: notice and consent, security safeguards, breach reporting, children's data, rights of data principals, cross-border transfer, the Board's powers, and the repeal of section 43A of the IT Act [S, SAM annexure].
- Reports in January 2026 said the ministry was considering shortening the 18 months to 12; secondary sources say nothing had been notified as of October 2026 [S2] search summary. I did not check the Gazette directly.

**What it will ask of this site from May 2027.**

- Section 4: personal data may be processed only with consent or "for certain legitimate uses". Section 7 lists the legitimate uses; the first is data the person "has voluntarily provided" for a specified purpose. **There is no general "legitimate interests" ground like the GDPR's** [S].
- Section 5(1): every request for consent must come with a notice stating the personal data and purpose, how to exercise rights, and how to complain to the Board [S]. Rule 3 of the DPDP Rules 2025 requires the notice to be understandable on its own and in clear, plain language [M]; I could not open the Rules text or the PIB backgrounder today.
- Section 8(9): publish "the business contact information of a Data Protection Officer, if applicable, or a person who is able to answer on behalf of the Data Fiduciary". Section 8(10): "establish an effective mechanism to redress the grievances". The Rules: resolve grievances "within a reasonable period, but no later than ninety days" [S, Act; S, SAM].
- Section 2(f): "child" means a person under eighteen; section 9: verifiable parental consent before processing a child's data [S]. **[R]** The 18-or-over rule keeps the site out of this.
- Section 16: the government may restrict transfers to notified countries [S]. I found no list of restricted countries.
- Section 17(3): the government may exempt classes of fiduciaries "including startups" from some duties, but "startup" means a company, firm or LLP [S]. **[R]** An individual is not one, and I found no such notification.
- Schedule: penalties are set per breach and run to very large sums [S].

**[R] The open question.** Emails a visitor chooses to send are a "legitimate use" under section 7(a). Page counting and currency selection use IP-derived data the visitor did not "voluntarily provide", and the Act has no legitimate-interests ground. Whether an IP address seen only by the host, or an aggregate count, is "personal data" of an identifiable person in the site's hands is not something I could settle. If it is, Indian visitors would need a notice and consent for the counter from May 2027. **[L]** Decide before May 2027; switching the counter off for India would remove the question.

### 3.2 The older rules still in force until May 2027: section 43A and the 2011 Rules

- Section 43A of the IT Act defines "body corporate" as any company and includes "a firm, sole proprietorship or other association of individuals engaged in commercial or professional activities" [S2] https://lawx.in/acts/section/17/222/2200. The 2011 Rules adopt that definition (rule 2(1)(c)) [S].
- Rule 4(1): a body corporate, or anyone handling information on its behalf, "shall provide a privacy policy for handling of or dealing in personal information", published on its website, with "Clear and easily accessible statements of its practices and policies" [S] https://www.wipo.int/wipolex/en/text/494931.
- Rule 5(9): it "shall designate a Grievance Officer and publish his name and contact details on its website"; "The Grievance Officer shall redress the grievances ... expeditiously but within one month" [S, same].
- Section 44(2) of the DPDP Act omits section 43A; that takes effect at stage 3 [S, Act; S, SAM].

**[R]** An individual running a commercial site is a sole proprietorship for this purpose. The site handles very little, but the cheap, safe course is to name a Grievance Officer (the owner) with an email address on the privacy page now and promise an answer within one month. The same line also serves section 8(9)–(10) of the new Act later.

### 3.3 Consumer Protection (E-Commerce) Rules 2020, when the site sells

Text of the 2020 Rules [S] https://taxguru.in/wp-content/uploads/2020/07/Consumer-Protection-E-Commerce-Rules-2020.pdf:

- Rule 2(1): the rules apply to "all goods and services bought or sold over digital or electronic network including digital products" and to "all models of e-commerce", but "shall not apply to any activity of a natural person carried out in a personal capacity not being part of any professional or commercial activity undertaken on a regular or systematic basis". Rule 2(2): they also apply to an entity outside India that "systematically offers goods or services to consumers in India".
- Rule 3: "e-commerce entity" means "any person who owns, operates or manages digital or electronic facility or platform for electronic commerce", excluding a seller on someone else's marketplace; "inventory e-commerce entity" is one that "owns the inventory of goods or services and sells such goods or services directly to the consumers"; "platform" includes "a website or a part thereof".
- Rule 4(2): show prominently the "legal name of the e-commerce entity", the "principal geographic address of its headquarters and all branches", the "name and details of its website", and "contact details like e-mail address, fax, landline and mobile numbers of customer care as well as of grievance officer".
- Rule 4(4)–(5): appoint a grievance officer and display the officer's "name, contact details, and designation"; the officer "acknowledges the receipt of any consumer complaint within forty-eight hours and redresses the complaint within one month".
- Rule 4(8): no cancellation charges unless the entity bears similar charges when it cancels. Rule 4(9): consent to purchase only "through an explicit and affirmative action", no "pre-ticked checkboxes". Rule 4(10): refunds within a reasonable time.
- Rule 7 (inventory entities): give accurate information on "return, refund, exchange, warranty and guarantee, delivery and shipment ... mode of payments, grievance redressal mechanism"; the "total price in single figure" with a break-up including tax; "a ticket number for each complaint"; and do not "refuse to refund consideration" where the goods or services are "defective, deficient" or "not of the characteristics or features as advertised".

Amendments:

- 17 May 2021: rule 4(1) now requires a nodal officer only "where" the entity is a company; commentary reads this as confirming that sole proprietors and partnerships can be e-commerce entities without that duty [S2] https://www.scconline.com/blog/post/2021/05/18/consumer-protection-e-commerce-amendment-rules-2021-comes-into-force and https://community.nasscom.in/communities/policy-advocacy/policy-brief-revised-draft-consumer-protection-e-commerce-rules.
- **Consumer Protection (E-Commerce) (Amendment) Rules 2026, G.S.R. 789(E), 9 September 2026, in force 1 January 2027** ("They shall come into force with effect from 1st January, 2027") [S] https://taxguru.in/corporate-law/consumer-protection-commerce-amendment-rules-2026.html and https://www.scconline.com/blog/post/2026/09/14/consumer-protection-e-commerce-amendment-rules-2026-explained/. Relevant to a direct seller: rule 4(5) now also requires giving the consumer "a copy of the complaint as recorded"; rule 4(7) requires every entity to "become a partner in the convergence process" of the National Consumer Helpline; new rule 4(13): a price reduction must show the prior price, defined as the lowest price in the thirty days before the announcement; new rule 4(15): comply with the 2023 Dark Patterns Guidelines, run a self-audit every year and display a certificate prominently; rule 7(1)(a) is restated. The definition of "e-commerce entity" is unchanged and there is no exemption for small sellers or individuals in the text.
- Commentary on rule 4(15): it covers "brands selling directly through their own website or app" and digital platforms; the rule sets no format for the certificate and does not say who must audit; a certificate shown while dark patterns remain may itself be a false statement [S] https://www.legal500.com/intelligence/india/consumer-protection/building-a-defensible-dark-pattern-self-audit (21 December 2026).
- The Guidelines for Prevention and Regulation of Dark Patterns, 30 November 2023, list 13 practices, including false urgency, and reach sellers, platforms and advertisers [S2] https://www.barandbench.com/law-firms/view-point/dark-patterns-in-india-from-hidden-practices-to-regulatory-spotlight.

**[R] Does an individual selling licences from their own site fall under these Rules?** Yes on the text: selling paid licences regularly is "commercial activity undertaken on a regular or systematic basis", the owner "owns, operates or manages" a website used for e-commerce, and no size exemption exists. Using a foreign merchant of record makes the merchant the legal seller, but the merchant would then itself be caught by rule 2(2), and the owner's site is still the storefront. Treat the site as an inventory e-commerce entity for Indian buyers. **[L]**

**[R] Practical weight.** Rule 4(2) asks for a principal geographic address and phone numbers. For an individual that is a home address and personal number unless a business address is arranged. Rule 4(15) adds a yearly self-audit and a displayed certificate from 1 January 2027.

### 3.4 GST on such sales

- A foreign supplier of online services to unregistered Indian buyers must register in India with no turnover threshold (section 24 CGST Act) and charge 18% IGST; "If the MoR is the seller of record, the OIDAR registration and the GSTR-5A filings are the MoR's" [S2] search summary of https://treelife.in/legal/oidar-registration-in-india/ and https://eximpe-blog.ghost.io/merchant-of-record-india/ (I could not open the second).
- For an Indian supplier, "aggregate turnover" includes exports [S2] CBIC flyer, https://cbic-gst.gov.in/hindi/pdf/e-version-gst-fliers/aggregate-turnover-in-GST_04aug2017.pdf. The ordinary registration threshold for services is ₹20 lakh, and Notification 10/2017-Integrated Tax lets inter-State service suppliers under it stay unregistered [S2] search summary; practitioner views are not uniform.
- Export of services is zero-rated (section 16 IGST Act) when its conditions are met, one being payment in convertible foreign exchange [S2] https://razorpay.com/blog/conditions-for-export-of-services-under-gst/.

**[R]** With a foreign merchant of record the owner's supply is probably a business-to-business export of services to the merchant, and Indian GST on sales to Indian consumers is the merchant's. Whether a given merchant sells into India in rupees, registers there and charges IGST has to be checked merchant by merchant. Income tax, FEMA rules on receiving export proceeds, and RBI rules for cross-border payment collection were not researched. **[L]** This needs a chartered accountant before the first sale.

### 3.5 Accessibility, one line

The Rights of Persons with Disabilities Act 2016 (section 46) and rule 15 of its 2017 Rules extend website standards to private establishments; in Rajive Raturi v. Union of India (8 November 2024) the Supreme Court held rule 15(1) ultra vires for being merely recommendatory and called for mandatory standards; the Chief Commissioner has directed private platforms to comply; enforcement is weak [S2] https://api.sci.gov.in/supremecourt/2005/9321/9321_2005_1_1503_56986_Judgement_08-Nov-2024.pdf and search summaries.

---

## 4. China

### 4.1 Personal Information Protection Law (PIPL)

Translation hosted by China Daily for the Supreme People's Procuratorate [S] https://subsites.chinadaily.com.cn/spp/2021-12/29/c_948419.htm and https://subsites.chinadaily.com.cn/spp/2021-12/29/c_948419_3.htm:

- Article 3: the law also applies to processing outside China of the personal information of people in China when it is "for the purpose of providing products or services for natural persons inside the People's Republic of China", or for "analyzing or evaluating the behaviors of natural persons within the territory", or in other cases set by law.
- Article 4: personal information is information "related to an identified or identifiable natural person"; anonymised information is excluded.
- Article 13: the legal bases are consent, contract, legal duty, emergencies, news reporting, already-public information, and others set by law. There is no legitimate-interests ground.
- Article 53: processors outside China covered by Article 3 "shall set up specialized agencies or designate representatives within the territory of the People's Republic of China" and "submit the names, contact information" to the authority.
- Article 72: "This Law is not applicable where a natural person processes personal information for personal or household affairs."

The Network Data Security Management Regulations (in force 1 January 2025) repeat the representative duty; Article 26 has the details reported to the cyberspace administration at municipal level according to WilmerHale and Fangda, at provincial level according to another summary [S2] https://www.wilmerhale.com/en/insights/client-alerts/20241011-china-finalizes-the-network-data-security-management-regulations-and-issues-the-first-free-trade-zone-data-export-negative-list.

**What "offering to people in China" means.** I found no official criteria. Commentators say "there is no clear guideline on the criteria to determine whether the personal information handler intends providing products or services to a natural person in China" and borrow the GDPR factors (language, currency, delivery); the IAPP notes it is unclear whether the test is the operator's purpose or the outcome [S2] https://www.mondaq.com/china/data-protection/1349612/collecting-data-from-china-what-companies-should-know and https://iapp.org/news/a/a-look-at-the-extraterritorial-applicability-of-chinas-newly-issued-pipl-a-comparison-to-the-gdpr.

**[R]** An English site with no Chinese-language pages, no yuan prices, no Chinese payment method and no marketing in China is, on the borrowed test, not "providing products or services" to people in China just because they can open it, and aggregate page counts are not obviously "analysing or evaluating" their behaviour. That is a reading with no authority behind it either way. Adding Chinese pages, yuan prices, Alipay or WeChat Pay, or advertising in China would bring the PIPL in, and with it a representative inside China (Article 53), a Chinese-language notice, consent as the basis for the counter, and the cross-border transfer rules. **[L]**

### 4.2 Selling to consumers in China, in a few lines

- Consumer law gives online buyers a seven-day return right "without providing any reason"; it does not cover "downloaded or opened audiovisual products and digital products, such as computer software" [S] Beijing municipal government, citing Article 25 of the consumer law, https://english.beijing.gov.cn/consuminginbeijing/faq/202306/t20230630_3151226.html. A seller cannot remove the right for other goods by its own announcement [S2] search summary.
- The E-Commerce Law covers e-commerce activity within China; commentary says promotion and performance in China can pull offshore sellers in; cross-border operators must follow import and export rules (Article 26) [S2] https://harris-sliwoski.com/chinalawblog/chinas-e-commerce-law-and-its-foreign-company-impacts/.
- Running a commercial website hosted in the mainland needs an ICP commercial licence, which needs a Chinese company (4.4).
- **[R]** In practice consumers there pay with domestic methods, so sales need a merchant of record that supports them. Not researched: tax on such sales and foreign-exchange limits on buyers.

### 4.3 Accessibility, one line

The Law on Building a Barrier-Free Environment took effect 1 September 2023, with a chapter on information accessibility that covers websites and apps; regulators asked 1,735 sites and apps to adapt [S2] https://subsites.chinadaily.com.cn/npc/2023-06/28/c_1051199.htm and https://www.ecns.cn/news/2023-09-01/detail-ihcsqwqt3223352.shtml. I did not check which kinds of site it binds.

### 4.4 Reaching visitors in mainland China (reach, not law)

Vercel's own guide, updated 9 December 2026 [S] https://vercel.com/kb/guide/accessing-vercel-hosted-sites-from-mainland-china:

- China's network controls "can block or throttle traffic to domains hosted outside the country, including `.vercel.app` domains"; blocking is per domain, differs between providers and can change without notice.
- "A custom domain is less likely to be blocked than a `.vercel.app` domain", but it can still be blocked.
- "Hosting a site in mainland China requires an Internet Content Provider (ICP) license." "Vercel doesn't offer hosting in mainland China or support for ICP licensing" and "has no regions or Points of Presence in mainland China".
- Listed options: use a custom domain; self-host third-party resources; deploy a static mirror outside mainland China; deploy a separate version in mainland China; use a managed delivery service for mainland China.

ICP filing: needed to host in the mainland or to use mainland CDN nodes, not for a site hosted abroad; hosting abroad "can lead to increased latency and potential access issues"; a foreign individual can file for a personal site only with "a fixed residence in China"; a foreign company needs a mainland entity or representative office; a commercial licence that allows taking money needs a Chinese company with limited foreign ownership; a Hong Kong host needs no filing and cannot get one [S2] https://www.alibabacloud.com/help/en/icp-filing/icp-filing-requirements-for-a-regular-website/ and https://developers.cloudflare.com/china-network/concepts/icp/.

**[R] Realistic options for one person outside China.** (1) Move to the custom .com: the shared vercel.app domain is the most likely to be blocked. (2) Keep every resource first-party, which the site already does; sites that load fonts or scripts from blocked services break in China, and this one will not. (3) Accept that reach from the mainland will be uneven and cannot be promised. (4) If Chinese visitors become important, add a static mirror on a host with good routes into China from outside the mainland; no filing, no guarantee. Mainland hosting with an ICP filing is not open to a non-resident individual.

---

## 5. The terms themselves

### 5.1 How far "Indian law governs" holds

- **EU.** Rome I, Article 6: a consumer contract is governed by the law of the consumer's habitual residence where the trader directs its activities to that country; the parties may choose another law, but the choice may not deprive the consumer of the protection of the mandatory rules of their own country [M] https://eur-lex.europa.eu/eli/reg/2008/593/oj. The EDPB's guidelines describe the same "directing activity" test from Pammer and Hotel Alpenhof (C-585/08, C-144/09) [S, EDPB 3/2018 p. 17].
- In VKI v Amazon (C-191/15, 28 July 2016) the Court of Justice held that traders may choose the governing law in consumer terms, but a choice-of-law clause may be unfair if it does not tell consumers about the Article 6(2) protection [S2] https://twobirds.com/en/insights/2016/uk/the-enforceability-of-governing-law-clauses-in-cross-border-b2c-contracts and https://blogs.law.ox.ac.uk/business-law-blog/blog/2016/09/ecj-decision-vki-v-amazon.
- Unfair terms "are not binding" on consumers [S] Your Europe, checked 29 April 2026, https://europa.eu/youreurope/business/dealing-with-customers/consumer-contracts-guarantees/consumer-contracts/index_en.htm. The Annex to Directive 93/13/EEC lists, as terms that may be unfair, "excluding or limiting the legal liability of a seller or supplier in the event of the death of a consumer or personal injury to the latter resulting from an act or omission of that seller or supplier" [S2] https://www.legislation.gov.uk/eudr/1993/13/annexes; also terms inappropriately limiting the consumer's rights for non-performance, and terms hindering the right to take legal action [M] https://eur-lex.europa.eu/eli/dir/1993/13/oj.
- Courts: under the Brussels Ia Regulation a consumer may sue in their own country where the trader directs activities there, and a clause sending them to India's courts does not bind them [M] https://eur-lex.europa.eu/eli/reg/2012/1215/oj.
- **UK.** The same structure through the Consumer Rights Act 2015, sections 47, 65 and 74 (1.7).
- **India.** Consumer forums take complaints where the complainant lives (Consumer Protection Act 2019, section 34) [M]; official text at India Code, https://indiacode.gov.in/ (I could not get a working deep link).
- **US.** Choice-of-law clauses are generally enforced, subject to each state's public policy; not researched in depth.

**[R]** "Indian law governs" holds for business users and for the free site. Against a paying consumer in the EU or UK it holds only on top of that consumer's own mandatory protections, and the clause must say so.

### 5.2 What a liability limit may not exclude

- EU and UK consumers: death or personal injury caused by the trader; the statutory rights when paid digital content is faulty or not as described; fraud [sources in 5.1 and 1.7].
- **[R]** A cap or exclusion for other loss (lost data, lost profit, indirect loss) is common and is judged for fairness. For a free tool that runs on the visitor's own device the strongest protection is the factual one: the files never leave the device, and the page tells people to keep their originals.

### 5.3 What makes a warranty disclaimer hold up in the US

- UCC 2-316(2): to exclude the implied warranty of merchantability "the language must mention merchantability" and, if written, be "conspicuous"; to exclude fitness "the exclusion must be by a writing and conspicuous". 2-316(3)(a): "as is" or "with all faults" excludes implied warranties [S] https://www.law.cornell.edu/ucc/2/2-316.
- Several states bar or limit disclaimers of implied warranties in consumer sales; the National Consumer Law Center lists DC, Kansas, Maryland, Massachusetts, Mississippi, Washington and West Virginia among them, mostly in the context of used cars and other goods [S2] https://library.nclc.org/article/ftc-amends-used-car-rule-how-challenge-car-sales; the FTC's warranty guide notes "Some states do not allow you to sell consumer products 'as is'" [S2] https://www.ftc.gov/node/60376. Whether these reach software licences was not addressed in anything I found.
- Being bound at all: courts "routinely" enforce click-to-agree terms and are "more reluctant" to enforce terms offered only through a link; the Ninth Circuit requires terms that are "reasonably conspicuous" and users who "manifest unambiguous assent" (Berman v. Freedom Financial Network, 2022) [S2] https://law.justia.com/cases/federal/appellate-courts/ca9/20-16900/20-16900-2022-04-05.html.

**[R]** On a site with no accounts, terms behind a footer link bind visitors weakly. That matters little while the site is free. At purchase, put "By paying you agree to the Terms" with a link right beside the pay button, or a box the buyer ticks.

### 5.4 Is "18 or over" in the terms enough?

- India: a contract needs parties competent to contract, and a minor is not (Indian Contract Act 1872, sections 10–11; majority at 18 under the Majority Act 1875) [M]; official text at India Code, https://indiacode.gov.in/ (no working deep link). Under the DPDP Act a "child" is anyone under 18 [S].
- US: COPPA concerns under-13s and does not require a general-audience site to check ages [S].
- China: under-14s' data is sensitive and needs parental consent (PIPL Article 31) [M].
- **[R]** For a site with no accounts that collects nothing from visitors, stating "18 or over" is enough; I found nothing that requires age verification for this kind of site in any of the four markets. It is a statement of who the site is for, not proof of any visitor's age, and the pages should not claim that ages are checked.

### 5.5 Plain sentences that are safe in terms meant for all four markets

Fill the bracketed parts. Each is true of the site as described.

1. "This site is run by [full name], an individual based in India. You can reach me at [email]."
2. "The site is for people aged 18 or over. By using it you confirm that you are at least 18."
3. "The tools run in your browser. Your files stay on your device and are not sent to me. Keep your own copies of your files, and check the results before you rely on them."
4. "These terms are governed by the laws of India. If you are a consumer, this does not take away any protection that the mandatory laws of the country where you live give you, and you can bring a claim in the courts of that country where its law gives you that right."
5. "Nothing in these terms excludes or limits liability for death or personal injury caused by negligence, for fraud, or for anything else that cannot be excluded or limited under the law that applies to you."
6. "TO THE EXTENT THE LAW THAT APPLIES TO YOU ALLOWS, THE SITE AND THE TOOLS ARE PROVIDED 'AS IS', WITHOUT WARRANTIES OF ANY KIND, INCLUDING THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE. Some countries and states do not allow these exclusions. Where that is so, they do not apply to you." (Keep this conspicuous: capitals or bold.)
7. "Subject to the two paragraphs above, I am not liable for loss of data, loss of profit, or indirect loss arising from your use of the site."
8. "If you are a consumer in the EU, the EEA or the UK and you pay for a licence, you have legal rights if what you paid for is faulty or not as described. Nothing in these terms affects those rights." (Add when selling.)
9. "I may change these terms. The date at the top shows when they last changed. A change does not apply to a licence you have already paid for."
10. "If part of these terms cannot be enforced, the rest still applies."

Leave out: mandatory arbitration, class-action waivers, "exclusive jurisdiction of the courts of [city]" against consumers, "no refunds under any circumstances", and any sentence saying liability is excluded "in all cases".

---

## 6. Sentences for the pages now

### 6.1 Privacy page

For every region:

- "This site is run by [full name], an individual based in India, who decides how the site handles information. Contact: [email]."
- "Files you open in the tools are read by your browser on your own device. They are not uploaded to me or to anyone else."
- "The site sets no cookies. It keeps a few items in your browser's local storage: your tool settings, a licence key if you enter one, and a two-letter country code used to show prices in rupees or US dollars. They stay on your device. The button below removes them."
- "The site is hosted by Vercel Inc., a company in the United States. As with any website, the host receives your IP address and your browser's details when your browser asks for a page, and keeps its own request logs. I keep no server logs of my own."
- "The host works out your country from your IP address and tells the page. The site uses that only to choose the currency for prices."
- "Page views are counted with Vercel Web Analytics. For each page view your browser sends the page address, without anything after a question mark, and the address of the page you came from, to this site's own address. Vercel adds the time, your approximate location (country, region and city, worked out from your IP address) and your browser, operating system and device type. Vercel says it recognises a visitor for one day using a hash made from the request, and discards it after 24 hours. No cookie or identifier is stored on your device. I see totals, not individual visitors."
- "If your browser sends Do Not Track or Global Privacy Control, the counting script is not loaded at all."
- "This page was last changed on [date]. Changes are posted here."

For the EU, EEA and UK:

- "I use this information to deliver the pages, to show prices in a suitable currency and to know how many people use the site. I rely on my legitimate interest in doing those things."
- "Vercel handles this information in the United States and in other countries where it operates. Vercel states that it is certified under the EU–U.S. Data Privacy Framework."
- "Vercel keeps page-view figures for one month on the plan this site uses. Vercel sets how long it keeps its own request logs."
- "If you are in the EEA or the UK you can ask for a copy of personal data about you, ask for it to be corrected or deleted, and object to its use. Because the site has no accounts and holds no name or email for visitors, I usually cannot pick out one visitor in the host's records. You can also complain to the data protection authority where you live."

For India:

- "Grievance Officer: [full name], [email]. I will respond to a complaint about how the site handles information within one month."

For the US:

- "I do not sell personal information, share it for advertising, or use it for targeted advertising."
- "The site is for adults and is not directed to children. I do not knowingly collect personal information from children."

China: no China-specific sentence. Do not add one unless the owner decides to target China (4.1).

Only if built:

- "You can turn page counting off for this browser with the switch below." (An opt-out for every visitor; see 1.3 and 1.6.)

### 6.2 About page

- "[Full name], an individual developer based in [city], India."
- "Email: [email]." Then the LinkedIn, GitHub and X links.
- "I build and run this site on my own. It is not a company."

When the site starts selling to buyers in India, the about or contact page also needs the legal name, a principal geographic address, phone contact, and the grievance officer's name, contact details and designation (3.3).

### 6.3 What the site must NOT claim

- "GDPR compliant", "CCPA compliant", "DPDP compliant", "PIPL compliant", or that it "complies with" any named law. Say what the site does.
- "We collect no data" or "no personal data is processed". The host receives IP addresses and keeps request logs.
- "Anonymous analytics" without qualification, or "no identifier". Vercel uses a one-day hash and stores approximate location with each page view.
- "No cookies or similar technologies". Local storage is a similar technology; say "no cookies" and list the local-storage items.
- That Vercel is "our data processor under a data processing agreement", while on the Hobby plan.
- "Your data never leaves India / the EU". The host is in the US.
- "ADA compliant", "WCAG compliant", "EAA compliant", unless a real audit supports the exact claim.
- That ages are verified.
- When selling: "Buy" or "own" for a time-limited licence; "no refunds" as a blanket rule; "free of dark patterns" or any certificate that no audit supports; any "warranty" or "guarantee" the owner does not intend to honour.
- "We" in a way that suggests a company, a team or offices.

---

## 7. Checklist before the first sale

**All regions**

- [ ] Move the site to a paid Vercel plan (the Hobby plan is non-commercial only, and the DPA covers only Pro and Enterprise). Then the privacy page may describe Vercel as a processor under its DPA.
- [ ] Choose the merchant of record. Get in writing that it is the seller of record, and which taxes it collects in the EU, the UK, the US states and India. Read its buyer terms and refund terms; the site's pages must match them.
- [ ] Write a refund policy and show it on the pricing page and at checkout. A 14-day refund for every buyer is the simplest policy that fits all four markets.
- [ ] Put "By paying you agree to the Terms" with a link beside the pay button, or a box the buyer ticks. No pre-ticked boxes.
- [ ] State at checkout: what is unlocked, for how long, that it is a single payment that does not renew, the total price with tax.
- [ ] Add to the privacy page: what the merchant collects (name, email, payment details, address) and that the merchant is the seller.
- [ ] No countdown timers, fake scarcity or extra charges revealed late.

**EU / EEA / UK**

- [ ] **[L]** Is the licence "digital content" or a "digital service", and what does that do to the 14-day right? (1.7)
- [ ] Check the merchant shows the EU pre-contract information, the "order with obligation to pay" button, the digital-content consent and acknowledgment if used, and the withdrawal function required since 19 June 2026.
- [ ] Add terms sentence 8. Remove any "as is" wording aimed at paying consumers without the saving words.
- [ ] Decide whether the GDPR now applies (1.1). If yes: complete the Article 13 items and appoint an EU representative, and a UK one if selling to the UK. **[L]**
- [ ] Decide on the page counter for EEA and UK visitors: an opt-out switch for everyone, or do not load it there.
- [ ] Say on the pricing page that prices differ by country.

**US**

- [ ] Do not use "Buy" or "Purchase" for the licence without the California licence statement; "Get 7 days of access" plus "This is a time-limited licence" and a link to the terms.
- [ ] Keep the warranty disclaimer conspicuous and naming merchantability.
- [ ] Read Rhode Island's privacy-notice duty for commercial websites.
- [ ] Add an effective date and a "how changes are announced" line to the privacy page.

**India**

- [ ] **[L]** Confirm the site is an e-commerce entity under the 2020 Rules when it sells through a merchant of record.
- [ ] Publish: legal name, principal geographic address, website details, email and phone for customer care, and the grievance officer's name, contact details and designation. Decide which address to publish.
- [ ] Grievance process: acknowledge within 48 hours, give the buyer a copy of the complaint as recorded and a ticket number, resolve within one month.
- [ ] Show return, refund, exchange and cancellation terms, payment methods, and the total price as a single figure with the tax break-up.
- [ ] From 1 January 2027: run the yearly dark-pattern self-audit and display the certificate; show the lowest price of the previous thirty days beside any discount; join the National Consumer Helpline convergence process.
- [ ] **[L]** Chartered accountant: GST registration and treatment of supplies to the merchant, whether the merchant charges IGST to Indian buyers, receipt of foreign payments, income tax.
- [ ] Before 13/14 May 2027: decide how the DPDP Act treats the page counter for Indian visitors (3.1).

**China**

- [ ] Decide: passive (reachable, in English, nothing aimed at China) or active (Chinese pages, yuan, Chinese payment methods). Active brings the PIPL and a representative in China.
- [ ] Move to the custom domain before judging reach.

---

## 8. What would make a market impractical for one person

- **China, if actively targeted.** Reliable delivery needs mainland hosting, which needs an ICP filing a non-resident individual cannot get; Vercel has no presence there and says the shared domain can be blocked. Offering in Chinese or in yuan would trigger the PIPL's duty to appoint a representative inside China. Payment needs a merchant that supports Chinese methods. Being reachable in English is fine; a real China launch is not a one-person job.
- **India, if the publication duties are unwelcome.** The E-Commerce Rules ask a direct seller to publish a geographic address and phone numbers and, from 1 January 2027, to self-audit for dark patterns every year and display a certificate, with no small-seller exemption. Tax on sales through a foreign merchant needs an accountant. Workable, but the heaviest paperwork of the four.
- **EU.** Not impractical. The friction is a paid EU representative if the GDPR applies, the unsettled status of cookieless counting in strict countries, and a withdrawal right that may survive the usual waiver.
- **US.** Nothing impractical. The risks are lawsuits, not regulators, and the site's design (first-party only, no accounts, no renewal) avoids most of them.

---

## 9. What I could not confirm

- **Official EU texts.** EUR-Lex would not load in my tool. Wording marked [M] for the Consumer Rights Directive (Articles 6, 8, 11a, 16(m)), Directive 2019/2161 recital 30, the Digital Content Directive, Rome I Article 6, Brussels Ia, the Unfair Terms Directive, the European Accessibility Act Article 4(5) and ePrivacy Article 5(3) is from my knowledge of the texts, cross-checked where possible against official Your Europe pages, the EDPB and regulators.
- **UK texts.** legislation.gov.uk and ico.org.uk refused the tool. Consumer Rights Act sections 65 and 74 are [M]; the ICO guidance is reported through Hunton's summary. I did not confirm whether the ICO treats a cookieless, server-assisted counter as inside the statistical exception.
- **Digital Omnibus.** Council document 14756/26 and the Council press release were not opened; the Parliament's timetable is unknown.
- **National analytics exemptions** outside France and the UK (Germany, Italy, Spain, Netherlands): secondary and conflicting.
- **Whether Vercel Web Analytics qualifies for the CNIL exemption.** Not found on the CNIL's list; not checked exhaustively.
- **Vercel.** The current definition of "commercial" use on Hobby; the retention period for Vercel's edge request logs; whether a pricing page with nothing for sale counts as commercial.
- **California.** The full CalOPPA identifier list; whether Civil Code 1723 reaches online digital licences; whether a fixed-term licence fits AB 2426's subscription exemption.
- **US state thresholds.** Vendor trackers disagree on Montana, on the list of states requiring Global Privacy Control, and on California's current revenue figure ($25 million on the Attorney General's page, $26,625,000 in secondary sources).
- **India.** The exact stage dates (13 or 14 November/May); whether the 18-month period has been shortened (no notification found; Gazette not checked); whether IP-derived data seen only by the host is the site's "personal data" under the DPDP Act; whether any section 17(3) exemption has been notified; the Gazette text of the 2021 amendment; GST, FEMA and income-tax treatment of merchant-of-record sales; whether the Intermediary Rules 2021 matter here (not researched; the site hosts no third-party content).
- **China.** No official criteria for "providing products or services to people in China"; which authority receives the representative's details (municipal or provincial); the article-level duties of the barrier-free law; how the E-Commerce Law treats a small foreign site; tax and payment rules for cross-border digital sales.
- **EU VAT.** That non-EU sellers have no registration threshold was not confirmed from a primary source.
- **ADA.** No 2026 filing statistics; the current position of the Eleventh Circuit.
- **Not researched at all:** the EU Digital Services Act and geo-blocking rules, UK VAT, the UK Digital Markets, Competition and Consumers Act, Switzerland, and export-control or sanctions questions.
