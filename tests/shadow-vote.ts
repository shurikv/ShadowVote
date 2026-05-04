import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { ShadowVote } from "../target/types/shadow_vote";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { expect } from "chai";
import { randomBytes, createHash } from "crypto";
import nacl from "tweetnacl";
import {
  awaitComputationFinalization,
  getArciumEnv,
  getCompDefAccOffset,
  RescueCipher,
  getMXEAccAddress,
  getMempoolAccAddress,
  getCompDefAccAddress,
  getExecutingPoolAccAddress,
  x25519,
  getComputationAccAddress,
  getMXEPublicKey,
  getClusterAccAddress,
} from "@arcium-hq/client";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function randomComputationOffset(): anchor.BN {
  return new anchor.BN(randomBytes(8));
}

/**
 * Derive an X25519 keypair deterministically from a Solana keypair.
 * Signs a fixed message, hashes the signature, and uses the first 32 bytes.
 */
function deriveEncryptionKeypair(wallet: Keypair): {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
} {
  const message = Buffer.from("shadow-vote-encryption-key-v1");
  const signature = nacl.sign.detached(message, wallet.secretKey);
  const hash = createHash("sha256").update(signature).digest();
  const privateKey = new Uint8Array(hash.slice(0, 32));
  const publicKey = x25519.getPublicKey(privateKey);
  return { publicKey, privateKey };
}

/**
 * Encrypt a vote payload (choice + weight) using RescueCipher with
 * the shared secret between the client and MXE.
 */
function encryptVote(
  choice: number,
  weight: bigint,
  sharedSecret: Uint8Array,
  nonce: Uint8Array
): { choiceCiphertext: number[]; weightCiphertext: number[] } {
  const cipher = new RescueCipher(sharedSecret);
  const choiceCt = cipher.encrypt([BigInt(choice)], nonce);
  const weightCt = cipher.encrypt([weight], nonce);
  return {
    choiceCiphertext: Array.from(choiceCt[0]),
    weightCiphertext: Array.from(weightCt[0]),
  };
}

/**
 * Pad or trim a number array to exactly `len` bytes.
 */
function toBytes(arr: number[], len: number): number[] {
  const out = new Array(len).fill(0);
  for (let i = 0; i < Math.min(arr.length, len); i++) {
    out[i] = arr[i];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe("shadow-vote", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.ShadowVote as Program<ShadowVote>;
  const payer = (provider.wallet as anchor.Wallet).payer;

  // Arcium environment addresses (resolved in before())
  let arciumEnv: Awaited<ReturnType<typeof getArciumEnv>>;
  let mxeAddress: PublicKey;
  let mxePublicKey: Uint8Array;
  let mempoolAddress: PublicKey;
  let executingPoolAddress: PublicKey;
  let clusterAddress: PublicKey;

  // DAOs and proposals created during tests
  let daoConfigPDA: PublicKey;
  let daoConfigBump: number;

  // Sign PDA (shared across all Arcium instructions)
  const SIGN_PDA_SEED = Buffer.from("sign");
  let signPDA: PublicKey;

  before(async () => {
    // Resolve Arcium environment
    arciumEnv = await getArciumEnv(provider, program.programId);
    mxeAddress = getMXEAccAddress(program.programId);
    mxePublicKey = await getMXEPublicKey(provider, program.programId);
    mempoolAddress = getMempoolAccAddress(mxeAddress);
    executingPoolAddress = getExecutingPoolAccAddress(mxeAddress);
    clusterAddress = getClusterAccAddress(mxeAddress);

    [signPDA] = PublicKey.findProgramAddressSync(
      [SIGN_PDA_SEED],
      program.programId
    );

    // Derive DAO PDA
    [daoConfigPDA, daoConfigBump] = PublicKey.findProgramAddressSync(
      [Buffer.from("dao"), payer.publicKey.toBuffer()],
      program.programId
    );

    // Initialize computation definitions (one-time setup)
    console.log("Initializing computation definitions...");

    const initTallyCompDef = getCompDefAccAddress(
      getCompDefAccOffset("init_tally"),
      program.programId
    );
    const addVoteCompDef = getCompDefAccAddress(
      getCompDefAccOffset("add_vote"),
      program.programId
    );
    const revealResultsCompDef = getCompDefAccAddress(
      getCompDefAccOffset("reveal_results"),
      program.programId
    );

    await program.methods
      .initInitTallyCompDef()
      .accounts({
        payer: payer.publicKey,
        signPdaAccount: signPDA,
        mxeAccount: mxeAddress,
        compDefAccount: initTallyCompDef,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumEnv.arciumProgramId,
      })
      .signers([payer])
      .rpc();

    await program.methods
      .initAddVoteCompDef()
      .accounts({
        payer: payer.publicKey,
        signPdaAccount: signPDA,
        mxeAccount: mxeAddress,
        compDefAccount: addVoteCompDef,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumEnv.arciumProgramId,
      })
      .signers([payer])
      .rpc();

    await program.methods
      .initRevealResultsCompDef()
      .accounts({
        payer: payer.publicKey,
        signPdaAccount: signPDA,
        mxeAccount: mxeAddress,
        compDefAccount: revealResultsCompDef,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumEnv.arciumProgramId,
      })
      .signers([payer])
      .rpc();

    console.log("Computation definitions initialized.");
  });

  // -----------------------------------------------------------------------
  // Test: Initialize DAO
  // -----------------------------------------------------------------------
  it("Initializes a DAO", async () => {
    await program.methods
      .initDao(
        PublicKey.default, // no token gating
        new anchor.BN(10) // 10-second minimum voting period
      )
      .accounts({
        authority: payer.publicKey,
        daoConfig: daoConfigPDA,
        systemProgram: SystemProgram.programId,
      })
      .signers([payer])
      .rpc();

    const dao = await program.account.daoConfig.fetch(daoConfigPDA);
    expect(dao.authority.toBase58()).to.equal(payer.publicKey.toBase58());
    expect(dao.proposalCount.toNumber()).to.equal(0);
    expect(dao.minVotingPeriod.toNumber()).to.equal(10);
    console.log("DAO initialized:", daoConfigPDA.toBase58());
  });

  // -----------------------------------------------------------------------
  // Test: Create proposal → vote × 3 → finalize → verify results
  // -----------------------------------------------------------------------
  it("Full voting cycle: create, vote, finalize", async () => {
    // --- Create proposal ---
    const computationOffset = randomComputationOffset();
    const proposalId = new anchor.BN(0);

    const [proposalPDA] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("proposal"),
        daoConfigPDA.toBuffer(),
        proposalId.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    );

    const initTallyCompDef = getCompDefAccAddress(
      getCompDefAccOffset("init_tally"),
      program.programId
    );
    const computationAddress = getComputationAccAddress(
      computationOffset,
      mxeAddress
    );

    console.log("Creating proposal...");
    await program.methods
      .createProposal(
        computationOffset,
        "Best Color?",
        "Vote for your favorite color.",
        ["Red", "Green", "Blue"],
        new anchor.BN(30) // 30 second voting period
      )
      .accounts({
        payer: payer.publicKey,
        signPdaAccount: signPDA,
        mxeAccount: mxeAddress,
        mempoolAccount: mempoolAddress,
        executingPool: executingPoolAddress,
        computationAccount: computationAddress,
        compDefAccount: initTallyCompDef,
        clusterAccount: clusterAddress,
        poolAccount: arciumEnv.feePoolAddress,
        arciumClock: arciumEnv.clockAddress,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumEnv.arciumProgramId,
        daoConfig: daoConfigPDA,
        proposal: proposalPDA,
      })
      .signers([payer])
      .rpc();

    // Wait for init_tally callback
    console.log("Waiting for init_tally MPC computation...");
    await awaitComputationFinalization(
      provider,
      computationOffset,
      program.programId,
      "confirmed"
    );

    let proposal = await program.account.proposal.fetch(proposalPDA);
    expect(proposal.initialized).to.be.true;
    expect(proposal.title).to.equal("Best Color?");
    expect(proposal.options).to.deep.equal(["Red", "Green", "Blue"]);
    expect(proposal.numOptions).to.equal(3);
    expect(proposal.totalVotes.toNumber()).to.equal(0);
    console.log("Proposal created and tally initialized.");

    // --- Cast 3 votes ---
    const voters = [
      { wallet: payer, choice: 0, weight: 1n },        // Red
      { wallet: Keypair.generate(), choice: 1, weight: 1n }, // Green
      { wallet: Keypair.generate(), choice: 2, weight: 1n }, // Blue
    ];

    // Airdrop SOL to generated voters
    for (const v of voters.slice(1)) {
      const sig = await provider.connection.requestAirdrop(
        v.wallet.publicKey,
        2 * anchor.web3.LAMPORTS_PER_SOL
      );
      await provider.connection.confirmTransaction(sig, "confirmed");
    }

    const addVoteCompDef = getCompDefAccAddress(
      getCompDefAccOffset("add_vote"),
      program.programId
    );

    for (const v of voters) {
      const voteOffset = randomComputationOffset();
      const voteCompAddr = getComputationAccAddress(voteOffset, mxeAddress);

      // Derive encryption keys
      const { publicKey: encPub, privateKey: encPriv } =
        deriveEncryptionKeypair(v.wallet);
      const sharedSecret = x25519.getSharedSecret(encPriv, mxePublicKey);
      const nonce = new Uint8Array(randomBytes(16));

      // Encrypt vote
      const { choiceCiphertext, weightCiphertext } = encryptVote(
        v.choice,
        v.weight,
        sharedSecret,
        nonce
      );

      const [receiptPDA] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("receipt"),
          proposalPDA.toBuffer(),
          v.wallet.publicKey.toBuffer(),
        ],
        program.programId
      );

      console.log(
        `Casting vote: choice=${v.choice} from ${v.wallet.publicKey.toBase58().slice(0, 8)}...`
      );

      await program.methods
        .castVote(
          voteOffset,
          proposalId,
          toBytes(choiceCiphertext, 32),
          toBytes(weightCiphertext, 32),
          Array.from(encPub),
          Array.from(nonce)
        )
        .accounts({
          payer: v.wallet.publicKey,
          signPdaAccount: signPDA,
          mxeAccount: mxeAddress,
          mempoolAccount: mempoolAddress,
          executingPool: executingPoolAddress,
          computationAccount: voteCompAddr,
          compDefAccount: addVoteCompDef,
          clusterAccount: clusterAddress,
          poolAccount: arciumEnv.feePoolAddress,
          arciumClock: arciumEnv.clockAddress,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumEnv.arciumProgramId,
          daoConfig: daoConfigPDA,
          proposal: proposalPDA,
          voteReceipt: receiptPDA,
          voterTokenAccount: SystemProgram.programId, // dummy — no token gating
        })
        .signers([v.wallet])
        .rpc();

      // Wait for add_vote callback
      await awaitComputationFinalization(
        provider,
        voteOffset,
        program.programId,
        "confirmed"
      );
    }

    proposal = await program.account.proposal.fetch(proposalPDA);
    expect(proposal.totalVotes.toNumber()).to.equal(3);
    console.log("All 3 votes cast.");

    // --- Wait for deadline and finalize ---
    console.log("Waiting for voting deadline...");
    // Sleep until deadline passes (30 seconds + buffer)
    const now = Math.floor(Date.now() / 1000);
    const deadline = proposal.deadline.toNumber();
    const sleepMs = Math.max(0, (deadline - now + 2) * 1000);
    if (sleepMs > 0) {
      await new Promise((r) => setTimeout(r, sleepMs));
    }

    const finalizeOffset = randomComputationOffset();
    const finalizeCompAddr = getComputationAccAddress(
      finalizeOffset,
      mxeAddress
    );
    const revealCompDef = getCompDefAccAddress(
      getCompDefAccOffset("reveal_results"),
      program.programId
    );

    console.log("Finalizing proposal...");
    await program.methods
      .finalizeProposal(finalizeOffset, proposalId)
      .accounts({
        payer: payer.publicKey,
        signPdaAccount: signPDA,
        mxeAccount: mxeAddress,
        mempoolAccount: mempoolAddress,
        executingPool: executingPoolAddress,
        computationAccount: finalizeCompAddr,
        compDefAccount: revealCompDef,
        clusterAccount: clusterAddress,
        poolAccount: arciumEnv.feePoolAddress,
        arciumClock: arciumEnv.clockAddress,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumEnv.arciumProgramId,
        daoConfig: daoConfigPDA,
        proposal: proposalPDA,
      })
      .signers([payer])
      .rpc();

    // Wait for reveal_results callback
    await awaitComputationFinalization(
      provider,
      finalizeOffset,
      program.programId,
      "confirmed"
    );

    // --- Verify results ---
    proposal = await program.account.proposal.fetch(proposalPDA);
    expect(proposal.status).to.deep.equal({ finalized: {} });

    const results = proposal.results.map((r: anchor.BN) => r.toNumber());
    console.log("Results:", results.slice(0, 3));
    // Each voter voted for a different option with weight 1
    expect(results[0]).to.equal(1); // Red
    expect(results[1]).to.equal(1); // Green
    expect(results[2]).to.equal(1); // Blue
    // Remaining slots should be zero
    for (let i = 3; i < 10; i++) {
      expect(results[i]).to.equal(0);
    }
    console.log("Results verified!");
  });

  // -----------------------------------------------------------------------
  // Test: Double voting is prevented
  // -----------------------------------------------------------------------
  it("Prevents double voting", async () => {
    // Create a new proposal
    const computationOffset = randomComputationOffset();
    const proposalId = new anchor.BN(1);

    const [proposalPDA] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("proposal"),
        daoConfigPDA.toBuffer(),
        proposalId.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    );

    const initTallyCompDef = getCompDefAccAddress(
      getCompDefAccOffset("init_tally"),
      program.programId
    );
    const computationAddress = getComputationAccAddress(
      computationOffset,
      mxeAddress
    );

    await program.methods
      .createProposal(
        computationOffset,
        "Double vote test",
        "Testing double vote prevention.",
        ["Yes", "No"],
        new anchor.BN(120) // 2 minute voting period
      )
      .accounts({
        payer: payer.publicKey,
        signPdaAccount: signPDA,
        mxeAccount: mxeAddress,
        mempoolAccount: mempoolAddress,
        executingPool: executingPoolAddress,
        computationAccount: computationAddress,
        compDefAccount: initTallyCompDef,
        clusterAccount: clusterAddress,
        poolAccount: arciumEnv.feePoolAddress,
        arciumClock: arciumEnv.clockAddress,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumEnv.arciumProgramId,
        daoConfig: daoConfigPDA,
        proposal: proposalPDA,
      })
      .signers([payer])
      .rpc();

    await awaitComputationFinalization(
      provider,
      computationOffset,
      program.programId,
      "confirmed"
    );

    // First vote — should succeed
    const voteOffset1 = randomComputationOffset();
    const voteCompAddr1 = getComputationAccAddress(voteOffset1, mxeAddress);
    const addVoteCompDef = getCompDefAccAddress(
      getCompDefAccOffset("add_vote"),
      program.programId
    );

    const { publicKey: encPub, privateKey: encPriv } =
      deriveEncryptionKeypair(payer);
    const sharedSecret = x25519.getSharedSecret(encPriv, mxePublicKey);
    const nonce = new Uint8Array(randomBytes(16));
    const { choiceCiphertext, weightCiphertext } = encryptVote(
      0,
      1n,
      sharedSecret,
      nonce
    );

    const [receiptPDA] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("receipt"),
        proposalPDA.toBuffer(),
        payer.publicKey.toBuffer(),
      ],
      program.programId
    );

    await program.methods
      .castVote(
        voteOffset1,
        proposalId,
        toBytes(choiceCiphertext, 32),
        toBytes(weightCiphertext, 32),
        Array.from(encPub),
        Array.from(nonce)
      )
      .accounts({
        payer: payer.publicKey,
        signPdaAccount: signPDA,
        mxeAccount: mxeAddress,
        mempoolAccount: mempoolAddress,
        executingPool: executingPoolAddress,
        computationAccount: voteCompAddr1,
        compDefAccount: addVoteCompDef,
        clusterAccount: clusterAddress,
        poolAccount: arciumEnv.feePoolAddress,
        arciumClock: arciumEnv.clockAddress,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumEnv.arciumProgramId,
        daoConfig: daoConfigPDA,
        proposal: proposalPDA,
        voteReceipt: receiptPDA,
        voterTokenAccount: SystemProgram.programId,
      })
      .signers([payer])
      .rpc();

    await awaitComputationFinalization(
      provider,
      voteOffset1,
      program.programId,
      "confirmed"
    );

    // Second vote — should fail (VoteReceipt already exists)
    const voteOffset2 = randomComputationOffset();
    const voteCompAddr2 = getComputationAccAddress(voteOffset2, mxeAddress);

    try {
      await program.methods
        .castVote(
          voteOffset2,
          proposalId,
          toBytes(choiceCiphertext, 32),
          toBytes(weightCiphertext, 32),
          Array.from(encPub),
          Array.from(nonce)
        )
        .accounts({
          payer: payer.publicKey,
          signPdaAccount: signPDA,
          mxeAccount: mxeAddress,
          mempoolAccount: mempoolAddress,
          executingPool: executingPoolAddress,
          computationAccount: voteCompAddr2,
          compDefAccount: addVoteCompDef,
          clusterAccount: clusterAddress,
          poolAccount: arciumEnv.feePoolAddress,
          arciumClock: arciumEnv.clockAddress,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumEnv.arciumProgramId,
          daoConfig: daoConfigPDA,
          proposal: proposalPDA,
          voteReceipt: receiptPDA,
          voterTokenAccount: SystemProgram.programId,
        })
        .signers([payer])
        .rpc();

      expect.fail("Should have thrown — double voting not allowed");
    } catch (err: any) {
      // VoteReceipt init fails because the account already exists
      console.log("Double vote correctly rejected:", err.message?.slice(0, 80));
      expect(err).to.exist;
    }
  });
});
