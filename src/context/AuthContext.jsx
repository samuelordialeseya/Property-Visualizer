"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  deleteUser,
  reauthenticateWithCredential,
  EmailAuthProvider
} from "firebase/auth";

const AuthContext = createContext({});

const SLOW_AFTER_MS = 4000;

// Firebase keeps the sign-in in localStorage, so this tells "signed out" from "still checking"
const hasSavedLogin = () => {
  try {
    return Object.keys(localStorage).some((key) => key.startsWith("firebase:authUser:"));
  } catch {
    return false;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    // Mobile Safari can take very long to answer. Someone who is signed in must not get the
    // login form meanwhile, so only a device without a saved login moves on to it.
    const timer = setTimeout(() => {
      if (hasSavedLogin()) setSlow(true);
      else setLoading(false);
    }, SLOW_AFTER_MS);

    const settle = (nextUser) => {
      clearTimeout(timer);
      setUser(nextUser);
      setLoading(false);
    };
    const unsubscribe = onAuthStateChanged(auth, settle, (error) => {
      console.error("onAuthStateChanged error:", error);
      settle(null);
    });

    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  // There is no sign-up: the owner creates every account (see createClientAccount).
  const login = (email, password) => signInWithEmailAndPassword(auth, email, password);
  const logout = () => signOut(auth);

  /** Checks the password of whoever is signed in. Throws when it is wrong. */
  const reauthenticate = async (password) => {
    const currentUser = auth.currentUser;
    if (!currentUser?.email) throw new Error("No active user session.");
    await reauthenticateWithCredential(currentUser, EmailAuthProvider.credential(currentUser.email, password));
  };

  /** Removes the login itself. Call reauthenticate() first and delete the records before this. */
  const deleteLogin = async () => {
    if (!auth.currentUser) throw new Error("No active user session.");
    await deleteUser(auth.currentUser);
  };

  return (
    <AuthContext.Provider value={{ user, loading, slow, login, logout, reauthenticate, deleteLogin }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
