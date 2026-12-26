## Summary

<!-- What does this PR change, and why? Link related issues with "Closes #123". -->

## Changes

<!-- Bullet list of the notable changes. -->

## Testing

<!-- How did you verify this? Paste commands, screenshots, or a short description. -->

- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml --lib` (if the Rust shell changed)

## Checklist

- [ ] New UI text is added to **both** `zh` and `en` dictionaries in `src/i18n/messages.ts`
- [ ] Domain behavior is covered by tests in `src/core/*.test.ts`
- [ ] State/schema changes stay backward compatible and are noted in `docs/adr/`
- [ ] No secrets, signing keys or personal data are included
