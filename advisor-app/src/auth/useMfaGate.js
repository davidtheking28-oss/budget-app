import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';

export function useMfaGate(userId) {
  const [state, setState] = useState({ userId: null, factorId: null });

  const check = useCallback(async () => {
    let factorId = null;
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      factorId = factors?.totp?.[0]?.id || null;
    }
    setState({ userId, factorId });
  }, [userId]);

  useEffect(() => { if (userId) check(); }, [userId, check]);

  return { loading: state.userId !== userId, factorId: state.factorId, refresh: check };
}
