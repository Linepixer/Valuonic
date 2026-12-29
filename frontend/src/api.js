import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000',
  withCredentials: true,
});

// The session lives only in an HttpOnly cookie. Older versions also left a copy here, where any script could read it.
localStorage.removeItem('token');

export default api;
