# Cloudflare deployment

Use Bun 1.5.0 and Node 24. Run `bun run check` to build, typecheck and exercise the Worker, D1, R2 and CDF tests. Use local bindings for development.

Cloudflare Workers Builds verifies and deploys pushes to `main`, including weekly Bun updates. Run checks locally before merging since pull requests do not trigger this build. Only the orchestrator may deploy or push to main. Follow the manual deployment, cutover and rollback procedures in README.md. Keep production cron triggers disabled during migration until the previous jobs have stopped.

When available, use `edens-build-logs --list` to find the Workers Build for a commit and `edens-build-logs <build UUID>` to read its log. The local helper uses a read-only macOS Keychain credential. Otherwise open the Workers Builds link in the GitHub commit check.

After deployment, verify the deployed Worker version and bindings, HTTPS origin, Google sign-in, protected and guest routes, CDF access, R2 attachments and scheduled notification settings. Never commit secrets or database exports.
