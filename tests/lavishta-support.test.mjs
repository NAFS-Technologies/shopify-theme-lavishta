import test from 'node:test';
import assert from 'node:assert/strict';
import { faqMatches } from '../assets/lavishta-support.js';
test('FAQ search uses actual text in English and Bengali',()=>{
 assert.equal(faqMatches('Delivery outside Dhaka takes longer','dhaka delivery'),true);
 assert.equal(faqMatches('রিটার্ন ও রিফান্ডের নীতিমালা','রিফান্ড'),true);
 assert.equal(faqMatches('Delivery information','payments'),false);
 assert.equal(faqMatches('Delivery information','  '),true);
});
