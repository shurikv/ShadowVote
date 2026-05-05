import { useCallback, useEffect, useState } from "react";
import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";

export type DaoStatus = "loading" | "missing" | "ready" | "error";

export interface DaoAccount {
  authority: PublicKey;
  tokenMint: PublicKey;
  minVotingPeriod: any;
  proposalCount: any;
  bump: number;
}

let cachedIdl: any = null;
async function getIdl(): Promise<any> {
  if (cachedIdl) return cachedIdl;
  cachedIdl = (await import("../idl/shadow_vote.json")).default;
  return cachedIdl;
}

export function useDao(
  provider: AnchorProvider | null,
  programId: PublicKey,
  daoConfigPDA: PublicKey | null
) {
  const [status, setStatus] = useState<DaoStatus>("loading");
  const [daoAccount, setDaoAccount] = useState<DaoAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!provider || !daoConfigPDA) {
      setStatus("loading");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setStatus("loading");
        const idl = await getIdl();
        const program = new Program(idl, provider);
        const acct = await (program.account as any).daoConfig.fetchNullable(
          daoConfigPDA
        );
        if (cancelled) return;
        if (!acct) {
          setStatus("missing");
          setDaoAccount(null);
        } else {
          setStatus("ready");
          setDaoAccount(acct as unknown as DaoAccount);
        }
      } catch (e: any) {
        if (cancelled) return;
        setStatus("error");
        setError(e?.message ?? "Failed to load DAO");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [provider, daoConfigPDA, tick]);

  return { status, daoAccount, error, refresh };
}
