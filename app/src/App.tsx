import { useMemo, useState } from "react";
import {
  ConnectionProvider,
  WalletProvider,
  useWallet,
  useAnchorWallet,
} from "@solana/wallet-adapter-react";
import {
  WalletModalProvider,
  WalletMultiButton,
} from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-wallets";
import { clusterApiUrl, PublicKey } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";

import { CreateProposal } from "./components/CreateProposal";
import { ProposalCard } from "./components/ProposalCard";
import { useProposals } from "./hooks/useProposals";

import "@solana/wallet-adapter-react-ui/styles.css";
import "./App.css";

// TODO: Replace with actual program ID after first `arcium build`
const PROGRAM_ID = new PublicKey("11111111111111111111111111111111");
const NETWORK = "http://localhost:8899"; // localnet; change for devnet

function Dashboard() {
  const wallet = useAnchorWallet();
  const { connected, publicKey } = useWallet();
  const [showCreate, setShowCreate] = useState(false);

  const provider = useMemo(() => {
    if (!wallet) return null;
    const connection = new anchor.web3.Connection(NETWORK, "confirmed");
    return new anchor.AnchorProvider(connection, wallet, {
      commitment: "confirmed",
    });
  }, [wallet]);

  // Derive DAO PDA from connected wallet (the wallet is the DAO authority)
  const daoConfigPDA = useMemo(() => {
    if (!publicKey) return null;
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from("dao"), publicKey.toBuffer()],
      PROGRAM_ID
    );
    return pda;
  }, [publicKey]);

  const { proposals, loading, refresh } = useProposals(
    provider,
    PROGRAM_ID,
    daoConfigPDA
  );

  if (!connected || !provider || !daoConfigPDA) {
    return (
      <div className="connect-prompt">
        <h2>Connect your wallet to get started</h2>
        <p>ShadowVote uses encrypted MPC voting — your choice stays private.</p>
      </div>
    );
  }

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div>
          <h2>Your Proposals</h2>
          <p className="dao-address">DAO: {daoConfigPDA.toBase58().slice(0, 16)}...</p>
        </div>
        <div className="dashboard-actions">
          <button className="btn btn-secondary" onClick={refresh}>
            Refresh
          </button>
          <button
            className="btn btn-primary"
            onClick={() => setShowCreate(!showCreate)}
          >
            {showCreate ? "Cancel" : "+ New Proposal"}
          </button>
        </div>
      </div>

      {showCreate && (
        <CreateProposal
          provider={provider}
          programId={PROGRAM_ID}
          daoConfigPDA={daoConfigPDA}
          onCreated={() => {
            setShowCreate(false);
            refresh();
          }}
        />
      )}

      {loading ? (
        <p className="loading">Loading proposals...</p>
      ) : proposals.length === 0 ? (
        <p className="empty">No proposals yet. Create one to get started!</p>
      ) : (
        <div className="proposals-grid">
          {proposals.map((p) => (
            <ProposalCard
              key={p.publicKey.toBase58()}
              proposal={p}
              provider={provider}
              programId={PROGRAM_ID}
              daoConfigPDA={daoConfigPDA}
              onUpdate={refresh}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const wallets = useMemo(() => [new PhantomWalletAdapter()], []);

  return (
    <ConnectionProvider endpoint={NETWORK}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <div className="app">
            <header className="app-header">
              <div className="logo">
                <h1>ShadowVote</h1>
                <span className="tagline">Private DAO Governance</span>
              </div>
              <WalletMultiButton />
            </header>
            <main>
              <Dashboard />
            </main>
          </div>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
