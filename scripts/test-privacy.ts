import assert from 'node:assert/strict';
import { redactPII } from '../src/lib/privacy.ts';

interface TestCase {
  name: string;
  input: string;
  run: () => void;
}

const tests: TestCase[] = [
  {
    name: '1. English complaint with phone, Aadhaar, PAN, email, house/PIN, and Name while preserving Ward/Road/District',
    input:
      'Name: Anita Sharma, House No. 42-B, Kolar Road, Ward 80, Bhopal - 462042. Phone: +91 98261 45099, Aadhaar: 4512 8890 1234, PAN: ABCDE1234F, Email: anita.sharma@example.com. Muddy water in booster line.',
    run() {
      const res = redactPII(this.input);
      assert.ok(!res.redactedText.includes('Anita Sharma'));
      assert.ok(!res.redactedText.includes('98261'));
      assert.ok(!res.redactedText.includes('4512 8890 1234'));
      assert.ok(!res.redactedText.includes('ABCDE1234F'));
      assert.ok(!res.redactedText.includes('anita.sharma@example.com'));
      assert.ok(!res.redactedText.includes('42-B'));
      assert.ok(!res.redactedText.includes('462042'));

      assert.ok(res.redactedText.includes('[REDACTED_NAME]'));
      assert.ok(res.redactedText.includes('[REDACTED_PHONE]'));
      assert.ok(res.redactedText.includes('[REDACTED_ID]'));
      assert.ok(res.redactedText.includes('[REDACTED_EMAIL]'));
      assert.ok(res.redactedText.includes('[REDACTED_ADDRESS]'));

      // Civic context preserved
      assert.ok(res.redactedText.includes('Ward 80'));
      assert.ok(res.redactedText.includes('Kolar Road'));
      assert.ok(res.redactedText.includes('Bhopal'));
    },
  },
  {
    name: '2. Hindi (Devanagari) complaint with नाम, मकान नं., पिन, Devanagari phone, and Samagra ID while preserving वार्ड/कोलार रोड',
    input:
      'नाम: राजेश पटेल, मकान नं. 12, वार्ड ८०, कोलार रोड, भोपाल, पिन 462001। मोबाइल: ९८२६१४५०९९, समग्र आईडी: 104589231। नल से गंदा पानी आ रहा है।',
    run() {
      const res = redactPII(this.input);
      assert.ok(!res.redactedText.includes('राजेश पटेल'));
      assert.ok(!res.redactedText.includes('९८२६१४५०९९'));
      assert.ok(!res.redactedText.includes('104589231'));
      assert.ok(!res.redactedText.includes('मकान नं. 12'));
      assert.ok(!res.redactedText.includes('462001'));

      assert.ok(res.redactedText.includes('[REDACTED_NAME]'));
      assert.ok(res.redactedText.includes('[REDACTED_PHONE]'));
      assert.ok(res.redactedText.includes('[REDACTED_ID]'));
      assert.ok(res.redactedText.includes('[REDACTED_ADDRESS]'));

      // Civic context preserved including Devanagari ward number
      assert.ok(res.redactedText.includes('वार्ड ८०'));
      assert.ok(res.redactedText.includes('कोलार रोड'));
      assert.ok(res.redactedText.includes('भोपाल'));
    },
  },
  {
    name: '3. Hinglish complaint with Mera naam ... hai, S/o kinship, +91 spaced mobile, Flat, and Ward/MP Nagar preserved',
    input:
      'Mera naam Suresh Tiwari hai, S/o Ramesh Tiwari, Flat 302, MP Nagar, Ward 14, Bhopal. Mob +91-94250-88776. Transformer tripping every night.',
    run() {
      const res = redactPII(this.input);
      assert.ok(!res.redactedText.includes('Suresh Tiwari'));
      assert.ok(!res.redactedText.includes('Ramesh Tiwari'));
      assert.ok(!res.redactedText.includes('94250-88776'));
      assert.ok(!res.redactedText.includes('Flat 302'));

      assert.ok(res.redactedText.includes('Mera naam [REDACTED_NAME] hai'));
      assert.ok(res.redactedText.includes('S/o [REDACTED_NAME]'));
      assert.ok(res.redactedText.includes('[REDACTED_PHONE]'));
      assert.ok(res.redactedText.includes('[REDACTED_ADDRESS]'));

      // Civic context preserved
      assert.ok(res.redactedText.includes('Ward 14'));
      assert.ok(res.redactedText.includes('MP Nagar'));
      assert.ok(res.redactedText.includes('Bhopal'));
    },
  },
  {
    name: '4. Voter EPIC, Ration Card, Consumer No, A/C No, and My name is ...',
    input:
      'My name is Kavita Verma from Civil Lines Jabalpur. Voter ID XYZ1234567, Ration Card No: MP-445566, Consumer No: 700112233, A/C: 33445566778.',
    run() {
      const res = redactPII(this.input);
      assert.ok(!res.redactedText.includes('Kavita Verma'));
      assert.ok(!res.redactedText.includes('XYZ1234567'));
      assert.ok(!res.redactedText.includes('MP-445566'));
      assert.ok(!res.redactedText.includes('700112233'));
      assert.ok(!res.redactedText.includes('33445566778'));

      assert.ok(res.redactedText.includes('My name is [REDACTED_NAME]'));
      const idMatches = res.redactedItems.filter((item) => item.type === 'ID');
      assert.equal(idMatches.length, 4);

      assert.ok(res.redactedText.includes('Civil Lines'));
      assert.ok(res.redactedText.includes('Jabalpur'));
    },
  },
  {
    name: '5. Hindi kinship, Applicant/Complainant labels, H.No/Plot, and dotted/zero-prefixed phone formats',
    input:
      'Applicant: Deepak Joshi, W/o Sunita Joshi, H.No 14, Plot No. 19, 098261-45099, 98261.45099. प्रार्थी: कमलेश वर्मा, पुत्र श्री रामलाल वर्मा निवासी वार्ड 24 ग्वालियर।',
    run() {
      const res = redactPII(this.input);
      assert.ok(!res.redactedText.includes('Deepak Joshi'));
      assert.ok(!res.redactedText.includes('Sunita Joshi'));
      assert.ok(!res.redactedText.includes('कमलेश वर्मा'));
      assert.ok(!res.redactedText.includes('रामलाल वर्मा'));
      assert.ok(!res.redactedText.includes('098261-45099'));
      assert.ok(!res.redactedText.includes('98261.45099'));
      assert.ok(!res.redactedText.includes('H.No 14'));
      assert.ok(!res.redactedText.includes('Plot No. 19'));

      assert.ok(res.redactedText.includes('वार्ड 24'));
      assert.ok(res.redactedText.includes('ग्वालियर'));
    },
  },
  {
    name: '6. Civic-context preservation & idempotency check (no false positives)',
    input:
      'Aging booster feeder valve in Ward 80 on Kolar Road, Bhopal and transformer T-74 (315 kVA) in MP Nagar caused 10 days of disruption; 181 tickets reopened. वार्ड 80 कोलार रोड में समस्या है।',
    run() {
      const res = redactPII(this.input);
      assert.equal(res.redactedItems.length, 0);
      assert.equal(res.redactedText, this.input);

      // Idempotency on a text with mixed PII
      const piiSample =
        'Name: Rohit Sahu, Mob: +91 98261 45099, ID: 4512 8890 1234, PIN: 462042, Ward 80 Kolar Road Bhopal.';
      const pass1 = redactPII(piiSample);
      const pass2 = redactPII(pass1.redactedText);
      assert.equal(pass2.redactedText, pass1.redactedText);
      assert.equal(pass2.redactedItems.length, 0);
    },
  },
];

let failed = 0;
for (const tc of tests) {
  try {
    tc.run();
    console.log(`PASS: ${tc.name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${tc.name}`);
    console.error(err);
  }
}

console.log(`\nPrivacy test summary: ${tests.length - failed}/${tests.length} passed.`);
if (failed > 0) {
  process.exit(1);
}
