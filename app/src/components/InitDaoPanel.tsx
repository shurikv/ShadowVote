import { useState } from "react";
import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram } from "@solana/web3.js";

interface Props {
  provider: AnchorProvider;
  programId: PublicKey;
  daoConfigPDA: PublicKey;
  onInitialized: () => void;
}

export function InitDaoPanel({
  provider,
  programId: _programId,
  daoConfigPDA,
  onInitialized,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minVotingPeriodSec, setMinVotingPeriodSec] = useState(60);

  async function handleInit() {
    setLoading(true);
    setError(null);
    try {
      const idl = (await import("../idl/shadow_vote.json")).default;
      const program = new Program(idl as any, provider);
      await program.methods
        .initDao(PublicKey.default, new BN(minVotingPeriodSec))
        .accounts({
          authority: provider.wallet.publicKey,
          daoConfig: daoConfigPDA,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      onInitialized();
    } catch (e: any) {
      setError(e?.message ?? "Failed to initialize DAO");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="init-dao-panel">
      <h2>Initialize your DAO</h2>
      <p>
        ShadowVote pegs each wallet to its own DAO. Pick a minimum voting
        period (in seconds) — proposals you create can't have a deadline
        shorter than this.
      </p>
      <div className="form-group">
        <label>Minimum voting period (seconds)</label>
        <input
          type="number"
          value={minVotingPeriodSec}
          onChange={(e) => setMinVotingPeriodSec(Number(e.target.value))}
          min={10}
        />
      </div>
      {error && (
        <p style={{ color: "#f87171", fontSize: "0.85rem" }}>{error}</p>
      )}
      <button
        className="btn btn-primary"
        onClick={handleInit}
        disabled={loading}
      >
        {loading ? "Initializing..." : "Initialize DAO"}
      </button>
    </div>
  );
}
