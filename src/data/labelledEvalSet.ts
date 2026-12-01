export interface LabelledEvalSample {
  id: string;
  language: 'English' | 'Hindi' | 'Hinglish';
  text: string;
  expected_department: string;
  expected_category: string;
  expected_cluster_topic: string | null;
}

/**
 * Curated 12-sample anonymized bilingual (English, Hindi, Hinglish) evaluation set
 * spanning 5 MP departments, 5 categories, and both in-cluster and out-of-cluster cases.
 */
export const LABELLED_EVAL_SET: LabelledEvalSample[] = [
  {
    id: 'EVAL-01',
    language: 'English',
    text: 'Tap water in Kolar Road Ward 80 Bhopal has turned muddy brown with foul odor since the booster feeder valve started leaking during morning supply.',
    expected_department: 'Public Health Engineering (PHE)',
    expected_category: 'Water Supply',
    expected_cluster_topic: 'bhopal_water',
  },
  {
    id: 'EVAL-02',
    language: 'Hindi',
    text: 'कोलार रोड वार्ड 80 भोपाल में सुबह की सप्लाई में नल से मिट्टी और कीचड़ जैसा गंदा पानी आ रहा है और प्रेशर बहुत कम है।',
    expected_department: 'Public Health Engineering (PHE)',
    expected_category: 'Water Supply',
    expected_cluster_topic: 'bhopal_water',
  },
  {
    id: 'EVAL-03',
    language: 'Hinglish',
    text: 'Kolar Road Ward 80 Bhopal mein booster valve kharab hone se roz subah ganda aur badbudaar pani aa raha hai, pressure bilkul zero hai.',
    expected_department: 'Public Health Engineering (PHE)',
    expected_category: 'Water Supply',
    expected_cluster_topic: 'bhopal_water',
  },
  {
    id: 'EVAL-04',
    language: 'Hindi',
    text: 'विजय नगर ज़ोन 7 इंदौर में शाम 7 से 11 बजे के बीच वोल्टेज बहुत गिर जाता है और फीडर-4 का ट्रांसफार्मर बार-बार ट्रिप हो रहा है।',
    expected_department: 'Energy Department',
    expected_category: 'Electricity / Power Outage',
    expected_cluster_topic: 'indore_power',
  },
  {
    id: 'EVAL-05',
    language: 'Hinglish',
    text: 'Vijay Nagar Zone 7 Indore mein roz raat low voltage drop aur transformer tripping ki wajah se 3 ghante light band rehti hai.',
    expected_department: 'Energy Department',
    expected_category: 'Electricity / Power Outage',
    expected_cluster_topic: 'indore_power',
  },
  {
    id: 'EVAL-06',
    language: 'English',
    text: 'Silted storm drain box culvert near Freeganj Tower Chowk Ujjain is overflowing greywater onto the main market road every evening.',
    expected_department: 'Urban Administration and Development Department',
    expected_category: 'Roads & Drainage',
    expected_cluster_topic: 'ujjain_drainage',
  },
  {
    id: 'EVAL-07',
    language: 'Hindi',
    text: 'उज्जैन फ्रीगंज टावर चौक के पास मुख्य नाली में गाद भरने से गंदा पानी सड़क पर बह रहा है और शाम को स्ट्रीट लाइट भी बंद रहती है।',
    expected_department: 'Urban Administration and Development Department',
    expected_category: 'Roads & Drainage',
    expected_cluster_topic: 'ujjain_drainage',
  },
  {
    id: 'EVAL-08',
    language: 'Hinglish',
    text: 'Satna Rajendra Nagar mein 10 din se door-to-door garbage collection van nahi aa rahi aur kachra point par solid waste jama ho gaya hai.',
    expected_department: 'Urban Administration and Development Department',
    expected_category: 'Sanitation & Solid Waste',
    expected_cluster_topic: null,
  },
  {
    id: 'EVAL-09',
    language: 'Hindi',
    text: 'रीवा सिरमौर रोड पर मुख्य पुल के पास पीडब्ल्यूडी सड़क में बड़े गड्ढे हो गए हैं और डामर उखड़ने से बसें अटक रही हैं।',
    expected_department: 'Public Works Department (PWD)',
    expected_category: 'Roads & Drainage',
    expected_cluster_topic: null,
  },
  {
    id: 'EVAL-10',
    language: 'English',
    text: 'Government higher secondary school scholarship disbursement for Class 11 students in Sagar has been stuck at district verification for 3 months.',
    expected_department: 'School Education Department',
    expected_category: 'Scholarship / Admin',
    expected_cluster_topic: null,
  },
  {
    id: 'EVAL-11',
    language: 'Hindi',
    text: 'दमोह के सरकारी विद्यालय में कक्षा 10 के छात्रों की छात्रवृत्ति और टीसी प्रमाणपत्र पोर्टल त्रुटि के कारण लंबित हैं।',
    expected_department: 'School Education Department',
    expected_category: 'Scholarship / Admin',
    expected_cluster_topic: null,
  },
  {
    id: 'EVAL-12',
    language: 'Hinglish',
    text: 'Sehore govt school mein hostel scholarship portal par bank verification 2 mahine se pending dikha raha hai, koi response nahi mila.',
    expected_department: 'School Education Department',
    expected_category: 'Scholarship / Admin',
    expected_cluster_topic: null,
  },
];
