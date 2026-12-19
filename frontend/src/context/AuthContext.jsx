import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  api,
  attemptSessionRefresh,
  setAccessToken,
  setAuthFailureHandler,
} from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);

  const clearAuth = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setAuthFailureHandler(() => {
      setUser(null);
    });
  }, []);

  useEffect(() => {
    let active = true;
    attemptSessionRefresh()
      .then((data) => {
        if (active && data?.user) {
          setUser(data.user);
        }
      })
      .catch(() => {
        if (active) {
          clearAuth();
        }
      })
      .finally(() => {
        if (active) {
          setInitializing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [clearAuth]);

  const register = useCallback(async ({ name, email }) => {
    const res = await api.post('/auth/register', { name, email });
    const { accessToken, user: createdUser } = res.data.data;
    setAccessToken(accessToken);
    setUser(createdUser);
    return createdUser;
  }, []);

  const login = useCallback(async ({ email }) => {
    const res = await api.post('/auth/login', { email });
    const { accessToken, user: loggedInUser } = res.data.data;
    setAccessToken(accessToken);
    setUser(loggedInUser);
    return loggedInUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Clear local session regardless of network error
    } finally {
      clearAuth();
    }
  }, [clearAuth]);

  const updateUser = useCallback((updatedUser) => {
    setUser(updatedUser);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        initializing,
        isAuthenticated: Boolean(user),
        register,
        login,
        logout,
        updateUser,
        clearAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
