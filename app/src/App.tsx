import { useMemo, useState } from "react";
import {
  ConnectionProvider as ConnectionProviderRaw,
  WalletProvider as WalletProviderRaw,
  useWallet,
  useAnchorWallet,
} from "@solana/wallet-adapter-react";
import {
  WalletModalProvider as WalletModalProviderRaw,
  WalletMultiButton as WalletMultiButtonRaw,
} from "@solana/wallet-adapter-react-ui";

// wallet-adapter's provider components are typed against an FC shape that
// React's JSX runtime narrows differently (Promise/bigint variants). Re-cast
// here to keep the rest of the file readable instead of sprinkling `as any`.
const ConnectionProvider = ConnectionProviderRaw as any;
const WalletProvider = WalletProviderRaw as any;
const WalletModalProvider = WalletModalProviderRaw as any;
const WalletMultiButton = WalletMultiButtonRaw as any;
import { PhantomWalletAdapter } from "@solana/wallet-adapter-wallets";
import { clusterApiUrl, PublicKey } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";

import { CreateProposal } from "./components/CreateProposal";
import { InitDaoPanel } from "./components/InitDaoPanel";
import { ProposalCard } from "./components/ProposalCard";
import { useDao } from "./hooks/useDao";
import { useProposals } from "./hooks/useProposals";

import "@solana/wallet-adapter-react-ui/styles.css";
import "./App.css";

const PROGRAM_ID = new PublicKey(
  import.meta.env.VITE_PROGRAM_ID ?? "8Wgjx8FNDNPoZKGuJ787Qn33MUDHgL937tFnPyZ1Qfx3"
);
const NETWORK = import.meta.env.VITE_NETWORK ?? "http://localhost:8899";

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

  const dao = useDao(provider, PROGRAM_ID, daoConfigPDA);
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

  if (dao.status === "loading") {
    return <p className="loading">Loading DAO...</p>;
  }

  if (dao.status === "error") {
    return (
      <div className="connect-prompt">
        <h2>Couldn't load your DAO</h2>
        <p style={{ color: "#f87171" }}>{dao.error}</p>
      </div>
    );
  }

  if (dao.status === "missing") {
    return (
      <InitDaoPanel
        provider={provider}
        programId={PROGRAM_ID}
        daoConfigPDA={daoConfigPDA}
        onInitialized={() => {
          dao.refresh();
          refresh();
        }}
      />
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
              daoTokenMint={dao.daoAccount?.tokenMint ?? PublicKey.default}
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
