use arcium_anchor::prelude::*;

pub const COMP_DEF_OFFSET_INIT_TALLY: u32 = comp_def_offset!("init_tally");
pub const COMP_DEF_OFFSET_ADD_VOTE: u32 = comp_def_offset!("add_vote");
pub const COMP_DEF_OFFSET_REVEAL_RESULTS: u32 = comp_def_offset!("reveal_results");

/// Byte offset of `encrypted_tally` within Proposal account data.
/// discriminator (8) + bump (1) = 9
pub const TALLY_OFFSET: u32 = 9;

/// Size of encrypted tally in bytes: 10 slots x 32 bytes each.
pub const TALLY_SIZE: u32 = 32 * 10;
