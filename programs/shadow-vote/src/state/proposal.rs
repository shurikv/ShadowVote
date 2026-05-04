use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum ProposalStatus {
    Active,
    Finalized,
}

#[account]
#[derive(InitSpace)]
pub struct Proposal {
    // ---- Fixed-offset fields (Arcium reads encrypted_tally at offset 9) ----
    pub bump: u8,
    /// Encrypted tally ciphertexts: 10 slots x 32 bytes each.
    pub encrypted_tally: [[u8; 32]; 10],
    /// Nonce for the encrypted tally (set by Arcium callback).
    pub tally_nonce: [u8; 16],

    // ---- Remaining fixed-size fields ----
    pub dao: Pubkey,
    pub creator: Pubkey,
    pub proposal_id: u64,
    pub num_options: u8,
    pub deadline: i64,
    /// Plaintext results, populated after finalize. Zeros until then.
    pub results: [u64; 10],
    pub total_votes: u64,
    pub status: ProposalStatus,
    /// True once init_tally callback has written the initial encrypted tally.
    pub initialized: bool,

    // ---- Variable-length fields LAST (so fixed offset to encrypted_tally is preserved) ----
    #[max_len(64)]
    pub title: String,
    #[max_len(256)]
    pub description: String,
    #[max_len(10, 32)]
    pub options: Vec<String>,
}
