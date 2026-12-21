import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFeedback, tooMany } from '../api/feedback.js';
import { siteUrl, whatsappUrl, SHARE_TEXT } from '../src/feedback.js';

test('a note is trimmed and capped, empty ones are dropped', () => {
  assert.equal(cleanFeedback(null), null);
  assert.equal(cleanFeedback({ message: '   ' }), null);
  assert.equal(cleanFeedback({ message: 42 }), null);
  const f = cleanFeedback({ message: '  Love it\r\nMore webcams? ', contact: ' a@b.pt ', lang: 'de-DE', w: 390.7, h: 'x', brand: 'savoy' });
  assert.equal(f.message, 'Love it\nMore webcams?');
  assert.equal(f.contact, 'a@b.pt');
  assert.deepEqual(f.detail, { w: 390, h: null, brand: 'savoy' });
  assert.equal(cleanFeedback({ message: 'x'.repeat(5000) }).message.length, 2000);
  assert.equal(cleanFeedback({ message: 'hi', contact: '' }).contact, null);
});

test('one address can send a few notes, then waits', () => {
  const t = 1e12;
  for (let i = 0; i < 5; i++) assert.equal(tooMany('1.2.3.4', t + i), false);
  assert.equal(tooMany('1.2.3.4', t + 10), true);
  assert.equal(tooMany('5.6.7.8', t + 10), false);
  assert.equal(tooMany('1.2.3.4', t + 11 * 60e3), false); // ten minutes on
});

test('the WhatsApp link carries the message and the front page, never a local or query address', () => {
  assert.equal(siteUrl({ protocol: 'https:', origin: 'https://madeira-weather-map.vercel.app' }), 'https://madeira-weather-map.vercel.app/');
  assert.equal(siteUrl({ protocol: 'http:', origin: 'http://localhost:8000' }), 'https://madeira-weather-map.vercel.app/');
  const u = new URL(whatsappUrl('https://madeira-weather-map.vercel.app/'));
  assert.equal(u.host, 'wa.me');
  assert.equal(u.searchParams.get('text'), `${SHARE_TEXT}\nhttps://madeira-weather-map.vercel.app/`);
  assert.equal(SHARE_TEXT, "Madeira's hiking and weather app");
});
