import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import { AnchorProvider, Program } from "@coral-xyz/anchor";

// IDL will be generated after `arcium build` — import it then.
// For now, we use a dynamic import pattern.
// Copy target/idl/shadow_vote.json to app/src/idl/ after building.
let cachedIdl: any = null;

async function getIdl(): Promise<any> {
  if (cachedIdl) return cachedIdl;
  try {
    cachedIdl = (await import("../idl/shadow_vote.json")).default;
  } catch {
    console.warn("IDL not found — run `arcium build` and copy IDL to app/src/idl/");
    return null;
  }
  return cachedIdl;
}

export interface ProposalAccount {
  publicKey: PublicKey;
  account: {
    bump: number;
    encryptedTally: number[][];
    tallyNonce: number[];
    dao: PublicKey;
    creator: PublicKey;
    proposalId: anchor.BN;
    numOptions: number;
    deadline: anchor.BN;
    results: anchor.BN[];
    totalVotes: anchor.BN;
    status: any;
    initialized: boolean;
    title: string;
    description: string;
    options: string[];
  };
}

export function useProposals(
  provider: AnchorProvider | null,
  programId: PublicKey,
  daoConfigPDA: PublicKey | null
) {
  const [proposals, setProposals] = useState<ProposalAccount[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!provider || !daoConfigPDA) {
      setProposals([]);
      return;
    }

    setLoading(true);
    try {
      const idl = await getIdl();
      if (!idl) {
        setProposals([]);
        return;
      }

      const program = new Program(idl, provider);

      // Fetch all Proposal accounts that belong to this DAO.
      // The `dao` field is at byte offset:
      //   discriminator(8) + bump(1) + encrypted_tally(320) + tally_nonce(16) = 345
      const accounts = await (program.account as any).proposal.all([
        {
          memcmp: {
            offset: 345,
            bytes: daoConfigPDA.toBase58(),
          },
        },
      ]);

      // Sort by proposal_id descending (newest first)
      accounts.sort((a: any, b: any) => {
        const aId = (a.account.proposalId as anchor.BN).toNumber();
        const bId = (b.account.proposalId as anchor.BN).toNumber();
        return bId - aId;
      });

      setProposals(accounts as any);
    } catch (err) {
      console.error("Failed to fetch proposals:", err);
    } finally {
      setLoading(false);
    }
  }, [provider, programId, daoConfigPDA]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { proposals, loading, refresh };
}
