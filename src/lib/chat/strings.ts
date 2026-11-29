import type { Lang } from "./lang";

// Every bot line in English, Hindi and Telugu. Legal lines always say "may".
const S = {
  consent_ask: {
    en: "Namaste. I save your voice notes and screenshots as evidence. Okay?",
    hi: "नमस्ते। मैं आपके वॉइस नोट और स्क्रीनशॉट सबूत के तौर पर सेव करता हूँ। ठीक है?",
    te: "నమస్తే. మీ వాయిస్ నోట్స్, స్క్రీన్‌షాట్‌లను సాక్ష్యంగా సేవ్ చేస్తాను. సరేనా?",
  },
  consent_declined: {
    en: "Okay, I won't save anything. Say 'haan' when you're ready.",
    hi: "ठीक है, मैं कुछ भी सेव नहीं करूँगा। जब तैयार हों, 'हाँ' कहिए।",
    te: "సరే, ఏదీ సేవ్ చేయను. మీరు సిద్ధమైనప్పుడు 'అవును' అనండి.",
  },
  profile_ask: {
    en: "Tell me your name, app and store.",
    hi: "अपना नाम, ऐप और स्टोर बताइए।",
    te: "మీ పేరు, యాప్, స్టోర్ చెప్పండి.",
  },
  profile_field_name: { en: "What is your name?", hi: "आपका नाम क्या है?", te: "మీ పేరు ఏమిటి?" },
  profile_field_app: {
    en: "Which app do you deliver for?",
    hi: "आप किस ऐप के लिए डिलीवरी करते हैं?",
    te: "మీరు ఏ యాప్ కోసం డెలివరీ చేస్తారు?",
  },
  profile_field_store: { en: "Which store did you say?", hi: "आपने कौन सा स्टोर बताया?", te: "మీరు ఏ స్టోర్ చెప్పారు?" },
  profile_confirm: { en: "{name}, {app}, {store}. Correct?", hi: "{name}, {app}, {store}। सही है?", te: "{name}, {app}, {store}. సరైనదేనా?" },
  profile_saved: {
    en: "Thank you, {name}. After each delivery, send a handover photo and a short voice note. If something goes wrong, just tell me.",
    hi: "धन्यवाद, {name}। हर डिलीवरी के बाद हैंडओवर फ़ोटो और छोटा वॉइस नोट भेजिए। कुछ गड़बड़ हो तो बस बताइए।",
    te: "ధన్యవాదాలు, {name}. ప్రతి డెలివరీ తర్వాత హ్యాండోవర్ ఫోటో, చిన్న వాయిస్ నోట్ పంపండి. ఏదైనా సమస్య వస్తే చెప్పండి.",
  },
  // ---- Delivery Diary ----
  diary_photo_first: {
    en: "Photo saved. Now say what happened.",
    hi: "फ़ोटो सेव हुई। अब बताइए क्या हुआ।",
    te: "ఫోటో సేవ్ అయింది. ఇప్పుడు ఏం జరిగిందో చెప్పండి.",
  },
  diary_voice_first: {
    en: "Saved. Now send the handover photo to seal {order}.",
    hi: "सेव हुआ। अब {order} सील करने के लिए हैंडओवर फ़ोटो भेजिए।",
    te: "సేవ్ అయింది. {order} సీల్ చేయడానికి ఇప్పుడు హ్యాండోవర్ ఫోటో పంపండి.",
  },
  diary_location_ask: {
    en: "This one was left with someone else. Share your location for this delivery?",
    hi: "यह किसी और को दिया गया। इस डिलीवरी के लिए अपनी लोकेशन भेजेंगे?",
    te: "ఇది వేరొకరికి ఇచ్చారు. ఈ డెలివరీ కోసం మీ లొకేషన్ పంపుతారా?",
  },
  diary_sealed: {
    en: "{order} sealed · {time} · {id}.",
    hi: "{order} सील हो गया · {time} · {id}।",
    te: "{order} సీల్ అయింది · {time} · {id}.",
  },
  diary_remind: {
    en: "Send the handover photo now to seal {order}.",
    hi: "{order} सील करने के लिए अभी हैंडओवर फ़ोटो भेजिए।",
    te: "{order} సీల్ చేయడానికి ఇప్పుడే హ్యాండోవర్ ఫోటో పంపండి.",
  },
  diary_voice_only: {
    en: "No photo came, so {order} is saved as voice only, not sealed ({id}). A photo makes it stronger proof.",
    hi: "फ़ोटो नहीं आई, इसलिए {order} सिर्फ़ आवाज़ के साथ सेव हुआ, सील नहीं ({id})। फ़ोटो से सबूत मज़बूत होता है।",
    te: "ఫోటో రాలేదు, కాబట్టి {order} వాయిస్‌తో మాత్రమే సేవ్ అయింది, సీల్ కాలేదు ({id}). ఫోటో ఉంటే సాక్ష్యం బలంగా ఉంటుంది.",
  },
  // ---- Case builder: proof from the black box ----
  proof_found: {
    en: "Your black box has deliveries from {range}: {n} in all, {sealed} sealed.",
    hi: "आपके ब्लैक बॉक्स में {range} की {n} डिलीवरी हैं, जिनमें से {sealed} सील हैं।",
    te: "మీ బ్లాక్ బాక్స్‌లో {range} నాటి {n} డెలివరీలు ఉన్నాయి, వాటిలో {sealed} సీల్ అయ్యాయి.",
  },
  proof_none: {
    en: "Your black box has no deliveries from {range}.",
    hi: "आपके ब्लैक बॉक्स में {range} की कोई डिलीवरी नहीं है।",
    te: "మీ బ్లాక్ బాక్స్‌లో {range} నాటి డెలివరీలు ఏవీ లేవు.",
  },
  sum_proof: {
    en: "Black box: {ids} ({sealed} sealed).",
    hi: "ब्लैक बॉक्स: {ids} ({sealed} सील)।",
    te: "బ్లాక్ బాక్స్: {ids} ({sealed} సీల్).",
  },
  demo_history: {
    en: "Demo: added 2 deliveries from yesterday evening to your black box.",
    hi: "डेमो: कल शाम की 2 डिलीवरी आपके ब्लैक बॉक्स में जोड़ दी गईं।",
    te: "డెమో: నిన్న సాయంత్రం 2 డెలివరీలు మీ బ్లాక్ బాక్స్‌లో చేర్చాను.",
  },
  demo_history_exists: {
    en: "Your black box already has deliveries, so no demo history was added.",
    hi: "आपके ब्लैक बॉक्स में पहले से डिलीवरी हैं, इसलिए डेमो इतिहास नहीं जोड़ा गया।",
    te: "మీ బ్లాక్ బాక్స్‌లో ఇప్పటికే డెలివరీలు ఉన్నాయి, కాబట్టి డెమో చరిత్ర చేర్చలేదు.",
  },
  btn_location: { en: "Send location", hi: "लोकेशन भेजें", te: "లొకేషన్ పంపండి" },
  btn_skip: { en: "Skip", hi: "छोड़ें", te: "వద్దు" },
  noise_retry: {
    en: "I couldn't hear that clearly. Hold the phone close and say it again.",
    hi: "मुझे साफ़ सुनाई नहीं दिया। फ़ोन पास रखकर फिर से बोलिए।",
    te: "నాకు స్పష్టంగా వినిపించలేదు. ఫోన్ దగ్గరగా పట్టుకుని మళ్ళీ చెప్పండి.",
  },
  noise_buttons: {
    en: "Still not clear. Tap what happened:",
    hi: "अब भी साफ़ नहीं है। जो हुआ उस पर टैप कीजिए:",
    te: "ఇంకా స్పష్టంగా లేదు. ఏం జరిగిందో దానిపై నొక్కండి:",
  },
  what_happened: {
    en: "Tell me what happened: a delivery issue, ID blocked, or a pay cut?",
    hi: "बताइए क्या हुआ: डिलीवरी की दिक्कत, आईडी ब्लॉक, या पैसे कटे?",
    te: "ఏం జరిగిందో చెప్పండి: డెలివరీ సమస్య, ఐడీ బ్లాక్, లేదా పే కట్?",
  },
  ask_delivery: {
    en: "Tell me about the delivery: what happened, and at what time?",
    hi: "डिलीवरी के बारे में बताइए: क्या हुआ, और कितने बजे?",
    te: "డెలివరీ గురించి చెప్పండి: ఏం జరిగింది, ఎన్ని గంటలకు?",
  },
  ask_pay: {
    en: "Tell me about the pay cut: how much, and since when?",
    hi: "पैसे कटने के बारे में बताइए: कितने, और कब से?",
    te: "పే కట్ గురించి చెప్పండి: ఎంత, ఎప్పటి నుంచి?",
  },
  receipt_voice: {
    en: "Saved as {id} at {time}. Your recording is locked.",
    hi: "{id} के रूप में {time} पर सेव हुआ। आपकी रिकॉर्डिंग लॉक है।",
    te: "{id}గా {time}కి సేవ్ అయింది. మీ రికార్డింగ్ లాక్ అయింది.",
  },
  receipt_text: {
    en: "Saved as {id} at {time}. Your words are locked.",
    hi: "{id} के रूप में {time} पर सेव हुआ। आपके शब्द लॉक हैं।",
    te: "{id}గా {time}కి సేవ్ అయింది. మీ మాటలు లాక్ అయ్యాయి.",
  },
  readback: { en: "I heard: {facts}. Correct?", hi: "मैंने सुना: {facts}। सही है?", te: "నేను విన్నది: {facts}. సరైనదేనా?" },
  fix_ask: { en: "Tell me the correct details.", hi: "सही जानकारी बताइए।", te: "సరైన వివరాలు చెప్పండి." },
  fix_saved: {
    en: "Correction saved as {id}. Your original stays as it was.",
    hi: "सुधार {id} के रूप में सेव हुआ। आपका मूल संदेश वैसा ही रहेगा।",
    te: "సవరణ {id}గా సేవ్ అయింది. మీ అసలు సందేశం అలాగే ఉంటుంది.",
  },
  send_screenshot: { en: "If you have a screenshot, send it.", hi: "अगर स्क्रीनशॉट है, तो भेजिए।", te: "స్క్రీన్‌షాట్ ఉంటే పంపండి." },
  screenshot_added: {
    en: "Screenshot added to {parent}.",
    hi: "स्क्रीनशॉट {parent} में जोड़ा गया।",
    te: "స్క్రీన్‌షాట్ {parent}కి జోడించబడింది.",
  },
  screenshot_saved: { en: "Screenshot saved as {id}.", hi: "स्क्रीनशॉट {id} के रूप में सेव हुआ।", te: "స్క్రీన్‌షాట్ {id}గా సేవ్ అయింది." },
  screenshot_unread: {
    en: "I can't read this screenshot in demo mode. It is saved as evidence.",
    hi: "डेमो मोड में मैं यह स्क्रीनशॉट पढ़ नहीं सकता। यह सबूत के तौर पर सेव है।",
    te: "డెమో మోడ్‌లో ఈ స్క్రీన్‌షాట్‌ను చదవలేను. ఇది సాక్ష్యంగా సేవ్ అయింది.",
  },
  mismatch: {
    en: "You said {said}. The screenshot shows {shown}. Which is right?",
    hi: "आपने {said} कहा। स्क्रीनशॉट में {shown} दिख रहा है। कौन सा सही है?",
    te: "మీరు {said} అన్నారు. స్క్రీన్‌షాట్‌లో {shown} ఉంది. ఏది సరైనది?",
  },
  mismatch_unclear: { en: "Tap one: {said} or {shown}.", hi: "एक चुनिए: {said} या {shown}।", te: "ఒకటి నొక్కండి: {said} లేదా {shown}." },
  block_when: { en: "When did it happen?", hi: "यह कब हुआ?", te: "ఇది ఎప్పుడు జరిగింది?" },
  noted: { en: "Noted: {what}.", hi: "नोट किया: {what}।", te: "నోట్ చేశాను: {what}." },
  block_why: { en: "Did they tell you why?", hi: "क्या उन्होंने वजह बताई?", te: "ఎందుకో వాళ్ళు చెప్పారా?" },
  block_warned: {
    en: "Did they warn you before, with a date?",
    hi: "क्या उन्होंने पहले तारीख के साथ चेतावनी दी थी?",
    te: "ముందే తేదీతో హెచ్చరించారా?",
  },
  block_warn_date: { en: "On what date did they warn you?", hi: "किस तारीख को चेतावनी दी थी?", te: "ఏ తేదీన హెచ్చరించారు?" },
  rule_missing: {
    en: "No notice found. This may go against Telangana's law. Say 'file it' to send it to your union.",
    hi: "कोई नोटिस नहीं मिला। यह तेलंगाना के कानून के खिलाफ हो सकता है। यूनियन को भेजने के लिए 'file it' कहिए।",
    te: "ఎలాంటి నోటీసు లేదు. ఇది తెలంగాణ చట్టానికి విరుద్ధం కావచ్చు. మీ యూనియన్‌కు పంపడానికి 'file it' అనండి.",
  },
  rule_short: {
    en: "The warning came only {days} days before. Telangana's law may need {need}. Say 'file it' to send it to your union.",
    hi: "चेतावनी सिर्फ़ {days} दिन पहले आई। तेलंगाना के कानून में {need} दिन चाहिए हो सकते हैं। यूनियन को भेजने के लिए 'file it' कहिए।",
    te: "హెచ్చరిక {days} రోజుల ముందు మాత్రమే వచ్చింది. తెలంగాణ చట్టం ప్రకారం {need} రోజులు కావాల్సి ఉండవచ్చు. మీ యూనియన్‌కు పంపడానికి 'file it' అనండి.",
  },
  rule_review: {
    en: "They may have followed the notice rule. Your union should check it. Say 'file it' to send it to them.",
    hi: "हो सकता है उन्होंने नोटिस का नियम माना हो। आपकी यूनियन इसे जाँचे। भेजने के लिए 'file it' कहिए।",
    te: "వాళ్ళు నోటీసు నియమం పాటించి ఉండవచ్చు. మీ యూనియన్ దీన్ని చూడాలి. పంపడానికి 'file it' అనండి.",
  },
  nothing_to_file: {
    en: "There is nothing to file yet. Tell me what happened first.",
    hi: "अभी भेजने के लिए कुछ नहीं है। पहले बताइए क्या हुआ।",
    te: "పంపడానికి ఇంకా ఏమీ లేదు. ముందు ఏం జరిగిందో చెప్పండి.",
  },
  sum_block: {
    en: "{name}, {app}, {store}: ID blocked on {date}.",
    hi: "{name}, {app}, {store}: {date} को आईडी ब्लॉक हुई।",
    te: "{name}, {app}, {store}: {date}న ఐడీ బ్లాక్ అయింది.",
  },
  sum_pay: {
    en: "{name}, {app}, {store}: pay problem on {date}.",
    hi: "{name}, {app}, {store}: {date} को पैसे की दिक्कत।",
    te: "{name}, {app}, {store}: {date}న పే సమస్య.",
  },
  sum_reason_no: { en: "No reason given.", hi: "कोई वजह नहीं बताई।", te: "కారణం చెప్పలేదు." },
  sum_reason_yes: { en: "Reason given: {reason}.", hi: "बताई गई वजह: {reason}।", te: "చెప్పిన కారణం: {reason}." },
  sum_notice_no: { en: "No warning before the block.", hi: "ब्लॉक से पहले कोई चेतावनी नहीं।", te: "బ్లాక్ ముందు ఎలాంటి హెచ్చరిక లేదు." },
  sum_notice_yes: { en: "Warning given on {date}.", hi: "{date} को चेतावनी दी गई।", te: "{date}న హెచ్చరిక ఇచ్చారు." },
  sum_statement: { en: "Rider's statement: {facts}.", hi: "राइडर का बयान: {facts}।", te: "రైడర్ వాంగ్మూలం: {facts}." },
  sum_evidence: {
    en: "Evidence: {ids}, fingerprinted.",
    hi: "सबूत: {ids}, फ़िंगरप्रिंट के साथ।",
    te: "సాక్ష్యం: {ids}, ఫింగర్‌ప్రింట్‌తో.",
  },
  confirm_share: {
    en: "Correct, and can I send it to your union?",
    hi: "क्या यह सही है, और क्या मैं इसे आपकी यूनियन को भेज दूँ?",
    te: "ఇది సరైనదేనా, దీన్ని మీ యూనియన్‌కు పంపనా?",
  },
  share_declined: {
    en: "Okay, nothing was sent. Say 'file it' when you're ready.",
    hi: "ठीक है, कुछ नहीं भेजा गया। जब तैयार हों, 'file it' कहिए।",
    te: "సరే, ఏదీ పంపలేదు. మీరు సిద్ధమైనప్పుడు 'file it' అనండి.",
  },
  yes_or_no: { en: "Please say yes or no.", hi: "कृपया हाँ या ना कहिए।", te: "దయచేసి అవును లేదా కాదు అనండి." },
  sent: { en: "Sent to your union. Case {case}.", hi: "आपकी यूनियन को भेज दिया। केस {case}।", te: "మీ యూనియన్‌కు పంపాను. కేసు {case}." },
  outcome_restored: { en: "Your ID is back.", hi: "आपकी आईडी वापस चालू हो गई है।", te: "మీ ఐడీ మళ్ళీ వచ్చింది." },
  outcome_paid: { en: "Your ₹{amount} has been paid.", hi: "आपके ₹{amount} का भुगतान हो गया है।", te: "మీ ₹{amount} చెల్లించబడింది." },
  outcome_rejected: {
    en: "Your union could not win this case. They will contact you.",
    hi: "आपकी यूनियन यह केस नहीं जीत पाई। वे आपसे संपर्क करेंगे।",
    te: "మీ యూనియన్ ఈ కేసు గెలవలేకపోయింది. వాళ్ళు మిమ్మల్ని సంప్రదిస్తారు.",
  },
  btn_delivery: { en: "Delivery issue", hi: "डिलीवरी की दिक्कत", te: "డెలివరీ సమస్య" },
  btn_block: { en: "ID blocked", hi: "आईडी ब्लॉक", te: "ఐడీ బ్లాక్" },
  btn_pay: { en: "Pay cut", hi: "पैसे कटे", te: "పే కట్" },
} satisfies Record<string, Record<Lang, string>>;

export type Key = keyof typeof S;
// A function value is formatted per language, so the English line of a Telugu message gets an English date.
export type Vars = Record<string, string | number | ((lang: Lang) => string)>;

export const t = (key: Key, lang: Lang, vars: Vars = {}) =>
  S[key][lang].replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    return String(typeof v === "function" ? v(lang) : (v ?? ""));
  });

/** Date in the rider's language, e.g. "28 Nov" / "28 नव॰" / "28 నవం". */
export const fmtDate = (iso: string, lang: Lang) =>
  new Date(`${iso}T12:00:00+05:30`).toLocaleDateString(`${lang}-IN`, { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** Server time in India, e.g. "9:43 PM". */
export const fmtClock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase();

/** Server time in India with the date, e.g. "28 Nov, 9:43 PM". */
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).replace(/am|pm/, (s) => s.toUpperCase());

/** "Order 4821" in the reply's language, or "this delivery" when no order number was said. */
export const orderName = (orderId: string | null | undefined) => (lang: Lang) =>
  orderId
    ? `${{ en: "Order", hi: "ऑर्डर", te: "ఆర్డర్" }[lang]} ${orderId}`
    : { en: "this delivery", hi: "यह डिलीवरी", te: "ఈ డెలివరీ" }[lang];
