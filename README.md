## Working with the Action

Changes made to the src/ directory must be built before they will take effect.

To Build:

- `cd core`
- `npm run prepare`

Include the generated files in the pull request.


## Release preparation

Preparation on an opened or reopened release PR uses two separate jobs. Callers
must migrate both jobs before upgrading to this version; legacy preparation
fails with a migration error. Merged-PR and release-event publishing keep their
existing entry points. Cut a new major semver release after review and pin its
full commit SHA in callers. Do not move an existing tag.

1. In a job with `contents: read`, no release secrets, no OIDC permission and no
   protected environment, check out the same-repository PR's immutable head SHA
   with `persist-credentials: false`. Set up the required SDK tools. Call this
   action with `prepare-mode: generate`, `prepare-directory` pointing to the
   checkout and `prepare-manifest` pointing to a JSON file outside it. Do not
   pass registry tokens, App keys or other credentials. Install and version-sync
   retain the SDK's existing lifecycle behavior, entirely within this job.
2. Upload only that JSON file with a pinned artifact action. It is untrusted
   data. Use a unique artifact name for each run attempt and short retention.
3. In a fresh job that needs the first job, download that run's named artifact.
   Use the protected release environment and call the pinned action with
   `prepare-mode: apply`, `prepare-manifest` and `kong-private-key`. Do not check
   out the SDK or run its scripts. The action validates paths and the event's
   repository, head SHA and branch, then uses a repository-scoped contents-write
   installation token to create one Git Data API commit. It rejects symlinks,
   new files and a branch that moved since generation. No checkout, Git hooks,
   repository configuration or generated executable runs in this job.

Keep each private-repository preparation job guarded by the exact repository
name when the workflow is mirrored to a public repository. The generate job
supports the existing npm, JS monorepo and Server Core preparation paths. It
no longer changes a PR's title to add `[rc]`; callers should create RC titles
with that suffix if desired. Release classification still uses the head ref.

`allowed-base-branches` is a comma-separated subset of `main,stable,rc`. The
default preserves all three bases; a caller can opt into `main` after confirming
its release lanes. The input cannot expand the fixed set. It does not replace
repository rulesets, required reviews or environment protections.

The release owner must coordinate the new action release and full-SHA caller
updates (including other SDKs using prepare). Protect release credentials with
required environment reviewers, prevent self-review, and remove the caller's
access to equivalent repository or organization secrets. These settings are
outside this action. Verify a version-sync commit and subsequent required PR
checks, then a normal release, before retiring the old pin. Server Core's
merged-release back-merge path is a separate caller migration consideration.
