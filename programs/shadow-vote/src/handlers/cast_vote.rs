use anchor_lang::prelude::*;
use anchor_spl::token::TokenAccount;
use arcium_anchor::prelude::*;
use arcium_client::idl::arcium::types::CallbackAccount;

use crate::constants::*;
use crate::errors::ErrorCode;
use crate::handlers::callbacks::AddVoteCallback;
use crate::state::*;
use crate::{ArciumSignerAccount, ID, ID_CONST};

#[queue_computation_accounts("add_vote", payer)]
#[derive(Accounts)]
#[instruction(computation_offset: u64, proposal_id: u64)]
pub struct CastVote<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    // ---- Standard Arcium accounts ----
    #[account(
        init_if_needed,
        space = 9,
        payer = payer,
        seeds = [&SIGN_PDA_SEED],
        bump,
        address = derive_sign_pda!(),
    )]
    pub sign_pda_account: Account<'info, ArciumSignerAccount>,

    #[account(address = derive_mxe_pda!())]
    pub mxe_account: Box<Account<'info, MXEAccount>>,

    #[account(mut, address = derive_mempool_pda!(mxe_account, ErrorCode::ClusterNotSet))]
    /// CHECK: mempool_account
    pub mempool_account: UncheckedAccount<'info>,

    #[account(mut, address = derive_execpool_pda!(mxe_account, ErrorCode::ClusterNotSet))]
    /// CHECK: executing_pool
    pub executing_pool: UncheckedAccount<'info>,

    #[account(mut, address = derive_comp_pda!(computation_offset, mxe_account, ErrorCode::ClusterNotSet))]
    /// CHECK: computation_account
    pub computation_account: UncheckedAccount<'info>,

    #[account(address = derive_comp_def_pda!(COMP_DEF_OFFSET_ADD_VOTE))]
    pub comp_def_account: Box<Account<'info, ComputationDefinitionAccount>>,

    #[account(mut, address = derive_cluster_pda!(mxe_account, ErrorCode::ClusterNotSet))]
    pub cluster_account: Box<Account<'info, Cluster>>,

    #[account(mut, address = ARCIUM_FEE_POOL_ACCOUNT_ADDRESS)]
    pub pool_account: Box<Account<'info, FeePool>>,

    #[account(mut, address = ARCIUM_CLOCK_ACCOUNT_ADDRESS)]
    pub clock_account: Box<Account<'info, ClockAccount>>,

    pub system_program: Program<'info, System>,
    pub arcium_program: Program<'info, Arcium>,

    // ---- Custom accounts ----
    #[account(
        seeds = [b"dao", dao_config.authority.as_ref()],
        bump = dao_config.bump,
        constraint = dao_config.key() == proposal.dao @ ErrorCode::InvalidAuthority,
    )]
    pub dao_config: Box<Account<'info, DaoConfig>>,

    #[account(
        mut,
        seeds = [
            b"proposal",
            dao_config.key().as_ref(),
            &proposal_id.to_le_bytes(),
        ],
        bump = proposal.bump,
    )]
    pub proposal: Box<Account<'info, Proposal>>,

    #[account(
        init,
        payer = payer,
        space = 8 + VoteReceipt::INIT_SPACE,
        seeds = [b"receipt", proposal.key().as_ref(), payer.key().as_ref()],
        bump,
    )]
    pub vote_receipt: Account<'info, VoteReceipt>,

    /// CHECK: Validated manually in handler when token gating is active.
    /// Pass any account (e.g. system_program) when DAO has no token gating.
    pub voter_token_account: UncheckedAccount<'info>,
}

pub fn handler(
    ctx: Context<CastVote>,
    computation_offset: u64,
    _proposal_id: u64,
    choice_ciphertext: [u8; 32],
    weight_ciphertext: [u8; 32],
    vote_encryption_pubkey: [u8; 32],
    vote_nonce: [u8; 16],
) -> Result<()> {
    let clock = Clock::get()?;

    require!(
        ctx.accounts.proposal.status == ProposalStatus::Active,
        ErrorCode::ProposalNotActive
    );
    require!(
        ctx.accounts.proposal.initialized,
        ErrorCode::ProposalNotInitialized
    );
    require!(
        clock.unix_timestamp < ctx.accounts.proposal.deadline,
        ErrorCode::VotingEnded
    );

    // Token gating: validate voter holds tokens if DAO has a token_mint set
    if ctx.accounts.dao_config.token_mint != Pubkey::default() {
        let token_info = ctx.accounts.voter_token_account.to_account_info();
        let mut data_slice: &[u8] = &token_info.try_borrow_data()?;
        let token_account = TokenAccount::try_deserialize(&mut data_slice)?;
        require!(
            token_account.owner == ctx.accounts.payer.key(),
            ErrorCode::InvalidAuthority
        );
        require!(
            token_account.mint == ctx.accounts.dao_config.token_mint,
            ErrorCode::InvalidTokenMint
        );
        require!(token_account.amount > 0, ErrorCode::InsufficientTokens);
    }

    // Capture keys before mutable borrows
    let proposal_key = ctx.accounts.proposal.key();
    let tally_nonce = ctx.accounts.proposal.tally_nonce;

    ctx.accounts.vote_receipt.bump = ctx.bumps.vote_receipt;
    ctx.accounts.proposal.total_votes += 1;

    // Build args for add_vote(vote_ctxt: Enc<Shared, VotePayload>, tally_ctxt: Enc<Mxe, Tally>)
    let computation_args = ArgBuilder::new()
        // Enc<Shared, VotePayload> — client-encrypted vote
        .x25519_pubkey(vote_encryption_pubkey)
        .plaintext_u128(u128::from_le_bytes(vote_nonce))
        .encrypted_u8(choice_ciphertext)  // VotePayload.choice
        .encrypted_u64(weight_ciphertext) // VotePayload.amount
        // Enc<Mxe, Tally> — on-chain encrypted tally
        .plaintext_u128(u128::from_le_bytes(tally_nonce))
        .account(proposal_key, TALLY_OFFSET, TALLY_SIZE)
        .build();

    ctx.accounts.sign_pda_account.bump = ctx.bumps.sign_pda_account;

    queue_computation(
        ctx.accounts,
        computation_offset,
        computation_args,
        vec![AddVoteCallback::callback_ix(
            computation_offset,
            &ctx.accounts.mxe_account,
            &[CallbackAccount {
                pubkey: proposal_key,
                is_writable: true,
            }],
        )?],
        1,
        0,
    )?;

    Ok(())
}
