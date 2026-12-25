import axios from 'axios';
import { useAuthStore } from '../store/authStore';

const api = axios.create({
  // VITE_API_URL must be the full API base e.g. https://stika-dms-backend.onrender.com/api
  // Fallback to /api for local dev (Vite proxy rewrites /api → localhost:3001)
  baseURL: import.meta.env.VITE_API_URL || 'https://stika-dms-backend.onrender.com/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach access token to every request
api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

// Auto-refresh on 401
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;

    if (
      error.response?.status === 401 &&
      original &&
      !original._retry
    ) {
      original._retry = true;

      try {
        const refreshToken = useAuthStore.getState().refreshToken;

        const baseURL = import.meta.env.VITE_API_URL || 'https://stika-dms-backend.onrender.com/api';
        const { data } = await axios.post(`${baseURL}/auth/refresh`, { refreshToken });

        useAuthStore.getState().setTokens(
          data.accessToken,
          data.refreshToken  // server now rotates — always save the new refresh token
        );

        original.headers.Authorization = `Bearer ${data.accessToken}`;

        return api(original);
      } catch {
        useAuthStore.getState().logout();
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

export default api;