use arcis::*;

#[encrypted]
mod circuits {
    use arcis::*;

    /// Encrypted vote tally — fixed 10 slots (max options per proposal).
    /// Unused slots remain zero.
    #[derive(Serialize, Deserialize, Clone)]
    pub struct Tally {
        pub counts: [u64; 10],
    }

    /// Client-encrypted vote: which option and how much weight.
    /// Choice is the option index (0-9), amount is token balance (or 1 if unweighted).
    #[derive(Serialize, Deserialize, Clone)]
    pub struct VotePayload {
        pub choice: u8,
        pub amount: u64,
    }

    /// Initialize an encrypted tally with all zeros.
    /// Called once per proposal via create_proposal → queue_computation.
    #[instruction]
    pub fn init_tally() -> Enc<Mxe, Tally> {
        let tally = Tally {
            counts: [0u64; 10],
        };
        Mxe::get().from_arcis(tally)
    }

    /// Add an encrypted vote to the encrypted tally.
    /// Oblivious indexing: iterates all 10 slots, both branches execute (MPC privacy).
    #[instruction]
    pub fn add_vote(
        vote_ctxt: Enc<Shared, VotePayload>,
        tally_ctxt: Enc<Mxe, Tally>,
    ) -> Enc<Mxe, Tally> {
        let vote = vote_ctxt.to_arcis();
        let mut tally = tally_ctxt.to_arcis();

        // Oblivious scan: secret choice means both branches always execute.
        // Arcis selects the correct result based on the encrypted condition.
        for i in 0..10 {
            if i as u8 == vote.choice {
                tally.counts[i] += vote.amount;
            }
        }

        tally_ctxt.owner.from_arcis(tally)
    }

    /// Decrypt the final tally and return plaintext vote counts.
    /// Called after voting deadline via finalize_proposal → queue_computation.
    #[instruction]
    pub fn reveal_results(tally_ctxt: Enc<Mxe, Tally>) -> Tally {
        tally_ctxt.to_arcis()
    }
}
