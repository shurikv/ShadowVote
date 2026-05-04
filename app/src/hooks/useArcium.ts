import { useMemo } from "react";
import { Keypair } from "@solana/web3.js";
import { AnchorProvider } from "@coral-xyz/anchor";
import { createHash, randomBytes } from "crypto";
import nacl from "tweetnacl";
import { RescueCipher, x25519, getMXEPublicKey } from "@arcium-hq/client";
import { PublicKey } from "@solana/web3.js";

export interface EncryptedVote {
  choiceCiphertext: number[];
  weightCiphertext: number[];
  publicKey: number[];
  nonce: number[];
}

/**
 * Derive a deterministic X25519 keypair from a Solana wallet keypair.
 */
function deriveEncryptionKeypair(walletSecretKey: Uint8Array) {
  const message = Buffer.from("shadow-vote-encryption-key-v1");
  const signature = nacl.sign.detached(message, walletSecretKey);
  const hash = createHash("sha256").update(signature).digest();
  const privateKey = new Uint8Array(hash.slice(0, 32));
  const publicKey = x25519.getPublicKey(privateKey);
  return { publicKey, privateKey };
}

/**
 * Pad a number array to a fixed length of `len` bytes.
 */
function padTo(arr: number[], len: number): number[] {
  const out = new Array(len).fill(0);
  for (let i = 0; i < Math.min(arr.length, len); i++) {
    out[i] = arr[i];
  }
  return out;
}

/**
 * Hook providing Arcium encryption for vote payloads.
 * Call `encrypt(choice, weight)` to produce encrypted ciphertexts
 * ready to pass to the cast_vote instruction.
 */
export function useArcium(
  provider: AnchorProvider | null,
  programId: PublicKey,
  walletKeypair: Keypair | null
) {
  const encKeys = useMemo(() => {
    if (!walletKeypair) return null;
    return deriveEncryptionKeypair(walletKeypair.secretKey);
  }, [walletKeypair]);

  async function encrypt(
    choice: number,
    weight: bigint
  ): Promise<EncryptedVote> {
    if (!provider || !encKeys) {
      throw new Error("Wallet or provider not ready");
    }

    const mxePubKey = await getMXEPublicKey(provider, programId);
    const sharedSecret = x25519.getSharedSecret(encKeys.privateKey, mxePubKey);
    const nonce = new Uint8Array(randomBytes(16));
    const cipher = new RescueCipher(sharedSecret);

    const choiceCt = cipher.encrypt([BigInt(choice)], nonce);
    const weightCt = cipher.encrypt([weight], nonce);

    return {
      choiceCiphertext: padTo(Array.from(choiceCt[0]), 32),
      weightCiphertext: padTo(Array.from(weightCt[0]), 32),
      publicKey: Array.from(encKeys.publicKey),
      nonce: Array.from(nonce),
    };
  }

  return { encrypt, isReady: !!encKeys && !!provider };
}
