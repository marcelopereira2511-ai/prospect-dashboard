import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQueue } from './queue.js';

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

test('never runs more tasks at once than allowed, and keeps the order', async () => {
  const queue = createQueue(2);
  let running = 0;
  let peak = 0;
  const started = [];
  const task = (name) => async () => {
    started.push(name);
    running += 1;
    peak = Math.max(peak, running);
    await tick();
    running -= 1;
    return name;
  };
  const results = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((name) => queue.push(task(name))));
  assert.deepEqual(results, ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(started, ['a', 'b', 'c', 'd', 'e']);
  assert.equal(peak, 2);
  assert.equal(queue.active, 0);
  assert.equal(queue.waiting, 0);
});

test('a failing task is reported and the queue keeps going', async () => {
  const queue = createQueue(1);
  const failed = queue.push(async () => {
    throw new Error('Apify em baixo');
  });
  const next = queue.push(async () => 'seguinte');
  await assert.rejects(failed, /Apify em baixo/);
  assert.equal(await next, 'seguinte');
});

test('the concurrency must be a positive whole number', () => {
  assert.throws(() => createQueue(0), RangeError);
  assert.throws(() => createQueue(1.5), RangeError);
});
