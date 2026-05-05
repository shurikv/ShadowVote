import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { ShadowVote } from "../target/types/shadow_vote";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { expect } from "chai";
import { randomBytes, createHash } from "crypto";
import { readFileSync } from "fs";
import path from "path";
import nacl from "tweetnacl";
import {
  awaitComputationFinalization,
  getArciumEnv,
  getArciumProgramId,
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
  getFeePoolAccAddress,
  getClockAccAddress,
  uploadCircuit,
} from "@arcium-hq/client";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const LUT_PROGRAM_ID = new PublicKey(
  "AddressLookupTab1e1111111111111111111111111"
);
// MXE LUT is created at genesis by `arcium test`; this is its fixed address
// in the localnet fixture (artifacts/mxe_lut_acc.json).
const MXE_LUT_ADDRESS = new PublicKey(
  "321ePuwEj5AJLSTHYYA21a6VJowrdTtAuqkvARnJAEf2"
);

function randomComputationOffset(): anchor.BN {
  return new anchor.BN(randomBytes(8));
}

/**
 * Convert the 4-byte little-endian Uint8Array returned by `getCompDefAccOffset`
 * into a u32 number for `getCompDefAccAddress`.
 */
function compDefOffsetU32(circuitName: string): number {
  const bytes = getCompDefAccOffset(circuitName);
  return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
}

/**
 * Derive an X25519 keypair deterministically from a Solana keypair so that the
 * same wallet always derives the same encryption keys across test runs.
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

function encryptVote(
  choice: number,
  weight: bigint,
  sharedSecret: Uint8Array,
  nonce: Uint8Array
): { choiceCiphertext: number[]; weightCiphertext: number[] } {
  const cipher = new RescueCipher(sharedSecret);
  const voteCt = cipher.encrypt([BigInt(choice), weight], nonce);
  return {
    choiceCiphertext: Array.from(voteCt[0]),
    weightCiphertext: Array.from(voteCt[1]),
  };
}

function toBytes(arr: number[], len: number): number[] {
  const out = new Array(len).fill(0);
  for (let i = 0; i < Math.min(arr.length, len); i++) out[i] = arr[i];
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

  // Resolved in before()
  let clusterOffset: number;
  let mxeAddress: PublicKey;
  let mxePublicKey: Uint8Array;
  let mempoolAddress: PublicKey;
  let executingPoolAddress: PublicKey;
  let clusterAddress: PublicKey;
  let feePoolAddress: PublicKey;
  let clockAddress: PublicKey;
  let arciumProgramId: PublicKey;

  // DAOs and proposals
  let daoConfigPDA: PublicKey;

  // Sign PDA shared across all Arcium instructions on this program
  const SIGN_PDA_SEED = Buffer.from("ArciumSignerAccount");
  let signPDA: PublicKey;

  before(async () => {
    const env = getArciumEnv();
    clusterOffset = env.arciumClusterOffset;

    arciumProgramId = getArciumProgramId();
    mxeAddress = getMXEAccAddress(program.programId);

    // The MXE keygen is bootstrapped by `arcium test` *after* the validator
    // and arx nodes come online; the public key only lands on-chain once the
    // MPC keygen finalizes. Poll a generous window before giving up.
    const deadline = Date.now() + 180_000;
    while (true) {
      const key = await getMXEPublicKey(provider, program.programId);
      if (key) {
        mxePublicKey = key;
        break;
      }
      if (Date.now() > deadline) {
        throw new Error("MXE public key not provisioned within 180s");
      }
      await new Promise((r) => setTimeout(r, 2_000));
    }

    mempoolAddress = getMempoolAccAddress(clusterOffset);
    executingPoolAddress = getExecutingPoolAccAddress(clusterOffset);
    clusterAddress = getClusterAccAddress(clusterOffset);
    feePoolAddress = getFeePoolAccAddress();
    clockAddress = getClockAccAddress();

    [signPDA] = PublicKey.findProgramAddressSync(
      [SIGN_PDA_SEED],
      program.programId
    );

    [daoConfigPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("dao"), payer.publicKey.toBuffer()],
      program.programId
    );

    // One-time comp_def init for each encrypted instruction. After init, the
    // raw circuit binary still has to be uploaded chunk-by-chunk and the comp
    // def has to be finalized; uploadCircuit() does both.
    console.log("Initializing computation definitions...");
    for (const [name, method] of [
      ["init_tally", "initInitTallyCompDef"],
      ["add_vote", "initAddVoteCompDef"],
      ["reveal_results", "initRevealResultsCompDef"],
    ] as const) {
      const compDefAddr = getCompDefAccAddress(
        program.programId,
        compDefOffsetU32(name)
      );
      await (program.methods as any)[method]()
        .accounts({
          payer: payer.publicKey,
          mxeAccount: mxeAddress,
          compDefAccount: compDefAddr,
          addressLookupTable: MXE_LUT_ADDRESS,
          lutProgram: LUT_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumProgramId,
        })
        .signers([payer])
        .rpc();

      const rawCircuit = readFileSync(
        path.resolve(__dirname, "..", "build", `${name}.arcis`)
      );
      await uploadCircuit(
        provider,
        name,
        program.programId,
        new Uint8Array(rawCircuit),
        false
      );
      console.log(`  initialized + uploaded comp_def: ${name}`);
    }
  });

  // -----------------------------------------------------------------------
  it("Initializes a DAO", async () => {
    await program.methods
      .initDao(PublicKey.default, new anchor.BN(10))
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
  });

  // -----------------------------------------------------------------------
  it("Full voting cycle: create, vote x3, finalize, verify results", async () => {
    const proposalId = new anchor.BN(0);
    const [proposalPDA] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("proposal"),
        daoConfigPDA.toBuffer(),
        proposalId.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    );

    const initTallyOffset = compDefOffsetU32("init_tally");
    const initTallyCompDef = getCompDefAccAddress(
      program.programId,
      initTallyOffset
    );

    const createCompOffset = randomComputationOffset();
    const createCompAddr = getComputationAccAddress(
      clusterOffset,
      createCompOffset
    );

    await program.methods
      .createProposal(
        createCompOffset,
        "Best Color?",
        "Vote for your favorite color.",
        ["Red", "Green", "Blue"],
        new anchor.BN(30)
      )
      .accounts({
        payer: payer.publicKey,
        mxeAccount: mxeAddress,
        mempoolAccount: mempoolAddress,
        executingPool: executingPoolAddress,
        computationAccount: createCompAddr,
        compDefAccount: initTallyCompDef,
        clusterAccount: clusterAddress,
        poolAccount: feePoolAddress,
        clockAccount: clockAddress,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumProgramId,
        daoConfig: daoConfigPDA,
        proposal: proposalPDA,
      })
      .signers([payer])
      .rpc();

    await awaitComputationFinalization(
      provider,
      createCompOffset,
      program.programId,
      "confirmed"
    );

    let proposal = await program.account.proposal.fetch(proposalPDA);
    expect(proposal.initialized).to.be.true;
    expect(proposal.title).to.equal("Best Color?");
    expect(proposal.options).to.deep.equal(["Red", "Green", "Blue"]);
    expect(proposal.numOptions).to.equal(3);
    expect(proposal.totalVotes.toNumber()).to.equal(0);

    const voters = [
      { wallet: payer, choice: 0, weight: 1n },
      { wallet: Keypair.generate(), choice: 1, weight: 1n },
      { wallet: Keypair.generate(), choice: 2, weight: 1n },
    ];
    for (const v of voters.slice(1)) {
      const sig = await provider.connection.requestAirdrop(
        v.wallet.publicKey,
        2 * anchor.web3.LAMPORTS_PER_SOL
      );
      await provider.connection.confirmTransaction(sig, "confirmed");
    }

    const addVoteOffset = compDefOffsetU32("add_vote");
    const addVoteCompDef = getCompDefAccAddress(
      program.programId,
      addVoteOffset
    );

    for (const v of voters) {
      const voteCompOffset = randomComputationOffset();
      const voteCompAddr = getComputationAccAddress(
        clusterOffset,
        voteCompOffset
      );

      const { publicKey: encPub, privateKey: encPriv } =
        deriveEncryptionKeypair(v.wallet);
      const sharedSecret = x25519.getSharedSecret(encPriv, mxePublicKey);
      const nonce = new Uint8Array(randomBytes(16));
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

      await program.methods
        .castVote(
          voteCompOffset,
          proposalId,
          toBytes(choiceCiphertext, 32),
          toBytes(weightCiphertext, 32),
          Array.from(encPub),
          Array.from(nonce)
        )
        .accounts({
          payer: v.wallet.publicKey,
          mxeAccount: mxeAddress,
          mempoolAccount: mempoolAddress,
          executingPool: executingPoolAddress,
          computationAccount: voteCompAddr,
          compDefAccount: addVoteCompDef,
          clusterAccount: clusterAddress,
          poolAccount: feePoolAddress,
          clockAccount: clockAddress,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumProgramId,
          daoConfig: daoConfigPDA,
          proposal: proposalPDA,
          voteReceipt: receiptPDA,
          voterTokenAccount: SystemProgram.programId,
        })
        .signers([v.wallet])
        .rpc();

      await awaitComputationFinalization(
        provider,
        voteCompOffset,
        program.programId,
        "confirmed"
      );
    }

    proposal = await program.account.proposal.fetch(proposalPDA);
    expect(proposal.totalVotes.toNumber()).to.equal(3);

    // Wait for the deadline to pass before finalize.
    const deadline = proposal.deadline.toNumber();
    const now = Math.floor(Date.now() / 1000);
    const sleepMs = Math.max(0, (deadline - now + 2) * 1000);
    if (sleepMs > 0) await new Promise((r) => setTimeout(r, sleepMs));

    const finalizeOffset = randomComputationOffset();
    const finalizeCompAddr = getComputationAccAddress(
      clusterOffset,
      finalizeOffset
    );
    const revealCompDef = getCompDefAccAddress(
      program.programId,
      compDefOffsetU32("reveal_results")
    );

    await program.methods
      .finalizeProposal(finalizeOffset, proposalId)
      .accounts({
        payer: payer.publicKey,
        mxeAccount: mxeAddress,
        mempoolAccount: mempoolAddress,
        executingPool: executingPoolAddress,
        computationAccount: finalizeCompAddr,
        compDefAccount: revealCompDef,
        clusterAccount: clusterAddress,
        poolAccount: feePoolAddress,
        clockAccount: clockAddress,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumProgramId,
        daoConfig: daoConfigPDA,
        proposal: proposalPDA,
      })
      .signers([payer])
      .rpc();

    await awaitComputationFinalization(
      provider,
      finalizeOffset,
      program.programId,
      "confirmed"
    );

    proposal = await program.account.proposal.fetch(proposalPDA);
    expect(proposal.status).to.deep.equal({ finalized: {} });

    console.log("Raw results BN values:");
    proposal.results.forEach((r: anchor.BN, i: number) =>
      console.log(`  results[${i}] = ${r.toString(16)} (${r.toString(10)})`)
    );

    // Compare via BN.eq so we don't blow up on entries that overflow JS Number.
    expect(proposal.results[0].eq(new anchor.BN(1)), "Red").to.be.true;
    expect(proposal.results[1].eq(new anchor.BN(1)), "Green").to.be.true;
    expect(proposal.results[2].eq(new anchor.BN(1)), "Blue").to.be.true;
    for (let i = 3; i < 10; i++) {
      expect(
        proposal.results[i].eq(new anchor.BN(0)),
        `unused slot ${i}`
      ).to.be.true;
    }
  });

  // -----------------------------------------------------------------------
  it("Prevents double voting", async () => {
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
      program.programId,
      compDefOffsetU32("init_tally")
    );
    const createCompOffset = randomComputationOffset();
    const createCompAddr = getComputationAccAddress(
      clusterOffset,
      createCompOffset
    );

    await program.methods
      .createProposal(
        createCompOffset,
        "Double vote test",
        "Testing double vote prevention.",
        ["Yes", "No"],
        new anchor.BN(120)
      )
      .accounts({
        payer: payer.publicKey,
        mxeAccount: mxeAddress,
        mempoolAccount: mempoolAddress,
        executingPool: executingPoolAddress,
        computationAccount: createCompAddr,
        compDefAccount: initTallyCompDef,
        clusterAccount: clusterAddress,
        poolAccount: feePoolAddress,
        clockAccount: clockAddress,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumProgramId,
        daoConfig: daoConfigPDA,
        proposal: proposalPDA,
      })
      .signers([payer])
      .rpc();

    await awaitComputationFinalization(
      provider,
      createCompOffset,
      program.programId,
      "confirmed"
    );

    const addVoteCompDef = getCompDefAccAddress(
      program.programId,
      compDefOffsetU32("add_vote")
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

    const vote1Offset = randomComputationOffset();
    await program.methods
      .castVote(
        vote1Offset,
        proposalId,
        toBytes(choiceCiphertext, 32),
        toBytes(weightCiphertext, 32),
        Array.from(encPub),
        Array.from(nonce)
      )
      .accounts({
        payer: payer.publicKey,
        mxeAccount: mxeAddress,
        mempoolAccount: mempoolAddress,
        executingPool: executingPoolAddress,
        computationAccount: getComputationAccAddress(clusterOffset, vote1Offset),
        compDefAccount: addVoteCompDef,
        clusterAccount: clusterAddress,
        poolAccount: feePoolAddress,
        clockAccount: clockAddress,
        systemProgram: SystemProgram.programId,
        arciumProgram: arciumProgramId,
        daoConfig: daoConfigPDA,
        proposal: proposalPDA,
        voteReceipt: receiptPDA,
        voterTokenAccount: SystemProgram.programId,
      })
      .signers([payer])
      .rpc();

    await awaitComputationFinalization(
      provider,
      vote1Offset,
      program.programId,
      "confirmed"
    );

    const vote2Offset = randomComputationOffset();
    let threw = false;
    try {
      await program.methods
        .castVote(
          vote2Offset,
          proposalId,
          toBytes(choiceCiphertext, 32),
          toBytes(weightCiphertext, 32),
          Array.from(encPub),
          Array.from(nonce)
        )
        .accounts({
          payer: payer.publicKey,
          mxeAccount: mxeAddress,
          mempoolAccount: mempoolAddress,
          executingPool: executingPoolAddress,
          computationAccount: getComputationAccAddress(
            clusterOffset,
            vote2Offset
          ),
          compDefAccount: addVoteCompDef,
          clusterAccount: clusterAddress,
          poolAccount: feePoolAddress,
          clockAccount: clockAddress,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumProgramId,
          daoConfig: daoConfigPDA,
          proposal: proposalPDA,
          voteReceipt: receiptPDA,
          voterTokenAccount: SystemProgram.programId,
        })
        .signers([payer])
        .rpc();
    } catch (_err) {
      threw = true;
    }
    expect(threw, "second vote should have failed").to.be.true;
  });
});
