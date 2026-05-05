# Local setup notes

Tested on Arch Linux + Agave 3.1.14 + Arcium CLI 0.9.7. WSL2/Ubuntu and macOS should work the same way.

## Prerequisites

- Rust 1.85+
- Solana CLI (Agave) — installer pulls 3.x by default
- Anchor 0.32.x via AVM
- Node 18+ and Yarn / npm
- Docker, with your user in the `docker` group

```bash
sudo usermod -aG docker "$USER"
# Re-login or `newgrp docker` for the change to take effect.
```

## Arcium CLI

```bash
curl --proto '=https' --tlsv1.2 -sSfL https://install.arcium.com/ | bash
arcium --version          # expect 0.9.7
```

## solana-test-validator shim (REQUIRED until upstream fix)

Arcium 0.9.7 invokes `solana-test-validator` with `--bind-address 0.0.0.0`. Agave 3.1.x panics in gossip when the bind address is the unspecified IPv4 (`UnspecifiedIpAddr(0.0.0.0)`).

The fix is a wrapper at `~/.local/bin/solana-test-validator` that rewrites `0.0.0.0` → `127.0.0.1`:

```bash
mkdir -p ~/.local/bin
cat > ~/.local/bin/solana-test-validator <<'SHIM'
#!/usr/bin/env bash
set -euo pipefail
REAL="$HOME/.local/share/solana/install/active_release/bin/solana-test-validator"
args=()
for a in "$@"; do
  if [[ "$a" == "0.0.0.0" ]]; then
    args+=("127.0.0.1")
  else
    args+=("$a")
  fi
done
exec "$REAL" "${args[@]}"
SHIM
chmod +x ~/.local/bin/solana-test-validator

# Make sure ~/.local/bin is on PATH ahead of the Solana install dir
which solana-test-validator
# /home/<you>/.local/bin/solana-test-validator
```

Without the shim, `arcium test` and `arcium localnet` will fail with `Timeout: Solana localnet at http://127.0.0.1:8899 did not come online in time.` (the validator panics during startup, the timeout is a downstream symptom).

## Arcium.toml tuning

The default localnet timeout is 60 s, which is tight for cold starts on slower machines. Bump to 600 s:

```toml
# Arcium.toml
[localnet]
nodes = 2
localnet_timeout_secs = 600
backends = ["Cerberus"]
```

## Verifying the install

```bash
arcium build              # compiles encrypted-ixs + Anchor program
arcium test               # boots local cluster + runs 3 integration tests
```

Expected:

```
shadow-vote
  ✔ Initializes a DAO (~400ms)
  ✔ Full voting cycle: create, vote x3, finalize, verify results (~90s)
  ✔ Prevents double voting (~4s)

3 passing (~2m)
```

If the full-cycle test prints `results = [1, 1, 1, 0, ...]`, the MPC reveal is working end-to-end.
