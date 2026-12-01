import type { Session, User } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { UserProfile } from '../types';

export interface AuthState {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

async function fetchUserProfile(
  userId: string
): Promise<{ profile: UserProfile | null; error: string | null }> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('id, email, full_name, role, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    return { profile: null, error: error.message };
  }

  return { profile: (data as UserProfile | null) ?? null, error: null };
}

export function useAuth(): AuthState {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const syncSessionAndProfile = useCallback(
    async (nextSession: Session | null) => {
      setSession(nextSession);
      const nextUser = nextSession?.user ?? null;
      setUser(nextUser);

      if (!nextUser) {
        setProfile(null);
        setLoading(false);
        return;
      }

      const { profile: loadedProfile, error } = await fetchUserProfile(
        nextUser.id
      );

      if (error) {
        setAuthError(`Failed to load verified user profile: ${error}`);
        setProfile(null);
      } else {
        setAuthError(null);
        setProfile(loadedProfile);
      }
      setLoading(false);
    },
    []
  );

  useEffect(() => {
    let active = true;

    supabase.auth
      .getSession()
      .then(async ({ data, error }) => {
        if (!active) return;
        if (error) {
          setAuthError(error.message);
          setSession(null);
          setUser(null);
          setProfile(null);
          setLoading(false);
          return;
        }
        await syncSessionAndProfile(data.session);
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(
          err instanceof Error ? err.message : 'Failed to verify auth session.'
        );
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      void syncSessionAndProfile(nextSession);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [syncSessionAndProfile]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      setAuthError(null);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setAuthError(error.message);
        return { error: error.message };
      }

      await syncSessionAndProfile(data.session);
      return { error: null };
    },
    [syncSessionAndProfile]
  );

  const signOut = useCallback(async () => {
    setAuthError(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setAuthError(error.message);
    }
    setSession(null);
    setUser(null);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const { profile: loadedProfile, error } = await fetchUserProfile(user.id);
    if (error) {
      setAuthError(`Failed to load verified user profile: ${error}`);
      setProfile(null);
    } else {
      setAuthError(null);
      setProfile(loadedProfile);
    }
    setLoading(false);
  }, [user]);

  return {
    session,
    user,
    profile,
    loading,
    authError,
    signIn,
    signOut,
    refreshProfile,
  };
}
