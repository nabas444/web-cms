import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { setActingAssignmentId, setSessionExpiredHandler } from '../api/client.js';
import { getMe, logout as apiLogout } from '../api/endpoints/auth.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const queryClient = useContext(QueryClientContext);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState(null);

  const syncActingSelection = useCallback((me) => {
    if (me && Array.isArray(me.assignments) && me.assignments.length > 1 && me.actingAssignmentId) {
      setActingAssignmentId(me.actingAssignmentId);
    } else {
      setActingAssignmentId(null);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const me = await getMe();
      syncActingSelection(me);
      setUser(me);
      setSessionExpired(false);
      setSessionExpiredMessage(null);
      return me;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [syncActingSelection]);

  useEffect(() => {
    setSessionExpiredHandler((info) => {
      setActingAssignmentId(null);
      setUser(null);
      setSessionExpired(true);
      setSessionExpiredMessage(info?.message || null);
    });
    refreshSession();
    return () => setSessionExpiredHandler(null);
  }, [refreshSession]);

  const signInSuccess = useCallback(
    (sessionUser) => {
      syncActingSelection(sessionUser);
      setUser(sessionUser);
      setSessionExpired(false);
      setLoading(false);
    },
    [syncActingSelection]
  );

  const switchAssignment = useCallback(
    async (assignmentId) => {
      setActingAssignmentId(assignmentId);
      const me = await refreshSession();
      if (queryClient) {
        await queryClient.invalidateQueries();
      }
      return me;
    },
    [queryClient, refreshSession]
  );

  const signOut = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // Clear client state even if cookie was already expired
    }
    setActingAssignmentId(null);
    setUser(null);
    setSessionExpired(false);
  }, []);

  const value = {
    user,
    loading,
    sessionExpired,
    sessionExpiredMessage,
    clearSessionExpired: () => {
      setSessionExpired(false);
      setSessionExpiredMessage(null);
    },
    refreshSession,
    signInSuccess,
    switchAssignment,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
