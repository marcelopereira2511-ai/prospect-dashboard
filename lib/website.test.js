import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyWebsiteUrl, findBookingProvider, analyzeWebsite } from './website.js';

test('classifyWebsiteUrl separates real sites from social pages and empty values', () => {
  assert.equal(classifyWebsiteUrl('https://barbeariacentral.pt'), 'own');
  assert.equal(classifyWebsiteUrl('www.barbearia.pt/contactos'), 'own');
  assert.equal(classifyWebsiteUrl('https://www.facebook.com/barbearia'), 'social');
  assert.equal(classifyWebsiteUrl('https://linktr.ee/central'), 'social');
  assert.equal(classifyWebsiteUrl('https://instagram.com/central'), 'social');
  assert.equal(classifyWebsiteUrl(''), 'none');
  assert.equal(classifyWebsiteUrl(null), 'none');
  assert.equal(classifyWebsiteUrl('http://'), 'none');
});

test('findBookingProvider recognises booking platforms in links', () => {
  assert.equal(findBookingProvider('https://booksy.com/pt-pt/123_central'), 'Booksy');
  assert.equal(findBookingProvider('https://www.fresha.com/a/central'), 'Fresha');
  assert.equal(findBookingProvider('https://barbearia.pt/sobre'), null);
  assert.equal(findBookingProvider(undefined), null);
});

test('analyzeWebsite detects a booking platform, prices, WhatsApp and the Instagram link', () => {
  const result = analyzeWebsite({
    url: 'https://central.pt',
    statusCode: 200,
    markdown: 'Corte de cabelo 15€. Barba 8€.',
    links: ['https://booksy.com/central', 'https://wa.me/351900000000', 'https://www.instagram.com/central.barber/'],
  });
  assert.equal(result.kind, 'own');
  assert.equal(result.reachable, true);
  assert.equal(result.https, true);
  assert.equal(result.bookingProvider, 'Booksy');
  assert.equal(result.hasBooking, true);
  assert.equal(result.hasPrices, true);
  assert.equal(result.hasWhatsapp, true);
  assert.equal(result.instagramHandle, 'central.barber');
});

test('analyzeWebsite detects booking from page wording, ignoring accents', () => {
  const result = analyzeWebsite({ url: 'https://central.pt', statusCode: 200, markdown: 'Marcação online disponível' });
  assert.equal(result.hasBooking, true);
  assert.equal(result.bookingProvider, null);
});

test('analyzeWebsite finds nothing on a bare page and reports unreachable status codes', () => {
  const bare = analyzeWebsite({ url: 'http://central.pt', statusCode: 200, markdown: 'Bem-vindo à Barbearia Central.' });
  assert.equal(bare.hasBooking, false);
  assert.equal(bare.hasPrices, false);
  assert.equal(bare.https, false);
  assert.equal(bare.instagramHandle, null);

  assert.equal(analyzeWebsite({ url: 'https://central.pt', statusCode: 404 }).reachable, false);
  assert.equal(analyzeWebsite({ url: 'https://central.pt' }).reachable, null);
});

test('findBookingProvider recognises Noona and Buk', () => {
  assert.equal(findBookingProvider('https://buk.pt/barbearia-da-praca'), 'Buk');
  assert.equal(findBookingProvider('https://noona.app/central'), 'Noona');
  assert.equal(findBookingProvider('https://www.noona.is/central'), 'Noona');
  assert.equal(findBookingProvider('https://facebook.com/barbearia'), null);
});

test('analyzeWebsite finds a Buk booking link on the page', () => {
  const result = analyzeWebsite({ url: 'https://central.pt', statusCode: 200, links: ['https://buk.pt/barbearia-da-praca'] });
  assert.equal(result.bookingProvider, 'Buk');
  assert.equal(result.hasBooking, true);
});

test('analyzeWebsite handles a missing website', () => {
  const result = analyzeWebsite({ url: null });
  assert.equal(result.kind, 'none');
  assert.equal(result.url, null);
});
