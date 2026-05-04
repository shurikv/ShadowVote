use anchor_lang::prelude::*;

use crate::state::DaoConfig;

#[derive(Accounts)]
pub struct InitDao<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = 8 + DaoConfig::INIT_SPACE,
        seeds = [b"dao", authority.key().as_ref()],
        bump,
    )]
    pub dao_config: Account<'info, DaoConfig>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitDao>, token_mint: Pubkey, min_voting_period: i64) -> Result<()> {
    let dao = &mut ctx.accounts.dao_config;
    dao.authority = ctx.accounts.authority.key();
    dao.token_mint = token_mint;
    dao.min_voting_period = min_voting_period;
    dao.proposal_count = 0;
    dao.bump = ctx.bumps.dao_config;
    Ok(())
}
