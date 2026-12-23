# Production deployments

Pushing to `main` triggers a Vercel production build for `edens-production`.
The build command is configured in the Vercel project settings and runs
`bun x convex deploy --cmd 'bun run build'`. A successful build deploys both
the Next.js app and the Convex backend.

After pushing, check the Vercel deployment for the pushed commit. Verify that
its status is **Ready** and its build logs show `Deployed Convex functions`.
Skip a separate `convex deploy` after a successful build. If the build fails,
check the logs to see which steps completed before retrying.
