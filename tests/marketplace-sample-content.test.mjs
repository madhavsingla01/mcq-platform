import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSamples, topics, formats, statuses, SAMPLE_BATCH } from '../scripts/marketplace-samples/content.mjs';

test('100 unique original samples cover all status and format combinations', () => {
  const samples = buildSamples();
  assert.equal(samples.length, 100);
  assert.equal(new Set(samples.map(item => item.key)).size, 100);
  assert.equal(new Set(samples.map(item => item.title)).size, 100);
  for (const status of statuses) {
    assert.equal(samples.filter(item => item.status === status).length, 25);
    for (const format of formats) assert.equal(samples.filter(item => item.status === status && item.format === format).length, 5);
  }
  for (const category of ['Mathematics', 'Science', 'Technology', 'Languages', 'Business', 'General']) {
    assert.ok(samples.some(item => item.topic.category === category));
    for (const format of formats) assert.ok(samples.some(item => item.topic.category === category && item.format === format));
  }
  assert.ok(samples.some(item => item.price === 0));
  assert.ok(samples.some(item => item.price > 0));
  assert.equal(samples.filter(item => item.extension === 'xlsx').length, 10);
  assert.equal(samples.filter(item => item.extension === 'csv').length, 10);
});

test('each sample is clearly labelled and contains usable, consistently scored questions', () => {
  for (const sample of buildSamples()) {
    assert.ok(sample.key.startsWith(SAMPLE_BATCH));
    assert.match(sample.title, /^\[Sample \d{3}\]/);
    assert.ok(sample.title.length <= 70);
    assert.equal(sample.topic.questions.length, 3);
    for (const question of sample.topic.questions) {
      assert.ok(question.prompt.trim());
      assert.equal(question.options.length, 4);
      assert.equal(new Set(question.options).size, 4);
      assert.ok(question.options.every(option => typeof option === 'string' && option.trim()));
      assert.ok(Number.isInteger(question.correctAnswer) && question.correctAnswer >= 0 && question.correctAnswer < 4);
      assert.ok(question.explanation.trim());
    }
  }
  assert.equal(topics.length, 20);
});
