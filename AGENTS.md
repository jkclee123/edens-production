# Cloudflare deployment

Use Bun 1.5.0 and Node 24. Run `bun run check` to build, typecheck and exercise the Worker, D1, R2 and CDF tests. Use local bindings for development.

The **Verify and deploy Workers** workflow verifies pull requests and automatically deploys successful main pushes to production. Manual dispatch supports staging and production. Only the orchestrator may deploy or push to main. Follow the cutover and rollback procedure in README.md. Keep production cron triggers disabled during migration until the previous jobs have stopped.

After deployment, verify the deployed Worker version and bindings, HTTPS origin, Google sign-in, protected and guest routes, CDF access, R2 attachments and scheduled notification settings. Never commit secrets or database exports.
