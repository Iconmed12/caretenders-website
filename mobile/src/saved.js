import React, { createContext, useContext, useCallback, useEffect, useState } from 'react';
import { useAuth } from './auth';
import { fetchSaved, saveTender, removeSaved } from './api';

// The signed-in member's saved tenders, shared across the app so a bookmark
// toggled on one screen shows everywhere. Backed by the saved-tenders function.

export function tenderKey(t) {
  if (!t) return '';
  const id = t.id != null ? t.id : (t.reference != null ? t.reference : '');
  return String(id);
}

const SavedCtx = createContext({
  rows: [], toggle: () => {}, refresh: () => {}, isSaved: () => false,
});

export function SavedProvider({ children }) {
  const { session } = useAuth();
  const token = (session && session.access_token) || '';

  const [rows, setRows] = useState([]);
  const [ids, setIds] = useState(() => new Set());

  const refresh = useCallback(async () => {
    if (!token) { setRows([]); setIds(new Set()); return; }
    const list = await fetchSaved(token);
    setRows(list);
    setIds(new Set(list.map((r) => String(r.tender_id))));
  }, [token]);

  useEffect(() => { refresh(); }, [refresh]);

  const isSaved = useCallback((tender) => ids.has(tenderKey(tender)), [ids]);

  // Optimistic toggle: flip locally at once, call the server, reconcile or
  // revert. Saving stores a snapshot of the whole tender.
  const toggle = useCallback(async (tender) => {
    const id = tenderKey(tender);
    if (!id || !token) return;
    const has = ids.has(id);

    setIds((prev) => {
      const next = new Set(prev);
      if (has) next.delete(id); else next.add(id);
      return next;
    });

    try {
      if (has) await removeSaved(token, id);
      else await saveTender(token, tender);
      refresh();
    } catch (e) {
      setIds((prev) => {
        const next = new Set(prev);
        if (has) next.add(id); else next.delete(id);
        return next;
      });
    }
  }, [ids, token, refresh]);

  return (
    <SavedCtx.Provider value={{ rows, toggle, refresh, isSaved }}>
      {children}
    </SavedCtx.Provider>
  );
}

export function useSaved() { return useContext(SavedCtx); }
