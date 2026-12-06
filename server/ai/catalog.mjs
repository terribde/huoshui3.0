const DEFAULT_BASE_URL = 'http://127.0.0.1:3001';

export function createTeacherCatalog({
  baseUrl = process.env.TEACHER_API_BASE_URL || DEFAULT_BASE_URL,
  fetchFn = fetch,
  timeoutMs = 7000,
} = {}) {
  const base = new URL(baseUrl);

  async function get(path, signal) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetchFn(new URL(path, base), {
      headers: { Accept: 'application/json' },
      signal: requestSignal,
    });
    if (!response.ok) throw new Error(`Teacher API returned ${response.status}`);
    const body = await response.json();
    if (!body || !Object.hasOwn(body, 'data')) throw new Error('Teacher API response is invalid');
    return body.data;
  }

  return {
    searchTeachers(query, { limit = 5, signal } = {}) {
      const params = new URLSearchParams({ query, page: '0', pageSize: String(limit), sortBy: 'overall' });
      return get(`/api/teachers?${params}`, signal);
    },
    getTeacher(id, { signal } = {}) {
      return get(`/api/teachers/${encodeURIComponent(id)}`, signal);
    },
    getReviews(id, { limit = 3, signal } = {}) {
      const params = new URLSearchParams({ page: '0', pageSize: String(limit) });
      return get(`/api/teachers/${encodeURIComponent(id)}/reviews?${params}`, signal);
    },
  };
}
