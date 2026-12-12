import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeReviews } from './reviews.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const review = (daysAgo, over = {}) => ({
  stars: 5,
  publishedAtDate: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
  responseFromOwnerText: null,
  ...over,
});

test('summarizeReviews finds the newest and oldest dates and recent activity', () => {
  const result = summarizeReviews([review(5), review(40), review(200), review(400)], { totalCount: 4, now: NOW });
  assert.equal(result.fetched, 4);
  assert.equal(result.recent90d, 2);
  assert.equal(result.lastReviewAt, review(5).publishedAtDate);
  assert.equal(result.firstReviewAt, review(400).publishedAtDate);
  assert.equal(result.complete, true);
});

test('summarizeReviews is not complete when only part of the reviews were fetched', () => {
  assert.equal(summarizeReviews([review(1), review(2)], { totalCount: 80, now: NOW }).complete, false);
});

test('summarizeReviews computes the owner reply rate and unanswered low ratings', () => {
  const result = summarizeReviews(
    [
      review(1, { responseFromOwnerText: 'Obrigado!' }),
      review(2, { stars: 2 }),
      review(3, { stars: 3, responseFromOwnerText: '  ' }),
      review(4, { stars: 1, responseFromOwnerText: 'Lamentamos.' }),
    ],
    { totalCount: 4, now: NOW },
  );
  assert.equal(result.ownerReplyRate, 0.5);
  assert.equal(result.lowStarUnanswered, 2);
});

test('summarizeReviews handles empty or invalid input', () => {
  const empty = summarizeReviews(undefined, { now: NOW });
  assert.equal(empty.fetched, 0);
  assert.equal(empty.ownerReplyRate, null);
  assert.equal(empty.lastReviewAt, null);
  assert.equal(empty.complete, false);
});
