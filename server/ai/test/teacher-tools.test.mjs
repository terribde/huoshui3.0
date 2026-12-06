import test from 'node:test';
import assert from 'node:assert/strict';
import { invokeFunctionTool, RunContext } from '@openai/agents';
import { createTeacherCatalog } from '../catalog.mjs';
import { createTeacherTools } from '../tools/teacher-tools.mjs';

test('catalog uses bounded public API endpoints and propagates cancellation', async () => {
  const calls = [];
  const catalog = createTeacherCatalog({
    baseUrl: 'http://127.0.0.1:3001',
    fetchFn: async (url, options) => {
      calls.push({ url: new URL(url), options });
      return { ok: true, async json() { return { data: { items: [], total: 0 } }; } };
    },
  });
  const controller = new AbortController();
  await catalog.searchTeachers('张 三', { limit: 5, signal: controller.signal });
  await catalog.getReviews('teacher-1', { limit: 3, signal: controller.signal });

  assert.equal(calls[0].url.pathname, '/api/teachers');
  assert.equal(calls[0].url.searchParams.get('query'), '张 三');
  assert.equal(calls[0].url.searchParams.get('pageSize'), '5');
  assert.equal(calls[1].url.pathname, '/api/teachers/teacher-1/reviews');
  assert.equal(calls[1].url.searchParams.get('pageSize'), '3');
  assert.equal(calls[0].options.signal.aborted, false);
  controller.abort();
  assert.equal(calls[0].options.signal.aborted, true);
});

test('catalog rejects failed or malformed API responses', async () => {
  const failed = createTeacherCatalog({ fetchFn: async () => ({ ok: false, status: 503 }) });
  await assert.rejects(failed.getTeacher('teacher-1'), /returned 503/);

  const malformed = createTeacherCatalog({
    fetchFn: async () => ({ ok: true, async json() { return {}; } }),
  });
  await assert.rejects(malformed.getTeacher('teacher-1'), /response is invalid/);
});

test('tools constrain result counts and expose only approved review fields', async () => {
  let reviewLimit;
  const catalog = {
    async searchTeachers(query, options) {
      assert.equal(query, '张老师');
      assert.equal(options.limit, 5);
      return { total: 1, items: [{ id: 't1', name: '张老师', review_count: 8, course_offerings: [] }] };
    },
    async getTeacher() {
      return {
        id: 't1', name: '张老师', overall_score: 4.3, review_count: 8,
        teaching_quality: 4.5, has_historical_data: true,
        colleges: { name: '数学学院' }, course_offerings: [],
      };
    },
    async getReviews(_id, options) {
      reviewLimit = options.limit;
      return { total: 8, items: [{
        comment: '评价内容'.repeat(200), author_nickname: '不应传给模型',
        status: 'approved', year_term: '2025-2026-1', courses: { name: '高等数学' },
        teaching_quality: 5,
      }] };
    },
  };
  const [search, summary, reviews] = createTeacherTools(catalog);
  const invoke = (tool, input) => invokeFunctionTool({
    tool,
    runContext: new RunContext(),
    input: JSON.stringify(input),
  });
  const searchResult = await invoke(search, { query: '张老师' });
  assert.deepEqual(searchResult.teachers[0], {
    id: 't1', name: '张老师', title: null, college: null, courses: [], overallScore: null, reviewCount: 8,
  });

  const summaryResult = await invoke(summary, { teacherId: 't1' });
  assert.equal(summaryResult.scores.overall, 4.3);
  assert.equal(summaryResult.scores.reviewCount, 8);
  assert.equal(summaryResult.scores.hasHistoricalData, true);

  const reviewsResult = await invoke(reviews, { teacherId: 't1' });
  assert.equal(reviewLimit, 3);
  assert.equal(reviewsResult.total, 8);
  assert.equal(reviewsResult.returned, 1);
  assert.equal(reviewsResult.reviews[0].comment.length, 500);
  assert.equal('author_nickname' in reviewsResult.reviews[0], false);
  assert.equal(reviewsResult.reviews[0].ratings.teachingQuality, 5);

  await invoke(reviews, { teacherId: 't1', limit: 100 });
  assert.equal(reviewLimit, 100);
  assert.equal(reviews.parameters.properties.limit.maximum, 100);
  const overLimit = await invoke(reviews, { teacherId: 't1', limit: 101 });
  assert.match(String(overLimit), /InvalidToolInputError/);
  assert.equal(reviewLimit, 100);
});
