import apiClient from './apiClient';

export async function fetchMemories({ category, sortBy = 'updatedAt' } = {}) {
  const params = { sortBy };
  if (category && category !== 'ALL') {
    params.category = category;
  }
  const { data } = await apiClient.get('/memories', { params });
  return {
    memories: data?.memories || [],
    count: data?.count ?? 0,
    totalActive: data?.totalActive ?? 0,
    categoryCounts: data?.categoryCounts || {},
  };
}

export async function searchMemories(query, category) {
  const params = { q: query };
  if (category && category !== 'ALL') {
    params.category = category;
  }
  const { data } = await apiClient.get('/memories/search', { params });
  return {
    memories: data?.memories || [],
    count: data?.count ?? 0,
  };
}

export async function createMemory(payload) {
  const { data } = await apiClient.post('/memories', payload);
  return data?.memory;
}

export async function updateMemoryById(id, payload) {
  const { data } = await apiClient.put(`/memories/${id}`, payload);
  return data?.memory;
}

export async function deleteMemoryById(id) {
  const { data } = await apiClient.delete(`/memories/${id}`);
  return data;
}

export async function clearAllMemoriesApi() {
  const { data } = await apiClient.delete('/memories');
  return data;
}
