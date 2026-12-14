import test from 'node:test';
import assert from 'node:assert/strict';
import { pickProblems } from '../src/lib/interview';

const noPrompt = () => assert.fail('Unexpected request to include all topics');

test('an empty studied pool needs consent before starting a session', () => {
  const course = { lessonsDone: {}, problems: {} };
  assert.equal(pickProblems(course, 1, 'studied', () => false), null);
  assert.equal(pickProblems(course, 1, 'studied', () => true)?.length, 1);
  assert.equal(pickProblems(course, 2, 'all', noPrompt)?.length, 2);
});

test('one studied problem is enough for a single question but not a pair', () => {
  const course = { lessonsDone: { 'topo-sort': '2026-01-01' }, problems: {} };
  const one = pickProblems(course, 1, 'studied', noPrompt);
  assert.deepEqual(one?.map(p => p.topic), ['topo-sort']);
  assert.equal(pickProblems(course, 2, 'studied', () => false), null);
  const pair = pickProblems(course, 2, 'studied', () => true);
  assert.equal(new Set(pair?.map(p => p.id)).size, 2);
});

test('three studied problems can supply two distinct questions from the same topic', () => {
  const course = { lessonsDone: { stack: '2026-01-01' }, problems: {} };
  const pair = pickProblems(course, 2, 'studied', noPrompt);
  assert.deepEqual(pair?.map(p => p.topic), ['stack', 'stack']);
  assert.equal(new Set(pair?.map(p => p.id)).size, 2);
});
