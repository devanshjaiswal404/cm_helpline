import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import { redactPII } from '../src/lib/privacy.ts';

config({ path: '.env.local' });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function deterministicUuid(namespaceKey: string): string {
  const hex = createHash('sha256')
    .update(`mp181-seed:${namespaceKey}`)
    .digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

function initClients(): { supabase: SupabaseClient; ai: GoogleGenAI } {
  const rawSupabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let geminiApiKey = process.env.GEMINI_API_KEY;

  if (!geminiApiKey && process.env.VITE_GEMINI_API_KEY) {
    console.warn(
      '[Deprecation Warning] Falling back to VITE_GEMINI_API_KEY in scripts/seed.ts. Rename it to GEMINI_API_KEY in .env.local so the key stays server-only.'
    );
    geminiApiKey = process.env.VITE_GEMINI_API_KEY;
  }

  if (!rawSupabaseUrl || !supabaseServiceRoleKey || !geminiApiKey) {
    throw new Error(
      'Missing required environment variables in .env.local: VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and GEMINI_API_KEY must all be set.'
    );
  }

  const supabaseUrl = new URL(rawSupabaseUrl).origin;
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false },
  });
  const ai = new GoogleGenAI({ apiKey: geminiApiKey });

  return { supabase, ai };
}

interface SeedClusterInput {
  key: 'bhopal' | 'indore' | 'jabalpur' | 'ujjain';
  district: string;
  block_ward: string;
  department: string;
  title: string;
  root_cause_en: string;
  root_cause_hi: string;
  recommended_action: string;
  evidence_quotes: string[];
  risk_score: number;
  repeat_rate: number;
  spike_pct: number;
  false_closure_flag: boolean;
  review_status: string;
  lat: number;
  lon: number;
}

interface RawGrievanceTemplate {
  language: 'Hindi' | 'Hinglish' | 'English';
  category: string;
  rawText: string;
  status: string;
  reopen_count: number;
  days_to_close: number | null;
  daysAgo: number;
}

const SEED_CLUSTERS: SeedClusterInput[] = [
  {
    key: 'bhopal',
    district: 'Bhopal',
    block_ward: 'Kolar Road Ward 80',
    department: 'PHE / Water Supply',
    title: 'Kolar Road Ward 80 Muddy Water & Low Pressure Surge',
    root_cause_en:
      'An aging booster feeder valve along the Kolar Road Ward 80 sub-main is failing to hold line pressure during morning supply cycles, drawing groundwater seepage into the pipeline and causing muddy, foul-smelling water with severe pressure drops at tail-end lanes.',
    root_cause_hi:
      'कोलार रोड वार्ड 80 की मुख्य सप्लाई लाइन पर लगा पुराना बूस्टर फीडर वाल्व सुबह की सप्लाई के दौरान दबाव नहीं संभाल पा रहा है, जिससे पाइपलाइन में गंदा पानी और मिट्टी का रिसाव हो रहा है तथा अंतिम छोर की गलियों में नल बहुत कम प्रेशर से आ रहे हैं।',
    recommended_action:
      'Replace the worn booster feeder valve at Kolar Sector-B pumping point within 48 hours, isolate and scour Ward 80 distribution mains, and publish 7-day turbidity and residual chlorine test logs.',
    evidence_quotes: [
      'सुबह 6 बजे नल से कीचड़ जैसा बदबूदार पानी आ रहा है, पिछले 10 दिनों से यही हाल है — Name: [REDACTED_NAME]',
      'Kolar Ward 80 Sector C mein booster chalu hone ke baad bhi 10 minute mein pressure zero ho jata hai, contact [REDACTED_PHONE].',
      'Repeated tickets closed with "line flushed" remark, but muddy water returned the very next morning across Lanes 4 to 9.',
    ],
    risk_score: 92,
    repeat_rate: 61.5,
    spike_pct: 240,
    false_closure_flag: false,
    review_status: 'pending',
    lat: 23.1765,
    lon: 77.4167,
  },
  {
    key: 'indore',
    district: 'Indore',
    block_ward: 'Vijay Nagar Zone 7',
    department: 'Energy / DISCOM',
    title: 'Vijay Nagar Zone 7 Evening Voltage Drops & Transformer Tripping',
    root_cause_en:
      'Unbalanced evening residential and commercial air-conditioning load on Feeder-4 in Vijay Nagar Zone 7 is overloading two 315 kVA distribution transformers between 7 PM and 11 PM, triggering repeated fuse blowouts and sub-170V brownouts.',
    root_cause_hi:
      'विजय नगर ज़ोन 7 के फीडर-4 पर शाम 7 से रात 11 बजे के बीच अत्यधिक लोड असंतुलन के कारण दो 315 kVA ट्रांसफार्मर बार-बार ट्रिप हो रहे हैं, जिससे वोल्टेज 170V से नीचे गिर रहा है और उपकरण खराब हो रहे हैं।',
    recommended_action:
      'Shift 35% of commercial phase load to adjacent Feeder-6, replace degraded LT breaker fuses on Transformer T-74, and deploy a mobile augmentation unit during peak evening hours.',
    evidence_quotes: [
      'शाम 7:30 बजते ही वोल्टेज इतना कम हो जाता है कि पंखे और फ्रिज बंद हो जाते हैं, और रात में दो बार ट्रांसफार्मर ट्रिप होता है।',
      'Vijay Nagar Zone 7 Scheme 54 mein roz raat power trip ho rahi hai, lineman bolte hain load zyada hai.',
      'Repeated low-voltage fluctuations damaged our clinic stabilizer twice this week; outage restoration takes over 3 hours.',
    ],
    risk_score: 84,
    repeat_rate: 46.0,
    spike_pct: 185,
    false_closure_flag: false,
    review_status: 'in_review',
    lat: 22.7533,
    lon: 75.8937,
  },
  {
    key: 'jabalpur',
    district: 'Jabalpur',
    block_ward: 'Civil Lines',
    department: 'Food & Civil Supplies',
    title: 'Civil Lines Ration PoS Biometric Failures & False Ticket Closures',
    root_cause_en:
      'Outdated e-PoS fingerprint scanners and intermittent 4G SIM sync errors at Fair Price Shops in Civil Lines are rejecting Aadhaar biometric authentication for elderly beneficiaries, while field operators close 181 tickets in under 48 hours marked "resolved" without issuing ration.',
    root_cause_hi:
      'सिविल लाइंस की राशन दुकानों में पुरानी ई-पॉस मशीनों के बायोमेट्रिक स्कैनर और नेटवर्क सिंक की समस्या से बुजुर्गों का अंगूठा नहीं लग पा रहा है, जबकि संबंधित ऑपरेटर बिना राशन दिए 2 दिन के भीतर शिकायतें बंद कर रहे हैं।',
    recommended_action:
      'Audit all Civil Lines FPS PoS devices, mandate OTP/iris fallback authorization for failed biometrics, and freeze premature ticket closures without beneficiary IVR confirmation.',
    evidence_quotes: [
      'राशन दुकान पर मशीन अंगूठा नहीं पकड़ रही है और बिना राशन मिले मेरी 181 शिकायत 1 दिन में बंद कर दी गई।',
      'Civil Lines FPS #14 mein PoS server down bolkar wapas bhej dete hain, par portal par ticket closed dikh raha hai.',
      'Elderly cardholders are forced to visit three consecutive days while complaints are marked resolved within 36 hours.',
    ],
    risk_score: 90,
    repeat_rate: 74.0,
    spike_pct: 135,
    false_closure_flag: true,
    review_status: 'pending',
    lat: 23.1686,
    lon: 79.9339,
  },
  {
    key: 'ujjain',
    district: 'Ujjain',
    block_ward: 'Freeganj',
    department: 'Urban Administration',
    title: 'Freeganj Storm Drain Overflow & Corridor Streetlight Outages',
    root_cause_en:
      'Silted box culverts near Freeganj Tower Chowk are backing up greywater onto market lanes during evening peak discharge, compounded by water-damaged underground junction boxes leaving 22 LED streetlights dark along the main approach road.',
    root_cause_hi:
      'फ्रीगंज टावर चौक के पास नालियों में गाद जमा होने से गंदा पानी मुख्य बाज़ार की सड़क पर बह रहा है, और भूमिगत जंक्शन बॉक्स में नमी जाने से प्रमुख मार्ग की 22 स्ट्रीट लाइटें बंद पड़ी हैं।',
    recommended_action:
      'Schedule mechanized desilting of the Freeganj box culvert before next week and waterproof/replace the corroded feeder pillar timers along Tower Chowk to Shaheed Park.',
    evidence_quotes: [
      'फ्रीगंज टावर चौक की नाली ओवरफ्लो होकर दुकानों के सामने गंदा पानी भर रहा है और शाम को पूरी सड़क अंधेरे में रहती है।',
      'Freeganj main market mein 10 din se streetlight band hai aur drain ka pani road par aa raha hai.',
      'Pedestrians and two-wheelers face slippery sewage overflow every evening with zero street illumination near the bus stop.',
    ],
    risk_score: 68,
    repeat_rate: 32.0,
    spike_pct: 90,
    false_closure_flag: false,
    review_status: 'pending',
    lat: 23.1793,
    lon: 75.7849,
  },
];

const GRIEVANCE_TEMPLATES: Record<SeedClusterInput['key'], RawGrievanceTemplate[]> = {
  bhopal: [
    {
      language: 'Hindi',
      category: 'Contaminated Water',
      rawText:
        'Name: राजेश वर्मा, मोबाइल: 9826145021। कोलार रोड वार्ड 80 की गली नंबर 3 में पिछले 6 दिनों से नलों में बिल्कुल मटमैला और बदबूदार पानी आ रहा है। बूस्टर वाल्व के पास से सीवेज जैसा पानी मिल रहा है।',
      status: 'Reopened',
      reopen_count: 3,
      days_to_close: null,
      daysAgo: 1,
    },
    {
      language: 'Hinglish',
      category: 'Low Water Pressure',
      rawText:
        'Kolar Road Ward 80 Sector B mein subah sirf 10 minute bahut kam pressure se ganda pani aa raha hai. Booster feeder valve leak ho raha hai par PHE team nahi aayi. Email: kolar.resident@example.com',
      status: 'Open',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 1,
    },
    {
      language: 'English',
      category: 'Contaminated Water',
      rawText:
        'Name: Sunita Mishra. Tap water in Kolar Road Ward 80 Lane 5 is dark brown with fine silt particles every morning. Two children fell ill with stomach infection. Phone: +91 9827011234.',
      status: 'Reopened',
      reopen_count: 2,
      days_to_close: null,
      daysAgo: 2,
    },
    {
      language: 'Hindi',
      category: 'Low Water Pressure',
      rawText:
        'नाम: महेश पाटीदार। वार्ड 80 कोलार रोड में ऊपरी मंज़िल और अंतिम छोर के घरों तक पानी बिल्कुल नहीं पहुंच रहा है। पुरानी बूस्टर लाइन से प्रेशर पूरा खत्म हो जाता है।',
      status: 'Open',
      reopen_count: 0,
      days_to_close: null,
      daysAgo: 3,
    },
    {
      language: 'Hinglish',
      category: 'Contaminated Water',
      rawText:
        'Ward 80 Kolar mein pani mein mitti aur badboo aa rahi hai. Pichli complaint bina valve badle close kar di gayi, ab phir wahi problem hai. Contact 09425088776.',
      status: 'Reopened',
      reopen_count: 2,
      days_to_close: 6,
      daysAgo: 4,
    },
    {
      language: 'Hindi',
      category: 'Pipeline Leakage',
      rawText:
        'कोलार रोड वार्ड 80 मुख्य पंप हाउस के पास फीडर वाल्व चैंबर में लगातार पानी भर रहा है और सप्लाई चालू होते ही गंदा पानी पाइप में खिंच जाता है।',
      status: 'In Progress',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 5,
    },
    {
      language: 'English',
      category: 'Low Water Pressure',
      rawText:
        'Water supply pressure in Kolar Ward 80 Block D has dropped below usable levels for a week. Tankers are not reaching inner lanes. Reach me at 9755012345.',
      status: 'Open',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 6,
    },
    {
      language: 'Hinglish',
      category: 'Contaminated Water',
      rawText:
        'Subah 6:30 baje Kolar Ward 80 mein peela aur mitti wala pani aa raha hai, peene ke liye tanker mangwana pad raha hai. Name: Ankit Tiwari.',
      status: 'Reopened',
      reopen_count: 2,
      days_to_close: null,
      daysAgo: 6,
    },
    {
      language: 'Hindi',
      category: 'Contaminated Water',
      rawText:
        'नाम: कमला बाई। नल खोलने पर पहले 15 मिनट सिर्फ कीचड़ और झाग निकलता है, फिर पानी बंद हो जाता है। वार्ड 80 में तुरंत वाल्व बदला जाए।',
      status: 'Closed',
      reopen_count: 1,
      days_to_close: 7,
      daysAgo: 11,
    },
    {
      language: 'English',
      category: 'Pipeline Leakage',
      rawText:
        'Suspected back-siphonage at the Kolar Ward 80 booster junction valve is contaminating potable water every morning cycle.',
      status: 'In Progress',
      reopen_count: 0,
      days_to_close: null,
      daysAgo: 15,
    },
    {
      language: 'Hinglish',
      category: 'Low Water Pressure',
      rawText:
        'Kolar Road Ward 80 mein 3 din se pressure bilkul zero hai, motor lagane ke baad bhi pani nahi chad raha. Mob: 9981234567.',
      status: 'Closed',
      reopen_count: 1,
      days_to_close: 9,
      daysAgo: 21,
    },
    {
      language: 'Hindi',
      category: 'Contaminated Water',
      rawText:
        'वार्ड 80 कोलार रोड क्षेत्र में पानी की जांच करवाई जाए, लाइन में जंग और मिट्टी के कारण बर्तन काले पड़ रहे हैं।',
      status: 'Closed',
      reopen_count: 0,
      days_to_close: 8,
      daysAgo: 26,
    },
  ],
  indore: [
    {
      language: 'Hindi',
      category: 'Voltage Fluctuation',
      rawText:
        'नाम: विवेक जोशी, फोन: 9826099881। इंदौर विजय नगर ज़ोन 7 में शाम 7 बजे से रात 11 बजे तक वोल्टेज 160V से नीचे चला जाता है, एसी और फ्रिज नहीं चल पा रहे।',
      status: 'Open',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 1,
    },
    {
      language: 'Hinglish',
      category: 'Transformer Tripping',
      rawText:
        'Vijay Nagar Zone 7 Scheme 54 mein roz sham transformer trip ho raha hai aur 2-3 ghante light band rehti hai. Please check T-74 feeder. Email: indore.zone7@example.com',
      status: 'Reopened',
      reopen_count: 2,
      days_to_close: null,
      daysAgo: 2,
    },
    {
      language: 'English',
      category: 'Voltage Fluctuation',
      rawText:
        'Name: Neha Kulkarni. Severe evening brownouts in Vijay Nagar Zone 7 since last week. Our office UPS and medical equipment tripped three times tonight.',
      status: 'Open',
      reopen_count: 0,
      days_to_close: null,
      daysAgo: 2,
    },
    {
      language: 'Hindi',
      category: 'Transformer Tripping',
      rawText:
        'विजय नगर ज़ोन 7 के ट्रांसफार्मर से रात 8 बजे चिंगारी निकलती है और फ्यूज़ उड़ जाता है। बिजली दफ्तर में कॉल कोई नहीं उठाता। संपर्क 9425300112।',
      status: 'In Progress',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 3,
    },
    {
      language: 'Hinglish',
      category: 'Power Outage',
      rawText:
        'Sham hote hi Vijay Nagar Zone 7 mein phase drop ho jata hai, ek phase mein bilkul light nahi aati. Purani complaint close kar di par issue solved nahi hua.',
      status: 'Reopened',
      reopen_count: 2,
      days_to_close: 4,
      daysAgo: 4,
    },
    {
      language: 'English',
      category: 'Transformer Tripping',
      rawText:
        'Feeder-4 transformer in Vijay Nagar Zone 7 trips nightly between 8 PM and 10:30 PM due to overload. Permanent load redistribution is required. Phone: +91 9893044556.',
      status: 'Open',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 5,
    },
    {
      language: 'Hindi',
      category: 'Voltage Fluctuation',
      rawText:
        'नाम: अरविंद शर्मा। विजय नगर ज़ोन 7 में कम वोल्टेज से मोहल्ले के तीन घरों की पानी की मोटर जल चुकी है।',
      status: 'In Progress',
      reopen_count: 0,
      days_to_close: null,
      daysAgo: 6,
    },
    {
      language: 'Hinglish',
      category: 'Power Outage',
      rawText:
        'Vijay Nagar Zone 7 mein raat 9 baje transformer fuse ud gaya, subah tak team nahi aayi. Contact 9754211009.',
      status: 'Closed',
      reopen_count: 1,
      days_to_close: 5,
      daysAgo: 9,
    },
    {
      language: 'Hindi',
      category: 'Transformer Tripping',
      rawText:
        'ज़ोन 7 विजय नगर में शाम को बार-बार ट्रिपिंग हो रही है, ट्रांसफार्मर का तेल भी रिस रहा है।',
      status: 'Closed',
      reopen_count: 0,
      days_to_close: 6,
      daysAgo: 14,
    },
    {
      language: 'English',
      category: 'Voltage Fluctuation',
      rawText:
        'Voltage drops below 165V every evening in Vijay Nagar Zone 7 residential blocks; streetlights also flicker.',
      status: 'Reopened',
      reopen_count: 1,
      days_to_close: 5,
      daysAgo: 18,
    },
    {
      language: 'Hinglish',
      category: 'Power Outage',
      rawText:
        'Zone 7 Vijay Nagar mein roz sham 2 ghante light ja rahi hai, DISCOM lineman bolte hain overload hai.',
      status: 'Closed',
      reopen_count: 0,
      days_to_close: 4,
      daysAgo: 23,
    },
    {
      language: 'Hindi',
      category: 'Voltage Fluctuation',
      rawText:
        'विजय नगर ज़ोन 7 में नया अतिरिक्त ट्रांसफार्मर लगाया जाए ताकि शाम के लोड में वोल्टेज न गिरे।',
      status: 'Closed',
      reopen_count: 0,
      days_to_close: 7,
      daysAgo: 28,
    },
  ],
  jabalpur: [
    {
      language: 'Hindi',
      category: 'Biometric PoS Failure',
      rawText:
        'नाम: शांति बाई, आधार: 4512 8890 3321, मोबाइल: 9425166778। सिविल लाइंस राशन दुकान पर ई-पॉस मशीन अंगूठा नहीं ले रही और बिना राशन दिए मेरी शिकायत 1 दिन में बंद कर दी गई।',
      status: 'Reopened',
      reopen_count: 4,
      days_to_close: 1,
      daysAgo: 1,
    },
    {
      language: 'Hinglish',
      category: 'False Ticket Closure',
      rawText:
        'Civil Lines Jabalpur FPS par PoS biometric fail ho raha hai, teen baar gaya par ration nahi mila aur 181 complaint 24 ghante mein resolved mark kar di. Phone: 9826400991.',
      status: 'Reopened',
      reopen_count: 3,
      days_to_close: 1,
      daysAgo: 1,
    },
    {
      language: 'English',
      category: 'False Ticket Closure',
      rawText:
        'Name: Ashok Dubey. Ration PoS scanner at Civil Lines depot rejected my father fingerprint again. Ticket was closed in 1 day claiming beneficiary absent without calling +91 9424611223.',
      status: 'Reopened',
      reopen_count: 3,
      days_to_close: 1,
      daysAgo: 2,
    },
    {
      language: 'Hindi',
      category: 'Biometric PoS Failure',
      rawText:
        'सिविल लाइंस की सरकारी राशन दुकान पर नेटवर्क न होने से अंगूठा सत्यापन अटक जाता है और ऑपरेटर ओटीपी विकल्प भी नहीं दे रहे।',
      status: 'Open',
      reopen_count: 2,
      days_to_close: null,
      daysAgo: 2,
    },
    {
      language: 'Hinglish',
      category: 'False Ticket Closure',
      rawText:
        'Meri ration complaint bina verification ke 1 din mein band ho gayi. Civil Lines mein PoS machine kharab hai, Aadhar 7788 6655 4433 se bhi nahi chal raha.',
      status: 'Reopened',
      reopen_count: 3,
      days_to_close: 1,
      daysAgo: 3,
    },
    {
      language: 'Hindi',
      category: 'Ration Denial',
      rawText:
        'नाम: रामकली पटेल। बुजुर्ग होने से उंगलियों के निशान नहीं आ रहे, दुकानदार राशन देने से मना कर रहा है और शिकायत हर बार एक दिन में निपटा दी जाती है।',
      status: 'Reopened',
      reopen_count: 2,
      days_to_close: 1,
      daysAgo: 4,
    },
    {
      language: 'English',
      category: 'Biometric PoS Failure',
      rawText:
        'FPS #14 Civil Lines e-PoS device continuously shows server timeout during biometric authentication. Email: jbp.ration@example.com',
      status: 'Open',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 5,
    },
    {
      language: 'Hinglish',
      category: 'False Ticket Closure',
      rawText:
        'Civil Lines ration shop par 4 din se chakkar laga rahe hain, PoS fail hai aur CM Helpline ticket 1 din mein false close ho raha hai.',
      status: 'Reopened',
      reopen_count: 3,
      days_to_close: 1,
      daysAgo: 6,
    },
    {
      language: 'Hindi',
      category: 'Biometric PoS Failure',
      rawText:
        'सिविल लाइंस में ई-पॉस मशीन का स्कैनर काम नहीं कर रहा, तुरंत नई मशीन या आइरिस स्कैनर उपलब्ध कराया जाए।',
      status: 'Closed',
      reopen_count: 2,
      days_to_close: 1,
      daysAgo: 10,
    },
    {
      language: 'English',
      category: 'False Ticket Closure',
      rawText:
        'Complaint closed within 18 hours with generic remark "ration distributed" even though PoS machine was offline all day at Civil Lines.',
      status: 'Reopened',
      reopen_count: 2,
      days_to_close: 1,
      daysAgo: 14,
    },
    {
      language: 'Hinglish',
      category: 'Ration Denial',
      rawText:
        'Civil Lines FPS par elderly logon ka thumb match nahi ho raha, OTP option chalu karwaya jaye. Contact 09893122334.',
      status: 'Closed',
      reopen_count: 1,
      days_to_close: 1,
      daysAgo: 19,
    },
    {
      language: 'Hindi',
      category: 'False Ticket Closure',
      rawText:
        'मेरा राशन कार्ड सत्यापन अधूरा है और बिना फोन किए 181 पर शिकायत बंद दिखा दी गई।',
      status: 'Closed',
      reopen_count: 2,
      days_to_close: 1,
      daysAgo: 25,
    },
  ],
  ujjain: [
    {
      language: 'Hindi',
      category: 'Storm Drain Overflow',
      rawText:
        'नाम: प्रदीप मालवीय, फोन: 9827311445। उज्जैन फ्रीगंज टावर चौक के पास मुख्य नाली पूरी तरह चोक है, गंदा पानी सड़क और दुकानों के सामने भर रहा है।',
      status: 'Open',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 1,
    },
    {
      language: 'Hinglish',
      category: 'Streetlight Outage',
      rawText:
        'Ujjain Freeganj mein Tower Chowk se Shaheed Park tak 20 se zyada streetlights 8 din se band hain, raat mein chalna mushkil hai.',
      status: 'Open',
      reopen_count: 0,
      days_to_close: null,
      daysAgo: 2,
    },
    {
      language: 'English',
      category: 'Storm Drain Overflow',
      rawText:
        'Name: Kavita Rathore. Overflowing box culvert near Freeganj market lane is causing foul stench and stagnant wastewater outside shops. Email: freeganj.shop@example.com',
      status: 'In Progress',
      reopen_count: 1,
      days_to_close: null,
      daysAgo: 3,
    },
    {
      language: 'Hindi',
      category: 'Streetlight Outage',
      rawText:
        'फ्रीगंज मुख्य मार्ग के खंभों पर लगी एलईडी लाइटें शाम को नहीं जल रहीं, जंक्शन बॉक्स खुला पड़ा है। संपर्क 9425044118।',
      status: 'Open',
      reopen_count: 0,
      days_to_close: null,
      daysAgo: 4,
    },
    {
      language: 'Hinglish',
      category: 'Storm Drain Overflow',
      rawText:
        'Freeganj nali safai na hone se sham ko road par ganda pani aa jata hai, two-wheeler slip ho rahe hain.',
      status: 'Reopened',
      reopen_count: 1,
      days_to_close: 4,
      daysAgo: 5,
    },
    {
      language: 'English',
      category: 'Streetlight Outage',
      rawText:
        'Streetlight feeder pillar near Freeganj bus stop has tripped due to drain water seepage, leaving the entire stretch dark. Phone: +91 9752033441.',
      status: 'In Progress',
      reopen_count: 0,
      days_to_close: null,
      daysAgo: 6,
    },
    {
      language: 'Hindi',
      category: 'Storm Drain Overflow',
      rawText:
        'फ्रीगंज बाजार की नाली से गाद निकाली जाए, पिछले 2 सप्ताह से पानी निकासी रुकी हुई है।',
      status: 'Open',
      reopen_count: 0,
      days_to_close: null,
      daysAgo: 6,
    },
    {
      language: 'Hinglish',
      category: 'Streetlight Outage',
      rawText:
        'Freeganj Zone mein andhere ki wajah se sham ko traffic aur security problem ho rahi hai, lights jaldi theek karwayein.',
      status: 'Closed',
      reopen_count: 0,
      days_to_close: 5,
      daysAgo: 10,
    },
    {
      language: 'Hindi',
      category: 'Storm Drain Overflow',
      rawText:
        'नाम: गोपाल शर्मा। फ्रीगंज चौराहे पर नाली का ढक्कन टूटा है और पानी बाहर बह रहा है।',
      status: 'Closed',
      reopen_count: 1,
      days_to_close: 6,
      daysAgo: 15,
    },
    {
      language: 'English',
      category: 'Streetlight Outage',
      rawText:
        'Multiple LED street lamps along Freeganj commercial corridor remain off after 7 PM.',
      status: 'Closed',
      reopen_count: 0,
      days_to_close: 4,
      daysAgo: 20,
    },
    {
      language: 'Hinglish',
      category: 'Storm Drain Overflow',
      rawText:
        'Freeganj mein nali overflow se badboo aur machhar badh gaye hain, desilting gaadi bheji jaye.',
      status: 'Closed',
      reopen_count: 0,
      days_to_close: 7,
      daysAgo: 24,
    },
    {
      language: 'Hindi',
      category: 'Streetlight Outage',
      rawText:
        'फ्रीगंज पार्क रोड की स्ट्रीट लाइट की केबल ठीक करवाई जाए ताकि रात में रोशनी बनी रहे।',
      status: 'Closed',
      reopen_count: 0,
      days_to_close: 5,
      daysAgo: 29,
    },
  ],
};

async function generateEmbedding(ai: GoogleGenAI, text: string): Promise<number[]> {
  const response = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: text,
    config: {
      outputDimensionality: 768,
    },
  });

  const values = response.embeddings?.[0]?.values;
  if (!values || values.length !== 768) {
    throw new Error(
      `Expected 768-dim embedding from gemini-embedding-2, got ${values?.length ?? 0}.`
    );
  }
  return values;
}

async function resetDemoDataOnly(supabase: SupabaseClient): Promise<void> {
  // Foreign-key-safe order; strictly scoped to is_demo = true.
  // Never deletes is_demo = false rows and never mutates append-only audit_logs.
  const demoTables = ['interventions', 'grievances', 'clusters'] as const;
  for (const table of demoTables) {
    const { error } = await supabase.from(table).delete().eq('is_demo', true);
    if (error) {
      throw new Error(`Failed clearing demo rows from "${table}": ${error.message}`);
    }
  }
}

async function countRows(
  supabase: SupabaseClient,
  table: string
): Promise<number> {
  const { count, error } = await supabase
    .from(table)
    .select('*', { count: 'exact', head: true });
  if (error) {
    throw new Error(`Failed counting table "${table}": ${error.message}`);
  }
  return count ?? 0;
}

async function main(): Promise<void> {
  const isResetDemo = process.argv.includes('--reset-demo');
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL_ENV === 'production';

  if (isProduction && isResetDemo) {
    console.error(
      '[Safeguard Blocked] Refusing to execute "--reset-demo" in production (NODE_ENV=production or VERCEL_ENV=production).'
    );
    process.exit(1);
  }

  if (isResetDemo && process.env.ALLOW_DEMO_RESET !== 'true') {
    console.error(
      '[Safeguard Blocked] "--reset-demo" requires BOTH the --reset-demo CLI flag AND ALLOW_DEMO_RESET=true.'
    );
    console.error(
      'Why: Demo reset deletes is_demo = true rows from interventions, grievances, and clusters before re-seeding.'
    );
    console.error(
      'PowerShell usage: $env:ALLOW_DEMO_RESET="true"; npm run seed:reset'
    );
    process.exit(1);
  }

  const { supabase, ai } = initClients();

  if (isResetDemo) {
    console.log(
      'Resetting demo rows only (is_demo = true) in interventions, grievances, clusters; preserving non-demo rows and audit_logs...'
    );
    await resetDemoDataOnly(supabase);
  } else {
    console.log(
      'Running safe idempotent demo upsert (0 rows will be deleted)...'
    );
  }

  // Reuse existing demo cluster IDs if pre-deterministic demo clusters exist
  const { data: existingDemoClusters, error: existingClusterErr } = await supabase
    .from('clusters')
    .select('id, title')
    .eq('is_demo', true);

  if (existingClusterErr) {
    throw new Error(
      `Failed checking existing demo clusters (ensure migration 005_demo_data_flag.sql is applied): ${existingClusterErr.message}`
    );
  }

  const existingIdByTitle = new Map<string, string>();
  for (const row of existingDemoClusters ?? []) {
    existingIdByTitle.set(row.title as string, row.id as string);
  }

  console.log('Upserting 4 MP demo root-cause clusters (is_demo = true)...');
  const clusterPayload = SEED_CLUSTERS.map(({ key, ...rest }) => ({
    id: existingIdByTitle.get(rest.title) ?? deterministicUuid(`cluster:${key}`),
    is_demo: true,
    ...rest,
  }));

  const { data: upsertedClusters, error: clusterError } = await supabase
    .from('clusters')
    .upsert(clusterPayload, { onConflict: 'id' })
    .select('id, district, block_ward');

  if (
    clusterError ||
    !upsertedClusters ||
    upsertedClusters.length !== SEED_CLUSTERS.length
  ) {
    throw new Error(
      `Failed upserting clusters: ${clusterError?.message ?? 'Unknown error'}`
    );
  }

  const clusterIdByKey = new Map<SeedClusterInput['key'], string>();
  SEED_CLUSTERS.forEach((seedCluster, idx) => {
    clusterIdByKey.set(seedCluster.key, clusterPayload[idx].id);
  });

  const now = Date.now();
  const deptShortCode: Record<SeedClusterInput['key'], string> = {
    bhopal: 'BPL',
    indore: 'IDR',
    jabalpur: 'JBP',
    ujjain: 'UJN',
  };

  console.log(
    'Redacting PII and generating 768-dim embeddings for 48 demo grievances...'
  );
  const grievanceRows: Array<Record<string, unknown>> = [];

  for (const cluster of SEED_CLUSTERS) {
    const clusterId = clusterIdByKey.get(cluster.key)!;
    const templates = GRIEVANCE_TEMPLATES[cluster.key];

    for (let i = 0; i < templates.length; i++) {
      const tpl = templates[i];
      const { redactedText } = redactPII(tpl.rawText);
      const embedding = await generateEmbedding(ai, redactedText);
      const ticketNumber = String(i + 1).padStart(3, '0');
      const ticketCode = `CM181-2026-${deptShortCode[cluster.key]}-${ticketNumber}`;
      const createdAt = new Date(
        now - tpl.daysAgo * 24 * 60 * 60 * 1000 - (i % 5) * 3600 * 1000
      ).toISOString();

      grievanceRows.push({
        id: deterministicUuid(`grievance:${ticketCode}`),
        ticket_code: ticketCode,
        redacted_text: redactedText,
        language: tpl.language,
        district: cluster.district,
        block_ward: cluster.block_ward,
        department: cluster.department,
        category: tpl.category,
        status: tpl.status,
        reopen_count: tpl.reopen_count,
        days_to_close: tpl.days_to_close,
        cluster_id: clusterId,
        embedding,
        is_demo: true,
        created_at: createdAt,
      });

      await sleep(200);
    }
  }

  console.log(`Upserting ${grievanceRows.length} demo grievances into Supabase...`);
  const { error: grievanceError } = await supabase
    .from('grievances')
    .upsert(grievanceRows, { onConflict: 'ticket_code' });
  if (grievanceError) {
    throw new Error(`Failed upserting grievances: ${grievanceError.message}`);
  }

  const bhopalId = clusterIdByKey.get('bhopal')!;
  const indoreId = clusterIdByKey.get('indore')!;
  const jabalpurId = clusterIdByKey.get('jabalpur')!;

  const { data: existingDemoInterventions } = await supabase
    .from('interventions')
    .select('id, action_title')
    .eq('is_demo', true);

  const existingIntIdByTitle = new Map<string, string>();
  for (const row of existingDemoInterventions ?? []) {
    existingIntIdByTitle.set(row.action_title as string, row.id as string);
  }

  const bhopalActionTitle =
    'Replace Kolar Sector-B Booster Feeder Valve & Flush Ward 80 Mains';
  const indoreActionTitle =
    'Rebalance Vijay Nagar Zone 7 Feeder-4 Evening Commercial Load';

  const interventionPayload = [
    {
      id:
        existingIntIdByTitle.get(bhopalActionTitle) ??
        deterministicUuid('intervention:bhopal-valve'),
      cluster_id: bhopalId,
      action_title: bhopalActionTitle,
      assigned_dept: 'PHE / Water Supply',
      status: 'IN_PROGRESS',
      officer_notes:
        'Procurement order issued for 200mm NRV booster valve; field scouring team scheduled for 05:00 AM shutdown window.',
      started_at: new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString(),
      completed_at: null,
      is_demo: true,
    },
    {
      id:
        existingIntIdByTitle.get(indoreActionTitle) ??
        deterministicUuid('intervention:indore-feeder'),
      cluster_id: indoreId,
      action_title: indoreActionTitle,
      assigned_dept: 'Energy / DISCOM',
      status: 'PLANNED',
      officer_notes:
        'Substation log confirms evening peak current breach on T-74; phase transfer to Feeder-6 approved by Superintending Engineer.',
      started_at: null,
      completed_at: null,
      is_demo: true,
    },
  ];

  console.log('Upserting 2 starter demo interventions (is_demo = true)...');
  const { error: interventionError } = await supabase
    .from('interventions')
    .upsert(interventionPayload, { onConflict: 'id' });

  if (interventionError) {
    throw new Error(
      `Failed upserting interventions: ${interventionError.message}`
    );
  }

  if (isResetDemo) {
    console.log('Recording demo_environment_reset event in append-only audit_logs...');
    const { error: resetAuditError } = await supabase.from('audit_logs').insert({
      cluster_id: null,
      actor_role: 'System Seed',
      action_type: 'demo_environment_reset',
      details:
        'Reset demo dataset (is_demo = true): 4 clusters, 48 grievances, and 2 interventions restored; non-demo operational rows and append-only audit_logs preserved.',
    });
    if (resetAuditError) {
      throw new Error(
        `Failed logging demo_environment_reset: ${resetAuditError.message}`
      );
    }
  } else {
    const { data: existingStarterLogs } = await supabase
      .from('audit_logs')
      .select('action_type')
      .in('action_type', ['cluster_escalated', 'false_closure_flagged']);

    const presentActions = new Set(
      (existingStarterLogs ?? []).map((r) => r.action_type as string)
    );
    const starterAuditRows: Array<Record<string, unknown>> = [];

    if (!presentActions.has('cluster_escalated')) {
      starterAuditRows.push({
        cluster_id: bhopalId,
        actor_role: 'State Review Officer',
        action_type: 'cluster_escalated',
        details:
          'Escalated Kolar Road Ward 80 water contamination surge (240% 7-day spike, risk score 92) to PHE Bhopal Chief Engineer.',
      });
    }
    if (!presentActions.has('false_closure_flagged')) {
      starterAuditRows.push({
        cluster_id: jabalpurId,
        actor_role: 'QA Audit Lead',
        action_type: 'false_closure_flagged',
        details:
          'Flagged Civil Lines Ration PoS cluster for systemic <2-day premature closures (74.0% reopen rate) without citizen IVR confirmation.',
      });
    }

    if (starterAuditRows.length > 0) {
      console.log(
        `Appending ${starterAuditRows.length} missing starter audit_logs...`
      );
      const { error: auditError } = await supabase
        .from('audit_logs')
        .insert(starterAuditRows);
      if (auditError) {
        throw new Error(`Failed inserting audit_logs: ${auditError.message}`);
      }
    }
  }

  const [clustersCount, grievancesCount, interventionsCount, auditLogsCount] =
    await Promise.all([
      countRows(supabase, 'clusters'),
      countRows(supabase, 'grievances'),
      countRows(supabase, 'interventions'),
      countRows(supabase, 'audit_logs'),
    ]);

  console.log('\nSeed completed successfully.');
  console.log(
    `Upserted demo records: ${clusterPayload.length} clusters, ${grievanceRows.length} grievances, ${interventionPayload.length} interventions.`
  );
  if (!isResetDemo) {
    console.log('Deleted rows: 0 (non-destructive idempotent mode).');
  } else {
    console.log(
      'Reset scope: ONLY is_demo = true rows reset; is_demo = false rows and append-only audit_logs preserved.'
    );
  }
  console.log('Total table row counts:');
  console.log(`- clusters:      ${clustersCount}`);
  console.log(`- grievances:    ${grievancesCount}`);
  console.log(`- interventions: ${interventionsCount}`);
  console.log(`- audit_logs:    ${auditLogsCount}`);
}

main().catch((err) => {
  console.error('Seed script failed:', err);
  process.exit(1);
});
